// /api/v1/materials.js
// course materials upload, metadata editing, and file download/preview
import express from 'express';
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

import CONFIG from '../../../../config.js';
import DB from '../../../db.js';
import Users from '../../../users.js';
import { auth, checkRole } from '../../../auth.js';
import { isValidUUID } from '../../../utils.js';

const MATERIALS_DIR = CONFIG.PATH_MATERIALS;
const ALLOWED_MIME_TYPES = Object.freeze({
  '.pdf': 'application/pdf',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.txt': 'text/plain',
  '.cpp': 'text/plain',
});
const PREVIEWABLE_EXTS = new Set(['.pdf', '.txt', '.cpp']);
const OFFICE_ZIP_EXTS = new Set(['.pptx', '.docx']);

const router = express.Router();
const requireAdmin = checkRole(Users.Roles.Admin);

// helper to throw an Error with HTTP status
function createHttpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

// shared error responder for material endpoints
function handleMaterialError(err, res) {
  console.error('[APP]❌/api/v1/materials:>', err.code || err.name || err.message);
  return res.status(err.status || 500).json({
    success: false,
    message: err.status
      ? err.message
      : '教材操作失敗，請確認資料表及伺服器設定',
  });
}

// grab one material by external UUID, hiding unpublished ones from non-admins
async function findMaterialOrThrow(req) {
  const uuid = req.params?.uuid;
  if (!isValidUUID(uuid)) {
    throw createHttpError(400, 'UUID 格式錯誤');
  }

  const [rows] = await DB.query(DB.STMT.materials.get_by_uuid, [uuid]);
  const material = rows[0];
  if (!material || (!material.published && req.user.role !== Users.Roles.Admin)) {
    throw createHttpError(404, '找不到教材');
  }
  return material;
}

// validate and normalize metadata fields for PATCH updates (resolving question_uuid -> internal id)
async function parseMaterialMeta(body = {}) {
  const title = String(body.title || '').trim();
  const chapter = String(body.chapter || '');
  const description = String(body.description || '');
  const sortOrder = Number(body.sort_order || 0);
  const rawQuestionUuid = body.question_uuid ?? null;

  const isInvalid = (
    !title
    || title.length > 255
    || chapter.length > 120
    || description.length > 10000
    || !Number.isInteger(sortOrder)
    || Math.abs(sortOrder) > 100000
    || (rawQuestionUuid !== null && rawQuestionUuid !== '' && !isValidUUID(rawQuestionUuid))
  );
  if (isInvalid) {
    throw createHttpError(400, '教材資訊格式錯誤');
  }

  // convert external question_uuid into internal integer question_id for FK column
  let questionId = null;
  if (rawQuestionUuid) {
    const [qRows] = await DB.query(DB.STMT.questions.resolve_id_by_uuid, [rawQuestionUuid]);
    if (!qRows.length) {
      throw createHttpError(404, '找不到對應的題目');
    }
    questionId = qRows[0].id;
  }

  return [
    title,
    chapter,
    description,
    body.published === true ? 1 : 0,
    sortOrder,
    questionId,
  ];
}

/**
 * List materials (GET /api/v1/materials)
 * Admins get all materials; students only see published ones (UUIDs only).
 * @param {ExpressRequest} req
 * @param {ExpressResponse} res
 * @returns {Promise<void>}
 */
async function materials_list(req, res) {
  try {
    const stmt = req.user.role === Users.Roles.Admin
      ? DB.STMT.materials.get_all
      : DB.STMT.materials.get_published;
    const [rows] = await DB.query(stmt);
    return res.status(200).json({
      success: true,
      data: rows,
    });
  } catch (err) {
    return handleMaterialError(err, res);
  }
}

/**
 * Upload a new material binary file (POST /api/v1/materials?filename=...) - Admin only
 * @param {ExpressRequest} req
 * @param {ExpressResponse} res
 * @returns {Promise<void>}
 */
async function materials_upload(req, res) {
  try {
    const filename = String(req.query?.filename || '');
    const ext = path.extname(filename).toLowerCase();

    // check filename safety, allowed extension, and non-empty binary buffer
    if (
      !ALLOWED_MIME_TYPES[ext]
      || filename.length > 255
      || /[\\/\x00-\x1f]/.test(filename)
      || !Buffer.isBuffer(req.body)
      || !req.body.length
    ) {
      throw createHttpError(400, '不支援的檔案');
    }

    // quick magic-byte check so fake pdf/office files get blocked early
    if (ext === '.pdf' && req.body.subarray(0, 5).toString() !== '%PDF-') {
      throw createHttpError(400, 'PDF 格式錯誤');
    }
    if (OFFICE_ZIP_EXTS.has(ext) && req.body.subarray(0, 2).toString() !== 'PK') {
      throw createHttpError(400, 'Office 格式錯誤');
    }

    const materialUuid = randomUUID();
    const storageKey = randomUUID();
    await fs.mkdir(MATERIALS_DIR, { recursive: true });
    const targetPath = path.join(MATERIALS_DIR, storageKey);
    await fs.writeFile(targetPath, req.body, { flag: 'wx' });

    try {
      await DB.query(DB.STMT.materials.create, [
        materialUuid,
        filename,
        '',
        filename,
        storageKey,
        req.body.length,
      ]);
      return res.status(201)
        .location(`/api/v1/materials/${materialUuid}`)
        .json({
          success: true,
          data: { uuid: materialUuid },
        });
    } catch (dbErr) {
      // clean up uploaded file if DB insert failed
      await fs.unlink(targetPath).catch(() => {});
      throw dbErr;
    }
  } catch (err) {
    return handleMaterialError(err, res);
  }
}

/**
 * Update material metadata (PATCH /api/v1/materials/:uuid) - Admin only
 * @param {ExpressRequest} req
 * @param {ExpressResponse} res
 * @returns {Promise<void>}
 */
async function materials_update(req, res) {
  try {
    const material = await findMaterialOrThrow(req);
    const metaParams = await parseMaterialMeta(req.body);
    await DB.query(DB.STMT.materials.update, [...metaParams, material.id]);
    return res.status(200).json({
      success: true,
      data: true,
    });
  } catch (err) {
    return handleMaterialError(err, res);
  }
}

/**
 * Delete a material and its stored file (DELETE /api/v1/materials/:uuid) - Admin only
 * @param {ExpressRequest} req
 * @param {ExpressResponse} res
 * @returns {Promise<void>}
 */
async function materials_delete(req, res) {
  try {
    const material = await findMaterialOrThrow(req);
    await DB.query(DB.STMT.materials.delete, [material.id]);
    await fs.unlink(path.join(MATERIALS_DIR, material.storage_key)).catch(() => {});
    return res.status(200).json({
      success: true,
      data: true,
    });
  } catch (err) {
    return handleMaterialError(err, res);
  }
}

/**
 * Download or preview material file (GET /api/v1/materials/:uuid/file)
 * @param {ExpressRequest} req
 * @param {ExpressResponse} res
 * @returns {Promise<void>}
 */
async function materials_download(req, res) {
  try {
    const material = await findMaterialOrThrow(req);
    const ext = path.extname(material.filename).toLowerCase();

    // lock down headers so uploaded files cant run scripts in browser
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
      'Content-Security-Policy': "default-src 'none'; sandbox",
    });
    res.type(ALLOWED_MIME_TYPES[ext] || 'application/octet-stream');

    if (req.query?.preview === '1' && PREVIEWABLE_EXTS.has(ext)) {
      res.set('Content-Disposition', 'inline');
    } else {
      res.attachment(material.filename);
    }

    return res.sendFile(path.join(MATERIALS_DIR, material.storage_key));
  } catch (err) {
    return handleMaterialError(err, res);
  }
}

// only teachers (admin) and students (member) can access materials
router.use(auth, (req, res, next) => {
  const allowedRoles = [Users.Roles.Admin, Users.Roles.Member];
  if (req.user && allowedRoles.includes(req.user.role)) {
    return next();
  }
  return res.sendStatus(403);
});

router.route('/')
  .get(materials_list)
  .post(
    requireAdmin,
    express.raw({ type: 'application/octet-stream', limit: '20mb' }),
    materials_upload
  );

router.route('/:uuid')
  .patch(requireAdmin, materials_update)
  .delete(requireAdmin, materials_delete);

router.get('/:uuid/file', materials_download);

export default router;
