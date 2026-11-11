// /api/v1/submissions.js
// submit to answer questions
import path from 'path';
import fs from 'fs/promises';
import express from 'express';
import { z } from 'zod';
// import jwt from 'jsonwebtoken';

import CONFIG from '../../../../config.js';
// import { } from '../../../utils.js';
import Users from '../../../users.js';
import { auth } from '../../../auth.js';
import DB from '../../../db.js';
// import { UserError, ErrorsCodes } from '../../../errors.js';

const SBM_PATH = path.resolve(CONFIG.PATH_ROOT, '../data/submissions');

const body_submissions_schema = z.object({
  question_id: z.number(),
  language: z.string(),
  code: z.string(),
}); //.strict()

const router = express.Router();

async function submissions_create(req, res) {
  try {
    const data = body_submissions_schema.parse(req.body);
    const user_id = req.user.id;
    // data.created_at = new Date().toISOString();

    await fs.mkdir(SBM_PATH, { recursive: true });
    let id = 0;
    let file_path = '';
    while (true) {  // w
      file_path = path.join(SBM_PATH, `${id}.cpp`);
      try {
        await fs.writeFile(
          file_path,
          data.code,  // JSON.stringify(data, null, 2),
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
    await DB.STMT.submissions.save.execute(
      user_id,
      data.question_id,
      data.language,
      id        // as filepath(`${SBM_PATH}/${id}.cpp`)
    );

    return res.status(201)
      .location(`/api/v1/submissions/${id}`)
      // res.setHeader('Location', `/api/v1/submissions/${id}`);
      .json({ id, success: true });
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
  const id = req.params?.id;

  try {
    const file_path = path.join(SBM_PATH, `${id}.json`);
    const raw = await fs.readFile(file_path, 'utf-8');
    const data = JSON.parse(raw);

    // check role
    if (
      (req.user.role != Users.Roles.Admin)
      &&
      (data.user_id != req.user.id)
    ) {
      return res.status(404).end();
    }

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