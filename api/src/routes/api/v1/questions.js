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

const router = express.Router();

// strip internal integer PK before sending question out to clients
function toPublicQuestion(row) {
  return {
    uuid: row.uuid,
    title: row.title,
    description: row.description,
    grades: typeof row.grades === 'string' ? JSON.parse(row.grades) : row.grades,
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

    return res.status(200).json({
      success: true,
      data: toPublicQuestion(rows[0])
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
    return res.status(200).json({
      success: true,
      data: rows.map(toPublicQuestion),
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



// auth
router.use(auth);
// create & list
router.route('/')
  .get(questions_list)
  .post(questions_create);
// /:uuid
router.route('/:uuid')
  .get(questions_get)       // get
  .put(questions_edit)      // edit
  .patch(questions_edit)    // edit
  .delete(questions_delete) // delete
  ;


export default router;
