// /api/v1/exams.js
// exams management (dual-key ID/UUID, M2M exam_questions with order_index),
// student answering (saved into submissions), and dual-AI grading worker
import express from 'express';
import fs from 'fs/promises';
import path from 'path';
import { randomUUID } from 'node:crypto';

import CONFIG from '../../../../config.js';
import DB from '../../../db.js';
import Users from '../../../users.js';
import { auth, checkRole } from '../../../auth.js';
import { callAI_grade } from '../../../callAI.js';
import { exeSB_cpp } from '../../../exeSB.js';
import { isValidUUID } from '../../../utils.js';
import { writeGradingErrorLog } from '../../../errorLog.js';

const SBM_PATH = CONFIG.PATH_SBM;
const MAX_QUESTIONS = 50;
const MAX_RULES_PER_QUESTION = 50;
const MAX_CODE_LENGTH = 50000;
const AI_TIMEOUT_MS = Math.max(5000, Number(process.env.AI_TIMEOUT_MS) || 60000);
const GPT_EXAM_API_URL = 'http://127.0.0.1:8000/api/grading/automatic-exam';

const DEFAULT_AI_GRADING_CONFIG = {
  criteria: '',
  allow_partial_on_compile_error: true,
  allow_partial_on_test_fail: true,
  partial_score_cap_percent: 50,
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
    }));
  }

  if (Array.isArray(grades.rules) && grades.rules.length) {
    const parsed = [];
    for (const ruleText of grades.rules) {
      const m = String(ruleText).match(/^(.*)[：:]\s*(\d+)\s*分\s*$/);
      if (m) {
        parsed.push({ name: m[1].trim(), score: Number(m[2]) });
      }
    }
    if (parsed.length) return parsed;
  }

  // fallback single rubric so bank questions without explicit rules can still be graded cleanly
  const pts = Number(fallbackPoints) || Number(grades.total) || 0;
  if (pts > 0) {
    return [{ name: '程式正確性與完整度', score: pts }];
  }
  return [];
}

// normalize per-question grading_rules stored in exam_questions.grading_rules
function normalizeGradingRules(raw) {
  let list = raw;
  if (typeof list === 'string') {
    try {
      list = JSON.parse(list);
    } catch {
      list = [];
    }
  }
  if (!Array.isArray(list)) return [];
  return list.slice(0, MAX_RULES_PER_QUESTION).map((item) => ({
    rule: String(item?.rule ?? item?.name ?? '').trim().slice(0, 500),
    points: Number.isFinite(Number(item?.points ?? item?.score))
      ? Math.max(0, Number(item?.points ?? item?.score))
      : 0,
  }));
}

// build effective ordered grading rules for AI evaluation (custom exam rules take priority over bank defaults)
function getEffectiveGradingRules(question) {
  if (Array.isArray(question.grading_rules) && question.grading_rules.length) {
    return question.grading_rules.map((r) => ({
      rule: String(r.rule || '').trim() || '評分項目',
      points: Math.max(0, Number(r.points) || 0),
    }));
  }
  if (Array.isArray(question.rubrics) && question.rubrics.length) {
    return question.rubrics.map((r) => ({
      rule: String(r.name || '').trim() || '評分項目',
      points: Math.max(0, Number(r.score) || 0),
    }));
  }
  const fallbackPts = Math.max(0, Number(question.points) || 0);
  return [{ rule: '程式正確性與完整度', points: fallbackPts }];
}

// turn a joined exam_questions + questions row into internal model (with non-enumerable _id)
function mapExamQuestionRow(row) {
  const grades = parseJsonField(row.grades) ?? {};
  const points = Number(row.points ?? grades.total ?? 0);
  const customRules = normalizeGradingRules(parseJsonField(row.grading_rules));
  const rubrics = customRules.length
    ? customRules.map((r) => ({ name: r.rule, score: r.points }))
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

// hide rubrics/tests/ai_grading_config from students, and hide question details before exam starts
function maskExamForStudent(examData) {
  const now = Date.now();
  const startMs = parseUtcMs(examData.start);
  const notStartedYet = Number.isFinite(startMs) && now < startMs;
  const { ai_grading_config, ...publicExam } = examData;

  return {
    ...publicExam,
    questions: examData.questions.map(({ grading_rules, rubrics, tests, ...publicQuestion }) => {
      if (notStartedYet) {
        return {
          uuid: publicQuestion.uuid,
          order_index: publicQuestion.order_index,
          points: publicQuestion.points,
        };
      }
      return publicQuestion;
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

// load a single student's answers for an exam from the unified submissions table (by internal IDs)
async function loadUserExamAnswers(examId, userId) {
  const [rows] = await DB.query(DB.STMT.submissions.get_by_exam_user, [userId, examId]);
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
        const rPts = Number(r.points);
        if (!Number.isFinite(rPts) || rPts < 0) {
          throw createHttpError(`第 ${i + 1} 題的規則配分不可為負數`, 400);
        }
        // strict non-empty rule text & integer points check on publish (draft stays flexible)
        if (payload.status === 'published') {
          if (typeof r.rule !== 'string' || !r.rule.trim()) {
            throw createHttpError(`第 ${i + 1} 題包含空白的 AI 評分規則，發布前請填寫完整或刪除`, 400);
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
    if (!isAdmin && req.user.role !== Users.Roles.Member) {
      throw createHttpError('僅學生可操作', 403);
    }

    const [examRows] = isAdmin
      ? await DB.query(DB.STMT.exams.get_by_owner, [req.user._id])
      : await DB.query(DB.STMT.exams.get_published);

    const exams = [];
    for (const examRow of examRows) {
      const [questionRows] = await DB.query(DB.STMT.exam_questions.get_by_exam, [examRow.id]);
      const formatted = buildExamModel(examRow, questionRows);
      exams.push(isAdmin ? formatted : maskExamForStudent(formatted));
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
 * Create or update a draft exam (POST /api/v1/exams) - Admin only
 * Supports creating new questions or reusing existing bank questions via UUID
 * through the M2M exam_questions table with order_index.
 * @param {ExpressRequest} req
 * @param {ExpressResponse} res
 * @returns {Promise<void>}
 */
async function exams_save(req, res) {
  try {
    const payload = req.body;
    validateExamPayload(payload);

    const examUuid = (typeof payload.uuid === 'string' && payload.uuid.trim())
      ? payload.uuid.trim()
      : randomUUID();
    const description = String(payload.desc ?? payload.description ?? '');
    // store strictly normalized UTC ISO 8601 strings ending in 'Z'
    const startTime = normalizeToUtcIso(payload.start);
    const endTime = normalizeToUtcIso(payload.end);
    const aiGradingConfigJson = JSON.stringify(normalizeAiGradingConfig(payload.ai_grading_config));

    await DB.transaction(async (tx) => {
      const [existingRows] = await tx.query(DB.STMT.exams.get_by_uuid_for_update, [examUuid]);
      let examId;

      if (existingRows.length) {
        const existing = existingRows[0];
        if (existing.owner_id !== req.user._id || existing.status === 'published') {
          throw createHttpError('不可修改此考試', 403);
        }
        examId = existing.id;
        await tx.query(DB.STMT.exams.update, [
          payload.title.trim(),
          description,
          startTime,
          endTime,
          payload.status,
          payload.mode,
          payload.threshold,
          aiGradingConfigJson,
          examId,
        ]);
      } else {
        const [insertRes] = await tx.query(DB.STMT.exams.create, [
          examUuid,
          req.user._id,
          payload.title.trim(),
          description,
          startTime,
          endTime,
          payload.status,
          payload.mode,
          payload.threshold,
          aiGradingConfigJson,
        ]);
        examId = insertRes.insertId;
      }

      // track old question links so we can unlink removed ones at the end
      const [currentLinks] = await tx.query(DB.STMT.exam_questions.get_by_exam, [examId]);
      const oldQuestionIds = new Set(currentLinks.map((row) => row.question_id));
      const keptQuestionIds = new Set();

      // normalize and sort incoming question_uuid list by order_index (or array order)
      const normalizedItems = payload.questions.map((rawItem, idx) => {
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

        if (payload.status === 'published') {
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
    const answers = await loadUserExamAnswers(examData._id, req.user._id);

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

      // check if this student already has a submission row for this question (using internal IDs)
      const [existingSubs] = await tx.query(DB.STMT.submissions.get_by_sub, [
        req.user._id,
        targetQuestion._id,
      ]);

      if (existingSubs.length) {
        // overwrite existing submission file so we dont leak orphan files on disk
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

/**
 * Get exam attempt results (GET /api/v1/exams/:uuid/results)
 * Returns external UUIDs only (uuid, exam_uuid, user_uuid).
 * @param {ExpressRequest} req
 * @param {ExpressResponse} res
 * @returns {Promise<void>}
 */
async function exams_results(req, res) {
  try {
    const examData = await loadExamByUuid(req.params.uuid);
    const isAdmin = req.user.role === Users.Roles.Admin;

    let attemptRows;
    let answersByUser;

    if (isAdmin) {
      if (examData._ownerId !== req.user._id) {
        throw createHttpError('無權限', 403);
      }
      [attemptRows] = await DB.query(DB.STMT.exam_attempts.get_results_by_exam, [examData._id]);
      answersByUser = await loadAllExamAnswers(examData._id);
    } else {
      if (req.user.role !== Users.Roles.Member) {
        throw createHttpError('僅學生可操作', 403);
      }
      if (examData.status !== 'published') {
        throw createHttpError('無權限', 403);
      }
      [attemptRows] = await DB.query(DB.STMT.exam_attempts.get_results_by_exam_user, [
        examData._id,
        req.user._id,
      ]);
      const studentAnswers = await loadUserExamAnswers(examData._id, req.user._id);
      answersByUser = new Map([[req.user._id, studentAnswers]]);
    }

    // strictly strip internal exam_id / user_id before returning
    const data = attemptRows.map((attempt) => ({
      uuid: attempt.uuid,
      exam_uuid: attempt.exam_uuid,
      user_uuid: attempt.user_uuid,
      username: attempt.username,
      status: attempt.status,
      result: parseJsonField(attempt.result),
      score: attempt.score,
      created_at: attempt.created_at,
      updated_at: attempt.updated_at,
      answers: answersByUser.get(attempt.user_id) ?? {},
    }));

    return res.status(200).json({
      success: true,
      data,
    });
  } catch (err) {
    return handleExamError(err, res, `/api/v1/exams/${req.params?.uuid}/results`);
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

    const { score, retry } = req.body ?? {};
    const maxScore = examData.questions.reduce((sum, q) => sum + Number(q.points), 0);

    if (retry) {
      await DB.query(DB.STMT.exam_attempts.retry_failed, [examData._id, targetUserId]);
    } else {
      if (typeof score !== 'number' || !Number.isFinite(score) || score < 0 || score > maxScore) {
        throw createHttpError('分數超出範圍', 400);
      }
      await DB.query(DB.STMT.exam_attempts.confirm_review, [score, examData._id, targetUserId]);
    }

    return res.status(200).json({ success: true });
  } catch (err) {
    return handleExamError(err, res, `/api/v1/exams/${req.params?.uuid}/review/${req.params?.userUuid}`);
  }
}

// build a deterministic 0-score result with per-rule breakdown (e.g. empty code or partial credit off)
function buildZeroResult(effectiveRules, feedback) {
  const breakdown = effectiveRules.map((r, idx) => ({
    rule_index: idx,
    rule: r.rule,
    max_score: Math.max(0, Number(r.points) || 0),
    earned_score: 0,
    reason: feedback,
  }));
  return {
    breakdown,
    scores: breakdown.map(() => 0),
    total: 0,
    total_score: 0,
    feedback,
  };
}

// normalize & clamp raw JSON returned by GPT or Gemini against effective per-question grading rules
// strictly clamps each rule's earned_score to [0, max_score] and recomputes total_score on backend
export function normalizeAiGradingResult(raw, effectiveRules) {
  const ruleCount = effectiveRules.length;
  const rawBreakdown = Array.isArray(raw?.breakdown) ? raw.breakdown : null;
  const rawScores = Array.isArray(raw?.scores) ? raw.scores : null;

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

    breakdown.push({
      rule_index: i,
      rule: ruleDef.rule,
      max_score: maxScore,
      earned_score: clampedEarned,
      reason,
    });
  }

  // always recompute scores and total_score from clamped breakdown (never trust LLM's own sum)
  const scores = breakdown.map((b) => b.earned_score);
  const totalScore = Math.round(scores.reduce((sum, v) => sum + v, 0) * 100) / 100;
  const explicitFeedback = typeof raw?.feedback === 'string' ? raw.feedback.trim() : '';
  const feedback = explicitFeedback || breakdown
    .map((b, idx) => `${idx + 1}. ${b.rule}（${b.earned_score}/${b.max_score} 分）：${b.reason || '無補充說明'}`)
    .join('\n');

  return {
    breakdown,
    scores,
    total: totalScore,
    total_score: totalScore,
    feedback,
  };
}

// run isolated C++ sandbox compile & test and return a clean summary for grading policy
async function runQuestionSandbox(question, code) {
  const testCases = Array.isArray(question.tests) ? question.tests : [];
  try {
    const sb = await exeSB_cpp(testCases, code);
    if (sb.status === 'COMPILATION_ERROR') {
      return {
        status: 'COMPILATION_ERROR',
        compiled: false,
        passed: 0,
        total: testCases.length,
        stderr: sb.message || 'Compile failed',
        failed_cases: [],
      };
    }
    if (sb.status === 'UNAVAILABLE') {
      return {
        status: 'UNAVAILABLE',
        compiled: null,
        passed: 0,
        total: testCases.length,
        stderr: '',
        note: sb.message || 'Docker sandbox unavailable',
        failed_cases: [],
      };
    }

    const results = Array.isArray(sb.results) ? sb.results : [];
    const passedCount = results.filter((r) => r.passed).length;
    const failedCases = results
      .filter((r) => !r.passed)
      .map((r) => ({
        index: r.id,
        expected: r.standardOutput ?? '',
        actual: r.userOutput ?? '',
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
      failed_cases: failedCases,
    };
  } catch (sbErr) {
    return {
      status: 'UNAVAILABLE',
      compiled: null,
      passed: 0,
      total: testCases.length,
      stderr: '',
      note: sbErr?.message || 'Sandbox execution error',
      failed_cases: [],
    };
  }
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

// grade one exam question with sandbox check + FastAPI GPT + callAI_grade (Gemini) using Promise.allSettled
// if one model fails, we keep the other model's score AND log full context into <repo>/.logs/
async function gradeQuestionDualAI(question, code, logCtx = {}) {
  const aiConfig = normalizeAiGradingConfig(logCtx.aiConfig);
  const effectiveRules = getEffectiveGradingRules(question);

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
        total: Array.isArray(question.tests) ? question.tests.length : 0,
        stderr: '',
        failed_cases: [],
      },
      partial_cap_applied: false,
      score_cap: null,
    };
  }

  // run compile + test sandbox first so we can honor teacher partial credit settings
  const sandboxSummary = await runQuestionSandbox(question, code);

  // if partial credit is disabled for compile errors, award explicit 0 score with clear reason (not failed)
  if (sandboxSummary.status === 'COMPILATION_ERROR' && !aiConfig.allow_partial_on_compile_error) {
    const reason = `程式編譯失敗（本測驗未開啟編譯失敗部分給分），依規則給予 0 分。\n編譯器輸出：\n${sandboxSummary.stderr}`;
    const zeroResult = buildZeroResult(effectiveRules, reason);
    return {
      gpt: zeroResult,
      gemini: zeroResult,
      errors: {},
      sandbox: sandboxSummary,
      partial_cap_applied: false,
      partial_cap_reason: 'compile_error_no_partial',
      score_cap: 0,
    };
  }

  // if partial credit is disabled for test failures, award explicit 0 score with clear reason (not failed)
  if (sandboxSummary.status === 'TEST_FAILED' && !aiConfig.allow_partial_on_test_fail) {
    const reason = `測資未完全通過（通過 ${sandboxSummary.passed}/${sandboxSummary.total} 筆，本測驗未開啟測資未過部分給分），依規則給予 0 分。`;
    const zeroResult = buildZeroResult(effectiveRules, reason);
    return {
      gpt: zeroResult,
      gemini: zeroResult,
      errors: {},
      sandbox: sandboxSummary,
      partial_cap_applied: false,
      partial_cap_reason: 'test_fail_no_partial',
      score_cap: 0,
    };
  }

  const isCompilePartial = sandboxSummary.status === 'COMPILATION_ERROR' && aiConfig.allow_partial_on_compile_error;
  const isTestFailPartial = sandboxSummary.status === 'TEST_FAILED' && aiConfig.allow_partial_on_test_fail;
  const shouldCapPartial = isCompilePartial || isTestFailPartial;
  const rulesSumTotal = effectiveRules.reduce((sum, r) => sum + Number(r.points || 0), 0);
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

  // build callAI_grade-compatible question payload (only external UUID & structured grades.rules)
  const questionForAI = {
    uuid: question.uuid,
    title: question.title,
    description: question.description,
    grades: {
      total: rulesSumTotal || questionMaxPoints,
      rules: effectiveRules.map((r, idx) => `${idx + 1}. ${r.rule}：${r.points} 分`),
    },
  };

  const gptPayload = JSON.stringify({
    question: questionForAI,
    code,
    sandbox_result: sandboxSummary,
    partial_credit_policy: partialCreditPolicy,
  });

  // wrap GPT call with explicit AbortController hard timeout so sockets never hang forever
  const runGpt = async () => {
    let rawResponse = null;
    let errorType = 'GPT_API_ERROR';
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
      try {
        return normalizeAiGradingResult(parsed, effectiveRules);
      } catch (valErr) {
        errorType = 'AI_VALIDATION_ERROR';
        throw valErr;
      }
    } catch (err) {
      if (err?.name === 'AbortError' || controller.signal.aborted) {
        errorType = 'GPT_TIMEOUT_ERROR';
      }
      await writeGradingErrorLog({
        source: 'exams.gradeQuestionDualAI',
        errorType,
        model: 'GPT',
        examUuid: logCtx.examUuid,
        questionUuid: question.uuid,
        userUuid: logCtx.userUuid,
        error: err,
        studentCode: code,
        aiRawResponse: rawResponse,
      });
      throw err;
    } finally {
      clearTimeout(timer);
    }
  };

  // wrap Gemini call via unified callAI_grade() with hard timeout & full .logs/ capture on any error
  const runGemini = async () => {
    let rawResponse = null;
    let errorType = 'GEMINI_API_ERROR';
    try {
      const res = await callAI_grade(question.uuid, questionForAI, code, {
        timeoutMs: AI_TIMEOUT_MS,
        skipErrorLog: true,
        sandboxResult: sandboxSummary,
        partialCreditPolicy,
      });
      rawResponse = res?.text ?? null;
      let parsed;
      try {
        parsed = JSON.parse(rawResponse);
      } catch (parseErr) {
        errorType = 'AI_PARSE_ERROR';
        throw parseErr;
      }
      try {
        return normalizeAiGradingResult(parsed, effectiveRules);
      } catch (valErr) {
        errorType = 'AI_VALIDATION_ERROR';
        throw valErr;
      }
    } catch (err) {
      if (err?.errorType) {
        errorType = err.errorType;
      }
      await writeGradingErrorLog({
        source: 'exams.gradeQuestionDualAI',
        errorType,
        model: 'Gemini',
        examUuid: logCtx.examUuid,
        questionUuid: question.uuid,
        userUuid: logCtx.userUuid,
        error: err,
        studentCode: code,
        aiRawResponse: rawResponse,
      });
      throw err;
    }
  };

  const [gptSettled, geminiSettled] = await Promise.allSettled([runGpt(), runGemini()]);
  const errors = {};
  let gpt = null;
  let gemini = null;

  if (gptSettled.status === 'fulfilled') {
    gpt = shouldCapPartial
      ? applyPartialScoreCap(gptSettled.value, scoreCap, aiConfig.partial_score_cap_percent, partialReasonLabel)
      : gptSettled.value;
  } else {
    errors.gpt = gptSettled.reason?.message || 'GPT 評分失敗';
  }

  if (geminiSettled.status === 'fulfilled') {
    gemini = shouldCapPartial
      ? applyPartialScoreCap(geminiSettled.value, scoreCap, aiConfig.partial_score_cap_percent, partialReasonLabel)
      : geminiSettled.value;
  } else {
    errors.gemini = geminiSettled.reason?.message || 'Gemini 評分失敗';
  }

  return {
    gpt,
    gemini,
    errors,
    sandbox: sandboxSummary,
    partial_cap_applied: shouldCapPartial,
    score_cap: scoreCap,
  };
}

// evaluate a full student exam attempt and persist either confirmed/review or partial-failed result
async function evaluateExamAttempt(examData, userId, userUuid = null) {
  const answers = await loadUserExamAnswers(examData._id, userId);
  const items = [];
  const failedModelsSet = new Set();
  const modelErrors = [];

  for (let i = 0; i < examData.questions.length; i++) {
    const itemResult = await gradeQuestionDualAI(
      examData.questions[i],
      answers[i] || '',
      {
        examUuid: examData.uuid,
        userUuid,
        aiConfig: examData.ai_grading_config,
      }
    );
    items.push(itemResult);

    if (itemResult.errors.gpt) {
      failedModelsSet.add('GPT');
      modelErrors.push(`第 ${i + 1} 題 GPT 異常：${itemResult.errors.gpt}`);
    }
    if (itemResult.errors.gemini) {
      failedModelsSet.add('Gemini');
      modelErrors.push(`第 ${i + 1} 題 Gemini 異常：${itemResult.errors.gemini}`);
    }
  }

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

    return { ok: false, status: 'failed', result: partialResult, score: null };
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

  return { ok: true, status: finalStatus, result: fullResult, score: finalScore };
}

/**
 * Teacher single-attempt regrade (POST /api/v1/exams/:uuid/regrade/:userUuid)
 * Runs isolated dual-AI regrading for one student so batch regrade can use Promise.allSettled.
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

    // claim attempt for regrading so worker wont collide with this request
    const [claim] = await DB.query(DB.STMT.exam_attempts.claim_for_regrade, [
      examData._id,
      targetUserId,
    ]);
    if (!claim.affectedRows) {
      throw createHttpError('找不到可重新評分的作答紀錄（可能仍在作答中或評分中）', 409);
    }

    let evalOutcome;
    try {
      evalOutcome = await evaluateExamAttempt(examData, targetUserId, targetUserUuid);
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
    const answers = await loadUserExamAnswers(examData._id, targetUserId);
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
        data: dto,
      });
    }

    return res.status(200).json({
      success: true,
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
        await evaluateExamAttempt(examData, attempt.user_id, attempt.user_uuid);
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

// require auth on all exam endpoints
router.use(auth);

// collection endpoints: /api/v1/exams
router.route('/')
  .get(exams_list)
  .post(checkRole(Users.Roles.Admin), exams_save);

// resource endpoints: /api/v1/exams/:uuid
router.get('/:uuid', exams_get);
router.post('/:uuid/answer', checkRole(Users.Roles.Member), exams_saveAnswer);
router.post('/:uuid/finish', checkRole(Users.Roles.Member), exams_finish);
router.get('/:uuid/results', exams_results);
router.post('/:uuid/review/:userUuid', checkRole(Users.Roles.Admin), exams_review);
router.post('/:uuid/regrade/:userUuid', checkRole(Users.Roles.Admin), exams_regrade);

export default router;
