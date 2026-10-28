// /api/v1/jobs.js
// async jobs | type REQUIRED
import express from 'express';
import crypto from 'crypto';
import { z } from 'zod';
// import jwt from 'jsonwebtoken';

import CONFIG from '../../../../config.js';
import { getT_YYYYMMDD_hhmmss_mls } from '../../../utils.js';
import Users from '../../../users.js';
import { auth } from '../../../auth.js';
// import { UserError, ErrorsCodes } from '../../../errors.js';

const body_jobs_schema = z.discriminatedUnion("type", [
  // Grade codes
  z.object({
    type: z.literal("GRADE_CODES"),
    question_id: z.number()
  }),
]).strict(); // id, user_id, status, created_at, updated_at

const fk_db = {};

const router = express.Router();

async function job_create(req, res) {
  try {
    const data = body_jobs_schema.parse(req.body);
    // UUID
    const id = crypto.randomUUID();
    data.id = id;
    data.user_id = req.user.id;
    data.created_at = getT_YYYYMMDD_hhmmss_mls();
    data.status = "pending";

    fk_db[id] = data;

    // call async w/o await

    res.status(202)
      .location(`/api/v1/jobs/${id}`)
      .json({
        id,
        status: "pending"
      });
  } catch(e) {
    if (e instanceof z.ZodError) {
      return res.status(400).json({
        success: false,
        error: "Invalid request payload",
        details: e.errors
      });
    }
    console.error(`[APP]❌/api/v1/jobs/:>${e}`);
    res.status(500).end();
  }
};
async function job_get(req, res) {};
async function job_edit(req, res) {};
async function job_delete(req, res) {};

router.use(auth);

router.post('/', job_create);
router.route('/:id')
  .get(job_get)
  // .put(job_edit)
  // .patch(job_edit)
  .delete(job_delete)
  ;

export default router;