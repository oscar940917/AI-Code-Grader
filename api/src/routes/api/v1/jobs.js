// /api/v1/jobs.js
// async jobs | type REQUIRED
import express from "express";
import crypto from "crypto";
import { z } from "zod";
// import jwt from 'jsonwebtoken';

import CONFIG from "../../../../config.js";
import { getT_YYYYMMDD_hhmmss_mls } from "../../../utils.js";
import Users from "../../../users.js";
import { auth } from "../../../auth.js";
import { grade_codes } from "../../../grade_codes.js";
import DB from "../../../db.js";
// import { UserError, ErrorsCodes } from '../../../errors.js';

const body_jobs_schema = z.discriminatedUnion("type", [
  // Compile The Code
  z.object({
    type: z.literal("COMPILE_CODE"),
    question_id: z.number(),
  }),
  // Grade codes
  z.object({
    type: z.literal("GRADE_CODES"),
    question_id: z.number(),
  }),
]); // id, handler_id/user_id, status, created_at, updated_at

// WARNING: this will disappear once program down
// const fk_db = {};

const router = express.Router();

async function j_compile_code(uuid) {}
async function j_grade_codes(uuid, question_id) {
  grade_codes(uuid, question_id).catch((e) => {
    console.error(`[APP]❌/api/v1/jobs.j_grade_codes.grade_codes:>\n`, e);
  });
}

const jobHandlers = {
  COMPILE_CODE: j_compile_code,
  GRADE_CODES: j_grade_codes,
};

async function job_create(req, res) {
  try {
    const data = body_jobs_schema.parse(req.body);
    if(data.type === "GRADE_CODES" && req.user.role !== "admin") return res.status(403).json({message:"Forbidden"});
    // UUID
    const uuid = crypto.randomUUID();
    const handler_id = req.user.user_id;

    const [result] = await DB.query(DB.STMT.jobs.create, [
      uuid,
      handler_id,
      data.type,
    ]);

    // call handler
    const handler = jobHandlers[data.type];
    await handler(uuid, data.question_id);

    res.status(202).location(`/api/v1/jobs/${uuid}`).json({
      uuid,
      status: "pending",
    });
  } catch (e) {
    if (e instanceof z.ZodError) {
      return res.status(400).json({
        success: false,
        error: "Invalid request payload",
        details: e.errors,
      });
    }
    console.error(`[APP]❌/api/v1/jobs:>`, e);
    res.status(500).end();
  }
}
async function job_get(req, res) {
  try {
    const uuid = req.params?.uuid;
    const [res] = await DB.query(DB.STMT.jobs.get_status([uuid]));
    if (!res.length) res.status(404).end();
    return res.status(200).json({ status: res.status });
  } catch (e) {
    console.error(`[APP]❌/api/v1/jobs:>`, e);
    res.status(500).end();
  }
}
async function job_edit(req, res) {}
async function job_delete(req, res) {}

router.use(auth);

router.post("/", job_create);
router
  .route("/:uuid")
  .get(job_get)
  // .put(job_edit)
  // .patch(job_edit)
  .delete(job_delete);

export default router;
