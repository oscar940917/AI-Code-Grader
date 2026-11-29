// /api/v1/submissions.js
// submit to answer questions
import path from 'path';
import fs from 'fs/promises';
import express from 'express';
import crypto from 'crypto';
import { z } from 'zod';
// import jwt from 'jsonwebtoken';

import CONFIG from '../../../../config.js';
// import { } from '../../../utils.js';
import Users from '../../../users.js';
import { auth } from '../../../auth.js';
import DB from '../../../db.js';
// import { UserError, ErrorsCodes } from '../../../errors.js';

const SBM_PATH = CONFIG.PATH_SBM;

const body_submissions_schema = z.object({
  question_id: z.number(),
  language: z.string(),
  code: z.string(),
}); //.strict()

const std_submissions_schema = z.object({
  id: z.number(),
  user_id: z.number(),
  question_id: z.number(),
  language: z.string(),
  code: z.string(),
  created_at: z.coerce.date()
});

const router = express.Router();

async function submissions_create(req, res) {
  try {
    const data = body_submissions_schema.parse(req.body);
    const user_id = req.user.user_id;
    // data.created_at = new Date().toISOString();  // handle by database

    await fs.mkdir(SBM_PATH, { recursive: true });
    // pre-get
    // if already exists, must use put/patch method to update
    const [prows] = await DB.query(DB.STMT.submissions.get_by_sub, [user_id, data.question_id]);
    if (prows.length) {
      return res.status(409)
        .json({ success: false, message: 'Submission already exists.' });
    }
    // save as file
    const uuid = crypto.randomUUID();
    const file_path = path.join(SBM_PATH, `${uuid}.cpp`);
    await fs.writeFile(
      file_path,
      data.code,  // raw code
      { flag: 'wx', encoding: 'utf-8' }
    );
    // save the state to database
    const [result] = await DB.query(DB.STMT.submissions.save, [
      user_id,
      data.question_id,
      data.language,
      uuid        // as filepath(`${SBM_PATH}/${uuid}.cpp`)
    ]);
    // return status
    return res.status(201)
      .location(`/api/v1/submissions/${result.insertId}`)
      // res.setHeader('Location', `/api/v1/submissions/${id}`);
      .json({ id: result.insertId, success: true });
  } catch (e) {
    if (e instanceof z.ZodError) {
      return res.status(400).json({
        success: false,
        error: "Invalid request payload",
        details: e.errors
      });
    }
    console.error(`[APP]❌/api/v1/submissions:>`, e);
    res.status(500).end();
  }
};
async function submission_get(req, res) {
  try {
    const id = req.params?.id;

    const [rows] = await DB.query(DB.STMT.submissions.get, [id]);
    if (!rows.length) {
      // Not found
      return res.status(404).json({
        success: false,
        message: 'Submission Not Found.'
      });
    }
    const submission = std_submissions_schema.parse(rows[0]);
    // check role
    if (
      (req.user.role != Users.Roles.Admin)
      &&
      (submission.user_id != req.user.user_id)
    ) {
      return res.status(404).end();
    }
    const file_path = path.join(SBM_PATH, `${submission.file_path}.cpp`);
    const raw = await fs.readFile(file_path, 'utf-8');
    const data = JSON.parse(raw);

    return res.status(200).json({
      success: true,
      data
    });
  } catch (e) {
    if (e.code === 'ENOENT') {
      return res.status(404).end();
    }
    console.error(`[APP]❌/api/v1/submissions/${id}:>`, e);
    return res.status(500).end();
  }
};
async function submission_edit(req, res) { };
async function submission_delete(req, res) { };



// auth
router.use(auth);
// create
router.post('/', submissions_create);
// get list
// router.get('/', submissions_create);

// /:id
router.route('/:id')
  .get(submission_get)       // get
  .put(submission_edit)      // edit
  .patch(submission_edit)    // edit
  .delete(submission_delete) // delete
  ;


export default router;