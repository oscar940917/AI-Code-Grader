// /api/v1/questions.js
// questions
import path from 'path';
import fs from 'fs/promises'
import express from 'express';
// import jwt from 'jsonwebtoken';
import { z } from 'zod';

import CONFIG from '../../../../config.js';
import Users from '../../../users.js';
import { auth } from '../../../auth.js';
import DB from '../../../db.js';
// import { UserError, ErrorsCodes } from '../../../errors.js';
// const QUESTIONS_PATH = path.resolve(CONFIG.PATH_ROOT, '../data/questions');

const question_schema = z.object({
  title: z.string().min(1, {message: "title is required"}),
  description: z.string(),
  grades: z.object({total:z.number().int().nonnegative(),rules:z.array(z.string()),chapter:z.string().max(100).optional(),difficulty:z.string().max(30).optional(),keywords:z.string().max(500).optional()})
  // grades: z.object({
    // score: z.number().min(0, {message: "score must be positive"}),
    // conditions: z.any()
  // })
}); //.strict()

const router = express.Router();

async function questions_create(req, res) {
  try {
    // check roles here
    if (req.user?.role != Users.Roles.Admin) {
      return res.status(403).end();
    }

    const data = question_schema.parse(req.body);

    const [result] = await DB.query(DB.STMT.questions.create, [
      data.title,
      data.description,
      JSON.stringify(data.grades)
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

    res.setHeader('Location', `/api/v1/questions/${result.insertId}`);
    return res.status(201).json({
      id: result.insertId,
      success: true
    });
  } catch (e) {
    if (e instanceof z.ZodError) {
      return res.status(400).json({
        success: false,
        error: "Invalid request payload",
        details: e.errors
      });
    }
    console.error(`[APP]❌/api/v1/questions:>`, e);
    return res.status(500).end();
  }
};
async function questions_get(req, res) {
  try {
    const id = req.params?.id;
    const [rows] = await DB.query(DB.STMT.questions.get, [id]);
    if (!rows.length) {
      // Not Found
      return res.status(404).json({
        success: false,
        message: 'Question Not Found.'
      });
    }

    return res.status(200).json({
      success: true,
      data: rows[0]
    });
  } catch(e) {
    if (e.code === 'ENOENT') {
      return res.status(404).end();
    }
    console.error(`[APP]❌/api/v1/questions/${id}:>`, e);
    return res.status(500).end();
  }
};
async function questions_edit(req, res) { };
async function questions_delete(req, res) { };



// auth
router.use(auth);
// create
router.post('/', questions_create);
router.get('/',async(req,res)=>{try{const [data]=await DB.query('SELECT id,title,description,grades FROM questions ORDER BY id DESC');res.json({data})}catch(e){res.status(500).json({message:'題庫載入失敗'})}});
// /:id
router.route('/:id')
  .get(questions_get)       // get
  .put(questions_edit)      // edit
  .patch(questions_edit)    // edit
  .delete(questions_delete) // delete
  ;


export default router;

