// /api/v1/submissions.js
// login token
import express from 'express';
import jwt from 'jsonwebtoken';

import CONFIG from '../../../../config.js';
import Users from '../../../users.js';
import { auth } from '../../../auth.js';
// import { UserError, ErrorsCodes } from '../../../errors.js';

const router = express.Router();


async function upload_submissions(req, res) {};
async function attach_submissions(req, res) {};

// auth
router.use(auth);

// upload submissions
// router.post('/', upload_submissions);
// router.get('/', upload_submissions); // get all

// attach submissions
// router.get('/:id/files', attach_submissions);


export default router;