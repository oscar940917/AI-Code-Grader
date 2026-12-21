// /api/v1/exams.js
// exams management (dual-key ID/UUID, M2M exam_questions with order_index),
// student answering (saved into submissions), and dual-AI grading worker
import express from 'express';
import fs from 'fs/promises';
import path from 'path';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';

import CONFIG from '../../../../config.js';
import DB from '../../../db.js';
import Users from '../../../users.js';
import { auth, checkRole } from '../../../auth.js';
import { callAI_grade } from '../../../callAI.js';
import { exeSB_cpp, normalizeOutput } from '../../../exeSB.js';
import { isValidUUID } from '../../../utils.js';
import { writeAICallLog, writeGradingErrorLog } from '../../../errorLog.js';
import { filterPublicQuestionTests, question_run_schema } from './questions.js';
import {
  DEFAULT_VISIBILITY_POLICY,
  normalizeVisibilityPolicy,
  buildFilteredCodeView,
} from '../../../codeVisibility.js';

const SBM_PATH = CONFIG.PATH_SBM;
const MAX_QUESTIONS = 50;
const MAX_RULES_PER_QUESTION = 50;
const MAX_CODE_LENGTH = 50000;
const AI_TIMEOUT_MS = Math.max(5000, Number(process.env.AI_TIMEOUT_MS) || 60000);
const FASTAPI_BASE_URL = (process.env.FASTAPI_URL || 'http://127.0.0.1:8000').replace(/\/+$/, '');
const GPT_EXAM_API_URL = `${FASTAPI_BASE_URL}/api/grading/automatic-exam`;

const DEFAULT_AI_GRADING_CONFIG = {
  criteria: '',
  allow_partial_on_compile_error: true,
  allow_partial_on_test_fail: true,
  partial_score_cap_percent: 50,
  visibility_policy: DEFAULT_VISIBILITY_POLICY,
};

const router = express.Router();

// helper to handle JSON columns that mysql2 might return as string or object
function parseJsonField(value) {
  if (typeof value === 'string') {
    return JSON.parse(value);
  }
  return value;
}

// normalize any exam time string to standard UTC ISO 8601 ending in 'Z'
// legacy bare strings w/o Z or ±HH:MM (e.g. "2026-12-11T00:15") are treated as server local time first
export function normalizeToUtcIso(value) {
  if (value === undefined || value === null) return '';
  if (value instanceof Date) {
    return Number.isFinite(value.getTime()) ? value.toISOString() : '';
  }
  const str = String(value).trim();
  if (!str) return '';

  // legacy bare datetime w/o timezone marker: interpret as server local time before converting to UTC
  const bareMatch = str.match(
    /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?$/
  );
  if (bareMatch) {
    const localDate = new Date(
      Number(bareMatch[1]),
      Number(bareMatch[2]) - 1,
      Number(bareMatch[3]),
      Number(bareMatch[4]),
      Number(bareMatch[5]),
      Number(bareMatch[6] || 0),
      Number((bareMatch[7] || '0').padEnd(3, '0'))
    );
    return Number.isFinite(localDate.getTime()) ? localDate.toISOString() : '';
  }

  const parsed = new Date(str);
  return Number.isFinite(parsed.getTime()) ? parsed.toISOString() : '';
}

// parse an exam timestamp into UTC epoch ms (NaN if empty or invalid)
export function parseUtcMs(value) {
  const iso = normalizeToUtcIso(value);
  return iso ? Date.parse(iso) : NaN;
}

// normalize exam ai_grading_config JSON with safe defaults
function normalizeAiGradingConfig(raw) {
  let cfg = raw;
  if (typeof cfg === 'string') {
    try {
      cfg = JSON.parse(cfg);
    } catch {
      cfg = null;
    }
  }
  if (!cfg || typeof cfg !== 'object') {
    return { ...DEFAULT_AI_GRADING_CONFIG };
  }

  const rawCap = cfg.partial_score_cap_percent;
  const parsedCap = rawCap === undefined || rawCap === null || rawCap === ''
    ? DEFAULT_AI_GRADING_CONFIG.partial_score_cap_percent
    : Number(rawCap);
  const clampedCap = Number.isFinite(parsedCap)
    ? Math.min(100, Math.max(0, Math.round(parsedCap)))
    : DEFAULT_AI_GRADING_CONFIG.partial_score_cap_percent;

  return {
    criteria: typeof cfg.criteria === 'string' ? cfg.criteria.trim().slice(0, 4000) : '',
    allow_partial_on_compile_error: cfg.allow_partial_on_compile_error === undefined
      ? DEFAULT_AI_GRADING_CONFIG.allow_partial_on_compile_error
      : Boolean(cfg.allow_partial_on_compile_error),
    allow_partial_on_test_fail: cfg.allow_partial_on_test_fail === undefined
      ? DEFAULT_AI_GRADING_CONFIG.allow_partial_on_test_fail
      : Boolean(cfg.allow_partial_on_test_fail),
    partial_score_cap_percent: clampedCap,
    visibility_policy: normalizeVisibilityPolicy(cfg.visibility_policy),
  };
}

// quick helper to throw an Error with an HTTP status code
function createHttpError(message, status = 400) {
  const err = new Error(message);
  err.status = status;
  return err;
}

// shared error responder for exam routes
function handleExamError(err, res, label = '/api/v1/exams') {
  if (err?.status) {
    return res.status(err.status).json({
      success: false,
      message: err.message,
    });
  }
  console.error(`[APP]❌${label}:>`, err);
  return res.status(500).json({
    success: false,
    message: '考試服務失敗，請檢查資料庫與伺服器',
  });
}

// extract structured rubrics from questions.grades (supports both grades.rubrics and grades.rules)
function extractRubricsFromGrades(grades = {}, fallbackPoints = 0) {
  if (Array.isArray(grades.rubrics) && grades.rubrics.length) {
    return grades.rubrics.map((r) => ({
      name: String(r?.name ?? ''),
      score: Number(r?.score) || 0,
      visible_to_student: r?.visible_to_student !== false,
    }));
  }

  if (Array.isArray(grades.rules) && grades.rules.length) {
    const parsed = [];
    for (const ruleText of grades.rules) {
      const m = String(ruleText).match(/^(.*)[：:]\s*(\d+)\s*分\s*$/);
      if (m) {
        parsed.push({ name: m[1].trim(), score: Number(m[2]), visible_to_student: true });
      }
    }
    if (parsed.length) return parsed;
  }

  // fallback single rubric so bank questions without explicit rules can still be graded cleanly
  const pts = Number(fallbackPoints) || Number(grades.total) || 0;
  if (pts > 0) {
    return [{ name: '程式正確性與完整度', score: pts, visible_to_student: true }];
  }
  return [];
}

// normalize per-question grading_rules stored in exam_questions.grading_rules
// supports hybrid rules: type = 'ai' (default) or 'auto_test' (with stdin & expected_output)
export function normalizeGradingRules(raw) {
  let list = raw;
  if (typeof list === 'string') {
    try {
      list = JSON.parse(list);
    } catch {
      list = [];
    }
  }
  if (!Array.isArray(list)) return [];
  return list.slice(0, MAX_RULES_PER_QUESTION).map((item, idx) => {
    const type = item?.type === 'auto_test' ? 'auto_test' : 'ai';
    const base = {
      type,
      rule: String(item?.rule ?? item?.name ?? '').trim().slice(0, 500),
      points: Number.isFinite(Number(item?.points ?? item?.score))
        ? Math.max(0, Number(item?.points ?? item?.score))
        : 0,
      visible_to_student: item?.visible_to_student !== false,
    };
    if (type === 'auto_test') {
      base.stdin = String(item?.stdin ?? item?.input ?? '').slice(0, 10000);
      base.expected_output = String(item?.expected_output ?? item?.output ?? '').slice(0, 10000);
      if (!base.rule) base.rule = `自動測資 #${idx + 1}`;
    }
    return base;
  });
}

// build effective ordered grading rules for hybrid evaluation (custom exam rules take priority over bank defaults)
export function getEffectiveGradingRules(question) {
  if (Array.isArray(question.grading_rules) && question.grading_rules.length) {
    return question.grading_rules.map((r, idx) => {
      const type = r.type === 'auto_test' ? 'auto_test' : 'ai';
      return {
        type,
        rule: String(r.rule || '').trim() || (type === 'auto_test' ? `自動測資 #${idx + 1}` : '評分項目'),
        points: Math.max(0, Number(r.points) || 0),
        visible_to_student: r?.visible_to_student !== false,
        ...(type === 'auto_test'
          ? {
              stdin: String(r.stdin ?? r.input ?? ''),
              expected_output: String(r.expected_output ?? r.output ?? ''),
            }
          : {}),
      };
    });
  }
  if (Array.isArray(question.rubrics) && question.rubrics.length) {
    return question.rubrics.map((r) => ({
      type: 'ai',
      rule: String(r.name || '').trim() || '評分項目',
      points: Math.max(0, Number(r.score) || 0),
      visible_to_student: r?.visible_to_student !== false,
    }));
  }
  const fallbackPts = Math.max(0, Number(question.points) || 0);
  return [{ type: 'ai', rule: '程式正確性與完整度', points: fallbackPts, visible_to_student: true }];
}

// turn a joined exam_questions + questions row into internal model (with non-enumerable _id)
function mapExamQuestionRow(row) {
  const grades = parseJsonField(row.grades) ?? {};
  const points = Number(row.points ?? grades.total ?? 0);
  const customRules = normalizeGradingRules(parseJsonField(row.grading_rules));
  const rubrics = customRules.length
    ? customRules.map((r) => ({
        name: r.rule,
        score: r.points,
        visible_to_student: r.visible_to_student !== false,
      }))
    : extractRubricsFromGrades(grades, points);

  const question = {
    uuid: row.question_uuid,
    question_uuid: row.question_uuid,
    order_index: row.order_index,
    title: row.title,
    description: row.description,
    input: grades.input ?? '',
    output: grades.output ?? '',
    points,
    grading_rules: customRules,
    rubrics,
    tests: Array.isArray(grades.tests) ? grades.tests : [],
    reference_answer: typeof grades.reference_answer === 'string' ? grades.reference_answer : '',
  };

  if (grades.chapter !== undefined) question.chapter = grades.chapter;
  if (grades.difficulty !== undefined) question.difficulty = grades.difficulty;
  if (grades.keywords !== undefined) question.keywords = grades.keywords;

  // stash internal question_id as non-enumerable so API JSON never exposes it
  Object.defineProperty(question, '_id', {
    value: row.question_id,
    enumerable: false,
  });

  return question;
}

// build an exam model with non-enumerable internal _id / _ownerId so responses only show UUIDs
// always emit start/end as standard UTC ISO 8601 ('...Z') so every client parses identically
function buildExamModel(examRow, questionRows) {
  const exam = {
    uuid: examRow.uuid,
    owner_uuid: examRow.owner_uuid,
    title: examRow.title,
    desc: examRow.description,
    description: examRow.description,
    start: normalizeToUtcIso(examRow.start_time),
    end: normalizeToUtcIso(examRow.end_time),
    status: examRow.status,
    mode: examRow.mode,
    threshold: examRow.threshold,
    ai_grading_config: normalizeAiGradingConfig(examRow.ai_grading_config),
    questions: questionRows.map(mapExamQuestionRow),
  };

  Object.defineProperty(exam, '_id', {
    value: examRow.id,
    enumerable: false,
  });
  Object.defineProperty(exam, '_ownerId', {
    value: examRow.owner_id,
    enumerable: false,
  });

  return exam;
}

// fetch one exam by external UUID (DAL translates uuid -> internal id for JOINs)
async function loadExamByUuid(examUuid, executor = DB, lock = false) {
  if (!isValidUUID(examUuid)) {
    throw createHttpError('考試 UUID 格式錯誤', 400);
  }
  const stmt = lock ? DB.STMT.exams.get_by_uuid_for_update : DB.STMT.exams.get_by_uuid;
  const [examRows] = await executor.query(stmt, [examUuid]);
  if (!examRows.length) {
    throw createHttpError('找不到考試', 404);
  }

  const [questionRows] = await executor.query(DB.STMT.exam_questions.get_by_exam, [examRows[0].id]);
  return buildExamModel(examRows[0], questionRows);
}

// fetch one exam by internal integer id (for internal worker only)
async function loadExamById(examId, executor = DB) {
  const [examRows] = await executor.query(DB.STMT.exams.get_by_id, [examId]);
  if (!examRows.length) {
    throw createHttpError('找不到考試', 404);
  }

  const [questionRows] = await executor.query(DB.STMT.exam_questions.get_by_exam, [examId]);
  return buildExamModel(examRows[0], questionRows);
}

// compute exam phase string strictly from UTC timestamps
export function resolveExamPhase(examData, nowMs = Date.now()) {
  if (examData?.status === 'draft') return 'draft';
  const startMs = parseUtcMs(examData?.start);
  const endMs = parseUtcMs(examData?.end);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
    return 'unscheduled';
  }
  if (nowMs < startMs) return 'upcoming';
  if (nowMs >= endMs) return 'ended';
  return 'active';
}

// build safe pre-exam preview payload (exposes schedule, full description, question count & point distribution,
// NEVER leaks question titles, statements, hidden tests, or hidden rubrics before exam starts)
export function buildPreExamPreview(examData, attemptStatus = null, nowMs = Date.now()) {
  const startMs = parseUtcMs(examData?.start);
  const endMs = parseUtcMs(examData?.end);
  const durationMinutes = Number.isFinite(startMs) && Number.isFinite(endMs) && endMs > startMs
    ? Math.round((endMs - startMs) / 60000)
    : null;
  const questions = Array.isArray(examData?.questions) ? examData.questions : [];
  const totalPoints = questions.reduce((sum, q) => sum + (Number(q?.points) || 0), 0);
  const aiCfg = normalizeAiGradingConfig(examData?.ai_grading_config);

  const answeringRules = [
    '作答期間系統將自動暫存各題程式碼草稿，請於截止時間前確認提交。',
    '考試時間結束時，尚未手動交卷的作答將自動鎖定並送入評分排程。',
    '作答過程中僅提供各題公開範例測資與自訂測資沙盒試跑，隱藏測資僅於正式評分時執行。',
  ];
  if (aiCfg.allow_partial_on_compile_error || aiCfg.allow_partial_on_test_fail) {
    answeringRules.push(`本場測驗支援部分給分機制（未通過編譯或測資時，單題最高給分上限為 ${aiCfg.partial_score_cap_percent}%）。`);
  } else {
    answeringRules.push('本場測驗須通過編譯與測資驗證才可取得對應分數。');
  }

  return {
    uuid: examData.uuid,
    title: examData.title,
    desc: examData.description ?? examData.desc ?? '',
    description: examData.description ?? examData.desc ?? '',
    start: examData.start,
    end: examData.end,
    status: examData.status,
    phase: resolveExamPhase(examData, nowMs),
    duration_minutes: durationMinutes,
    question_count: questions.length,
    total_points: totalPoints,
    questions_summary: questions.map((q, idx) => ({
      index: idx + 1,
      order_index: q.order_index ?? idx,
      points: Number(q.points) || 0,
    })),
    answering_rules: answeringRules,
    attempt_status: attemptStatus,
    server_now: new Date(nowMs).toISOString(),
  };
}

// hide hidden rubrics/hidden tests/ai_grading_config from students, and hide question details before exam starts
// strictly preserves full question.points (total denominator never shrinks)
export function maskExamForStudent(examData) {
  const now = Date.now();
  const startMs = parseUtcMs(examData.start);
  const notStartedYet = Number.isFinite(startMs) && now < startMs;
  const { ai_grading_config, ...publicExam } = examData;

  return {
    ...publicExam,
    questions: (examData.questions || []).map((q) => {
      const { grading_rules, rubrics, tests, reference_answer, ...publicQuestion } = q;
      if (notStartedYet) {
        return {
          uuid: publicQuestion.uuid,
          order_index: publicQuestion.order_index,
          points: publicQuestion.points,
        };
      }
      // Strictly expose ONLY rules marked visible_to_student !== false (and never expose auto_test stdin/expected_output)
      const effectiveRules = getEffectiveGradingRules(q);
      const visibleRules = effectiveRules
        .filter((r) => r.visible_to_student !== false)
        .map((r) => ({
          type: r.type === 'auto_test' ? 'auto_test' : 'ai',
          rule: r.rule,
          points: r.points,
          visible_to_student: true,
        }));
      return {
        ...publicQuestion,
        grading_rules: visibleRules,
        rubrics: visibleRules.map((r) => ({
          name: r.rule,
          score: r.points,
          visible_to_student: true,
        })),
        // Strictly expose only non-hidden example test cases for live exam dry-run preview
        public_tests: filterPublicQuestionTests(tests),
      };
    }),
  };
}

// check if exam is published and currently within [start, end) using UTC epoch ms
function isExamActive(examData) {
  const now = Date.now();
  const startMs = parseUtcMs(examData.start);
  const endMs = parseUtcMs(examData.end);
  return (
    examData.status === 'published'
    && Number.isFinite(startMs)
    && Number.isFinite(endMs)
    && now >= startMs
    && now < endMs
  );
}

// read raw code file from submissions folder; return empty string if missing
async function readSubmissionCode(fileUuid) {
  try {
    const fullPath = path.join(SBM_PATH, `${fileUuid}.cpp`);
    return await fs.readFile(fullPath, 'utf-8');
  } catch (err) {
    if (err.code === 'ENOENT') {
      return '';
    }
    throw err;
  }
}

// load a single student's answers strictly for a specific exam_attempt_id (never loads practice submissions!)
async function loadUserExamAnswers(examId, examAttemptId) {
  if (!examAttemptId) return {};
  const [rows] = await DB.query(DB.STMT.submissions.get_by_exam_attempt, [examAttemptId, examId]);
  const answers = {};
  for (const row of rows) {
    answers[row.order_index] = await readSubmissionCode(row.file_path);
  }
  return answers;
}

// load every student's answers for an exam in one query (used by results endpoint)
async function loadAllExamAnswers(examId) {
  const [rows] = await DB.query(DB.STMT.submissions.get_by_exam, [examId]);
  const answersByUser = new Map();

  for (const row of rows) {
    if (!answersByUser.has(row.user_id)) {
      answersByUser.set(row.user_id, {});
    }
    const userAnswers = answersByUser.get(row.user_id);
    userAnswers[row.order_index] = await readSubmissionCode(row.file_path);
  }
  return answersByUser;
}

// validate exam creation/update payload before touching the DB
function validateExamPayload(payload) {
  if (
    !payload
    || typeof payload.title !== 'string'
    || !payload.title.trim()
    || !Array.isArray(payload.questions)
    || payload.questions.length > MAX_QUESTIONS
    || !['draft', 'published'].includes(payload.status)
  ) {
    throw createHttpError('考試格式錯誤', 400);
  }

  if (payload.uuid !== undefined && payload.uuid !== null && payload.uuid !== '' && !isValidUUID(payload.uuid)) {
    throw createHttpError('考試 UUID 格式錯誤', 400);
  }

  if (
    !['points', 'percent'].includes(payload.mode)
    || !Number.isFinite(payload.threshold)
    || payload.threshold < 0
    || (payload.mode === 'percent' && payload.threshold > 100)
  ) {
    throw createHttpError('門檻錯誤', 400);
  }

  // validate optional AI grading policy config
  if (payload.ai_grading_config !== undefined && payload.ai_grading_config !== null) {
    const cfg = payload.ai_grading_config;
    if (typeof cfg !== 'object' || Array.isArray(cfg)) {
      throw createHttpError('AI 評分規則設定格式錯誤', 400);
    }
    if (cfg.criteria !== undefined && typeof cfg.criteria !== 'string') {
      throw createHttpError('AI 評分條件必須為文字', 400);
    }
    if (cfg.partial_score_cap_percent !== undefined) {
      const cap = Number(cfg.partial_score_cap_percent);
      if (!Number.isFinite(cap) || cap < 0 || cap > 100) {
        throw createHttpError('部分給分上限百分比必須介於 0 到 100 之間', 400);
      }
    }
  }

  // every exam question must reference an existing question_uuid from the question bank
  for (let i = 0; i < payload.questions.length; i++) {
    const q = payload.questions[i];
    const candidateUuid = typeof q === 'string' ? q : (q?.question_uuid ?? q?.uuid);
    if (!isValidUUID(candidateUuid)) {
      throw createHttpError('請從現有題庫選擇有效的題目 UUID', 400);
    }
    if (typeof q === 'object' && q !== null && q.points !== undefined) {
      const pts = Number(q.points);
      if (!Number.isSafeInteger(pts) || pts <= 0) {
        throw createHttpError('題目配分必須為正整數', 400);
      }
    }
    if (typeof q === 'object' && q !== null && q.grading_rules !== undefined && q.grading_rules !== null) {
      if (!Array.isArray(q.grading_rules) || q.grading_rules.length > MAX_RULES_PER_QUESTION) {
        throw createHttpError(`第 ${i + 1} 題的 AI 評分規則格式錯誤`, 400);
      }
      for (const r of q.grading_rules) {
        if (!r || typeof r !== 'object' || Array.isArray(r)) {
          throw createHttpError(`第 ${i + 1} 題的 AI 評分規則項目格式錯誤`, 400);
        }
        if (r.type !== undefined && !['ai', 'auto_test'].includes(r.type)) {
          throw createHttpError(`第 ${i + 1} 題的評分規則類型無效（僅支援 ai 或 auto_test）`, 400);
        }
        const rType = r.type === 'auto_test' ? 'auto_test' : 'ai';
        const rPts = Number(r.points);
        if (!Number.isFinite(rPts) || rPts < 0) {
          throw createHttpError(`第 ${i + 1} 題的規則配分不可為負數`, 400);
        }
        // strict non-empty rule text & integer points check on publish (draft stays flexible)
        if (payload.status === 'published') {
          if (rType === 'ai' && (typeof r.rule !== 'string' || !r.rule.trim())) {
            throw createHttpError(`第 ${i + 1} 題包含空白的 AI 評分規則，發布前請填寫完整或刪除`, 400);
          }
          if (rType === 'auto_test' && !String(r.expected_output ?? r.output ?? '').trim()) {
            throw createHttpError(`第 ${i + 1} 題的自動測資規則必須填寫預期輸出`, 400);
          }
          if (!Number.isSafeInteger(rPts)) {
            throw createHttpError(`第 ${i + 1} 題的規則配分必須為整數`, 400);
          }
        }
      }
    }
  }

  // validate start/end format whenever provided, and reject zero/negative duration windows
  const rawStart = typeof payload.start === 'string' ? payload.start.trim() : '';
  const rawEnd = typeof payload.end === 'string' ? payload.end.trim() : '';
  const startMs = rawStart ? parseUtcMs(rawStart) : NaN;
  const endMs = rawEnd ? parseUtcMs(rawEnd) : NaN;

  if (rawStart && !Number.isFinite(startMs)) {
    throw createHttpError('開始時間格式錯誤', 400);
  }
  if (rawEnd && !Number.isFinite(endMs)) {
    throw createHttpError('結束時間格式錯誤', 400);
  }
  if (rawStart && rawEnd && endMs <= startMs) {
    throw createHttpError('結束時間必須晚於開始時間', 400);
  }

  // published exams need stricter checks on time window and non-empty questions
  if (payload.status === 'published') {
    const validWindow = Number.isFinite(startMs) && Number.isFinite(endMs) && endMs > startMs;
    if (!validWindow || !payload.questions.length) {
      throw createHttpError('請檢查考試時間與至少勾選一題題庫題目', 400);
    }
  }
}

// validate a resolved bank question when publishing an exam
function validatePublishedQuestion(question) {
  const points = Number(question?.points);
  if (
    !question?.title?.trim()
    || !question?.description?.trim()
    || !Number.isSafeInteger(points)
    || points <= 0
  ) {
    throw createHttpError('請檢查題目配分（需為正整數）與內容完整性', 400);
  }
}

/**
 * List exams (GET /api/v1/exams)
 * Teachers see their own exams; students see published exams with rubrics hidden.
 * @param {ExpressRequest} req
 * @param {ExpressResponse} res
 * @returns {Promise<void>}
 */
async function exams_list(req, res) {
  try {
    const isAdmin = req.user.role === Users.Roles.Admin;
    const isTA = req.user.role === Users.Roles.TA;
    if (!isAdmin && !isTA && req.user.role !== Users.Roles.Member) {
      throw createHttpError('僅學生或教職員可操作', 403);
    }

    const [examRows] = isAdmin
      ? await DB.query(DB.STMT.exams.get_by_owner, [req.user._id])
      : await DB.query(DB.STMT.exams.get_published);

    const exams = [];
    for (const examRow of examRows) {
      const [questionRows] = await DB.query(DB.STMT.exam_questions.get_by_exam, [examRow.id]);
      const formatted = buildExamModel(examRow, questionRows);
      if (isAdmin || isTA) {
        const [attCntRows] = await DB.query(DB.STMT.exams.count_attempts, [examRow.id]);
        formatted.attempt_count = Number(attCntRows[0]?.cnt || 0);
        exams.push(formatted);
      } else {
        exams.push(maskExamForStudent(formatted));
      }
    }

    return res.status(200).json({
      success: true,
      data: exams,
    });
  } catch (err) {
    return handleExamError(err, res, '/api/v1/exams');
  }
}

/**
 * Create or update an exam (shared helper for POST /api/v1/exams and PUT /api/v1/exams/:uuid) - Admin only
 * @param {ExpressRequest} req
 * @param {Object} payload
 * @param {Object} [options={}]
 * @param {boolean} [options.allowUpdatePublished=false]
 * @param {string|null} [options.explicitExamUuid=null]
 * @returns {Promise<{ examUuid: string, updated: boolean }>}
 */
async function persistExamPayload(req, payload, { allowUpdatePublished = false, explicitExamUuid = null } = {}) {
  const effectivePayload = explicitExamUuid
    ? { ...payload, uuid: explicitExamUuid }
    : payload;
  validateExamPayload(effectivePayload);

  const examUuid = (typeof effectivePayload.uuid === 'string' && effectivePayload.uuid.trim())
    ? effectivePayload.uuid.trim()
    : randomUUID();
  const description = String(effectivePayload.desc ?? effectivePayload.description ?? '');
  // store strictly normalized UTC ISO 8601 strings ending in 'Z'
  const startTime = normalizeToUtcIso(effectivePayload.start);
  const endTime = normalizeToUtcIso(effectivePayload.end);
  const aiGradingConfigJson = JSON.stringify(normalizeAiGradingConfig(effectivePayload.ai_grading_config));

  let wasUpdated = false;
  await DB.transaction(async (tx) => {
    const [existingRows] = await tx.query(DB.STMT.exams.get_by_uuid_for_update, [examUuid]);
    let examId;

    if (existingRows.length) {
      const existing = existingRows[0];
      if (existing.owner_id !== req.user._id) {
        throw createHttpError('不可修改此考試', 403);
      }
      if (existing.status === 'published' && !allowUpdatePublished) {
        throw createHttpError('不可修改此考試', 403);
      }
      // Prevent reverting a published exam with existing student attempts back to draft
      if (existing.status === 'published' && effectivePayload.status === 'draft') {
        const [attRows] = await tx.query(DB.STMT.exams.count_attempts, [existing.id]);
        if (Number(attRows[0]?.cnt || 0) > 0) {
          throw createHttpError('已有學生作答紀錄的已發布考試不可退回草稿狀態', 400);
        }
      }
      examId = existing.id;
      wasUpdated = true;
      await tx.query(DB.STMT.exams.update, [
        effectivePayload.title.trim(),
        description,
        startTime,
        endTime,
        effectivePayload.status,
        effectivePayload.mode,
        effectivePayload.threshold,
        aiGradingConfigJson,
        examId,
      ]);
    } else {
      if (explicitExamUuid) {
        throw createHttpError('找不到考試', 404);
      }
      const [insertRes] = await tx.query(DB.STMT.exams.create, [
        examUuid,
        req.user._id,
        effectivePayload.title.trim(),
        description,
        startTime,
        endTime,
        effectivePayload.status,
        effectivePayload.mode,
        effectivePayload.threshold,
        aiGradingConfigJson,
      ]);
      examId = insertRes.insertId;
    }

    // track old question links so we can unlink removed ones at the end
    const [currentLinks] = await tx.query(DB.STMT.exam_questions.get_by_exam, [examId]);
    const oldQuestionIds = new Set(currentLinks.map((row) => row.question_id));
    const keptQuestionIds = new Set();

    // normalize and sort incoming question_uuid list by order_index (or array order)
    const normalizedItems = effectivePayload.questions.map((rawItem, idx) => {
      const questionUuid = typeof rawItem === 'string'
        ? rawItem
        : (rawItem.question_uuid ?? rawItem.uuid);
      const orderIndex = typeof rawItem === 'object' && Number.isInteger(rawItem.order_index)
        ? rawItem.order_index
        : idx;
      const explicitPoints = typeof rawItem === 'object' && rawItem.points !== undefined
        ? Number(rawItem.points)
        : undefined;
      const gradingRules = typeof rawItem === 'object' && Array.isArray(rawItem.grading_rules)
        ? normalizeGradingRules(rawItem.grading_rules)
        : [];
      return { questionUuid, orderIndex, explicitPoints, gradingRules };
    }).sort((a, b) => a.orderIndex - b.orderIndex);

    // strictly bind existing questions from the questions bank (never duplicate rows in questions)
    for (let i = 0; i < normalizedItems.length; i++) {
      const item = normalizedItems[i];
      const [qRows] = await tx.query(DB.STMT.questions.get_by_uuid, [item.questionUuid]);
      if (!qRows.length) {
        throw createHttpError(`找不到指定的題庫題目 (${item.questionUuid})`, 404);
      }

      const existingQuestion = qRows[0];
      const existingGrades = parseJsonField(existingQuestion.grades) ?? {};
      const questionId = existingQuestion.id;

      if (keptQuestionIds.has(questionId)) {
        throw createHttpError('同一場考試不可重複加入相同題目', 400);
      }

      const defaultPoints = Number(existingGrades.total) > 0 ? Number(existingGrades.total) : 100;
      const points = item.explicitPoints !== undefined ? item.explicitPoints : defaultPoints;

      if (effectivePayload.status === 'published') {
        validatePublishedQuestion({
          title: existingQuestion.title,
          description: existingQuestion.description,
          points,
        });
        // enforce rule sum === question points strictly on publish (draft allows partial work in progress)
        if (item.gradingRules.length > 0) {
          const rulePointsSum = item.gradingRules.reduce((sum, r) => sum + Number(r.points || 0), 0);
          if (rulePointsSum !== points) {
            throw createHttpError(
              `第 ${i + 1} 題的 AI 評分規則配分總和（${rulePointsSum} 分）必須等於該題配分（${points} 分）`,
              400
            );
          }
        }
      }

      keptQuestionIds.add(questionId);
      const gradingRulesJson = item.gradingRules.length ? JSON.stringify(item.gradingRules) : null;
      await tx.query(DB.STMT.exam_questions.upsert, [
        examId,
        questionId,
        i,
        points,
        gradingRulesJson,
      ]);
    }

    // unlink any questions removed from this exam (keep them in questions bank for reuse)
    for (const oldQuestionId of oldQuestionIds) {
      if (keptQuestionIds.has(oldQuestionId)) continue;
      await tx.query(DB.STMT.exam_questions.delete_link, [examId, oldQuestionId]);
    }
  });

  return { examUuid, updated: wasUpdated };
}

/**
 * Create or update a draft exam (POST /api/v1/exams) - Admin only
 * @param {ExpressRequest} req
 * @param {ExpressResponse} res
 * @returns {Promise<void>}
 */
async function exams_save(req, res) {
  try {
    const { examUuid } = await persistExamPayload(req, req.body, { allowUpdatePublished: false });
    return res.status(200)
      .location(`/api/v1/exams/${examUuid}`)
      .json({
        success: true,
        uuid: examUuid,
      });
  } catch (err) {
    return handleExamError(err, res, '/api/v1/exams');
  }
}

/**
 * Update an existing exam (draft or published) by UUID (PUT /api/v1/exams/:uuid) - Admin owner only
 * @param {ExpressRequest} req
 * @param {ExpressResponse} res
 * @returns {Promise<void>}
 */
async function exams_update(req, res) {
  try {
    const examUuid = req.params?.uuid;
    if (!isValidUUID(examUuid)) {
      throw createHttpError('考試 UUID 格式錯誤', 400);
    }
    await persistExamPayload(req, req.body, {
      allowUpdatePublished: true,
      explicitExamUuid: examUuid,
    });
    const refreshed = await loadExamByUuid(examUuid);
    const [attCntRows] = await DB.query(DB.STMT.exams.count_attempts, [refreshed._id]);
    refreshed.attempt_count = Number(attCntRows[0]?.cnt || 0);
    return res.status(200).json({
      success: true,
      uuid: examUuid,
      data: refreshed,
    });
  } catch (err) {
    return handleExamError(err, res, `PUT /api/v1/exams/${req.params?.uuid}`);
  }
}

/**
 * Delete an exam by UUID (DELETE /api/v1/exams/:uuid) - Admin owner only
 * Safely removes exam-scoped submissions & attempts without affecting question bank or practice records.
 * @param {ExpressRequest} req
 * @param {ExpressResponse} res
 * @returns {Promise<void>}
 */
async function exams_delete(req, res) {
  try {
    const examUuid = req.params?.uuid;
    if (!isValidUUID(examUuid)) {
      throw createHttpError('考試 UUID 格式錯誤', 400);
    }

    const result = await DB.transaction(async (tx) => {
      const [examRows] = await tx.query(DB.STMT.exams.get_by_uuid_for_update, [examUuid]);
      if (!examRows.length) {
        throw createHttpError('找不到考試', 404);
      }
      const examRow = examRows[0];
      if (examRow.owner_id !== req.user._id) {
        throw createHttpError('無權限刪除此考試', 403);
      }

      const [subFiles] = await tx.query(DB.STMT.exams.get_attempt_submission_files, [examRow.id]);
      const [attCntRows] = await tx.query(DB.STMT.exams.count_attempts, [examRow.id]);
      const deletedAttempts = Number(attCntRows[0]?.cnt || 0);
      const deletedSubmissions = subFiles.length;

      // Must delete exam-scoped submissions first due to fk_submissions_exam_attempt ON DELETE RESTRICT
      if (deletedSubmissions > 0) {
        await tx.query(DB.STMT.exams.delete_submissions_by_exam, [examRow.id]);
      }
      if (deletedAttempts > 0) {
        await tx.query(DB.STMT.exams.delete_attempts_by_exam, [examRow.id]);
      }
      await tx.query(DB.STMT.exams.delete_questions_by_exam, [examRow.id]);
      await tx.query(DB.STMT.exams.delete, [examRow.id]);

      return {
        title: examRow.title,
        deletedAttempts,
        deletedSubmissions,
        submissionFileUuids: subFiles.map((s) => s.file_path).filter(Boolean),
      };
    });

    // Clean up deleted exam submission source files on disk after commit
    for (const fileUuid of result.submissionFileUuids) {
      const fullPath = path.join(SBM_PATH, `${fileUuid}.cpp`);
      await fs.unlink(fullPath).catch(() => {});
    }

    return res.status(200).json({
      success: true,
      uuid: examUuid,
      title: result.title,
      deleted_attempts: result.deletedAttempts,
      deleted_submissions: result.deletedSubmissions,
      message: `已成功刪除考試「${result.title}」`,
    });
  } catch (err) {
    return handleExamError(err, res, `DELETE /api/v1/exams/${req.params?.uuid}`);
  }
}

/**
 * Get safe pre-exam preview info (GET /api/v1/exams/:uuid/preview)
 * Accessible by students (for published exams) and owning admin (for draft/published exams).
 * Strictly never leaks question contents, titles, tests, or hidden rubrics.
 * @param {ExpressRequest} req
 * @param {ExpressResponse} res
 * @returns {Promise<void>}
 */
async function exams_preview(req, res) {
  try {
    const examData = await loadExamByUuid(req.params.uuid);
    const isAdmin = req.user.role === Users.Roles.Admin;

    if (isAdmin) {
      if (examData._ownerId !== req.user._id) {
        throw createHttpError('無權限', 403);
      }
      return res.status(200).json({
        success: true,
        data: buildPreExamPreview(examData, null),
      });
    }

    if (req.user.role !== Users.Roles.Member) {
      throw createHttpError('僅學生或測驗教師可預覽考試資訊', 403);
    }
    if (examData.status !== 'published') {
      throw createHttpError('此考試尚未發布', 403);
    }

    const [attemptRows] = await DB.query(DB.STMT.exam_attempts.get_by_exam_user, [
      examData._id,
      req.user._id,
    ]);
    const attemptStatus = attemptRows[0]?.status ?? null;

    return res.status(200).json({
      success: true,
      data: buildPreExamPreview(examData, attemptStatus),
    });
  } catch (err) {
    return handleExamError(err, res, `/api/v1/exams/${req.params?.uuid}/preview`);
  }
}

/**
 * Get exam details by UUID (GET /api/v1/exams/:uuid)
 * @param {ExpressRequest} req
 * @param {ExpressResponse} res
 * @returns {Promise<void>}
 */
async function exams_get(req, res) {
  try {
    const examData = await loadExamByUuid(req.params.uuid);

    if (req.user.role === Users.Roles.Admin) {
      if (examData._ownerId !== req.user._id) {
        throw createHttpError('無權限', 403);
      }
      const [attCntRows] = await DB.query(DB.STMT.exams.count_attempts, [examData._id]);
      examData.attempt_count = Number(attCntRows[0]?.cnt || 0);
      return res.status(200).json({
        success: true,
        data: examData,
      });
    }

    if (req.user.role !== Users.Roles.Member) {
      throw createHttpError('僅學生可操作', 403);
    }
    if (!isExamActive(examData)) {
      throw createHttpError('考試未開放', 403);
    }

    const [attemptRows] = await DB.query(DB.STMT.exam_attempts.get_by_exam_user, [
      examData._id,
      req.user._id,
    ]);
    const attemptId = attemptRows[0]?.id ?? null;
    const answers = await loadUserExamAnswers(examData._id, attemptId);

    return res.status(200).json({
      success: true,
      data: maskExamForStudent(examData),
      answers,
      status: attemptRows[0]?.status || 'draft',
    });
  } catch (err) {
    return handleExamError(err, res, `/api/v1/exams/${req.params?.uuid}`);
  }
}

/**
 * Save a student's code answer for one exam question (POST /api/v1/exams/:uuid/answer)
 * Stores the code file in data/submissions and tracks it in the unified submissions table.
 * @param {ExpressRequest} req
 * @param {ExpressResponse} res
 * @returns {Promise<void>}
 */
async function exams_saveAnswer(req, res) {
  try {
    const examData = await loadExamByUuid(req.params.uuid);
    const { q, code } = req.body ?? {};

    if (
      !isExamActive(examData)
      || !Number.isInteger(q)
      || q < 0
      || q >= examData.questions.length
      || typeof code !== 'string'
      || code.length > MAX_CODE_LENGTH
    ) {
      throw createHttpError('作答無效或考試已結束', 400);
    }

    const targetQuestion = examData.questions[q];
    await fs.mkdir(SBM_PATH, { recursive: true });

    await DB.transaction(async (tx) => {
      await tx.query(DB.STMT.exam_attempts.ensure_draft, [
        randomUUID(),
        examData._id,
        req.user._id,
      ]);
      const [attemptRows] = await tx.query(DB.STMT.exam_attempts.get_by_exam_user_for_update, [
        examData._id,
        req.user._id,
      ]);

      if (!attemptRows.length || attemptRows[0].status !== 'draft' || !isExamActive(examData)) {
        throw createHttpError('已繳卷或逾時', 400);
      }

      const attemptId = attemptRows[0].id;
      // check if this student already has a submission row strictly bound to THIS exam_attempt_id
      const [existingSubs] = await tx.query(DB.STMT.submissions.get_by_attempt_question, [
        req.user._id,
        targetQuestion._id,
        attemptId,
      ]);

      if (existingSubs.length) {
        // overwrite existing exam submission file so we dont leak orphan files on disk
        const existingPath = path.join(SBM_PATH, `${existingSubs[0].file_path}.cpp`);
        await fs.writeFile(existingPath, code, { encoding: 'utf-8' });
      } else {
        const submissionUuid = randomUUID();
        const fileUuid = randomUUID();
        const newFilePath = path.join(SBM_PATH, `${fileUuid}.cpp`);
        await fs.writeFile(newFilePath, code, { flag: 'wx', encoding: 'utf-8' });
        try {
          await tx.query(DB.STMT.submissions.save, [
            submissionUuid,
            req.user._id,
            targetQuestion._id,
            attemptId,
            'C/C++',
            fileUuid,
          ]);
        } catch (saveErr) {
          // clean up the newly written file if DB insert blew up
          await fs.unlink(newFilePath).catch(() => {});
          throw saveErr;
        }
      }
    });

    return res.status(200).json({ success: true });
  } catch (err) {
    return handleExamError(err, res, `/api/v1/exams/${req.params?.uuid}/answer`);
  }
}

/**
 * Finish exam and queue it for automatic dual-AI grading (POST /api/v1/exams/:uuid/finish)
 * @param {ExpressRequest} req
 * @param {ExpressResponse} res
 * @returns {Promise<void>}
 */
async function exams_finish(req, res) {
  try {
    const examData = await loadExamByUuid(req.params.uuid);
    if (!isExamActive(examData)) {
      throw createHttpError('考試未開放', 400);
    }

    await DB.transaction(async (tx) => {
      await tx.query(DB.STMT.exam_attempts.ensure_draft, [
        randomUUID(),
        examData._id,
        req.user._id,
      ]);
      await tx.query(DB.STMT.exam_attempts.queue_from_draft, [examData._id, req.user._id]);
    });

    return res.status(200).json({ success: true });
  } catch (err) {
    return handleExamError(err, res, `/api/v1/exams/${req.params?.uuid}/finish`);
  }
}

// format source code with 1-based line numbers so AI models cite exact error_lines reliably
export function formatNumberedCode(code) {
  return String(code ?? '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line, idx) => `${idx + 1}: ${line}`)
    .join('\n');
}

// sanitize error line numbers into a sorted, deduplicated array of positive 1-based integers
export function sanitizeErrorLines(rawLines, maxLineCount = Infinity) {
  const source = Array.isArray(rawLines)
    ? rawLines
    : (rawLines !== undefined && rawLines !== null && rawLines !== '' ? [rawLines] : []);
  const upper = Number.isInteger(maxLineCount) && maxLineCount > 0 ? maxLineCount : Infinity;
  const uniq = new Set();
  for (const item of source) {
    if (typeof item === 'boolean' || item === null || item === undefined) continue;
    const n = Number(item);
    if (Number.isInteger(n) && n >= 1 && n <= upper) {
      uniq.add(n);
    }
  }
  return [...uniq].sort((a, b) => a - b);
}

// extract 1-based compile error line numbers from g++/clang stderr (e.g. main.cpp:12:5: error:)
export function extractCompileErrorLines(stderr, maxLineCount = Infinity) {
  const text = String(stderr ?? '');
  if (!text.trim()) return [];
  const found = [];
  const errorRegex = /(?:^|[\s"'`(\[])(?:[\w./\\-]+\.(?:cpp|cc|cxx|c|h|hpp)):(\d+)(?::\d+)?\s*:\s*(?:fatal\s+)?error\b/gim;
  let m;
  while ((m = errorRegex.exec(text)) !== null) {
    found.push(Number(m[1]));
  }
  if (!found.length) {
    const fallbackRegex = /\bmain\.(?:cpp|cc|c):(\d+)\b/gi;
    while ((m = fallbackRegex.exec(text)) !== null) {
      found.push(Number(m[1]));
    }
  }
  return sanitizeErrorLines(found, maxLineCount);
}

// compute a single model's total score across attempt result (returns null if model has no valid score)
export function computeSingleModelTotal(resultObj, modelKey) {
  if (!resultObj || typeof resultObj !== 'object' || !['gpt', 'gemini'].includes(modelKey)) {
    return null;
  }
  if (resultObj[modelKey] !== null && resultObj[modelKey] !== undefined && Number.isFinite(Number(resultObj[modelKey]))) {
    return Math.round(Number(resultObj[modelKey]) * 100) / 100;
  }
  const items = Array.isArray(resultObj.items) ? resultObj.items : [];
  let sum = 0;
  let validCount = 0;
  for (const item of items) {
    const modelData = item?.[modelKey];
    const rawTotal = modelData?.total ?? modelData?.total_score;
    if (rawTotal !== null && rawTotal !== undefined && Number.isFinite(Number(rawTotal))) {
      sum += Number(rawTotal);
      validCount += 1;
    }
  }
  return validCount > 0 ? Math.round(sum * 100) / 100 : null;
}

// merge dual-AI per-rule breakdown into a student-safe array without exposing model names, score diffs,
// or any rule marked visible_to_student === false
function buildStudentBreakdown(rawItem, adoptedModel = null, effectiveRules = []) {
  const preferred = adoptedModel && Array.isArray(rawItem?.[adoptedModel]?.breakdown)
    ? rawItem[adoptedModel].breakdown
    : null;
  const gptList = preferred
    ? preferred
    : (Array.isArray(rawItem?.gpt?.breakdown) ? rawItem.gpt.breakdown : []);
  const gemList = preferred
    ? []
    : (Array.isArray(rawItem?.gemini?.breakdown) ? rawItem.gemini.breakdown : []);
  const count = Math.max(gptList.length, gemList.length);
  if (!count) return [];

  const result = [];
  for (let idx = 0; idx < count; idx++) {
    const g1 = gptList.find((b) => Number(b?.rule_index) === idx) ?? gptList[idx] ?? null;
    const g2 = gemList.find((b) => Number(b?.rule_index) === idx) ?? gemList[idx] ?? null;
    const primary = g1 || g2;
    if (!primary) continue;

    const ruleIdx = Number.isInteger(Number(primary.rule_index)) ? Number(primary.rule_index) : idx;
    const ruleDef = Array.isArray(effectiveRules) ? effectiveRules[ruleIdx] : null;
    // Strictly hide any rule marked visible_to_student === false in either the rule definition or breakdown entry
    if (
      ruleDef?.visible_to_student === false
      || primary?.visible_to_student === false
      || g1?.visible_to_student === false
      || g2?.visible_to_student === false
    ) {
      continue;
    }

    const s1 = g1 && Number.isFinite(Number(g1.earned_score)) ? Number(g1.earned_score) : null;
    const s2 = g2 && Number.isFinite(Number(g2.earned_score)) ? Number(g2.earned_score) : null;
    let earnedScore = 0;
    if (s1 !== null && s2 !== null) {
      earnedScore = Math.round(((s1 + s2) / 2) * 10) / 10;
    } else if (s1 !== null) {
      earnedScore = s1;
    } else if (s2 !== null) {
      earnedScore = s2;
    }

    const mergedErrorLines = sanitizeErrorLines([
      ...(Array.isArray(g1?.error_lines) ? g1.error_lines : []),
      ...(Array.isArray(g2?.error_lines) ? g2.error_lines : []),
    ]);

    const mergedHighlightLines = sanitizeErrorLines([
      ...(Array.isArray(g1?.highlight_lines) ? g1.highlight_lines : (Array.isArray(g1?.matched_lines) ? g1.matched_lines : [])),
      ...(Array.isArray(g2?.highlight_lines) ? g2.highlight_lines : (Array.isArray(g2?.matched_lines) ? g2.matched_lines : [])),
    ]);

    const reason = String(g1?.reason || g2?.reason || '').trim();
    result.push({
      rule_index: ruleIdx,
      type: primary.type === 'auto_test' ? 'auto_test' : 'ai',
      rule: String(primary.rule || `規則 ${idx + 1}`),
      max_score: Math.max(0, Number(primary.max_score) || 0),
      earned_score: earnedScore,
      reason,
      error_lines: mergedErrorLines,
      highlight_lines: mergedHighlightLines,
      visible_to_student: true,
    });
  }
  return result;
}

// remove lines from auto-assembled feedback that mention hidden rules so hidden rubric text never leaks
function sanitizeFeedbackForHiddenRules(rawFeedback, hiddenRules) {
  const text = String(rawFeedback || '').trim();
  if (!text || !Array.isArray(hiddenRules) || !hiddenRules.length) return text;
  const hiddenRuleTexts = hiddenRules
    .map((r) => String(r?.rule || r?.name || '').trim())
    .filter(Boolean);
  if (!hiddenRuleTexts.length) return text;
  const filteredLines = text
    .split(/\r?\n/)
    .filter((line) => !hiddenRuleTexts.some((hiddenName) => line.includes(hiddenName)));
  return filteredLines.join('\n').trim();
}

// sanitize exam_attempts.result for students so internal dual-AI fields (gpt/gemini/diff/errors),
// hidden rubrics (visible_to_student === false), unauthorized STD code A, and unmasked C never leak
export function sanitizeResultForStudent(rawResult, examData, attemptStatus, options = {}) {
  const maxScore = (examData?.questions || []).reduce((sum, q) => sum + Number(q.points || 0), 0);
  if (attemptStatus !== 'confirmed' || !rawResult || typeof rawResult !== 'object') {
    return null;
  }

  const isExamEnded = options.isExamEnded !== undefined
    ? Boolean(options.isExamEnded)
    : resolveExamPhase(examData) === 'ended';
  const requestedLevel = options.requestedLevel;
  const studentAnswers = options.answers && typeof options.answers === 'object' ? options.answers : {};
  const visibilityPolicy = normalizeVisibilityPolicy(examData?.ai_grading_config?.visibility_policy);

  const adoptedModel = rawResult.adopted_model === 'gpt' || rawResult.adopted_model === 'gemini'
    ? rawResult.adopted_model
    : null;
  const rawItems = Array.isArray(rawResult.items) ? rawResult.items : [];
  const questions = Array.isArray(examData?.questions) ? examData.questions : [];
  const count = Math.max(questions.length, rawItems.length);
  const items = [];

  for (let i = 0; i < count; i++) {
    const q = questions[i];
    const rawItem = rawItems[i] || null;
    const effectiveRules = q ? getEffectiveGradingRules(q) : [];
    const hiddenRules = effectiveRules.filter((r) => r.visible_to_student === false);
    let questionScore = null;
    const gptTotal = rawItem?.gpt?.total;
    const geminiTotal = rawItem?.gemini?.total;
    const adoptedTotal = adoptedModel ? rawItem?.[adoptedModel]?.total : null;

    if (adoptedModel && adoptedTotal !== null && adoptedTotal !== undefined && Number.isFinite(Number(adoptedTotal))) {
      questionScore = Number(adoptedTotal);
    } else if (Number.isFinite(Number(gptTotal)) && Number.isFinite(Number(geminiTotal))) {
      questionScore = Math.round(((Number(gptTotal) + Number(geminiTotal)) / 2) * 10) / 10;
    } else if (gptTotal !== null && gptTotal !== undefined && Number.isFinite(Number(gptTotal))) {
      questionScore = Number(gptTotal);
    } else if (geminiTotal !== null && geminiTotal !== undefined && Number.isFinite(Number(geminiTotal))) {
      questionScore = Number(geminiTotal);
    }

    const adoptedFeedback = adoptedModel ? rawItem?.[adoptedModel]?.feedback : '';
    const rawFeedback = String(adoptedFeedback || rawItem?.gpt?.feedback || rawItem?.gemini?.feedback || '').trim();
    const feedback = sanitizeFeedbackForHiddenRules(rawFeedback, hiddenRules);
    const adoptedSuggestions = adoptedModel ? rawItem?.[adoptedModel]?.improvement_suggestions : '';
    const rawSuggestions = String(
      adoptedSuggestions
      || rawItem?.gpt?.improvement_suggestions
      || rawItem?.gemini?.improvement_suggestions
      || ''
    ).trim();
    const rawFilteredSuggestions = sanitizeFeedbackForHiddenRules(rawSuggestions, hiddenRules);
    const adoptedSuggestedCode = adoptedModel ? rawItem?.[adoptedModel]?.suggested_code : '';
    const rawSuggestedCode = String(
      adoptedSuggestedCode
      || rawItem?.gpt?.suggested_code
      || rawItem?.gemini?.suggested_code
      || ''
    );
    const hasReferenceAnswer = Boolean(typeof q?.reference_answer === 'string' && q.reference_answer.trim());
    const breakdown = buildStudentBreakdown(rawItem, adoptedModel, effectiveRules);
    const compileErrorLines = rawItem?.sandbox?.status === 'COMPILATION_ERROR'
      ? sanitizeErrorLines(
          Array.isArray(rawItem.sandbox.error_lines) && rawItem.sandbox.error_lines.length
            ? rawItem.sandbox.error_lines
            : extractCompileErrorLines(rawItem.sandbox.stderr)
        )
      : [];
    const compileError = rawItem?.sandbox?.status === 'COMPILATION_ERROR'
      ? {
          message: String(rawItem.sandbox.stderr || '編譯失敗').trim().slice(0, 1200),
          error_lines: compileErrorLines,
        }
      : null;

    const aggregatedErrorLines = sanitizeErrorLines([
      ...compileErrorLines,
      ...breakdown.flatMap((b) => b.error_lines),
    ]);
    const aggregatedHighlightLines = sanitizeErrorLines(
      breakdown.flatMap((b) => b.highlight_lines)
    );

    // Zero-Trust server-side code visibility & suggestion-level filtering (never leaks unauthorized A or higher-level C)
    const codeView = buildFilteredCodeView({
      mode: 'after_exam',
      isExamEnded,
      isStaff: false,
      policy: visibilityPolicy,
      stdCodeA: q?.reference_answer || '',
      userCodeB: studentAnswers[i] ?? '',
      suggestedCodeC: rawSuggestedCode,
      hintText: rawFilteredSuggestions,
      errorLines: aggregatedErrorLines,
      requestedLevel,
    });

    const rawCaseOutputs = Array.isArray(rawItem?.sandbox?.case_outputs)
      ? rawItem.sandbox.case_outputs
      : [];
    // Strictly strip hidden test cases (hidden === true) before sending to student clients
    const publicTestCases = rawCaseOutputs
      .filter((c) => !c?.hidden)
      .map((c, cIdx) => ({
        index: Number.isInteger(c?.index) ? c.index : cIdx,
        input: String(c?.input ?? ''),
        expected: String(c?.expected ?? ''),
        actual: String(c?.actual ?? ''),
        passed: Boolean(c?.passed),
        error: c?.error ?? null,
      }));
    const hiddenCases = rawCaseOutputs.filter((c) => Boolean(c?.hidden));
    const hiddenTestsSummary = hiddenCases.length
      ? {
          total: hiddenCases.length,
          passed: hiddenCases.filter((c) => Boolean(c?.passed)).length,
        }
      : null;

    items.push({
      question_index: i,
      question_uuid: q?.uuid || null,
      title: q?.title || `第 ${i + 1} 題`,
      max_points: Number(q?.points) || 0,
      score: questionScore,
      feedback,
      improvement_suggestions: codeView.artifacts.C.hint,
      has_reference_answer: hasReferenceAnswer,
      code_view: codeView,
      breakdown,
      test_cases: publicTestCases,
      hidden_tests_summary: hiddenTestsSummary,
      compile_error: compileError,
      error_lines: aggregatedErrorLines,
      highlight_lines: aggregatedHighlightLines,
    });
  }

  return {
    max: Number.isFinite(Number(rawResult.max)) ? Number(rawResult.max) : maxScore,
    exam_ended: isExamEnded,
    items,
  };
}

// Attach staff-authorized code_view & student-compatible breakdown to raw attempt result for Teacher / TA views
function enrichResultForStaff(rawResult, examData, userAnswers = {}, requestedLevel = undefined) {
  if (!rawResult || typeof rawResult !== 'object') return rawResult;
  const isExamEnded = resolveExamPhase(examData) === 'ended';
  const visibilityPolicy = normalizeVisibilityPolicy(examData?.ai_grading_config?.visibility_policy);
  const adoptedModel = rawResult.adopted_model === 'gpt' || rawResult.adopted_model === 'gemini'
    ? rawResult.adopted_model
    : null;
  const rawItems = Array.isArray(rawResult.items) ? rawResult.items : [];
  const questions = Array.isArray(examData?.questions) ? examData.questions : [];

  const enrichedItems = rawItems.map((rawItem, i) => {
    const q = questions[i] || null;
    const adoptedSuggestions = adoptedModel ? rawItem?.[adoptedModel]?.improvement_suggestions : '';
    const hintText = String(
      adoptedSuggestions
      || rawItem?.gpt?.improvement_suggestions
      || rawItem?.gemini?.improvement_suggestions
      || ''
    ).trim();
    const adoptedSuggestedCode = adoptedModel ? rawItem?.[adoptedModel]?.suggested_code : '';
    const suggestedCodeC = String(
      adoptedSuggestedCode
      || rawItem?.gpt?.suggested_code
      || rawItem?.gemini?.suggested_code
      || ''
    );
    const compileErrorLines = rawItem?.sandbox?.status === 'COMPILATION_ERROR'
      ? sanitizeErrorLines(
          Array.isArray(rawItem.sandbox.error_lines) && rawItem.sandbox.error_lines.length
            ? rawItem.sandbox.error_lines
            : extractCompileErrorLines(rawItem.sandbox.stderr)
        )
      : [];
    const primaryBreakdown = (adoptedModel && Array.isArray(rawItem?.[adoptedModel]?.breakdown))
      ? rawItem[adoptedModel].breakdown
      : (Array.isArray(rawItem?.gpt?.breakdown) ? rawItem.gpt.breakdown : (Array.isArray(rawItem?.gemini?.breakdown) ? rawItem.gemini.breakdown : []));
    const errorLines = sanitizeErrorLines([
      ...compileErrorLines,
      ...primaryBreakdown.flatMap((b) => Array.isArray(b?.error_lines) ? b.error_lines : []),
    ]);

    const codeView = buildFilteredCodeView({
      mode: 'after_exam',
      isExamEnded,
      isStaff: true,
      policy: visibilityPolicy,
      stdCodeA: q?.reference_answer || '',
      userCodeB: userAnswers[i] ?? '',
      suggestedCodeC,
      hintText,
      errorLines,
      requestedLevel,
    });

    return {
      ...rawItem,
      title: rawItem?.title || q?.title || `第 ${i + 1} 題`,
      max_points: rawItem?.max_points ?? (Number(q?.points) || 0),
      has_reference_answer: Boolean(typeof q?.reference_answer === 'string' && q.reference_answer.trim()),
      code_view: codeView,
    };
  });

  return {
    ...rawResult,
    exam_ended: isExamEnded,
    items: enrichedItems,
  };
}

/**
 * Get exam attempt results (GET /api/v1/exams/:uuid/results)
 * Supports optional ?suggestion_level=0..4 for zero-cost server-side re-filtering of Artifact C.
 * Students receive strictly Zero-Trust sanitized results without unauthorized A or unmasked C.
 */
async function exams_results(req, res) {
  try {
    const examData = await loadExamByUuid(req.params.uuid);
    const isAdmin = req.user.role === Users.Roles.Admin;
    const isTA = req.user.role === Users.Roles.TA;
    const isStaff = isAdmin || isTA;
    const requestedLevel = req.query?.suggestion_level;
    const isExamEnded = resolveExamPhase(examData) === 'ended';

    let attemptRows;
    let answersByUser;

    if (isStaff) {
      if (isAdmin && examData._ownerId !== req.user._id) {
        throw createHttpError('無權限', 403);
      }
      if (isTA && examData.status !== 'published') {
        throw createHttpError('此考試尚未發布', 403);
      }
      [attemptRows] = await DB.query(DB.STMT.exam_attempts.get_results_by_exam, [examData._id]);
      answersByUser = await loadAllExamAnswers(examData._id);
    } else {
      if (req.user.role !== Users.Roles.Member) {
        throw createHttpError('僅學生或教職員可操作', 403);
      }
      if (examData.status !== 'published') {
        throw createHttpError('無權限', 403);
      }
      [attemptRows] = await DB.query(DB.STMT.exam_attempts.get_results_by_exam_user, [
        examData._id,
        req.user._id,
      ]);
      const studentAnswers = await loadUserExamAnswers(examData._id, attemptRows[0]?.id ?? null);
      answersByUser = new Map([[req.user._id, studentAnswers]]);
    }

    const visibilityPolicy = normalizeVisibilityPolicy(examData?.ai_grading_config?.visibility_policy);

    // strictly strip internal exam_id / user_id; apply Zero-Trust filtering per role & suggestion_level
    const data = attemptRows.map((attempt) => {
      const parsedResult = parseJsonField(attempt.result);
      const userAnswers = answersByUser.get(attempt.user_id) ?? {};
      return {
        uuid: attempt.uuid,
        exam_uuid: attempt.exam_uuid,
        user_uuid: attempt.user_uuid,
        username: attempt.username,
        status: attempt.status,
        result: isStaff
          ? enrichResultForStaff(parsedResult, examData, userAnswers, requestedLevel)
          : sanitizeResultForStudent(parsedResult, examData, attempt.status, {
              requestedLevel,
              isExamEnded,
              answers: userAnswers,
            }),
        score: isStaff || attempt.status === 'confirmed' ? attempt.score : null,
        created_at: attempt.created_at,
        updated_at: attempt.updated_at,
        answers: userAnswers,
      };
    });

    return res.status(200).json({
      success: true,
      exam_ended: isExamEnded,
      visibility_policy: isStaff
        ? visibilityPolicy
        : {
            visibility_mode: 'after_exam',
            after_exam: visibilityPolicy.diff_permissions.after_exam,
          },
      data,
    });
  } catch (err) {
    return handleExamError(err, res, `/api/v1/exams/${req.params?.uuid}/results`);
  }
}

/**
 * Update exam after-exam code visibility & suggestion-level policy (PATCH /api/v1/exams/:uuid/visibility-policy)
 * Restricted strictly to Teacher (admin owner) or TA (ta) roles.
 */
async function exams_updateVisibilityPolicy(req, res) {
  try {
    const isAdmin = req.user?.role === Users.Roles.Admin;
    const isTA = req.user?.role === Users.Roles.TA;
    if (!isAdmin && !isTA) {
      throw createHttpError('僅教師或助教可變更考後程式碼檢視與提示等級設定', 403);
    }

    const examData = await loadExamByUuid(req.params.uuid);
    if (isAdmin && examData._ownerId !== req.user._id) {
      throw createHttpError('無權限修改此考試設定', 403);
    }

    const currentConfig = normalizeAiGradingConfig(examData.ai_grading_config);
    const currentPolicy = normalizeVisibilityPolicy(currentConfig.visibility_policy);
    const body = req.body && typeof req.body === 'object' ? req.body : {};

    const incomingPolicy = body.visibility_policy && typeof body.visibility_policy === 'object'
      ? body.visibility_policy
      : body;

    const mergedRaw = {
      visibility_mode: incomingPolicy.visibility_mode ?? currentPolicy.visibility_mode,
      diff_permissions: {
        practicing: {
          ...currentPolicy.diff_permissions.practicing,
          ...(incomingPolicy.diff_permissions?.practicing || incomingPolicy.practicing || {}),
          suggestion_level: {
            ...currentPolicy.diff_permissions.practicing.suggestion_level,
            ...(incomingPolicy.diff_permissions?.practicing?.suggestion_level
              || incomingPolicy.practicing?.suggestion_level
              || {}),
          },
        },
        after_exam: {
          ...currentPolicy.diff_permissions.after_exam,
          ...(incomingPolicy.diff_permissions?.after_exam || incomingPolicy.after_exam || {}),
          suggestion_level: {
            ...currentPolicy.diff_permissions.after_exam.suggestion_level,
            ...(incomingPolicy.diff_permissions?.after_exam?.suggestion_level
              || incomingPolicy.after_exam?.suggestion_level
              || {}),
          },
        },
      },
    };

    const nextPolicy = normalizeVisibilityPolicy(mergedRaw);
    const nextAiConfig = {
      ...currentConfig,
      visibility_policy: nextPolicy,
    };

    await DB.query(DB.STMT.exams.update, [
      examData.title,
      examData.description ?? examData.desc ?? '',
      examData.start,
      examData.end,
      examData.status,
      examData.mode,
      examData.threshold,
      JSON.stringify(nextAiConfig),
      examData._id,
    ]);

    return res.status(200).json({
      success: true,
      visibility_policy: nextPolicy,
      message: '已更新考後程式碼檢視與 AI 提示等級設定',
    });
  } catch (err) {
    return handleExamError(err, res, `PATCH /api/v1/exams/${req.params?.uuid}/visibility-policy`);
  }
}

/**
 * Teacher review or retry failed dual-AI grading (POST /api/v1/exams/:uuid/review/:userUuid)
 * @param {ExpressRequest} req
 * @param {ExpressResponse} res
 * @returns {Promise<void>}
 */
async function exams_review(req, res) {
  try {
    const examData = await loadExamByUuid(req.params.uuid);
    if (examData._ownerId !== req.user._id) {
      throw createHttpError('無權限', 403);
    }

    const targetUserUuid = req.params?.userUuid;
    if (!isValidUUID(targetUserUuid)) {
      throw createHttpError('學生 UUID 格式錯誤', 400);
    }

    // translate external user UUID -> internal integer user_id in DAL
    const targetUserId = await Users.resolveIdByUuid(targetUserUuid);
    if (targetUserId === null) {
      throw createHttpError('找不到該學生', 404);
    }

    const { score, retry, adopt_model: adoptModel } = req.body ?? {};
    const maxScore = examData.questions.reduce((sum, q) => sum + Number(q.points), 0);

    if (retry) {
      await DB.query(DB.STMT.exam_attempts.retry_failed, [examData._id, targetUserId]);
      return res.status(200).json({ success: true });
    }

    const [attemptRows] = await DB.query(DB.STMT.exam_attempts.get_by_exam_user, [
      examData._id,
      targetUserId,
    ]);
    if (!attemptRows.length) {
      throw createHttpError('找不到該學生的作答紀錄', 404);
    }

    const currentAttempt = attemptRows[0];
    if (!['review', 'failed'].includes(currentAttempt.status)) {
      throw createHttpError('此筆作答目前狀態無法進行複核或單模型發布', 400);
    }

    const existingResult = parseJsonField(currentAttempt.result) || {};
    let chosenModel = null;
    let modelScore = null;

    if (adoptModel !== undefined && adoptModel !== null && adoptModel !== '') {
      if (!['gpt', 'gemini'].includes(adoptModel)) {
        throw createHttpError('不支援的模型名稱（僅允許 gpt 或 gemini）', 400);
      }
      modelScore = computeSingleModelTotal(existingResult, adoptModel);
      if (modelScore === null) {
        throw createHttpError(`指定的模型（${adoptModel.toUpperCase()}）尚無有效評分結果可採計`, 400);
      }
      chosenModel = adoptModel;
    } else if (currentAttempt.status === 'failed') {
      // Auto-detect surviving single model when teacher confirms a failed attempt directly
      const gptOnly = computeSingleModelTotal(existingResult, 'gpt');
      const gemOnly = computeSingleModelTotal(existingResult, 'gemini');
      if (gptOnly !== null && gemOnly === null) {
        chosenModel = 'gpt';
        modelScore = gptOnly;
      } else if (gemOnly !== null && gptOnly === null) {
        chosenModel = 'gemini';
        modelScore = gemOnly;
      }
    }

    let finalScore;
    if (score !== undefined && score !== null && score !== '') {
      const parsedScore = Number(score);
      if (!Number.isFinite(parsedScore) || parsedScore < 0 || parsedScore > maxScore) {
        throw createHttpError('分數超出範圍', 400);
      }
      finalScore = Math.round(parsedScore * 100) / 100;
    } else if (modelScore !== null) {
      finalScore = Math.round(Math.min(maxScore, Math.max(0, modelScore)) * 100) / 100;
    } else {
      throw createHttpError('分數超出範圍', 400);
    }

    const nextResult = {
      ...existingResult,
      max: Number.isFinite(Number(existingResult.max)) ? Number(existingResult.max) : maxScore,
      confirmed_manually: true,
    };
    if (chosenModel) {
      nextResult.adopted_model = chosenModel;
      delete nextResult.error;
    }

    const [updateRes] = await DB.query(DB.STMT.exam_attempts.confirm_review, [
      finalScore,
      JSON.stringify(nextResult),
      examData._id,
      targetUserId,
    ]);
    if (!updateRes.affectedRows) {
      throw createHttpError('無法更新此筆作答狀態，請重新整理後再試', 409);
    }

    const [updatedRows] = await DB.query(DB.STMT.exam_attempts.get_results_by_exam_user, [
      examData._id,
      targetUserId,
    ]);
    const studentAnswers = await loadUserExamAnswers(examData._id, updatedRows[0]?.id ?? currentAttempt.id);
    const updatedRow = updatedRows[0];
    const responseData = updatedRow
      ? {
          uuid: updatedRow.uuid,
          exam_uuid: updatedRow.exam_uuid,
          user_uuid: updatedRow.user_uuid,
          username: updatedRow.username,
          status: updatedRow.status,
          result: parseJsonField(updatedRow.result),
          score: updatedRow.score,
          created_at: updatedRow.created_at,
          updated_at: updatedRow.updated_at,
          answers: studentAnswers,
        }
      : null;

    return res.status(200).json({
      success: true,
      adopted_model: chosenModel,
      score: finalScore,
      data: responseData,
    });
  } catch (err) {
    return handleExamError(err, res, `/api/v1/exams/${req.params?.uuid}/review/${req.params?.userUuid}`);
  }
}

// build a deterministic 0-score result with per-rule breakdown (e.g. empty code or partial credit off)
function buildZeroResult(effectiveRules, feedback, errorLines = [], improvementSuggestions = '') {
  const cleanedLines = sanitizeErrorLines(errorLines);
  const breakdown = effectiveRules.map((r, idx) => ({
    rule_index: idx,
    type: r.type || 'ai',
    rule: r.rule,
    max_score: Math.max(0, Number(r.points) || 0),
    earned_score: 0,
    reason: feedback,
    error_lines: cleanedLines,
    highlight_lines: [],
    visible_to_student: r.visible_to_student !== false,
  }));
  return {
    breakdown,
    scores: breakdown.map(() => 0),
    total: 0,
    total_score: 0,
    feedback,
    improvement_suggestions: String(improvementSuggestions || '').trim(),
    suggested_code: '',
  };
}

// normalize & clamp raw JSON returned by GPT or Gemini against effective AI rules
// strictly clamps each rule's earned_score to [0, max_score] and recomputes total_score on backend
export function normalizeAiGradingResult(raw, effectiveRules, options = {}) {
  const ruleCount = effectiveRules.length;
  const rawBreakdown = Array.isArray(raw?.breakdown) ? raw.breakdown : null;
  const rawScores = Array.isArray(raw?.scores) ? raw.scores : null;
  const maxLineCount = options.maxLineCount;
  const fallbackErrorLines = sanitizeErrorLines(options.fallbackErrorLines, maxLineCount);

  const hasMatchingBreakdown = rawBreakdown && rawBreakdown.length === ruleCount;
  const hasMatchingScores = rawScores && rawScores.length === ruleCount;
  if (!hasMatchingBreakdown && !hasMatchingScores) {
    throw new Error(`AI 評分規則條數不符（預期 ${ruleCount} 條）`);
  }

  const breakdown = [];
  for (let i = 0; i < ruleCount; i++) {
    const ruleDef = effectiveRules[i];
    const maxScore = Math.max(0, Number(ruleDef.points) || 0);
    const entry = hasMatchingBreakdown
      ? (rawBreakdown.find((b) => Number(b?.rule_index) === i) ?? rawBreakdown[i])
      : null;

    const candidate = entry?.earned_score !== undefined
      ? Number(entry.earned_score)
      : Number(rawScores?.[i]);
    if (!Number.isFinite(candidate)) {
      throw new Error(`AI 第 ${i + 1} 條分數格式不符`);
    }

    // clamp strictly into [0, maxScore] so an AI hallucination can never exceed rule points or go negative
    const clampedEarned = Math.round(Math.min(maxScore, Math.max(0, candidate)) * 100) / 100;
    const reason = String(entry?.reason ?? '').trim();
    let errorLines = sanitizeErrorLines(entry?.error_lines, maxLineCount);
    if (!errorLines.length && clampedEarned < maxScore && fallbackErrorLines.length) {
      errorLines = fallbackErrorLines;
    }
    const highlightLines = sanitizeErrorLines(
      entry?.highlight_lines ?? entry?.matched_lines,
      maxLineCount
    );

    breakdown.push({
      rule_index: ruleDef.origIndex !== undefined ? ruleDef.origIndex : i,
      type: ruleDef.type || 'ai',
      rule: ruleDef.rule,
      max_score: maxScore,
      earned_score: clampedEarned,
      reason,
      error_lines: errorLines,
      highlight_lines: highlightLines,
      visible_to_student: ruleDef.visible_to_student !== false,
    });
  }

  // always recompute scores and total_score from clamped breakdown (never trust LLM's own sum)
  const scores = breakdown.map((b) => b.earned_score);
  const totalScore = Math.round(scores.reduce((sum, v) => sum + v, 0) * 100) / 100;
  const rawSuggestions = raw?.improvement_suggestions ?? raw?.modification_suggestions ?? raw?.suggestions ?? '';
  const improvementSuggestions = typeof rawSuggestions === 'string' ? rawSuggestions.trim() : '';
  const rawSuggestedCode = raw?.suggested_code ?? raw?.suggestion_code ?? '';
  const suggestedCode = typeof rawSuggestedCode === 'string'
    ? rawSuggestedCode.replace(/\r\n?/g, '\n')
    : '';
  const explicitFeedback = typeof raw?.feedback === 'string' ? raw.feedback.trim() : '';
  const feedback = explicitFeedback || (improvementSuggestions ? '' : breakdown
    .map((b, idx) => `${idx + 1}. ${b.rule}（${b.earned_score}/${b.max_score} 分）：${b.reason || '無補充說明'}`)
    .join('\n'));

  return {
    breakdown,
    scores,
    total: totalScore,
    total_score: totalScore,
    feedback,
    improvement_suggestions: improvementSuggestions,
    suggested_code: suggestedCode.trim() ? suggestedCode : '',
  };
}

// merge auto_test breakdown items and AI breakdown items back into original rule order
export function mergeHybridBreakdowns(effectiveRules, autoBreakdownMap, aiResult, aiFeedbackOverride = '', sandboxSummary = null) {
  const aiMap = new Map();
  if (aiResult && Array.isArray(aiResult.breakdown)) {
    for (const item of aiResult.breakdown) {
      aiMap.set(item.rule_index, item);
    }
  }

  const merged = effectiveRules.map((r, idx) => {
    const visibleToStudent = r.visible_to_student !== false;
    if (r.type === 'auto_test') {
      const existing = autoBreakdownMap.get(idx);
      if (existing) return { ...existing, visible_to_student: visibleToStudent };
      const maxScore = Math.max(0, Number(r.points ?? r.max_score) || 0);
      const passedBySandbox = sandboxSummary?.status === 'PASSED';
      return {
        rule_index: idx,
        type: 'auto_test',
        rule: r.rule,
        max_score: maxScore,
        earned_score: passedBySandbox ? maxScore : 0,
        passed: passedBySandbox,
        reason: passedBySandbox ? '測資比對通過' : '自動測資未通過',
        error_lines: [],
        highlight_lines: [],
        visible_to_student: visibleToStudent,
      };
    }
    const aiEntry = aiMap.get(idx);
    if (aiEntry) return { ...aiEntry, visible_to_student: visibleToStudent };
    return {
      rule_index: idx,
      type: 'ai',
      rule: r.rule,
      max_score: Math.max(0, Number(r.points ?? r.max_score) || 0),
      earned_score: 0,
      reason: aiFeedbackOverride || '無 AI 評分結果',
      error_lines: [],
      highlight_lines: [],
      visible_to_student: visibleToStudent,
    };
  });

  const scores = merged.map((b) => b.earned_score);
  const totalScore = Math.round(scores.reduce((sum, v) => sum + v, 0) * 100) / 100;
  const feedbackParts = [];
  const autoLines = merged
    .filter((b) => b.type === 'auto_test')
    .map((b) => `[自動測資] ${b.rule}（${b.earned_score}/${b.max_score} 分）：${b.reason}`);
  if (autoLines.length) feedbackParts.push(autoLines.join('\n'));
  if (aiFeedbackOverride) feedbackParts.push(aiFeedbackOverride);
  else if (aiResult?.feedback) feedbackParts.push(aiResult.feedback);

  return {
    breakdown: merged,
    scores,
    total: totalScore,
    total_score: totalScore,
    feedback: feedbackParts.join('\n\n') || '已完成評分',
    improvement_suggestions: typeof aiResult?.improvement_suggestions === 'string'
      ? aiResult.improvement_suggestions.trim()
      : '',
    suggested_code: typeof aiResult?.suggested_code === 'string'
      ? aiResult.suggested_code.replace(/\r\n?/g, '\n')
      : '',
  };
}

// run isolated C++ sandbox compile & test and return summary + per-case raw results
async function runQuestionSandbox(question, code, overrideTestCases = null) {
  const testCases = Array.isArray(overrideTestCases)
    ? overrideTestCases
    : (Array.isArray(question.tests) ? question.tests : []);
  const codeLineCount = String(code ?? '').replace(/\r\n?/g, '\n').split('\n').length;
  try {
    const sb = await exeSB_cpp(testCases, code);
    if (sb.status === 'COMPILATION_ERROR') {
      const stderrText = sb.message || 'Compile failed';
      return {
        status: 'COMPILATION_ERROR',
        compiled: false,
        passed: 0,
        total: testCases.length,
        stderr: stderrText,
        error_lines: extractCompileErrorLines(stderrText, codeLineCount),
        failed_cases: [],
        case_results: [],
      };
    }
    if (sb.status === 'UNAVAILABLE') {
      return {
        status: 'UNAVAILABLE',
        compiled: null,
        passed: 0,
        total: testCases.length,
        stderr: '',
        error_lines: [],
        note: sb.message || 'Docker sandbox unavailable',
        failed_cases: [],
        case_results: [],
      };
    }

    const results = Array.isArray(sb.results) ? sb.results : [];
    const passedCount = results.filter((r) => r.passed).length;
    const failedCases = results
      .filter((r) => !r.passed)
      .map((r) => ({
        index: r.id,
        input: r.input ?? '',
        expected: r.standardOutput ?? '',
        actual: r.userOutput ?? '',
        error: r.error ?? null,
      }));
    const caseOutputs = results.map((r, idx) => ({
      index: r.id,
      input: r.input ?? '',
      expected: r.standardOutput ?? '',
      actual: r.userOutput ?? '',
      passed: Boolean(r.passed),
      hidden: Boolean(testCases[idx]?.hidden),
      error: r.error ?? null,
    }));

    let status = 'COMPILED_NO_TESTS';
    if (results.length > 0) {
      status = passedCount === results.length ? 'PASSED' : 'TEST_FAILED';
    }

    return {
      status,
      compiled: true,
      passed: passedCount,
      total: results.length,
      stderr: '',
      error_lines: [],
      failed_cases: failedCases,
      case_outputs: caseOutputs,
      case_results: results,
    };
  } catch (sbErr) {
    return {
      status: 'UNAVAILABLE',
      compiled: null,
      passed: 0,
      total: testCases.length,
      stderr: '',
      error_lines: [],
      note: sbErr?.message || 'Sandbox execution error',
      failed_cases: [],
      case_results: [],
    };
  }
}

// build auto_test breakdown map (origIndex -> breakdown entry) from sandbox case results or persisted case_outputs
export function buildAutoTestBreakdownMap(autoTestRules, sandboxSummary) {
  const map = new Map();
  const compileLines = sandboxSummary?.status === 'COMPILATION_ERROR'
    ? sanitizeErrorLines(
        Array.isArray(sandboxSummary.error_lines) && sandboxSummary.error_lines.length
          ? sandboxSummary.error_lines
          : extractCompileErrorLines(sandboxSummary.stderr)
      )
    : [];

  const casesList = Array.isArray(sandboxSummary?.case_results) && sandboxSummary.case_results.length
    ? sandboxSummary.case_results
    : (Array.isArray(sandboxSummary?.case_outputs) ? sandboxSummary.case_outputs : []);

  for (let idx = 0; idx < autoTestRules.length; idx++) {
    const ruleDef = autoTestRules[idx];
    const maxScore = Math.max(0, Number(ruleDef.points ?? ruleDef.max_score) || 0);
    const visibleToStudent = ruleDef.visible_to_student !== false;

    if (sandboxSummary?.status === 'COMPILATION_ERROR') {
      map.set(ruleDef.origIndex, {
        rule_index: ruleDef.origIndex,
        type: 'auto_test',
        rule: ruleDef.rule,
        max_score: maxScore,
        earned_score: 0,
        passed: false,
        reason: `編譯失敗：${sandboxSummary.stderr || 'Compile failed'}`,
        error_lines: compileLines,
        highlight_lines: [],
        visible_to_student: visibleToStudent,
      });
      continue;
    }

    if (sandboxSummary?.status === 'UNAVAILABLE') {
      map.set(ruleDef.origIndex, {
        rule_index: ruleDef.origIndex,
        type: 'auto_test',
        rule: ruleDef.rule,
        max_score: maxScore,
        earned_score: 0,
        passed: false,
        reason: `沙盒未啟動，無法執行自動測資（${sandboxSummary.note || 'Docker unavailable'}）`,
        error_lines: [],
        highlight_lines: [],
        visible_to_student: visibleToStudent,
      });
      continue;
    }

    const caseRes = casesList[idx] ?? null;
    const passed = caseRes
      ? Boolean(caseRes.passed)
      : (sandboxSummary?.status === 'PASSED');
    const actualOut = caseRes ? (caseRes.userOutput ?? caseRes.actual ?? '') : '';
    let reason = '測資比對通過';
    if (!passed) {
      reason = caseRes?.error
        ? `執行錯誤：${caseRes.error}`
        : `輸出不符（預期：${JSON.stringify(ruleDef.expected_output)}，實際：${JSON.stringify(actualOut)}）`;
    }
    map.set(ruleDef.origIndex, {
      rule_index: ruleDef.origIndex,
      type: 'auto_test',
      rule: ruleDef.rule,
      max_score: maxScore,
      earned_score: passed ? maxScore : 0,
      passed,
      reason,
      error_lines: [],
      highlight_lines: [],
      visible_to_student: visibleToStudent,
    });
  }
  return map;
}

// extract previously computed auto_test breakdown entries (independent of whether gpt/gemini succeeded!)
export function extractPrevAutoTestMap(prevItem, autoTestRules = []) {
  const map = new Map();
  const candidates = Array.isArray(prevItem?.auto_test_breakdown) && prevItem.auto_test_breakdown.length
    ? prevItem.auto_test_breakdown
    : (prevItem?.gpt?.breakdown || prevItem?.gemini?.breakdown || []);

  for (const entry of candidates) {
    if (entry?.type === 'auto_test' && Number.isInteger(entry.rule_index)) {
      map.set(entry.rule_index, entry);
    }
  }

  // If both GPT & Gemini failed previously so neither saved breakdown, reconstruct cleanly from sandbox summary
  if (autoTestRules.length > 0 && map.size < autoTestRules.length && prevItem?.sandbox) {
    const reconstructed = buildAutoTestBreakdownMap(autoTestRules, prevItem.sandbox);
    for (const [k, v] of reconstructed.entries()) {
      if (!map.has(k)) {
        map.set(k, v);
      }
    }
  }

  // Re-sync max_score & earned_score against current rule points so 0/0 drift never occurs
  for (const ruleDef of autoTestRules) {
    const existing = map.get(ruleDef.origIndex);
    if (!existing) continue;
    const maxScore = Math.max(0, Number(ruleDef.points ?? ruleDef.max_score) || 0);
    const passed = Boolean(existing.passed);
    map.set(ruleDef.origIndex, {
      ...existing,
      rule: ruleDef.rule || existing.rule,
      max_score: maxScore,
      earned_score: passed ? maxScore : 0,
    });
  }

  return map;
}

// apply partial score cap on a fulfilled AI model result when compile/test failed but partial credit is enabled
function applyPartialScoreCap(modelResult, scoreCap, capPercent, reasonLabel) {
  if (!modelResult) return null;
  const rawTotal = modelResult.total;
  if (rawTotal <= scoreCap) {
    return {
      ...modelResult,
      raw_total: rawTotal,
      capped: false,
    };
  }
  const capNote = `（因${reasonLabel}，依本測驗部分給分上限 ${capPercent}% 調整：原始 ${rawTotal} 分 → 上限 ${scoreCap} 分）`;
  return {
    ...modelResult,
    raw_total: rawTotal,
    total: scoreCap,
    total_score: scoreCap,
    capped: true,
    feedback: modelResult.feedback ? `${modelResult.feedback}\n${capNote}` : capNote,
  };
}

// grade one exam question with hybrid auto_test + Dual-AI (GPT + Gemini) and precision partial regrade reuse
// logs EVERY AI call (both SUCCESS and FAILED) into <repo>/.logs/ with timing & redacted secrets
export async function gradeQuestionDualAI(question, code, logCtx = {}) {
  const aiConfig = normalizeAiGradingConfig(logCtx.aiConfig);
  const effectiveRules = getEffectiveGradingRules(question);
  const prevItem = logCtx.prevItem || null;
  const forceAll = Boolean(logCtx.forceAll);

  const autoTestRules = [];
  const aiRules = [];
  effectiveRules.forEach((r, origIndex) => {
    if (r.type === 'auto_test') {
      autoTestRules.push({ ...r, origIndex });
    } else {
      aiRules.push({ ...r, origIndex });
    }
  });

  // precision partial regrade: check what already succeeded in prevItem so we NEVER re-call succeeded models/tests
  const prevHasAutoTest = Boolean(
    prevItem
    && prevItem.auto_test_done === true
    && prevItem.sandbox?.status !== 'UNAVAILABLE'
  );
  const canReuseAutoTest = !forceAll && (autoTestRules.length === 0 || prevHasAutoTest);
  const canReuseGpt = !forceAll && prevItem && prevItem.gpt !== null && !prevItem.errors?.gpt;
  const canReuseGemini = !forceAll && prevItem && prevItem.gemini !== null && !prevItem.errors?.gemini;

  // if everything needed for this question is already valid & succeeded, reuse verbatim with ZERO calls!
  if (
    !forceAll
    && prevItem
    && canReuseAutoTest
    && (aiRules.length === 0
      ? (prevItem.gpt !== null && prevItem.gemini !== null)
      : (canReuseGpt && canReuseGemini))
  ) {
    return {
      ...prevItem,
      _rerunInfo: {
        skipped: true,
        rerun_models: [],
        reused_models: aiRules.length === 0 ? ['自動測資'] : ['GPT', 'Gemini'],
        rerun_auto_test: false,
      },
    };
  }

  if (!code.trim()) {
    const zeroResult = buildZeroResult(effectiveRules, '未作答');
    return {
      gpt: zeroResult,
      gemini: zeroResult,
      errors: {},
      sandbox: {
        status: 'EMPTY',
        compiled: null,
        passed: 0,
        total: autoTestRules.length || (Array.isArray(question.tests) ? question.tests.length : 0),
        stderr: '',
        failed_cases: [],
      },
      partial_cap_applied: false,
      score_cap: null,
      auto_test_done: true,
      ai_skipped: true,
      _rerunInfo: {
        skipped: false,
        rerun_models: [],
        reused_models: [],
        rerun_auto_test: false,
      },
    };
  }

  // run sandbox if auto_test needs execution OR if previous auto_test breakdown cannot be fully reconstructed
  let sandboxSummary;
  let autoBreakdownMap;
  let rerunAutoTest = false;

  const candidatePrevAutoMap = (!forceAll && prevItem?.sandbox && prevHasAutoTest)
    ? extractPrevAutoTestMap(prevItem, autoTestRules)
    : new Map();
  const hasCompletePrevAutoMap = autoTestRules.length === 0 || candidatePrevAutoMap.size === autoTestRules.length;

  if (!forceAll && prevItem?.sandbox && prevHasAutoTest && hasCompletePrevAutoMap) {
    sandboxSummary = prevItem.sandbox;
    autoBreakdownMap = candidatePrevAutoMap;
  } else {
    rerunAutoTest = true;
    const casesToRun = autoTestRules.length > 0
      ? autoTestRules.map((r) => ({ input: r.stdin || '', output: r.expected_output || '', hidden: false }))
      : null;
    const rawSandbox = await runQuestionSandbox(question, code, casesToRun);
    autoBreakdownMap = buildAutoTestBreakdownMap(autoTestRules, rawSandbox);
    // strip bulky case_results before saving into DB JSON (keep compact case_outputs)
    const { case_results: _discardCases, ...cleanSandbox } = rawSandbox;
    sandboxSummary = cleanSandbox;
  }

  const savedAutoTestBreakdown = [...autoBreakdownMap.values()];

  // pure auto_test question: NEVER call GPT or Gemini to save API calls & cost!
  if (aiRules.length === 0) {
    const autoOnlyResult = mergeHybridBreakdowns(effectiveRules, autoBreakdownMap, null, '', sandboxSummary);
    return {
      gpt: autoOnlyResult,
      gemini: autoOnlyResult,
      errors: {},
      sandbox: sandboxSummary,
      auto_test_breakdown: savedAutoTestBreakdown,
      partial_cap_applied: false,
      score_cap: null,
      auto_test_done: sandboxSummary.status !== 'UNAVAILABLE',
      ai_skipped: true,
      _rerunInfo: {
        skipped: false,
        rerun_models: [],
        reused_models: [],
        rerun_auto_test: rerunAutoTest,
      },
    };
  }

  // if partial credit is disabled for compile errors, award explicit 0 score with clear reason (not failed)
  if (sandboxSummary.status === 'COMPILATION_ERROR' && !aiConfig.allow_partial_on_compile_error) {
    const reason = `程式編譯失敗（本測驗未開啟編譯失敗部分給分），依規則給予 0 分。\n編譯器輸出：\n${sandboxSummary.stderr}`;
    const zeroResult = buildZeroResult(
      effectiveRules,
      reason,
      sandboxSummary.error_lines,
      '程式編譯失敗，請先依據上方編譯錯誤訊息與錯誤行號修正語法問題，確認可正常編譯後再驗證輸出邏輯。'
    );
    return {
      gpt: zeroResult,
      gemini: zeroResult,
      errors: {},
      sandbox: sandboxSummary,
      partial_cap_applied: false,
      partial_cap_reason: 'compile_error_no_partial',
      score_cap: 0,
      auto_test_done: true,
      ai_skipped: true,
      _rerunInfo: {
        skipped: false,
        rerun_models: [],
        reused_models: [],
        rerun_auto_test: rerunAutoTest,
      },
    };
  }

  // if partial credit is disabled for test failures, award explicit 0 score on AI rules (keep deterministic auto_test)
  if (sandboxSummary.status === 'TEST_FAILED' && !aiConfig.allow_partial_on_test_fail) {
    const reason = `測資未完全通過（通過 ${sandboxSummary.passed}/${sandboxSummary.total} 筆，本測驗未開啟測資未過部分給分），依規則給予 0 分。`;
    const zeroResult = autoTestRules.length > 0
      ? mergeHybridBreakdowns(effectiveRules, autoBreakdownMap, null, reason)
      : buildZeroResult(effectiveRules, reason);
    return {
      gpt: zeroResult,
      gemini: zeroResult,
      errors: {},
      sandbox: sandboxSummary,
      partial_cap_applied: false,
      partial_cap_reason: 'test_fail_no_partial',
      score_cap: 0,
      auto_test_done: true,
      ai_skipped: true,
      _rerunInfo: {
        skipped: false,
        rerun_models: [],
        reused_models: [],
        rerun_auto_test: rerunAutoTest,
      },
    };
  }

  const isCompilePartial = sandboxSummary.status === 'COMPILATION_ERROR' && aiConfig.allow_partial_on_compile_error;
  const isTestFailPartial = sandboxSummary.status === 'TEST_FAILED' && aiConfig.allow_partial_on_test_fail;
  const shouldCapPartial = isCompilePartial || isTestFailPartial;
  const rulesSumTotal = effectiveRules.reduce((sum, r) => sum + Number(r.points || 0), 0);
  const aiRulesSumTotal = aiRules.reduce((sum, r) => sum + Number(r.points || 0), 0);
  const questionMaxPoints = Number(question.points) > 0 ? Number(question.points) : rulesSumTotal;
  const scoreCap = shouldCapPartial
    ? Math.round(questionMaxPoints * (aiConfig.partial_score_cap_percent / 100) * 100) / 100
    : null;
  const partialReasonLabel = isCompilePartial
    ? '編譯失敗'
    : `測資未完全通過（${sandboxSummary.passed}/${sandboxSummary.total}）`;

  const partialCreditPolicy = shouldCapPartial
    ? {
        enabled: true,
        reason: sandboxSummary.status,
        cap_percent: aiConfig.partial_score_cap_percent,
        max_allowed_total: scoreCap,
      }
    : { enabled: false };

  // build callAI_grade-compatible question payload containing ONLY the 'ai' rules
  const questionForAI = {
    uuid: question.uuid,
    title: question.title,
    description: question.description,
    grades: {
      total: aiRulesSumTotal,
      rules: aiRules.map((r, idx) => `${idx + 1}. ${r.rule}：${r.points} 分`),
    },
  };

  const codeLineCount = String(code ?? '').replace(/\r\n?/g, '\n').split('\n').length;
  const fallbackCompileLines = sandboxSummary.status === 'COMPILATION_ERROR'
    ? sanitizeErrorLines(
        Array.isArray(sandboxSummary.error_lines) && sandboxSummary.error_lines.length
          ? sandboxSummary.error_lines
          : extractCompileErrorLines(sandboxSummary.stderr, codeLineCount),
        codeLineCount
      )
    : [];

  const referenceAnswer = typeof question?.reference_answer === 'string'
    ? question.reference_answer.trim()
    : '';

  const gptRequestObj = {
    question: questionForAI,
    ...(referenceAnswer ? { reference_answer: referenceAnswer } : {}),
    code,
    numbered_code: formatNumberedCode(code),
    sandbox_result: sandboxSummary,
    partial_credit_policy: partialCreditPolicy,
  };
  const gptPayload = JSON.stringify(gptRequestObj);

  // wrap GPT call with AbortController timeout + FULL SUCCESS/FAILED logging into .logs/
  const runGpt = async () => {
    let rawResponse = null;
    let errorType = 'GPT_API_ERROR';
    const startedAt = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => {
      const timeoutErr = new Error(`GPT API 逾時（超過 ${Math.round(AI_TIMEOUT_MS / 1000)} 秒未回應）`);
      timeoutErr.name = 'AbortError';
      controller.abort(timeoutErr);
    }, AI_TIMEOUT_MS);

    try {
      const res = await fetch(GPT_EXAM_API_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ data: gptPayload }),
        signal: controller.signal,
      });
      rawResponse = await res.text();
      if (!res.ok) {
        throw new Error(`GPT HTTP ${res.status}`);
      }
      let parsed;
      try {
        parsed = JSON.parse(rawResponse);
      } catch (parseErr) {
        errorType = 'AI_PARSE_ERROR';
        throw parseErr;
      }
      let normalized;
      try {
        normalized = normalizeAiGradingResult(parsed, aiRules, {
          maxLineCount: codeLineCount,
          fallbackErrorLines: fallbackCompileLines,
        });
      } catch (valErr) {
        errorType = 'AI_VALIDATION_ERROR';
        throw valErr;
      }

      await writeAICallLog({
        status: 'SUCCESS',
        durationMs: Date.now() - startedAt,
        source: 'exams.gradeQuestionDualAI',
        model: 'GPT (gpt-4o-mini)',
        examUuid: logCtx.examUuid,
        questionUuid: question.uuid,
        userUuid: logCtx.userUuid,
        prompt: 'FastAPI /api/grading/automatic-exam',
        requestPayload: gptRequestObj,
        studentCode: code,
        aiRawResponse: rawResponse,
      });

      return autoTestRules.length > 0
        ? mergeHybridBreakdowns(effectiveRules, autoBreakdownMap, normalized, '', sandboxSummary)
        : normalized;
    } catch (err) {
      if (err?.name === 'AbortError' || controller.signal.aborted) {
        errorType = 'GPT_TIMEOUT_ERROR';
      }
      await writeAICallLog({
        status: 'FAILED',
        durationMs: Date.now() - startedAt,
        source: 'exams.gradeQuestionDualAI',
        errorType,
        model: 'GPT (gpt-4o-mini)',
        examUuid: logCtx.examUuid,
        questionUuid: question.uuid,
        userUuid: logCtx.userUuid,
        prompt: 'FastAPI /api/grading/automatic-exam',
        requestPayload: gptRequestObj,
        error: err,
        studentCode: code,
        aiRawResponse: rawResponse,
      });
      throw err;
    } finally {
      clearTimeout(timer);
    }
  };

  // wrap Gemini call via unified callAI_grade() + FULL SUCCESS/FAILED logging into .logs/
  const runGemini = async () => {
    let rawResponse = null;
    let errorType = 'GEMINI_API_ERROR';
    const startedAt = Date.now();
    try {
      const res = await callAI_grade(question.uuid, questionForAI, code, {
        timeoutMs: AI_TIMEOUT_MS,
        skipCallLog: true,
        sandboxResult: sandboxSummary,
        partialCreditPolicy,
        referenceAnswer,
      });
      rawResponse = res?.text ?? null;
      let parsed;
      try {
        parsed = JSON.parse(rawResponse);
      } catch (parseErr) {
        errorType = 'AI_PARSE_ERROR';
        throw parseErr;
      }
      let normalized;
      try {
        normalized = normalizeAiGradingResult(parsed, aiRules, {
          maxLineCount: codeLineCount,
          fallbackErrorLines: fallbackCompileLines,
        });
      } catch (valErr) {
        errorType = 'AI_VALIDATION_ERROR';
        throw valErr;
      }

      await writeAICallLog({
        status: 'SUCCESS',
        durationMs: Date.now() - startedAt,
        source: 'exams.gradeQuestionDualAI',
        model: `Gemini (${process.env.GEMINI_MODEL || 'gemini-3.6-flash'})`,
        examUuid: logCtx.examUuid,
        questionUuid: question.uuid,
        userUuid: logCtx.userUuid,
        prompt: 'callAI_grade (systemInstruction + question.grades.rules)',
        requestPayload: gptRequestObj,
        studentCode: code,
        aiRawResponse: rawResponse,
      });

      return autoTestRules.length > 0
        ? mergeHybridBreakdowns(effectiveRules, autoBreakdownMap, normalized, '', sandboxSummary)
        : normalized;
    } catch (err) {
      if (err?.errorType) {
        errorType = err.errorType;
      }
      await writeAICallLog({
        status: 'FAILED',
        durationMs: Date.now() - startedAt,
        source: 'exams.gradeQuestionDualAI',
        errorType,
        model: `Gemini (${process.env.GEMINI_MODEL || 'gemini-3.6-flash'})`,
        examUuid: logCtx.examUuid,
        questionUuid: question.uuid,
        userUuid: logCtx.userUuid,
        prompt: 'callAI_grade (systemInstruction + question.grades.rules)',
        requestPayload: gptRequestObj,
        error: err,
        studentCode: code,
        aiRawResponse: rawResponse,
      });
      throw err;
    }
  };

  // only invoke the models that actually need running (strictly preserve already-succeeded model!)
  const rerunModels = [];
  const reusedModels = [];
  const tasks = [];

  if (canReuseGpt) {
    reusedModels.push('GPT');
    tasks.push(Promise.resolve({ _reused: true, value: prevItem.gpt }));
  } else {
    rerunModels.push('GPT');
    tasks.push(runGpt().then((value) => ({ _reused: false, value })));
  }

  if (canReuseGemini) {
    reusedModels.push('Gemini');
    tasks.push(Promise.resolve({ _reused: true, value: prevItem.gemini }));
  } else {
    rerunModels.push('Gemini');
    tasks.push(runGemini().then((value) => ({ _reused: false, value })));
  }

  const [gptSettled, geminiSettled] = await Promise.allSettled(tasks);
  const errors = {};
  let gpt = null;
  let gemini = null;

  if (gptSettled.status === 'fulfilled') {
    const val = gptSettled.value.value;
    gpt = (!gptSettled.value._reused && shouldCapPartial)
      ? applyPartialScoreCap(val, scoreCap, aiConfig.partial_score_cap_percent, partialReasonLabel)
      : val;
  } else {
    errors.gpt = gptSettled.reason?.message || 'GPT 評分失敗';
  }

  if (geminiSettled.status === 'fulfilled') {
    const val = geminiSettled.value.value;
    gemini = (!geminiSettled.value._reused && shouldCapPartial)
      ? applyPartialScoreCap(val, scoreCap, aiConfig.partial_score_cap_percent, partialReasonLabel)
      : val;
  } else {
    errors.gemini = geminiSettled.reason?.message || 'Gemini 評分失敗';
  }

  return {
    gpt,
    gemini,
    errors,
    sandbox: sandboxSummary,
    auto_test_breakdown: savedAutoTestBreakdown,
    partial_cap_applied: shouldCapPartial,
    score_cap: scoreCap,
    auto_test_done: sandboxSummary.status !== 'UNAVAILABLE',
    ai_skipped: false,
    _rerunInfo: {
      skipped: false,
      rerun_models: rerunModels,
      reused_models: reusedModels,
      rerun_auto_test: rerunAutoTest,
    },
  };
}

// build a concise Traditional Chinese summary of what a surgical partial regrade actually executed
function formatRerunSummaryMessage(rerunSummary) {
  if (!Array.isArray(rerunSummary) || !rerunSummary.length) return '';
  const anyRan = rerunSummary.some((s) => !s.skipped && (s.rerun_models.length > 0 || s.rerun_auto_test));
  if (!anyRan) {
    return '所有題目與模型皆已有成功結果，未重複呼叫 AI';
  }
  const parts = rerunSummary.map((s) => {
    const qLabel = `第 ${s.question_index + 1} 題`;
    if (s.skipped) {
      return `${qLabel}沿用既有結果`;
    }
    const ranList = [...s.rerun_models];
    if (s.rerun_auto_test && !ranList.length) ranList.push('自動測資');
    const keptText = s.reused_models.length ? `（保留 ${s.reused_models.join('、')}）` : '';
    return ranList.length
      ? `${qLabel}僅重跑 ${ranList.join('、')}${keptText}`
      : `${qLabel}完成評估`;
  });
  return parts.join('；');
}

// evaluate a full student exam attempt (supporting surgical partial regrade via existingResult)
async function evaluateExamAttempt(examData, userId, userUuid = null, options = {}) {
  const existingResult = options.existingResult || null;
  const forceAll = Boolean(options.forceAll);
  let attemptId = options.attemptId ?? null;
  if (!attemptId) {
    const [attRows] = await DB.query(DB.STMT.exam_attempts.get_by_exam_user, [examData._id, userId]);
    attemptId = attRows[0]?.id ?? null;
  }
  const answers = await loadUserExamAnswers(examData._id, attemptId);
  const items = [];
  const rerunSummary = [];
  const failedModelsSet = new Set();
  const modelErrors = [];

  for (let i = 0; i < examData.questions.length; i++) {
    const prevItem = existingResult?.items?.[i] || null;
    const rawItemResult = await gradeQuestionDualAI(
      examData.questions[i],
      answers[i] || '',
      {
        examUuid: examData.uuid,
        userUuid,
        aiConfig: examData.ai_grading_config,
        prevItem,
        forceAll,
      }
    );

    const { _rerunInfo, ...itemResult } = rawItemResult;
    items.push(itemResult);
    rerunSummary.push({
      question_index: i,
      question_uuid: examData.questions[i].uuid,
      question_title: examData.questions[i].title,
      skipped: Boolean(_rerunInfo?.skipped),
      rerun_models: _rerunInfo?.rerun_models || [],
      reused_models: _rerunInfo?.reused_models || [],
      rerun_auto_test: Boolean(_rerunInfo?.rerun_auto_test),
    });

    if (itemResult.errors.gpt) {
      failedModelsSet.add('GPT');
      modelErrors.push(`第 ${i + 1} 題 GPT 異常：${itemResult.errors.gpt}`);
    }
    if (itemResult.errors.gemini) {
      failedModelsSet.add('Gemini');
      modelErrors.push(`第 ${i + 1} 題 Gemini 異常：${itemResult.errors.gemini}`);
    }
  }

  const rerunMessage = formatRerunSummaryMessage(rerunSummary);
  const maxScore = examData.questions.reduce((sum, q) => sum + Number(q.points), 0);
  const allGptOk = items.every((item) => item.gpt !== null);
  const allGeminiOk = items.every((item) => item.gemini !== null);
  const anyGptOk = items.some((item) => item.gpt !== null);
  const anyGeminiOk = items.some((item) => item.gemini !== null);

  const gptTotal = allGptOk ? items.reduce((sum, item) => sum + item.gpt.total, 0) : null;
  const geminiTotal = allGeminiOk ? items.reduce((sum, item) => sum + item.gemini.total, 0) : null;

  // if either model failed on any question, save partial results + explicit model error details
  if (!allGptOk || !allGeminiOk) {
    const failedModels = [...failedModelsSet];
    const succeededModels = [];
    if (anyGptOk) succeededModels.push('GPT');
    if (anyGeminiOk) succeededModels.push('Gemini');

    const summaryMsg = succeededModels.length
      ? `${failedModels.join(' / ')} 評分失敗（已保留 ${succeededModels.join(' / ')} 評分結果）`
      : `${failedModels.join(' / ')} 評分失敗`;

    const partialResult = {
      items,
      gpt: gptTotal,
      gemini: geminiTotal,
      diff: null,
      max: maxScore,
      partial: succeededModels.length > 0,
      failed_models: failedModels,
      errors: modelErrors,
      error: summaryMsg,
    };

    await DB.query(DB.STMT.exam_attempts.save_grade_result, [
      'failed',
      JSON.stringify(partialResult),
      null,
      examData._id,
      userId,
    ]);

    return {
      ok: false,
      status: 'failed',
      result: partialResult,
      score: null,
      rerun_summary: rerunSummary,
      rerun_message: rerunMessage,
    };
  }

  const diff = Math.abs(gptTotal - geminiTotal);
  const diffMetric = examData.mode === 'percent' && maxScore > 0
    ? (diff / maxScore) * 100
    : diff;
  const needsReview = diffMetric > examData.threshold;
  const finalStatus = needsReview ? 'review' : 'confirmed';
  const finalScore = needsReview ? null : (gptTotal + geminiTotal) / 2;

  const fullResult = {
    items,
    gpt: gptTotal,
    gemini: geminiTotal,
    diff,
    max: maxScore,
    partial: false,
    failed_models: [],
    errors: [],
  };

  await DB.query(DB.STMT.exam_attempts.save_grade_result, [
    finalStatus,
    JSON.stringify(fullResult),
    finalScore,
    examData._id,
    userId,
  ]);

  // also sync per-question scores into the unified grades table when auto-confirmed
  if (!needsReview) {
    for (let i = 0; i < examData.questions.length; i++) {
      const avgScore = Math.round((items[i].gpt.total + items[i].gemini.total) / 2);
      await DB.query(DB.STMT.grades.upsert, [
        randomUUID(),
        userId,
        examData.questions[i]._id,
        avgScore,
        null,
      ]);
    }
  }

  return {
    ok: true,
    status: finalStatus,
    result: fullResult,
    score: finalScore,
    rerun_summary: rerunSummary,
    rerun_message: rerunMessage,
  };
}

/**
 * Teacher single-attempt precision partial regrade (POST /api/v1/exams/:uuid/regrade/:userUuid)
 * By default ONLY re-runs failed/missing models or questions, preserving already-succeeded results.
 * Pass { force_all: true } in body to explicitly force re-evaluating all questions & models.
 * @param {ExpressRequest} req
 * @param {ExpressResponse} res
 * @returns {Promise<void>}
 */
async function exams_regrade(req, res) {
  try {
    const examData = await loadExamByUuid(req.params.uuid);
    if (examData._ownerId !== req.user._id) {
      throw createHttpError('無權限', 403);
    }

    const targetUserUuid = req.params?.userUuid;
    if (!isValidUUID(targetUserUuid)) {
      throw createHttpError('學生 UUID 格式錯誤', 400);
    }

    const targetUserId = await Users.resolveIdByUuid(targetUserUuid);
    if (targetUserId === null) {
      throw createHttpError('找不到該學生', 404);
    }

    const forceAll = Boolean(req.body?.force_all);

    // read existing result BEFORE claiming so we can strictly reuse already-succeeded models & questions
    const [preRows] = await DB.query(DB.STMT.exam_attempts.get_by_exam_user, [
      examData._id,
      targetUserId,
    ]);
    const existingResult = preRows.length ? parseJsonField(preRows[0].result) : null;
    const targetAttemptId = preRows[0]?.id ?? null;

    // claim attempt for regrading so worker wont collide with this request
    const [claim] = await DB.query(DB.STMT.exam_attempts.claim_for_regrade, [
      examData._id,
      targetUserId,
    ]);
    if (!claim.affectedRows) {
      throw createHttpError('找不到可重新評分的作答紀錄（可能仍在評分中）', 409);
    }

    let evalOutcome;
    try {
      evalOutcome = await evaluateExamAttempt(examData, targetUserId, targetUserUuid, {
        existingResult,
        forceAll,
        attemptId: targetAttemptId,
      });
    } catch (err) {
      console.error('[EXAM] Single regrade error:', err.message);
      await writeGradingErrorLog({
        source: 'exams.regrade',
        errorType: 'GRADING_RUNTIME_ERROR',
        model: 'DualAI',
        examUuid: examData.uuid,
        userUuid: targetUserUuid,
        error: err,
      });
      await DB.query(DB.STMT.exam_attempts.mark_failed, [examData._id, targetUserId]);
      throw createHttpError(err.message || '重新評分失敗', 502);
    }

    // fetch refreshed public attempt DTO (external UUIDs only)
    const [attemptRows] = await DB.query(DB.STMT.exam_attempts.get_results_by_exam_user, [
      examData._id,
      targetUserId,
    ]);
    const answers = await loadUserExamAnswers(examData._id, attemptRows[0]?.id ?? targetAttemptId);
    const attempt = attemptRows[0];
    const dto = attempt
      ? {
          uuid: attempt.uuid,
          exam_uuid: attempt.exam_uuid,
          user_uuid: attempt.user_uuid,
          username: attempt.username,
          status: attempt.status,
          result: parseJsonField(attempt.result),
          score: attempt.score,
          created_at: attempt.created_at,
          updated_at: attempt.updated_at,
          answers,
        }
      : null;

    if (!evalOutcome.ok) {
      return res.status(502).json({
        success: false,
        message: evalOutcome.result.error || '雙 AI 評分發生異常',
        rerun_summary: evalOutcome.rerun_summary,
        rerun_message: evalOutcome.rerun_message,
        data: dto,
      });
    }

    return res.status(200).json({
      success: true,
      rerun_summary: evalOutcome.rerun_summary,
      rerun_message: evalOutcome.rerun_message,
      data: dto,
    });
  } catch (err) {
    return handleExamError(err, res, `/api/v1/exams/${req.params?.uuid}/regrade/${req.params?.userUuid}`);
  }
}

// background polling worker that auto-queues ended exams and runs dual-AI grading
let workerBusy = false;

async function runGradingWorker() {
  if (workerBusy || !DB.isInitialized) return;
  workerBusy = true;

  try {
    // auto-queue draft attempts whose exam window already ended
    const [drafts] = await DB.query(DB.STMT.exam_attempts.get_drafts_with_exam);
    const now = Date.now();
    for (const draft of drafts) {
      const endMs = parseUtcMs(draft.end_time);
      if (Number.isFinite(endMs) && endMs <= now) {
        await DB.query(DB.STMT.exam_attempts.queue_from_draft, [draft.exam_id, draft.user_id]);
      }
    }

    // mark stuck grading jobs (older than 3 hours) as failed so teachers can retry them
    await DB.query(DB.STMT.exam_attempts.fail_stale_grading);

    // grab one queued attempt at a time (all internal integer IDs inside worker)
    const [queuedRows] = await DB.query(DB.STMT.exam_attempts.get_next_queued);
    for (const attempt of queuedRows) {
      const [claim] = await DB.query(DB.STMT.exam_attempts.claim_queued, [
        attempt.exam_id,
        attempt.user_id,
      ]);
      if (!claim.affectedRows) continue;

      try {
        const examData = await loadExamById(attempt.exam_id);
        await evaluateExamAttempt(examData, attempt.user_id, attempt.user_uuid, {
          attemptId: attempt.id,
        });
      } catch (gradeErr) {
        console.error('[EXAM] Automatic grading failed:', gradeErr.message);
        await writeGradingErrorLog({
          source: 'exams.worker',
          errorType: 'GRADING_RUNTIME_ERROR',
          model: 'DualAI',
          userUuid: attempt.user_uuid,
          error: gradeErr,
        });
        await DB.query(DB.STMT.exam_attempts.mark_failed, [attempt.exam_id, attempt.user_id]);
      }
    }
  } catch (workerErr) {
    console.error('[EXAM] Worker error:', workerErr.message);
  } finally {
    workerBusy = false;
  }
}

setInterval(runGradingWorker, 5000).unref();

/**
 * Exam-scoped sandbox dry-run endpoint (POST /api/v1/exams/:uuid/questions/:questionUuid/run)
 * Allows students actively taking a published exam to test code on exam questions (even if is_public = 0).
 * Strictly runs ONLY non-hidden public tests or student-provided custom tests (never hidden tests, never writes DB/grades).
 */
export async function exams_runQuestion(req, res) {
  try {
    const isAdmin = req.user?.role === Users.Roles.Admin;
    const isMember = req.user?.role === Users.Roles.Member;
    if (!isAdmin && !isMember) {
      throw createHttpError('僅學生或測驗教師可使用考試試跑功能', 403);
    }

    const examUuid = req.params?.uuid;
    const questionUuid = req.params?.questionUuid;
    if (!isValidUUID(examUuid) || !isValidUUID(questionUuid)) {
      throw createHttpError('考試或題目 UUID 格式錯誤', 400);
    }

    const examData = await loadExamByUuid(examUuid);

    if (isAdmin) {
      if (examData._ownerId !== req.user._id) {
        throw createHttpError('無權限', 403);
      }
    } else {
      if (!isExamActive(examData)) {
        throw createHttpError('考試目前未開放或已結束，無法執行測試', 403);
      }
      const [attemptRows] = await DB.query(DB.STMT.exam_attempts.get_by_exam_user, [
        examData._id,
        req.user._id,
      ]);
      if (attemptRows.length && attemptRows[0].status !== 'draft') {
        throw createHttpError('您已完成繳卷，無法再執行測試', 403);
      }
    }

    const targetQuestion = examData.questions.find((q) => q.uuid === questionUuid);
    if (!targetQuestion) {
      throw createHttpError('此題目不屬於本場考試', 404);
    }

    let data;
    try {
      data = question_run_schema.parse(req.body);
    } catch (zodErr) {
      if (zodErr instanceof z.ZodError) {
        const firstIssue = (zodErr.issues ?? zodErr.errors ?? [])[0];
        return res.status(400).json({
          success: false,
          error: 'Invalid request payload',
          message: firstIssue?.message || '測資請求格式不正確',
          details: zodErr.issues ?? zodErr.errors,
        });
      }
      throw zodErr;
    }

    if (!data.code.trim()) {
      throw createHttpError('程式碼不可為空白', 400);
    }

    let casesToRun = [];
    if (data.mode === 'default') {
      // Strictly filter out hidden === true test cases
      const publicTests = filterPublicQuestionTests(targetQuestion.tests);
      if (!publicTests.length) {
        throw createHttpError('此題目尚未設定公開範例測資，請切換至「自訂測資」進行測試', 400);
      }
      casesToRun = publicTests.map((t) => ({
        input: t.input,
        output: t.output,
        checkExpected: true,
      }));
    } else {
      if (!data.custom_tests.length) {
        throw createHttpError('請至少填寫 1 組自訂測資', 400);
      }
      casesToRun = data.custom_tests.map((tc) => ({
        input: String(tc.stdin ?? ''),
        output: String(tc.expected_output ?? ''),
        checkExpected: String(tc.expected_output ?? '').trim().length > 0,
      }));
    }

    const startedAt = Date.now();
    const sb = await exeSB_cpp(casesToRun, data.code);
    const durationMs = Date.now() - startedAt;

    if (sb.status === 'UNAVAILABLE') {
      return res.status(200).json({
        success: true,
        status: 'UNAVAILABLE',
        mode: data.mode,
        duration_ms: durationMs,
        message: sb.message || 'Docker 沙盒環境目前無法連線，請確認 Docker 服務狀態。',
        results: [],
      });
    }

    if (sb.status === 'COMPILATION_ERROR') {
      return res.status(200).json({
        success: true,
        status: 'COMPILATION_ERROR',
        mode: data.mode,
        duration_ms: durationMs,
        message: sb.message || '程式編譯失敗',
        results: [],
      });
    }

    const results = (sb.results || []).map((r, idx) => {
      const meta = casesToRun[idx] || {};
      const hasExpected = Boolean(meta.checkExpected);
      const actual = String(r.userOutput ?? '');
      const expected = String(meta.output ?? '');
      const passed = hasExpected
        ? (!r.error && normalizeOutput(actual) === normalizeOutput(expected))
        : null;
      return {
        index: idx + 1,
        input: String(r.input ?? meta.input ?? ''),
        expected: hasExpected ? expected : '',
        has_expected: hasExpected,
        actual,
        passed,
        error: r.error || null,
      };
    });

    const checkedResults = results.filter((r) => r.has_expected);
    const passedCount = checkedResults.filter((r) => r.passed === true).length;
    const hasRuntimeError = results.some((r) => Boolean(r.error));
    const summaryStatus = hasRuntimeError
      ? 'RUNTIME_ERROR'
      : (checkedResults.length > 0 && passedCount < checkedResults.length ? 'FAILED' : 'PASSED');

    return res.status(200).json({
      success: true,
      status: summaryStatus,
      mode: data.mode,
      duration_ms: durationMs,
      total: results.length,
      checked_total: checkedResults.length,
      passed_count: passedCount,
      results,
    });
  } catch (err) {
    return handleExamError(err, res, `/api/v1/exams/${req.params?.uuid}/questions/${req.params?.questionUuid}/run`);
  }
}

// require auth on all exam endpoints
router.use(auth);

// collection endpoints: /api/v1/exams
router.route('/')
  .get(exams_list)
  .post(checkRole(Users.Roles.Admin), exams_save);

// resource endpoints: /api/v1/exams/:uuid
router.get('/:uuid/preview', exams_preview);
router.route('/:uuid')
  .get(exams_get)
  .put(checkRole(Users.Roles.Admin), exams_update)
  .delete(checkRole(Users.Roles.Admin), exams_delete);
router.post('/:uuid/questions/:questionUuid/run', exams_runQuestion);
router.post('/:uuid/answer', checkRole(Users.Roles.Member), exams_saveAnswer);
router.post('/:uuid/finish', checkRole(Users.Roles.Member), exams_finish);
router.get('/:uuid/results', exams_results);
router.patch('/:uuid/visibility-policy', checkRole([Users.Roles.Admin, Users.Roles.TA]), exams_updateVisibilityPolicy);
router.post('/:uuid/review/:userUuid', checkRole(Users.Roles.Admin), exams_review);
router.post('/:uuid/regrade/:userUuid', checkRole(Users.Roles.Admin), exams_regrade);

export default router;
