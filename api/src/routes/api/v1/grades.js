// /api/v1/grades.js
// //
import express from 'express';
import { z } from 'zod';
// import jwt from 'jsonwebtoken';

import CONFIG from '../../../../config.js';
import Users from '../../../users.js';
import { auth, checkRole } from '../../../auth.js';
import DB from '../../../db.js';
// import { UserError, ErrorsCodes } from '../../../errors.js';

// Default limit applied when offset is provided without an explicit limit
const DEFAULT_LIMIT = 100;

// Validation schema for listing grades via query parameters
const query_grades_schema = z.object({
  user_id: z.string()
    .regex(/^[1-9]\d*$/, 'user_id must be a positive integer')
    .transform(Number)
    .pipe(z.number().int().min(1).max(Number.MAX_SAFE_INTEGER))
    .optional(),
  question_id: z.string()
    .regex(/^[1-9]\d*$/, 'question_id must be a positive integer')
    .transform(Number)
    .pipe(z.number().int().min(1).max(Number.MAX_SAFE_INTEGER))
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
  user_id: z.number().int('user_id must be an integer').positive('user_id must be positive'),
  question_id: z.number().int('question_id must be an integer').positive('question_id must be positive'),
  score: z.number().int('score must be an integer').min(0, 'score must be non-negative'),
});

// Validation schema for partially updating a grade record
const grade_patch_schema = z.object({
  user_id: z.number().int('user_id must be an integer').positive('user_id must be positive').optional(),
  question_id: z.number().int('question_id must be an integer').positive('question_id must be positive').optional(),
  score: z.number().int('score must be an integer').min(0, 'score must be non-negative').optional(),
}).refine(
  (data) => data.user_id !== undefined || data.question_id !== undefined || data.score !== undefined,
  'At least one field (user_id, question_id, or score) must be provided'
);

const router = express.Router();

/**
 * Parse a route parameter as a strictly positive safe integer
 * @param {string | undefined} value - Raw route parameter
 * @returns {number | null} Parsed integer or null if invalid
 */
function parsePositiveInt(value) {
  if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value)) {
    return null;
  }
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) ? parsed : null;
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
 * Admins can list all grades and filter by user_id/question_id.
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
      if (query.user_id !== undefined && query.user_id !== req.user.user_id) {
        return res.status(403).json({
          success: false,
          message: 'Forbidden: You can only view your own grades',
        });
      }
      conditions.push('g.user_id = ?');
      params.push(req.user.user_id);
    } else if (query.user_id !== undefined) {
      conditions.push('g.user_id = ?');
      params.push(query.user_id);
    }

    if (query.question_id !== undefined) {
      conditions.push('g.question_id = ?');
      params.push(query.question_id);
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
      data: rows,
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

    const [result] = await DB.query(DB.STMT.grades.create, [
      data.user_id,
      data.question_id,
      data.score,
    ]);

    const [rows] = await DB.query(DB.STMT.grades.get_by_id, [result.insertId]);

    return res.status(201)
      .location(`/api/v1/grades/${result.insertId}`)
      .json({
        success: true,
        id: result.insertId,
        data: rows[0],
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
 * Get a single grade by ID (GET /api/v1/grades/:id)
 * @param {ExpressRequest} req
 * @param {ExpressResponse} res
 * @returns {Promise<void>}
 */
async function grades_get(req, res) {
  try {
    const id = parsePositiveInt(req.params?.id);
    if (id === null) {
      return res.status(400).json({
        success: false,
        message: 'Invalid grade ID',
      });
    }

    const [rows] = await DB.query(DB.STMT.grades.get_by_id, [id]);
    if (!rows.length) {
      return res.status(404).json({
        success: false,
        message: 'Grade Not Found',
      });
    }

    const grade = rows[0];
    // Enforce resource ownership for non-admin users
    if (
      req.user?.role !== Users.Roles.Admin
      &&
      grade.user_id !== req.user?.user_id
    ) {
      return res.status(403).json({
        success: false,
        message: 'Forbidden: You do not have permission to view this grade',
      });
    }

    return res.status(200).json({
      success: true,
      data: grade,
    });
  } catch (e) {
    console.error(`[APP]❌/api/v1/grades/${req.params?.id}:>`, e);
    return res.status(500).json({
      success: false,
      error: 'Internal Server Error',
    });
  }
};

/**
 * Fully replace an existing grade record (PUT /api/v1/grades/:id)
 * @param {ExpressRequest} req
 * @param {ExpressResponse} res
 * @returns {Promise<void>}
 */
async function grades_replace(req, res) {
  try {
    const id = parsePositiveInt(req.params?.id);
    if (id === null) {
      return res.status(400).json({
        success: false,
        message: 'Invalid grade ID',
      });
    }

    const data = grade_create_schema.parse(req.body);

    // Ensure the target grade exists before replacing
    const [existingRows] = await DB.query(DB.STMT.grades.get_by_id, [id]);
    if (!existingRows.length) {
      return res.status(404).json({
        success: false,
        message: 'Grade Not Found',
      });
    }

    await DB.query(DB.STMT.grades.update, [
      data.user_id,
      data.question_id,
      data.score,
      id,
    ]);

    const [updatedRows] = await DB.query(DB.STMT.grades.get_by_id, [id]);
    return res.status(200).json({
      success: true,
      data: updatedRows[0],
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
    console.error(`[APP]❌/api/v1/grades/${req.params?.id}:>`, e);
    return res.status(500).json({
      success: false,
      error: 'Internal Server Error',
    });
  }
};

/**
 * Partially update an existing grade record (PATCH /api/v1/grades/:id)
 * @param {ExpressRequest} req
 * @param {ExpressResponse} res
 * @returns {Promise<void>}
 */
async function grades_update(req, res) {
  try {
    const id = parsePositiveInt(req.params?.id);
    if (id === null) {
      return res.status(400).json({
        success: false,
        message: 'Invalid grade ID',
      });
    }

    const data = grade_patch_schema.parse(req.body);

    // Fetch existing record to verify existence and merge partial fields
    const [existingRows] = await DB.query(DB.STMT.grades.get_by_id, [id]);
    if (!existingRows.length) {
      return res.status(404).json({
        success: false,
        message: 'Grade Not Found',
      });
    }

    const existing = existingRows[0];
    const nextUserId = data.user_id ?? existing.user_id;
    const nextQuestionId = data.question_id ?? existing.question_id;
    const nextScore = data.score ?? existing.score;

    await DB.query(DB.STMT.grades.update, [
      nextUserId,
      nextQuestionId,
      nextScore,
      id,
    ]);

    const [updatedRows] = await DB.query(DB.STMT.grades.get_by_id, [id]);
    return res.status(200).json({
      success: true,
      data: updatedRows[0],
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
    console.error(`[APP]❌/api/v1/grades/${req.params?.id}:>`, e);
    return res.status(500).json({
      success: false,
      error: 'Internal Server Error',
    });
  }
};

/**
 * Delete a grade record by ID (DELETE /api/v1/grades/:id)
 * @param {ExpressRequest} req
 * @param {ExpressResponse} res
 * @returns {Promise<void>}
 */
async function grades_delete(req, res) {
  try {
    const id = parsePositiveInt(req.params?.id);
    if (id === null) {
      return res.status(400).json({
        success: false,
        message: 'Invalid grade ID',
      });
    }

    const [result] = await DB.query(DB.STMT.grades.delete, [id]);
    if (!result.affectedRows) {
      return res.status(404).json({
        success: false,
        message: 'Grade Not Found',
      });
    }

    return res.status(200).json({
      success: true,
      message: 'Grade deleted successfully',
      id,
    });
  } catch (e) {
    console.error(`[APP]❌/api/v1/grades/${req.params?.id}:>`, e);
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

// Resource endpoints: /api/v1/grades/:id
router.route('/:id')
  .get(grades_get)                                         // Get grade by ID
  .put(checkRole(Users.Roles.Admin), grades_replace)       // Replace grade (Admin only)
  .patch(checkRole(Users.Roles.Admin), grades_update)      // Update grade partially (Admin only)
  .delete(checkRole(Users.Roles.Admin), grades_delete);    // Delete grade (Admin only)

export default router;