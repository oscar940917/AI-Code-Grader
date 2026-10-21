// /api/v1/submissions.js
// submit to answer questions
import express from 'express';
import jwt from 'jsonwebtoken';

import CONFIG from '../../../../config.js';
import Users from '../../../users.js';
import { auth } from '../../../auth.js';
// import { UserError, ErrorsCodes } from '../../../errors.js';

const router = express.Router();

async function submissions_create(req, res) {};
async function submissions_get(req, res) {};
async function submissions_edit(req, res) {};
async function submissions_delete(req, res) {};

// auth
router.use(auth);
// create
router.post('/', submissions_create);
// get list
// router.get('/', submissions_create);

// /:id
router.route('/:id')
  .get(submissions_get)       // get
  .put(submissions_edit)      // edit
  .patch(submissions_edit)    // edit
  .delete(submissions_delete) // delete
;


export default router;