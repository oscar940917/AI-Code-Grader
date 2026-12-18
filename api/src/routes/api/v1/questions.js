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
import { auth, checkRole } from '../../../auth.js';
import DB from '../../../db.js';
import { isValidUUID } from '../../../utils.js';
import { exeSB_cpp, normalizeOutput } from '../../../exeSB.js';
// import { UserError, ErrorsCodes } from '../../../errors.js';
// const QUESTIONS_PATH = path.resolve(CONFIG.PATH_ROOT, '../data/questions');

const QUESTION_ASSETS_DIR = CONFIG.PATH_QUESTION_ASSETS;
export const MAX_ASSET_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB
const ALLOWED_IMAGE_MIME_SET = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/gif',
  'image/webp',
]);
const ASSET_EXT_TO_MIME = Object.freeze({
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
});
const ASSET_FILENAME_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|jpg|gif|webp)$/i;
const ASSET_URL_GLOBAL_REGEX = /\/api\/v1\/questions\/assets\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(?:png|jpg|gif|webp))/gi;
export const MAX_BATCH_QUESTIONS = 100;

const question_schema = z.object({
  title: z.string().min(1, { message: "title is required" }),
  description: z.string(),
  is_public: z.boolean().optional(),
  grades: z.object({
    total: z.number().int().nonnegative().default(0),
    rules: z.array(z.string()).default([]),
    rubrics: z.array(z.object({
      name: z.string(),
      score: z.number().nonnegative(),
      visible_to_student: z.boolean().optional(),
    })).optional(),
    grading_rules: z.array(z.object({
      type: z.enum(['ai', 'auto_test']).optional(),
      rule: z.string().optional(),
      name: z.string().optional(),
      points: z.number().nonnegative().optional(),
      score: z.number().nonnegative().optional(),
      visible_to_student: z.boolean().optional(),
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
  }).default({ total: 0, rules: [] })
}); //.strict()

const visibility_schema = z.object({
  is_public: z.boolean({ message: 'is_public 必須為布林值' }),
});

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

// filter grading rubrics/rules for students while strictly preserving true full total score
export function filterGradesForStudent(rawGrades) {
  if (!rawGrades || typeof rawGrades !== 'object') return rawGrades;
  const safeGrades = { ...rawGrades };

  // Compute authoritative full total BEFORE filtering hidden rubrics so denominator never shrinks
  const rawTotal = Number(safeGrades.total);
  let fullTotal = Number.isFinite(rawTotal) && rawTotal >= 0 ? rawTotal : 0;

  if (Array.isArray(safeGrades.rubrics)) {
    const allRubrics = safeGrades.rubrics.map((r) => ({
      name: String(r?.name ?? ''),
      score: Math.max(0, Number(r?.score) || 0),
      visible_to_student: r?.visible_to_student !== false,
    }));
    const fullSum = allRubrics.reduce((sum, r) => sum + r.score, 0);
    if (fullTotal <= 0 && fullSum > 0) {
      fullTotal = fullSum;
    }
    const visibleRubrics = allRubrics.filter((r) => r.visible_to_student !== false);
    safeGrades.rubrics = visibleRubrics;
    // Rebuild legacy rules array from ONLY visible rubrics so hidden rubric text never leaks
    safeGrades.rules = visibleRubrics.map((r) => `${r.name}：${r.score} 分`);
    safeGrades.total = fullTotal;
  }

  if (Array.isArray(safeGrades.grading_rules)) {
    const allGradingRules = safeGrades.grading_rules.map((r) => ({
      ...r,
      visible_to_student: r?.visible_to_student !== false,
    }));
    const fullSum = allGradingRules.reduce((sum, r) => sum + Math.max(0, Number(r?.points ?? r?.score) || 0), 0);
    if (fullTotal <= 0 && fullSum > 0) {
      fullTotal = fullSum;
    }
    safeGrades.grading_rules = allGradingRules.filter((r) => r.visible_to_student !== false);
    safeGrades.total = fullTotal;
  }

  return safeGrades;
}

// extract referenced /api/v1/questions/assets/<uuid>.<ext> filenames from question text & grades
export function extractReferencedAssetFilenames(description, grades) {
  const filenames = new Set();
  const scan = (text) => {
    if (typeof text !== 'string' || !text) return;
    ASSET_URL_GLOBAL_REGEX.lastIndex = 0;
    let m;
    while ((m = ASSET_URL_GLOBAL_REGEX.exec(text)) !== null) {
      if (ASSET_FILENAME_REGEX.test(m[1])) {
        filenames.add(m[1]);
      }
    }
  };
  scan(description);
  if (typeof grades === 'string') {
    scan(grades);
  } else if (grades && typeof grades === 'object') {
    scan(grades.input);
    scan(grades.output);
  }
  return [...filenames];
}

// strip internal integer PK (and hidden tests / hidden rubrics for non-admin users) before sending question out to clients
export function toPublicQuestion(row, { includeHiddenTests = true, includeHiddenRubrics = includeHiddenTests } = {}) {
  const parsedGrades = typeof row.grades === 'string' ? JSON.parse(row.grades) : row.grades;
  let safeGrades = parsedGrades && typeof parsedGrades === 'object' ? { ...parsedGrades } : parsedGrades;
  if (!includeHiddenTests && safeGrades && Array.isArray(safeGrades.tests)) {
    safeGrades.tests = filterPublicQuestionTests(safeGrades.tests);
  }
  if (safeGrades && typeof safeGrades === 'object') {
    if (!includeHiddenRubrics) {
      safeGrades = filterGradesForStudent(safeGrades);
    } else if (Array.isArray(safeGrades.rubrics)) {
      // normalize backward-compatible visible_to_student default (true) for teacher views
      safeGrades.rubrics = safeGrades.rubrics.map((r) => ({
        ...r,
        visible_to_student: r?.visible_to_student !== false,
      }));
    }
  }
  return {
    uuid: row.uuid,
    title: row.title,
    description: row.description,
    grades: safeGrades,
    is_public: row.is_public === undefined ? true : Boolean(row.is_public),
    created_at: row.created_at,
  };
}

// detect true raster image format by magic bytes (strictly rejects SVG / HTML / disguised binaries)
export function detectImageMimeFromMagicBytes(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47
    && buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a
  ) {
    return { mime: 'image/png', ext: '.png' };
  }
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { mime: 'image/jpeg', ext: '.jpg' };
  }
  // GIF87a / GIF89a
  const gifSig = buf.subarray(0, 6).toString('ascii');
  if (gifSig === 'GIF87a' || gifSig === 'GIF89a') {
    return { mime: 'image/gif', ext: '.gif' };
  }
  // WebP: RIFF....WEBP
  if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') {
    return { mime: 'image/webp', ext: '.webp' };
  }
  return null;
}

// zero-dependency multipart/form-data extractor for single image upload (supports FormData field "file" or "image")
export function extractMultipartFileBuffer(rawBuffer, contentType) {
  const boundaryMatch = String(contentType || '').match(/boundary=(?:"([^"]+)"|([^;\s]+))/i);
  if (!boundaryMatch) return null;
  const boundary = boundaryMatch[1] || boundaryMatch[2];
  const delimBuf = Buffer.from(`--${boundary}`, 'latin1');
  const headerSep = Buffer.from('\r\n\r\n', 'latin1');

  let offset = rawBuffer.indexOf(delimBuf);
  while (offset !== -1) {
    let partStart = offset + delimBuf.length;
    // end boundary "--"
    if (rawBuffer[partStart] === 0x2d && rawBuffer[partStart + 1] === 0x2d) break;
    if (rawBuffer[partStart] === 0x0d && rawBuffer[partStart + 1] === 0x0a) partStart += 2;

    const nextDelim = rawBuffer.indexOf(delimBuf, partStart);
    if (nextDelim === -1) break;

    const sepIdx = rawBuffer.indexOf(headerSep, partStart);
    if (sepIdx !== -1 && sepIdx < nextDelim) {
      const headerStr = rawBuffer.subarray(partStart, sepIdx).toString('utf-8');
      const hasFile = /content-disposition:[^\r\n]*(?:filename=|name="(?:file|image)")/i.test(headerStr);
      if (hasFile) {
        let bodyEnd = nextDelim;
        if (bodyEnd >= 2 && rawBuffer[bodyEnd - 2] === 0x0d && rawBuffer[bodyEnd - 1] === 0x0a) {
          bodyEnd -= 2;
        }
        const mimeMatch = headerStr.match(/content-type:\s*([^;\r\n]+)/i);
        return {
          buffer: rawBuffer.subarray(sepIdx + 4, bodyEnd),
          declaredMime: mimeMatch ? mimeMatch[1].trim().toLowerCase() : '',
        };
      }
    }
    offset = nextDelim;
  }
  return null;
}

// normalize grades payload consistently across create, batch & edit (strip blank tests/rubrics and sync rules/total)
export function normalizeQuestionGrades(rawGrades = {}) {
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
        visible_to_student: r?.visible_to_student !== false,
      }))
      .filter((r) => r.name !== '');
    if (cleanedGrades.rubrics.length) {
      cleanedGrades.rules = cleanedGrades.rubrics.map((r) => `${r.name}：${r.score} 分`);
      cleanedGrades.total = cleanedGrades.rubrics.reduce((sum, r) => sum + r.score, 0);
    }
  }
  if (Array.isArray(cleanedGrades.grading_rules)) {
    cleanedGrades.grading_rules = cleanedGrades.grading_rules.map((r) => ({
      ...r,
      visible_to_student: r?.visible_to_student !== false,
    }));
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
    const isPublicFlag = data.is_public === false ? 0 : 1;

    await DB.query(DB.STMT.questions.create, [
      questionUuid,
      cleanedTitle,
      data.description,
      JSON.stringify(cleanedGrades),
      isPublicFlag,
    ]);

    res.setHeader('Location', `/api/v1/questions/${questionUuid}`);
    return res.status(201).json({
      uuid: questionUuid,
      is_public: Boolean(isPublicFlag),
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

    const isAdmin = req.user?.role === Users.Roles.Admin;
    if (!rows[0].is_public && !isAdmin) {
      return res.status(403).json({
        success: false,
        message: '此題目目前僅限考試作答，未開放一般題庫練習',
      });
    }

    return res.status(200).json({
      success: true,
      data: toPublicQuestion(rows[0], { includeHiddenTests: isAdmin })
    });
  } catch (e) {
    if (e.code === 'ENOENT') {
      return res.status(404).end();
    }
    console.error(`[APP]❌/api/v1/questions/${uuid}:>`, e);
    return res.status(500).end();
  }
};

// list questions from DB (newest first, external uuid only; students only see is_public = 1)
async function questions_list(req, res) {
  try {
    const isAdmin = req.user?.role === Users.Roles.Admin;
    const stmt = isAdmin ? DB.STMT.questions.get_all : DB.STMT.questions.get_all_public;
    const [rows] = await DB.query(stmt);
    return res.status(200).json({
      success: true,
      data: rows.map((row) => toPublicQuestion(row, { includeHiddenTests: isAdmin })),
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
    const nextIsPublic = data.is_public === undefined
      ? (existingRows[0].is_public ? 1 : 0)
      : (data.is_public ? 1 : 0);

    const internalId = existingRows[0].id;
    await DB.query(DB.STMT.questions.update, [
      data.title.trim(),
      data.description,
      JSON.stringify(cleanedGrades),
      nextIsPublic,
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

// toggle question visibility between public bank and exam-only (admin only)
export async function questions_updateVisibility(req, res) {
  if (req.user?.role !== Users.Roles.Admin) {
    return res.status(403).json({
      success: false,
      message: '僅教師可切換題目公開狀態',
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
    const data = visibility_schema.parse(req.body);
    const [existingRows] = await DB.query(DB.STMT.questions.resolve_id_and_visibility_by_uuid, [uuid]);
    if (!existingRows.length) {
      return res.status(404).json({
        success: false,
        message: '找不到指定題目',
      });
    }

    const nextFlag = data.is_public ? 1 : 0;
    await DB.query(DB.STMT.questions.update_visibility, [nextFlag, existingRows[0].id]);

    return res.status(200).json({
      success: true,
      uuid,
      data: {
        uuid,
        is_public: Boolean(nextFlag),
      },
    });
  } catch (e) {
    if (e instanceof z.ZodError) {
      return res.status(400).json({
        success: false,
        error: 'Invalid request payload',
        message: 'is_public 必須為布林值',
        details: e.issues ?? e.errors,
      });
    }
    console.error(`[APP]❌/api/v1/questions/${uuid}/visibility:>`, e);
    return res.status(500).json({
      success: false,
      message: '切換題目公開狀態失敗',
    });
  }
}

// upload a raster image asset for rich-text questions (admin only; stores in data/questions/assets/)
export async function questions_uploadAsset(req, res) {
  if (req.user?.role !== Users.Roles.Admin) {
    return res.status(403).json({
      success: false,
      message: '僅教師可上傳題目圖片',
    });
  }

  try {
    if (!Buffer.isBuffer(req.body) || !req.body.length) {
      return res.status(400).json({
        success: false,
        message: '請選擇要上傳的圖片檔案',
      });
    }

    const rawContentTypeHeader = String(req.headers['content-type'] || '');
    const rawContentTypeLower = rawContentTypeHeader.toLowerCase();
    let fileBuffer = req.body;
    let declaredMime = rawContentTypeLower.split(';')[0].trim();

    if (rawContentTypeLower.startsWith('multipart/form-data')) {
      const extracted = extractMultipartFileBuffer(req.body, rawContentTypeHeader);
      if (!extracted || !extracted.buffer.length) {
        return res.status(400).json({
          success: false,
          message: '無法解析 multipart 圖片內容，請確認欄位名稱為 file 或 image',
        });
      }
      fileBuffer = extracted.buffer;
      declaredMime = extracted.declaredMime;
    }

    if (fileBuffer.length > MAX_ASSET_SIZE_BYTES) {
      return res.status(413).json({
        success: false,
        message: '圖片檔案大小不可超過 5 MB',
      });
    }

    if (declaredMime && declaredMime !== 'application/octet-stream' && !ALLOWED_IMAGE_MIME_SET.has(declaredMime)) {
      return res.status(400).json({
        success: false,
        message: '僅支援 PNG、JPEG、GIF 或 WebP 格式的圖片檔案',
      });
    }

    const detected = detectImageMimeFromMagicBytes(fileBuffer);
    if (!detected) {
      return res.status(400).json({
        success: false,
        message: '圖片檔案格式驗證失敗（僅接受合法的 PNG、JPEG、GIF 或 WebP 圖片）',
      });
    }

    await fs.mkdir(QUESTION_ASSETS_DIR, { recursive: true });
    const filename = `${randomUUID()}${detected.ext}`;
    const targetPath = path.join(QUESTION_ASSETS_DIR, filename);
    await fs.writeFile(targetPath, fileBuffer, { flag: 'wx' });

    const publicUrl = `/api/v1/questions/assets/${filename}`;
    res.setHeader('Location', publicUrl);
    return res.status(201).json({
      success: true,
      data: {
        filename,
        url: publicUrl,
        mime_type: detected.mime,
        size_bytes: fileBuffer.length,
      },
    });
  } catch (e) {
    console.error('[APP]❌/api/v1/questions/assets:>', e);
    return res.status(500).json({
      success: false,
      message: '圖片上傳失敗',
    });
  }
}

// serve stored question image asset safely by validated UUID filename (authenticated users)
export async function questions_getAsset(req, res) {
  const filename = String(req.params?.filename || '');
  if (!ASSET_FILENAME_REGEX.test(filename)) {
    return res.status(400).json({
      success: false,
      message: '無效的圖片檔名格式',
    });
  }

  const ext = path.extname(filename).toLowerCase();
  const fullPath = path.join(QUESTION_ASSETS_DIR, filename);
  try {
    await fs.access(fullPath);
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, max-age=86400',
      'Content-Security-Policy': "default-src 'none'; sandbox",
    });
    res.type(ASSET_EXT_TO_MIME[ext] || 'application/octet-stream');
    return res.sendFile(fullPath);
  } catch (e) {
    if (e.code === 'ENOENT') {
      return res.status(404).json({
        success: false,
        message: '找不到指定圖片',
      });
    }
    console.error(`[APP]❌/api/v1/questions/assets/${filename}:>`, e);
    return res.status(500).end();
  }
}
// batch create questions from JSON array with per-item reporting and idempotent duplicate handling (admin only)
export async function questions_batchCreate(req, res) {
  if (req.user?.role !== Users.Roles.Admin) {
    return res.status(403).json({
      success: false,
      message: '僅教師可批量匯入題目',
    });
  }

  try {
    const rawBody = req.body;
    const rawItems = Array.isArray(rawBody)
      ? rawBody
      : (Array.isArray(rawBody?.questions) ? rawBody.questions : null);

    if (!rawItems) {
      return res.status(400).json({
        success: false,
        message: '請提供題目陣列（JSON Array 或 { questions: [...] }）',
      });
    }
    if (!rawItems.length) {
      return res.status(400).json({
        success: false,
        message: '題目清單不可為空',
      });
    }
    if (rawItems.length > MAX_BATCH_QUESTIONS) {
      return res.status(400).json({
        success: false,
        message: `單次批量匯入最多支援 ${MAX_BATCH_QUESTIONS} 題，目前共 ${rawItems.length} 題`,
      });
    }

    const rawPolicy = Array.isArray(rawBody) ? 'skip' : String(rawBody?.on_duplicate || 'skip').trim().toLowerCase();
    const onDuplicate = ['skip', 'overwrite', 'create'].includes(rawPolicy) ? rawPolicy : 'skip';

    const results = [];
    const seenBatchTitles = new Map(); // normalized title -> { uuid, id }
    const summary = {
      total: rawItems.length,
      created: 0,
      updated: 0,
      skipped: 0,
      failed: 0,
    };

    for (let i = 0; i < rawItems.length; i++) {
      const rowIndex = i + 1;
      const rawItem = rawItems[i];
      const fallbackTitle = typeof rawItem?.title === 'string' ? rawItem.title.trim() : '';

      if (!rawItem || typeof rawItem !== 'object' || Array.isArray(rawItem)) {
        summary.failed += 1;
        results.push({
          index: rowIndex,
          title: fallbackTitle || `第 ${rowIndex} 筆`,
          status: 'failed',
          reason: '格式錯誤：每筆題目必須為 JSON 物件',
        });
        continue;
      }

      // Strip any source id/uuid before validation so new items always get fresh UUIDs
      const { id: _ignoreId, uuid: _ignoreUuid, created_at: _ignoreCreated, ...sanitizedItem } = rawItem;
      const parsed = question_schema.safeParse(sanitizedItem);
      if (!parsed.success) {
        const firstIssue = (parsed.error.issues ?? parsed.error.errors ?? [])[0];
        const fieldPath = Array.isArray(firstIssue?.path) && firstIssue.path.length
          ? `${firstIssue.path.join('.')}：`
          : '';
        summary.failed += 1;
        results.push({
          index: rowIndex,
          title: fallbackTitle || `第 ${rowIndex} 筆`,
          status: 'failed',
          reason: `${fieldPath}${firstIssue?.message || '題目欄位格式不符'}`,
        });
        continue;
      }

      const data = parsed.data;
      const cleanedTitle = data.title.trim();
      if (!cleanedTitle) {
        summary.failed += 1;
        results.push({
          index: rowIndex,
          title: `第 ${rowIndex} 筆`,
          status: 'failed',
          reason: '題目標題不可為空白',
        });
        continue;
      }

      const cleanedGrades = normalizeQuestionGrades(data.grades);
      const isPublicFlag = data.is_public === false ? 0 : 1;
      const titleKey = cleanedTitle.toLowerCase();

      try {
        let existingRow = null;
        if (onDuplicate !== 'create') {
          if (seenBatchTitles.has(titleKey)) {
            existingRow = seenBatchTitles.get(titleKey);
          } else {
            const [dupRows] = await DB.query(DB.STMT.questions.get_by_title, [cleanedTitle]);
            if (dupRows.length) {
              existingRow = dupRows[0];
            }
          }
        }

        if (existingRow && onDuplicate === 'skip') {
          summary.skipped += 1;
          results.push({
            index: rowIndex,
            title: cleanedTitle,
            status: 'skipped',
            uuid: existingRow.uuid,
            reason: '題目標題已存在（已略過重複建立）',
          });
          continue;
        }

        if (existingRow && onDuplicate === 'overwrite') {
          await DB.query(DB.STMT.questions.update, [
            cleanedTitle,
            data.description,
            JSON.stringify(cleanedGrades),
            isPublicFlag,
            existingRow.id,
          ]);
          seenBatchTitles.set(titleKey, { id: existingRow.id, uuid: existingRow.uuid });
          summary.updated += 1;
          results.push({
            index: rowIndex,
            title: cleanedTitle,
            status: 'updated',
            uuid: existingRow.uuid,
            reason: '已覆蓋更新既有同名題目',
          });
          continue;
        }

        const questionUuid = randomUUID();
        const [insertRes] = await DB.query(DB.STMT.questions.create, [
          questionUuid,
          cleanedTitle,
          data.description,
          JSON.stringify(cleanedGrades),
          isPublicFlag,
        ]);
        seenBatchTitles.set(titleKey, { id: insertRes?.insertId, uuid: questionUuid });
        summary.created += 1;
        results.push({
          index: rowIndex,
          title: cleanedTitle,
          status: 'created',
          uuid: questionUuid,
        });
      } catch (itemErr) {
        console.error(`[APP]❌/api/v1/questions/batch item #${rowIndex}:>`, itemErr);
        summary.failed += 1;
        results.push({
          index: rowIndex,
          title: cleanedTitle,
          status: 'failed',
          reason: '寫入資料庫時發生錯誤',
        });
      }
    }

    return res.status(200).json({
      success: true,
      on_duplicate: onDuplicate,
      summary,
      results,
    });
  } catch (e) {
    console.error('[APP]❌/api/v1/questions/batch:>', e);
    return res.status(500).json({
      success: false,
      message: '批量建立題目失敗',
    });
  }
}

// delete a bank question by external UUID (admin only; guards exam references, cleans dependent practice records & orphan assets)
export async function questions_delete(req, res) {
  if (req.user?.role !== Users.Roles.Admin) {
    return res.status(403).json({
      success: false,
      message: '僅教師可刪除題目',
    });
  }

  const uuid = req.params?.uuid;
  if (!isValidUUID(uuid)) {
    return res.status(400).json({
      success: false,
      message: '無效的題目 UUID',
    });
  }

  const forceDelete = req.query?.force === 'true' || req.query?.force === '1';

  try {
    const outcome = await DB.transaction(async (tx) => {
      const [rows] = await tx.query(DB.STMT.questions.get_by_uuid, [uuid]);
      if (!rows.length) {
        return { status: 404, body: { success: false, message: '找不到指定題目' } };
      }

      const question = rows[0];
      const questionId = question.id;

      // 1. Block deletion if referenced by any exam (prevent corrupting formal exams)
      const [refExams] = await tx.query(DB.STMT.questions.get_referencing_exams, [questionId]);
      if (refExams.length > 0) {
        const titleList = refExams.slice(0, 3).map((e) => `「${e.title}」`).join('、');
        const moreText = refExams.length > 3 ? ` 等共 ${refExams.length} 場考試` : '';
        return {
          status: 409,
          body: {
            success: false,
            code: 'QUESTION_IN_USE_BY_EXAM',
            exams: refExams.map((e) => ({ uuid: e.uuid, title: e.title })),
            message: `此題目已被考試引用（${titleList}${moreText}），請先自相關考試移除或刪除考試後再刪除題目。`,
          },
        };
      }

      // 2. Check practice submissions & grades FK dependencies
      const [subRows] = await tx.query(DB.STMT.questions.get_submissions_by_question, [questionId]);
      const [gradeCntRows] = await tx.query(DB.STMT.questions.count_grades_by_question, [questionId]);
      const submissionCount = subRows.length;
      const gradeCount = Number(gradeCntRows[0]?.cnt || 0);

      if ((submissionCount > 0 || gradeCount > 0) && !forceDelete) {
        return {
          status: 409,
          body: {
            success: false,
            code: 'QUESTION_HAS_RECORDS',
            requires_force: true,
            submission_count: submissionCount,
            grade_count: gradeCount,
            message: `此題目已有 ${submissionCount} 筆學生作答紀錄與 ${gradeCount} 筆成績紀錄，若確定刪除將會一併清除相關紀錄。`,
          },
        };
      }

      // 3. Identify question image assets that are not shared by any other question
      const candidateAssets = extractReferencedAssetFilenames(question.description, question.grades);
      const orphanAssets = [];
      for (const filename of candidateAssets) {
        const pattern = `%/api/v1/questions/assets/${filename}%`;
        const [refRows] = await tx.query(DB.STMT.questions.count_other_asset_refs, [
          questionId,
          pattern,
          pattern,
        ]);
        if (Number(refRows[0]?.cnt || 0) === 0) {
          orphanAssets.push(filename);
        }
      }

      // 4. Safely remove dependent grades & submissions first, then delete the question
      if (gradeCount > 0) {
        await tx.query(DB.STMT.questions.delete_grades_by_question, [questionId]);
      }
      if (submissionCount > 0) {
        await tx.query(DB.STMT.questions.delete_submissions_by_question, [questionId]);
      }
      await tx.query(DB.STMT.questions.delete, [questionId]);

      return {
        status: 200,
        body: {
          success: true,
          uuid,
          title: question.title,
          deleted_submissions: submissionCount,
          deleted_grades: gradeCount,
          cleaned_assets: orphanAssets.length,
          message: `已成功刪除題目「${question.title}」`,
        },
        submissionFiles: subRows.map((s) => s.file_path).filter(Boolean),
        orphanAssets,
      };
    });

    if (outcome.status !== 200) {
      return res.status(outcome.status).json(outcome.body);
    }

    // Best-effort disk cleanup AFTER DB commit (never fail API response if file already gone)
    for (const fileUuid of outcome.submissionFiles || []) {
      const subPath = path.join(CONFIG.PATH_SBM, `${fileUuid}.cpp`);
      await fs.unlink(subPath).catch(() => {});
    }
    for (const filename of outcome.orphanAssets || []) {
      if (!ASSET_FILENAME_REGEX.test(filename)) continue;
      const assetPath = path.join(QUESTION_ASSETS_DIR, filename);
      await fs.unlink(assetPath).catch(() => {});
    }

    return res.status(200).json(outcome.body);
  } catch (e) {
    if (e?.code === 'ER_ROW_IS_REFERENCED_2' || e?.code === 'ER_ROW_IS_REFERENCED') {
      return res.status(409).json({
        success: false,
        code: 'QUESTION_REFERENCED',
        message: '此題目仍有關聯資料，無法直接刪除',
      });
    }
    console.error(`[APP]❌DELETE /api/v1/questions/${uuid}:>`, e);
    return res.status(500).json({
      success: false,
      message: '刪除題目失敗，請稍後再試',
    });
  }
}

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
    if (!rows[0].is_public && req.user?.role !== Users.Roles.Admin) {
      return res.status(403).json({
        success: false,
        message: '此題目目前僅限考試作答，未開放一般題庫練習',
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

// raw body middleware for image asset upload (6mb envelope; strict 5mb file check inside handler)
const rawAssetUploadMiddleware = express.raw({
  type: () => true,
  limit: '6mb',
});

function handleAssetUploadBodyError(err, req, res, next) {
  if (err?.type === 'entity.too.large' || err?.status === 413) {
    return res.status(413).json({
      success: false,
      message: '圖片檔案大小不可超過 5 MB',
    });
  }
  return next(err);
}

// auth
router.use(auth);
// create & list
router.route('/')
  .get(questions_list)
  .post(questions_create);
// batch import questions from JSON (MUST be registered before /:uuid)
router.post('/batch', checkRole(Users.Roles.Admin), questions_batchCreate);
// question rich-text image assets (MUST be registered before /:uuid)
router.post(
  '/assets',
  checkRole(Users.Roles.Admin),
  rawAssetUploadMiddleware,
  handleAssetUploadBodyError,
  questions_uploadAsset
);
router.get('/assets/:filename', questions_getAsset);
// /:uuid/visibility (admin toggle between public bank & exam-only)
router.patch('/:uuid/visibility', questions_updateVisibility);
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
