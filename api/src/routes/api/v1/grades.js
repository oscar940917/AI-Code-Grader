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

// resolve external question UUID to internal integer id (returns null if missing)
async function resolveQuestionId(questionUuid) {
  const [rows] = await DB.query(DB.STMT.questions.resolve_id_by_uuid, [questionUuid]);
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

    const conditions = [];
    const params = [];

    if (!isAdmin) {
      // Prevent non-admin users from querying other users' grades
      if (query.user_uuid !== undefined && query.user_uuid !== req.user.uuid) {
        return res.status(403).json({
          success: false,
          message: 'Forbidden: You can only view your own grades',
        });
      }
      conditions.push('g.user_id = ?');
      params.push(req.user._id);
    } else if (query.user_uuid !== undefined) {
      const targetUserId = await Users.resolveIdByUuid(query.user_uuid);
      if (targetUserId === null) {
        return res.status(200).json({ success: true, count: 0, data: [] });
      }
      conditions.push('g.user_id = ?');
      params.push(targetUserId);
    }

    if (query.question_uuid !== undefined) {
      const targetQuestionId = await resolveQuestionId(query.question_uuid);
      if (targetQuestionId === null) {
        return res.status(200).json({ success: true, count: 0, data: [] });
      }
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
