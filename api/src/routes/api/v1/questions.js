// /api/v1/questions.js
// questions
import path from 'path';
import fs from 'fs/promises';
import express from 'express';
import { randomUUID } from 'node:crypto';
// import jwt from 'jsonwebtoken';
import { z } from 'zod';

import CONFIG from '../../../../config.js';
import Users from '../../../users.js';
import { auth } from '../../../auth.js';
import DB from '../../../db.js';
import { isValidUUID } from '../../../utils.js';
import { exeSB_cpp, normalizeOutput } from '../../../exeSB.js';
// import { UserError, ErrorsCodes } from '../../../errors.js';
// const QUESTIONS_PATH = path.resolve(CONFIG.PATH_ROOT, '../data/questions');

const question_schema = z.object({
  title: z.string().min(1, { message: "title is required" }),
  description: z.string(),
  grades: z.object({
    total: z.number().int().nonnegative(),
    rules: z.array(z.string()).default([]),
    rubrics: z.array(z.object({
      name: z.string(),
      score: z.number().nonnegative(),
    })).optional(),
    input: z.string().max(10000).optional(),
    output: z.string().max(10000).optional(),
    tests: z.array(z.object({
      input: z.string().default(''),
      output: z.string().default(''),
      hidden: z.boolean().optional(),
    })).optional(),
    chapter: z.string().max(100).optional(),
    difficulty: z.string().max(30).optional(),
    keywords: z.string().max(500).optional(),
  })
  // grades: z.object({
    // score: z.number().min(0, {message: "score must be positive"}),
    // conditions: z.any()
  // })
}); //.strict()

export const MAX_CUSTOM_TEST_CASES = 5;
export const MAX_CUSTOM_TEST_TEXT_LENGTH = 2000;
export const MAX_RUN_CODE_LENGTH = 50000;

export const question_run_schema = z.object({
  code: z.string().min(1, { message: '程式碼不可為空' }).max(MAX_RUN_CODE_LENGTH, { message: '程式碼超過長度上限' }),
  mode: z.enum(['default', 'custom']).default('default'),
  custom_tests: z.array(z.object({
    stdin: z.string().max(MAX_CUSTOM_TEST_TEXT_LENGTH, { message: '單筆輸入超過長度上限' }).default(''),
    expected_output: z.string().max(MAX_CUSTOM_TEST_TEXT_LENGTH, { message: '單筆預期輸出超過長度上限' }).optional().default(''),
  })).max(MAX_CUSTOM_TEST_CASES, { message: `自訂測資最多僅能輸入 ${MAX_CUSTOM_TEST_CASES} 組` }).optional().default([]),
});

const router = express.Router();

// strictly return only public (non-hidden) test cases for preview/student sandbox execution
export function filterPublicQuestionTests(tests) {
  if (!Array.isArray(tests)) return [];
  return tests
    .filter((t) => t && !t.hidden)
    .map((t) => ({
      input: String(t.input ?? ''),
      output: String(t.output ?? ''),
      hidden: false,
    }));
}

// strip internal integer PK (and hidden tests for non-admin users) before sending question out to clients
export function toPublicQuestion(row, { includeHiddenTests = true } = {}) {
  const parsedGrades = typeof row.grades === 'string' ? JSON.parse(row.grades) : row.grades;
  let safeGrades = parsedGrades && typeof parsedGrades === 'object' ? { ...parsedGrades } : parsedGrades;
  if (!includeHiddenTests && safeGrades && Array.isArray(safeGrades.tests)) {
    safeGrades.tests = filterPublicQuestionTests(safeGrades.tests);
  }
  return {
    uuid: row.uuid,
    title: row.title,
    description: row.description,
    grades: safeGrades,
    created_at: row.created_at,
  };
}

// normalize grades payload consistently across create & edit (strip blank tests/rubrics and sync rules/total)
function normalizeQuestionGrades(rawGrades = {}) {
  const cleanedGrades = { ...rawGrades };
  if (Array.isArray(cleanedGrades.tests)) {
    cleanedGrades.tests = cleanedGrades.tests
      .map((t) => ({
        input: String(t?.input ?? ''),
        output: String(t?.output ?? ''),
        hidden: Boolean(t?.hidden),
      }))
      .filter((t) => t.input.trim() !== '' || t.output.trim() !== '');
  }
  if (Array.isArray(cleanedGrades.rubrics)) {
    cleanedGrades.rubrics = cleanedGrades.rubrics
      .map((r) => ({
        name: String(r?.name ?? '').trim(),
        score: Math.max(0, Math.round(Number(r?.score) || 0)),
      }))
      .filter((r) => r.name !== '');
    if (cleanedGrades.rubrics.length) {
      cleanedGrades.rules = cleanedGrades.rubrics.map((r) => `${r.name}：${r.score} 分`);
      cleanedGrades.total = cleanedGrades.rubrics.reduce((sum, r) => sum + r.score, 0);
    }
  }
  return cleanedGrades;
}

async function questions_create(req, res) {
  try {
    // check roles here
    if (req.user?.role != Users.Roles.Admin) {
      return res.status(403).end();
    }

    const data = question_schema.parse(req.body);
    const cleanedTitle = data.title.trim();
    if (!cleanedTitle) {
      return res.status(400).json({
        success: false,
        error: 'Invalid request payload',
        message: '題目標題不可為空',
      });
    }
    const cleanedGrades = normalizeQuestionGrades(data.grades);
    const questionUuid = randomUUID();

    await DB.query(DB.STMT.questions.create, [
      questionUuid,
      cleanedTitle,
      data.description,
      JSON.stringify(cleanedGrades)
    ]);

    /*
    // save into db, and get id
    await fs.mkdir(QUESTIONS_PATH, { recursive: true });
    let id = 0;
    let file_path = '';
    while (true) {  // w
      file_path = path.join(QUESTIONS_PATH, `${id}.json`);
      try {
        await fs.writeFile(
          file_path,
          JSON.stringify(data, null, 2),
          { flag: 'wx', encoding: 'utf-8' }
        );
        break;
      } catch (e) {
        if (e.code === 'EEXIST') {
          ++id;
          continue;
        }
        throw e;
      }
    }
    */

    res.setHeader('Location', `/api/v1/questions/${questionUuid}`);
    return res.status(201).json({
      uuid: questionUuid,
      success: true
    });
  } catch (e) {
    if (e instanceof z.ZodError) {
      return res.status(400).json({
        success: false,
        error: "Invalid request payload",
        details: e.issues ?? e.errors
      });
    }
    console.error(`[APP]❌/api/v1/questions:>`, e);
    return res.status(500).end();
  }
};

async function questions_get(req, res) {
  const uuid = req.params?.uuid;
  try {
    if (!isValidUUID(uuid)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid question UUID.'
      });
    }

    const [rows] = await DB.query(DB.STMT.questions.get_by_uuid, [uuid]);
    if (!rows.length) {
      // Not Found
      return res.status(404).json({
        success: false,
        message: 'Question Not Found.'
      });
    }

    const includeHiddenTests = req.user?.role === Users.Roles.Admin;
    return res.status(200).json({
      success: true,
      data: toPublicQuestion(rows[0], { includeHiddenTests })
    });
  } catch (e) {
    if (e.code === 'ENOENT') {
      return res.status(404).end();
    }
    console.error(`[APP]❌/api/v1/questions/${uuid}:>`, e);
    return res.status(500).end();
  }
};

// list all questions from DB (newest first, external uuid only)
async function questions_list(req, res) {
  try {
    const [rows] = await DB.query(DB.STMT.questions.get_all);
    const includeHiddenTests = req.user?.role === Users.Roles.Admin;
    return res.status(200).json({
      success: true,
      data: rows.map((row) => toPublicQuestion(row, { includeHiddenTests })),
    });
  } catch (e) {
    console.error(`[APP]❌/api/v1/questions:>`, e);
    return res.status(500).json({
      success: false,
      message: '題庫載入失敗',
    });
  }
};
// update an existing bank question by external UUID (admin only)
async function questions_edit(req, res) {
  if (req.user?.role !== Users.Roles.Admin) {
    return res.status(403).json({
      success: false,
      message: '僅教師可更新題目',
    });
  }

  const uuid = req.params?.uuid;
  if (!isValidUUID(uuid)) {
    return res.status(400).json({
      success: false,
      message: 'Invalid question UUID.',
    });
  }

  try {
    const data = question_schema.parse(req.body);
    const [existingRows] = await DB.query(DB.STMT.questions.get_by_uuid, [uuid]);
    if (!existingRows.length) {
      return res.status(404).json({
        success: false,
        message: 'Question Not Found.',
      });
    }

    // clean up empty test rows and keep rubrics/rules in sync
    const cleanedGrades = normalizeQuestionGrades(data.grades);

    const internalId = existingRows[0].id;
    await DB.query(DB.STMT.questions.update, [
      data.title.trim(),
      data.description,
      JSON.stringify(cleanedGrades),
      internalId,
    ]);

    const [updatedRows] = await DB.query(DB.STMT.questions.get, [internalId]);
    return res.status(200).json({
      success: true,
      uuid,
      data: toPublicQuestion(updatedRows[0]),
    });
  } catch (e) {
    if (e instanceof z.ZodError) {
      return res.status(400).json({
        success: false,
        error: 'Invalid request payload',
        details: e.issues ?? e.errors,
      });
    }
    console.error(`[APP]❌/api/v1/questions/${uuid}:>`, e);
    return res.status(500).json({
      success: false,
      message: '更新題目失敗',
    });
  }
};
async function questions_delete(req, res) { };

// sandbox dry-run endpoint for practice & teacher preview (Compile Once, Run Many; never writes grades/submissions)
export async function questions_run(req, res) {
  const allowedRoles = [Users.Roles.Admin, Users.Roles.Member];
  if (!req.user || !allowedRoles.includes(req.user.role)) {
    return res.status(403).json({
      success: false,
      message: '僅學生與教師可使用沙盒試跑功能',
    });
  }

  const uuid = req.params?.uuid;
  if (!isValidUUID(uuid)) {
    return res.status(400).json({
      success: false,
      message: '無效的題目 UUID',
    });
  }

  try {
    const data = question_run_schema.parse(req.body);
    if (!data.code.trim()) {
      return res.status(400).json({
        success: false,
        message: '程式碼不可為空白',
      });
    }

    const [rows] = await DB.query(DB.STMT.questions.get_by_uuid, [uuid]);
    if (!rows.length) {
      return res.status(404).json({
        success: false,
        message: '找不到指定題目',
      });
    }

    const rawGrades = typeof rows[0].grades === 'string'
      ? JSON.parse(rows[0].grades)
      : (rows[0].grades || {});

    let casesToRun = [];
    if (data.mode === 'default') {
      // strictly never execute hidden test cases in dry-run preview
      const publicTests = filterPublicQuestionTests(rawGrades.tests);
      if (!publicTests.length) {
        return res.status(400).json({
          success: false,
          message: '此題目尚未設定公開範例測資，請切換至「自訂測資」進行測試',
        });
      }
      casesToRun = publicTests.map((t) => ({
        input: t.input,
        output: t.output,
        checkExpected: true,
      }));
    } else {
      if (!data.custom_tests.length) {
        return res.status(400).json({
          success: false,
          message: '請至少填寫 1 組自訂測資',
        });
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
  } catch (e) {
    if (e instanceof z.ZodError) {
      const firstIssue = (e.issues ?? e.errors ?? [])[0];
      return res.status(400).json({
        success: false,
        error: 'Invalid request payload',
        message: firstIssue?.message || '測資請求格式不正確',
        details: e.issues ?? e.errors,
      });
    }
    console.error(`[APP]❌/api/v1/questions/${uuid}/run:>`, e);
    return res.status(500).json({
      success: false,
      message: '沙盒試跑發生伺服器錯誤',
    });
  }
}

// auth
router.use(auth);
// create & list
router.route('/')
  .get(questions_list)
  .post(questions_create);
// /:uuid/run (sandbox dry-run preview; student & teacher)
router.post('/:uuid/run', questions_run);
// /:uuid
router.route('/:uuid')
  .get(questions_get)       // get
  .put(questions_edit)      // edit
  .patch(questions_edit)    // edit
  .delete(questions_delete) // delete
  ;


export default router;
