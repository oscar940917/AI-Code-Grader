// /api/v1/questions.js
// questions
import express from 'express';
import jwt from 'jsonwebtoken';

import CONFIG from '../../../../config.js';
import Users from '../../../users.js';
import { auth } from '../../../auth.js';
// import { UserError, ErrorsCodes } from '../../../errors.js';

const router = express.Router();

async function questions_create(req, res) {
  try {
    // check roles
    const data = {
      tittle,
    };
  } catch (e) {
    console.error(`[APP]/api/v1/questions/:>${e}`);
    if (false) {
      // return res.status(401).json({ success: false });
    }
    return res.status(500).end();
  }
};
async function questions_get(req, res) { };
async function questions_edit(req, res) { };
async function questions_delete(req, res) { };

// auth
router.use(auth);
// create
router.post('/', questions_create);

// /:id
router.route('/:id')
  .get(questions_get)       // get
  .put(questions_edit)      // edit
  .patch(questions_edit)    // edit
  .delete(questions_delete) // delete
  ;


export default router;