// /api/v1/grades.js
// //
import express from 'express';
import fs from 'fs/promises';
import path from 'path';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
// import jwt from 'jsonwebtoken';

import CONFIG from '../../../../config.js';
import Users from '../../../users.js';
import { auth, checkRole } from '../../../auth.js';
import DB from '../../../db.js';
import { isValidUUID } from '../../../utils.js';
// import { UserError, ErrorsCodes } from '../../../errors.js';

// Default limit applied when offset is provided without an explicit limit
const DEFAULT_LIMIT = 100;

// Validation schema for listing grades via query parameters (UUIDs only)
const query_grades_schema = z.object({
  user_uuid: z.string()
    .uuid('user_uuid must be a valid UUID')
    .optional(),
  question_uuid: z.string()
    .uuid('question_uuid must be a valid UUID')
    .optional(),
  exam_uuid: z.string()
    .uuid('exam_uuid must be a valid UUID')
    .optional(),
  include_exams: z.enum(['0', '1', 'true', 'false']).optional(),
  limit: z.string()
    .regex(/^[1-9]\d*$/, 'limit must be a positive integer')
    .transform(Number)
    .pipe(z.number().int().min(1).max(100))
    .optional(),
  offset: z.string()
    .regex(/^\d+$/, 'offset must be a non-negative integer')
    .transform(Number)
    .pipe(z.number().int().min(0).max(Number.MAX_SAFE_INTEGER))
    .optional(),
});

// Validation schema for creating or fully replacing a grade record
const grade_create_schema = z.object({
  user_uuid: z.string().uuid('user_uuid must be a valid UUID'),
  question_uuid: z.string().uuid('question_uuid must be a valid UUID'),
  score: z.number().int('score must be an integer').min(0, 'score must be non-negative'),
  comment: z.string().max(2000, 'comment must be at most 2000 characters').optional(),
});

// Validation schema for partially updating a grade record
const grade_patch_schema = z.object({
  user_uuid: z.string().uuid('user_uuid must be a valid UUID').optional(),
  question_uuid: z.string().uuid('question_uuid must be a valid UUID').optional(),
  score: z.number().int('score must be an integer').min(0, 'score must be non-negative').optional(),
  comment: z.string().max(2000, 'comment must be at most 2000 characters').optional(),
}).refine(
  (data) =>
    data.user_uuid !== undefined
    || data.question_uuid !== undefined
    || data.score !== undefined
    || data.comment !== undefined,
  'At least one field (user_uuid, question_uuid, score, or comment) must be provided'
);

const router = express.Router();

// resolve effective max score for a bank question (falls back to 100 for legacy total=0 questions)
function resolveQuestionMaxScore(rawGrades) {
  let parsed = rawGrades;
  if (typeof parsed === 'string') {
    try {
      parsed = JSON.parse(parsed);
    } catch {
      parsed = null;
    }
  }
  const total = Number(parsed?.total);
  if (Number.isFinite(total) && total > 0) return total;
  if (Array.isArray(parsed?.rubrics) && parsed.rubrics.length) {
    const sum = parsed.rubrics.reduce((acc, r) => acc + Math.max(0, Number(r?.score) || 0), 0);
    if (Number.isFinite(sum) && sum > 0) return sum;
  }
  return 100;
}

// project only public UUID fields (strip internal id/user_id/question_id)
function toPublicGrade(row) {
  return {
    uuid: row.uuid,
    source: 'question_grade',
    status: 'confirmed',
    exam_uuid: null,
    exam_title: null,
    user_uuid: row.user_uuid,
    username: row.username,
    question_uuid: row.question_uuid,
    question_title: row.question_title,
    submission_uuid: row.submission_uuid ?? null,
    score: row.score,
    max_score: resolveQuestionMaxScore(row.question_grades),
    comment: row.comment ?? '',
    created_at: row.created_at,
    updated_at: row.updated_at ?? row.created_at,
  };
}

function parseAttemptResult(raw) {
  if (!raw) return null;
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }
  return typeof raw === 'object' ? raw : null;
}

function resolveExamMaxScore(row, parsedResult) {
  const fromQuestions = Number(row.exam_max_score);
  if (Number.isFinite(fromQuestions) && fromQuestions > 0) return fromQuestions;
  const fromResultTotal = Number(parsedResult?.maxScore ?? parsedResult?.max_score);
  if (Number.isFinite(fromResultTotal) && fromResultTotal > 0) return fromResultTotal;
  const qs = Array.isArray(parsedResult?.questions) ? parsedResult.questions : [];
  if (qs.length) {
    const sum = qs.reduce((acc, q) => acc + Math.max(0, Number(q?.maxScore ?? q?.points ?? 0) || 0), 0);
    if (Number.isFinite(sum) && sum > 0) return sum;
  }
  return 100;
}

function buildExamAttemptComment(row, parsedResult) {
  const status = String(row.status || 'draft');
  if (status === 'draft') return '作答中（尚未交卷）';
  if (status === 'queued') return '已交卷，排隊等待 AI 評分';
  if (status === 'grading') return 'AI 評分進行中';
  if (status === 'failed') {
    const errText = String(parsedResult?.error || parsedResult?.message || '').trim();
    return errText ? `評分異常：${errText.slice(0, 160)}` : '評分異常，請至考試統計或 AI 複核頁檢視';
  }
  if (status === 'review') return 'AI 評分待教師複核確認';
  if (parsedResult && typeof parsedResult.comment === 'string' && parsedResult.comment.trim()) {
    return parsedResult.comment.trim();
  }
  if (parsedResult?.manual || parsedResult?.reviewedBy || parsedResult?.confirmedBy) {
    return '正式考試（教師複核定案）';
  }
  return '正式考試（已確認出分）';
}

// project only public UUID fields for formal exam_attempts (strip internal IDs)
function toPublicExamGrade(row) {
  const parsed = parseAttemptResult(row.result);
  const maxScore = resolveExamMaxScore(row, parsed);
  const rawScore = row.score === null || row.score === undefined ? null : Number(row.score);
  const examTitle = row.exam_title ?? '（已刪除測驗）';
  return {
    uuid: row.uuid,
    source: 'exam_attempt',
    status: row.status || 'draft',
    exam_uuid: row.exam_uuid ?? null,
    exam_title: examTitle,
    user_uuid: row.user_uuid ?? null,
    username: row.username ?? '（未知學生）',
    question_uuid: null,
    question_title: examTitle,
    question_count: Number(row.question_count || 0),
    submission_uuid: null,
    score: Number.isFinite(rawScore) ? rawScore : null,
    max_score: maxScore,
    comment: buildExamAttemptComment(row, parsed),
    created_at: row.created_at,
    updated_at: row.updated_at ?? row.created_at,
  };
}

// resolve external question UUID to internal integer id (returns null if missing)
async function resolveQuestionId(questionUuid) {
  const [rows] = await DB.query(DB.STMT.questions.resolve_id_by_uuid, [questionUuid]);
  return rows.length ? rows[0].id : null;
}

// resolve external exam UUID to internal integer id (returns null if missing)
async function resolveExamId(examUuid) {
  const [rows] = await DB.query(DB.STMT.exams.resolve_id_by_uuid, [examUuid]);
  return rows.length ? rows[0].id : null;
}

/**
 * Map MySQL duplicate key and foreign key constraint errors to HTTP responses
 * @param {any} e - Caught database error
 * @param {ExpressResponse} res - Express response
 * @returns {boolean} True if error was handled
 */
function handleDbConstraintError(e, res) {
  if (e?.code === 'ER_DUP_ENTRY') {
    res.status(409).json({
      success: false,
      message: 'Grade already exists for this user and question',
    });
    return true;
  }
  if (e?.code === 'ER_NO_REFERENCED_ROW_2' || e?.code === 'ER_NO_REFERENCED_ROW') {
    const msg = e.sqlMessage?.toLowerCase() ?? '';
    let message = 'Referenced user or question not found';
    if (msg.includes('user')) {
      message = 'Referenced user not found';
    } else if (msg.includes('question') || msg.includes('quetion')) {
      message = 'Referenced question not found';
    }
    res.status(404).json({
      success: false,
      message,
    });
    return true;
  }
  return false;
}

/**
 * List grades (GET /api/v1/grades)
 * Admins can list all grades and filter by user_uuid/question_uuid.
 * Members can only list their own grades.
 * @param {ExpressRequest} req
 * @param {ExpressResponse} res
 * @returns {Promise<void>}
 */
async function grades_list(req, res) {
  try {
    const query = query_grades_schema.parse(req.query);
    const isAdmin = req.user?.role === Users.Roles.Admin;
    const includeExams = query.include_exams === '1'
      || query.include_exams === 'true'
      || query.exam_uuid !== undefined;

    let scopedUserId = null;
    if (!isAdmin) {
      // Prevent non-admin users from querying other users' grades
      if (query.user_uuid !== undefined && query.user_uuid !== req.user.uuid) {
        return res.status(403).json({
          success: false,
          message: 'Forbidden: You can only view your own grades',
        });
      }
      scopedUserId = req.user._id;
    } else if (query.user_uuid !== undefined) {
      scopedUserId = await Users.resolveIdByUuid(query.user_uuid);
      if (scopedUserId === null) {
        return res.status(200).json({ success: true, count: 0, data: [] });
      }
    }

    let targetQuestionId = null;
    if (query.question_uuid !== undefined) {
      targetQuestionId = await resolveQuestionId(query.question_uuid);
      if (targetQuestionId === null) {
        return res.status(200).json({ success: true, count: 0, data: [] });
      }
    }

    let targetExamId = null;
    if (query.exam_uuid !== undefined) {
      targetExamId = await resolveExamId(query.exam_uuid);
      if (targetExamId === null) {
        return res.status(200).json({ success: true, count: 0, data: [] });
      }
    }

    // Legacy / default behavior: return bank question grades only
    if (!includeExams) {
      const conditions = [];
      const params = [];
      if (scopedUserId !== null) {
        conditions.push('g.user_id = ?');
        params.push(scopedUserId);
      }
      if (targetQuestionId !== null) {
        conditions.push('g.question_id = ?');
        params.push(targetQuestionId);
      }

      let sql = DB.STMT.grades.get_all_base;
      if (conditions.length > 0) {
        sql += ` WHERE ${conditions.join(' AND ')}`;
      }
      sql += ' ORDER BY g.id DESC';

      // Append validated integer pagination literals to avoid mysql2 prepared-statement LIMIT issues
      if (query.limit !== undefined || query.offset !== undefined) {
        const limit = query.limit ?? DEFAULT_LIMIT;
        sql += ` LIMIT ${limit}`;
        if (query.offset !== undefined) {
          sql += ` OFFSET ${query.offset}`;
        }
      }

      const [rows] = await DB.query(sql, params);
      return res.status(200).json({
        success: true,
        count: rows.length,
        data: rows.map(toPublicGrade),
      });
    }

    // Unified mode (include_exams=1): combine bank grades + all formal exam_attempts (safe LEFT JOIN, no hidden LIMIT)
    let questionGradeItems = [];
    if (targetExamId === null) {
      const gConds = [];
      const gParams = [];
      if (scopedUserId !== null) {
        gConds.push('g.user_id = ?');
        gParams.push(scopedUserId);
      }
      if (targetQuestionId !== null) {
        gConds.push('g.question_id = ?');
        gParams.push(targetQuestionId);
      }
      let gSql = DB.STMT.grades.get_all_base;
      if (gConds.length > 0) {
        gSql += ` WHERE ${gConds.join(' AND ')}`;
      }
      gSql += ' ORDER BY g.updated_at DESC, g.id DESC';
      const [gRows] = await DB.query(gSql, gParams);
      questionGradeItems = gRows.map(toPublicGrade);
    }

    const eConds = [];
    const eParams = [];
    if (scopedUserId !== null) {
      eConds.push('a.user_id = ?');
      eParams.push(scopedUserId);
    }
    if (targetExamId !== null) {
      eConds.push('a.exam_id = ?');
      eParams.push(targetExamId);
    }
    if (targetQuestionId !== null) {
      eConds.push('EXISTS (SELECT 1 FROM exam_questions eq WHERE eq.exam_id = a.exam_id AND eq.question_id = ?)');
      eParams.push(targetQuestionId);
    }
    let eSql = DB.STMT.grades.get_exam_attempts_base;
    if (eConds.length > 0) {
      eSql += ` WHERE ${eConds.join(' AND ')}`;
    }
    eSql += ' ORDER BY a.updated_at DESC, a.id DESC';
    const [eRows] = await DB.query(eSql, eParams);
    const examGradeItems = eRows.map(toPublicExamGrade);

    const combined = [...examGradeItems, ...questionGradeItems].sort((a, b) => {
      const ta = new Date(a.updated_at || a.created_at || 0).getTime();
      const tb = new Date(b.updated_at || b.created_at || 0).getTime();
      return tb - ta;
    });

    let resultItems = combined;
    if (query.limit !== undefined || query.offset !== undefined) {
      const offset = query.offset ?? 0;
      const limit = query.limit ?? DEFAULT_LIMIT;
      resultItems = combined.slice(offset, offset + limit);
    }

    return res.status(200).json({
      success: true,
      count: resultItems.length,
      total_count: combined.length,
      question_grades_count: questionGradeItems.length,
      exam_grades_count: examGradeItems.length,
      data: resultItems,
    });
  } catch (e) {
    if (e instanceof z.ZodError) {
      return res.status(400).json({
        success: false,
        error: 'Invalid query parameters',
        details: e.issues ?? e.errors,
      });
    }
    console.error(`[APP]❌/api/v1/grades:>`, e);
    return res.status(500).json({
      success: false,
      error: 'Internal Server Error',
    });
  }
};

/**
 * Create a new grade record (POST /api/v1/grades)
 * @param {ExpressRequest} req
 * @param {ExpressResponse} res
 * @returns {Promise<void>}
 */
async function grades_create(req, res) {
  try {
    const data = grade_create_schema.parse(req.body);

    // translate external UUIDs to internal integer IDs at DAL boundary
    const userId = await Users.resolveIdByUuid(data.user_uuid);
    if (userId === null) {
      return res.status(404).json({
        success: false,
        message: 'Referenced user not found',
      });
    }
    const questionId = await resolveQuestionId(data.question_uuid);
    if (questionId === null) {
      return res.status(404).json({
        success: false,
        message: 'Referenced question not found',
      });
    }

    const gradeUuid = randomUUID();
    const [result] = await DB.query(DB.STMT.grades.create, [
      gradeUuid,
      userId,
      questionId,
      data.score,
      data.comment ?? '',
    ]);

    const [rows] = await DB.query(DB.STMT.grades.get_by_id, [result.insertId]);

    return res.status(201)
      .location(`/api/v1/grades/${gradeUuid}`)
      .json({
        success: true,
        uuid: gradeUuid,
        data: toPublicGrade(rows[0]),
      });
  } catch (e) {
    if (e instanceof z.ZodError) {
      return res.status(400).json({
        success: false,
        error: 'Invalid request payload',
        details: e.issues ?? e.errors,
      });
    }
    if (handleDbConstraintError(e, res)) return;
    console.error(`[APP]❌/api/v1/grades:>`, e);
    return res.status(500).json({
      success: false,
      error: 'Internal Server Error',
    });
  }
};

/**
 * Get a single grade by UUID (GET /api/v1/grades/:uuid)
 * @param {ExpressRequest} req
 * @param {ExpressResponse} res
 * @returns {Promise<void>}
 */
async function grades_get(req, res) {
  try {
    const uuid = req.params?.uuid;
    if (!isValidUUID(uuid)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid grade UUID',
      });
    }

    const [rows] = await DB.query(DB.STMT.grades.get_by_uuid, [uuid]);
    if (!rows.length) {
      return res.status(404).json({
        success: false,
        message: 'Grade Not Found',
      });
    }

    const grade = rows[0];
    // Enforce resource ownership for non-admin users using internal user_id
    if (
      req.user?.role !== Users.Roles.Admin
      &&
      grade.user_id !== req.user?._id
    ) {
      return res.status(403).json({
        success: false,
        message: 'Forbidden: You do not have permission to view this grade',
      });
    }

    return res.status(200).json({
      success: true,
      data: toPublicGrade(grade),
    });
  } catch (e) {
    console.error(`[APP]❌/api/v1/grades/${req.params?.uuid}:>`, e);
    return res.status(500).json({
      success: false,
      error: 'Internal Server Error',
    });
  }
};

/**
 * Fully replace an existing grade record (PUT /api/v1/grades/:uuid)
 * @param {ExpressRequest} req
 * @param {ExpressResponse} res
 * @returns {Promise<void>}
 */
async function grades_replace(req, res) {
  try {
    const uuid = req.params?.uuid;
    if (!isValidUUID(uuid)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid grade UUID',
      });
    }

    const data = grade_create_schema.parse(req.body);

    // Ensure the target grade exists before replacing
    const [existingRows] = await DB.query(DB.STMT.grades.get_by_uuid, [uuid]);
    if (!existingRows.length) {
      return res.status(404).json({
        success: false,
        message: 'Grade Not Found',
      });
    }

    const userId = await Users.resolveIdByUuid(data.user_uuid);
    if (userId === null) {
      return res.status(404).json({
        success: false,
        message: 'Referenced user not found',
      });
    }
    const questionId = await resolveQuestionId(data.question_uuid);
    if (questionId === null) {
      return res.status(404).json({
        success: false,
        message: 'Referenced question not found',
      });
    }

    const existing = existingRows[0];
    await DB.query(DB.STMT.grades.update, [
      userId,
      questionId,
      data.score,
      data.comment ?? '',
      existing.id,
    ]);

    const [updatedRows] = await DB.query(DB.STMT.grades.get_by_id, [existing.id]);
    return res.status(200).json({
      success: true,
      data: toPublicGrade(updatedRows[0]),
    });
  } catch (e) {
    if (e instanceof z.ZodError) {
      return res.status(400).json({
        success: false,
        error: 'Invalid request payload',
        details: e.issues ?? e.errors,
      });
    }
    if (handleDbConstraintError(e, res)) return;
    console.error(`[APP]❌/api/v1/grades/${req.params?.uuid}:>`, e);
    return res.status(500).json({
      success: false,
      error: 'Internal Server Error',
    });
  }
};

/**
 * Partially update an existing grade record (PATCH /api/v1/grades/:uuid)
 * @param {ExpressRequest} req
 * @param {ExpressResponse} res
 * @returns {Promise<void>}
 */
async function grades_update(req, res) {
  try {
    const uuid = req.params?.uuid;
    if (!isValidUUID(uuid)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid grade UUID',
      });
    }

    const data = grade_patch_schema.parse(req.body);

    // Fetch existing record to verify existence and merge partial fields
    const [existingRows] = await DB.query(DB.STMT.grades.get_by_uuid, [uuid]);
    if (!existingRows.length) {
      return res.status(404).json({
        success: false,
        message: 'Grade Not Found',
      });
    }

    const existing = existingRows[0];
    let nextUserId = existing.user_id;
    let nextQuestionId = existing.question_id;

    if (data.user_uuid !== undefined) {
      nextUserId = await Users.resolveIdByUuid(data.user_uuid);
      if (nextUserId === null) {
        return res.status(404).json({
          success: false,
          message: 'Referenced user not found',
        });
      }
    }
    if (data.question_uuid !== undefined) {
      nextQuestionId = await resolveQuestionId(data.question_uuid);
      if (nextQuestionId === null) {
        return res.status(404).json({
          success: false,
          message: 'Referenced question not found',
        });
      }
    }

    const nextScore = data.score ?? existing.score;
    const nextComment = data.comment ?? existing.comment ?? '';

    await DB.query(DB.STMT.grades.update, [
      nextUserId,
      nextQuestionId,
      nextScore,
      nextComment,
      existing.id,
    ]);

    const [updatedRows] = await DB.query(DB.STMT.grades.get_by_id, [existing.id]);
    return res.status(200).json({
      success: true,
      data: toPublicGrade(updatedRows[0]),
    });
  } catch (e) {
    if (e instanceof z.ZodError) {
      return res.status(400).json({
        success: false,
        error: 'Invalid request payload',
        details: e.issues ?? e.errors,
      });
    }
    if (handleDbConstraintError(e, res)) return;
    console.error(`[APP]❌/api/v1/grades/${req.params?.uuid}:>`, e);
    return res.status(500).json({
      success: false,
      error: 'Internal Server Error',
    });
  }
};

/**
 * Delete a grade record by UUID (DELETE /api/v1/grades/:uuid)
 * @param {ExpressRequest} req
 * @param {ExpressResponse} res
 * @returns {Promise<void>}
 */
async function grades_delete(req, res) {
  try {
    const uuid = req.params?.uuid;
    if (!isValidUUID(uuid)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid grade UUID',
      });
    }

    const [result] = await DB.query(DB.STMT.grades.delete_by_uuid, [uuid]);
    if (!result.affectedRows) {
      return res.status(404).json({
        success: false,
        message: 'Grade Not Found',
      });
    }

    return res.status(200).json({
      success: true,
      message: 'Grade deleted successfully',
      uuid,
    });
  } catch (e) {
    console.error(`[APP]❌/api/v1/grades/${req.params?.uuid}:>`, e);
    return res.status(500).json({
      success: false,
      error: 'Internal Server Error',
    });
  }
};

/**
 * Get the latest submitted code for a grade record (GET /api/v1/grades/:uuid/submission)
 * Returns has_submission: false when the grade was manually entered with no code upload.
 * @param {ExpressRequest} req
 * @param {ExpressResponse} res
 * @returns {Promise<void>}
 */
async function grades_getSubmission(req, res) {
  try {
    const uuid = req.params?.uuid;
    if (!isValidUUID(uuid)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid grade UUID',
      });
    }

    const [gradeRows] = await DB.query(DB.STMT.grades.get_by_uuid, [uuid]);
    if (!gradeRows.length) {
      return res.status(404).json({
        success: false,
        message: 'Grade Not Found',
      });
    }

    const grade = gradeRows[0];
    if (req.user?.role !== Users.Roles.Admin && grade.user_id !== req.user?._id) {
      return res.status(403).json({
        success: false,
        message: 'Forbidden: You do not have permission to view this submission',
      });
    }

    // grab only the latest submission row for (user_id, question_id)
    const [subRows] = await DB.query(DB.STMT.submissions.get_latest_by_sub, [
      grade.user_id,
      grade.question_id,
    ]);
    if (!subRows.length) {
      return res.status(200).json({
        success: true,
        has_submission: false,
        data: null,
      });
    }

    const sub = subRows[0];
    const filePath = path.join(CONFIG.PATH_SBM, `${sub.file_path}.cpp`);
    try {
      const code = await fs.readFile(filePath, 'utf-8');
      return res.status(200).json({
        success: true,
        has_submission: true,
        data: {
          submission_uuid: sub.uuid,
          language: sub.language,
          created_at: sub.created_at,
          code,
        },
      });
    } catch (fileErr) {
      if (fileErr.code === 'ENOENT') {
        return res.status(200).json({
          success: true,
          has_submission: false,
          data: null,
        });
      }
      throw fileErr;
    }
  } catch (e) {
    console.error(`[APP]❌/api/v1/grades/${req.params?.uuid}/submission:>`, e);
    return res.status(500).json({
      success: false,
      error: 'Internal Server Error',
    });
  }
};

// Require authentication for all grade endpoints
router.use(auth);

// Collection endpoints: /api/v1/grades
router.route('/')
  .get(grades_list)                                        // List grades
  .post(checkRole(Users.Roles.Admin), grades_create);      // Create grade (Admin only)

// Submission code lookup for inline viewer: /api/v1/grades/:uuid/submission
router.get('/:uuid/submission', grades_getSubmission);

// Resource endpoints: /api/v1/grades/:uuid
router.route('/:uuid')
  .get(grades_get)                                         // Get grade by UUID
  .put(checkRole(Users.Roles.Admin), grades_replace)       // Replace grade (Admin only)
  .patch(checkRole(Users.Roles.Admin), grades_update)      // Update grade partially (Admin only)
  .delete(checkRole(Users.Roles.Admin), grades_delete);    // Delete grade (Admin only)

export default router;
