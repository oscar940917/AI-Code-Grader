// /api/v1/submissions.js
// submit to answer questions
import path from 'path';
import fs from 'fs/promises';
import express from 'express';
import crypto from 'crypto';
import { z } from 'zod';
// import jwt from 'jsonwebtoken';

import CONFIG from '../../../../config.js';
import { isValidUUID } from '../../../utils.js';
import Users from '../../../users.js';
import { auth, checkRole } from '../../../auth.js';
import DB from '../../../db.js';
import { callAI_grade } from '../../../callAI.js';
import { writeAICallLog } from '../../../errorLog.js';
// import { UserError, ErrorsCodes } from '../../../errors.js';

const SBM_PATH = CONFIG.PATH_SBM;

const body_submissions_schema = z.object({
  question_uuid: z.string().uuid('question_uuid must be a valid UUID'),
  language: z.string(),
  code: z.string(),
}); //.strict()

const body_submission_edit_schema = z.object({
  language: z.string().min(1).max(32).optional(),
  code: z.string(),
});

const std_submissions_schema = z.object({
  id: z.number(),
  uuid: z.string().uuid(),
  user_id: z.number(),
  user_uuid: z.string().uuid(),
  question_id: z.number(),
  question_uuid: z.string().uuid(),
  exam_attempt_id: z.number().nullable().optional(),
  exam_attempt_uuid: z.string().uuid().nullable().optional(),
  exam_uuid: z.string().uuid().nullable().optional(),
  exam_title: z.string().nullable().optional(),
  language: z.string(),
  file_path: z.string().uuid(),
  created_at: z.coerce.date()
});

const router = express.Router();

// project only external UUIDs & public fields (never expose internal id/user_id/question_id/exam_attempt_id/file_path)
function toPublicSubmission(submission, code) {
  return {
    uuid: submission.uuid,
    user_uuid: submission.user_uuid,
    question_uuid: submission.question_uuid,
    submission_type: submission.exam_attempt_id ? 'exam' : 'practice',
    exam_uuid: submission.exam_uuid ?? null,
    exam_title: submission.exam_title ?? null,
    language: submission.language,
    created_at: submission.created_at,
    code,
  };
}

async function submissions_create(req, res) {
  try {
    const data = body_submissions_schema.parse(req.body);
    const user_id = req.user._id;
    // data.created_at = new Date().toISOString();  // handle by database

    // translate external question_uuid to internal question_id & visibility at DAL boundary
    const [qRows] = await DB.query(DB.STMT.questions.resolve_id_and_visibility_by_uuid, [data.question_uuid]);
    if (!qRows.length) {
      return res.status(404).json({
        success: false,
        message: 'Question not found.',
      });
    }
    if (!qRows[0].is_public && req.user?.role !== Users.Roles.Admin) {
      return res.status(403).json({
        success: false,
        message: '此題目目前僅限考試作答，無法於一般練習區提交',
      });
    }
    const question_id = qRows[0].id;

    await fs.mkdir(SBM_PATH, { recursive: true });
    // strictly check practice submissions (exam_attempt_id IS NULL) only, isolated from exams
    const [prows] = await DB.query(DB.STMT.submissions.get_practice_by_sub, [user_id, question_id]);
    if (prows.length) {
      return res.status(409)
        .json({ success: false, message: 'Submission already exists.' });
    }
    // save as file
    const submissionUuid = crypto.randomUUID();
    const fileUuid = crypto.randomUUID();
    const file_path = path.join(SBM_PATH, `${fileUuid}.cpp`);
    await fs.writeFile(
      file_path,
      data.code,  // raw code
      { flag: 'wx', encoding: 'utf-8' }
    );
    // save practice submission (exam_attempt_id = NULL) to database
    try {
      await DB.query(DB.STMT.submissions.save, [
        submissionUuid,
        user_id,
        question_id,
        null,           // exam_attempt_id = NULL => general practice submission
        data.language,
        fileUuid        // as filepath(`${SBM_PATH}/${fileUuid}.cpp`)
      ]);
    } catch (dbErr) {
      // clean up code file if DB save fails
      await fs.unlink(file_path).catch(() => {});
      throw dbErr;
    }
    // return status
    return res.status(201)
      .location(`/api/v1/submissions/${submissionUuid}`)
      // res.setHeader('Location', `/api/v1/submissions/${submissionUuid}`);
      .json({ uuid: submissionUuid, success: true });
  } catch (e) {
    if (e instanceof z.ZodError) {
      return res.status(400).json({
        success: false,
        error: "Invalid request payload",
        details: e.issues ?? e.errors
      });
    }
    console.error(`[APP]❌/api/v1/submissions:>`, e);
    res.status(500).end();
  }
};

async function submission_get(req, res) {
  const uuid = req.params?.uuid;
  try {
    if (!isValidUUID(uuid)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid submission UUID.'
      });
    }

    const [rows] = await DB.query(DB.STMT.submissions.get_by_uuid, [uuid]);
    if (!rows.length) {
      // Not found
      return res.status(404).json({
        success: false,
        message: 'Submission Not Found.'
      });
    }
    const submission = std_submissions_schema.parse(rows[0]);
    // check role using internal user_id
    if (
      (req.user.role != Users.Roles.Admin)
      &&
      (submission.user_id != req.user._id)
    ) {
      return res.status(404).json({ success: false, message: "Submission not found" });
    }
    const file_path = path.join(SBM_PATH, `${submission.file_path}.cpp`);
    const raw = await fs.readFile(file_path, 'utf-8');
    const data = toPublicSubmission(submission, raw);

    return res.status(200).json({
      success: true,
      data
    });
  } catch (e) {
    if (e.code === 'ENOENT') {
      return res.status(404).json({ success: false, message: "Submission not found" });
    }
    console.error(`[APP]❌/api/v1/submissions/${uuid}:>`, e);
    return res.status(500).json({ success: false, message: "Unable to read submission" });
  }
};

// read submission code file safely (returns empty string if file is missing)
async function readCodeFileSafe(fileUuid) {
  if (!fileUuid) return '';
  try {
    return await fs.readFile(path.join(SBM_PATH, `${fileUuid}.cpp`), 'utf-8');
  } catch (err) {
    if (err.code === 'ENOENT') return '';
    throw err;
  }
}

// list submissions with strict role & scope split:
// - default scope is 'practice' (exam_attempt_id IS NULL) so general practice queries never mix with exams
// - admin may optionally pass ?scope=practice|exam|all plus ?user_uuid=&question_uuid=&keyword=
// - member (student) strictly sees ONLY their own general practice submissions (exam_attempt_id IS NULL)
async function submissions_list(req, res, next) {
  try {
    const isAdmin = req.user?.role === Users.Roles.Admin;
    const isMember = req.user?.role === Users.Roles.Member;
    if (!isAdmin && !isMember) {
      return res.status(403).json({
        success: false,
        message: 'Forbidden: Only students or teachers can view submissions',
      });
    }

    const rawScope = typeof req.query?.scope === 'string' ? req.query.scope.trim().toLowerCase() : 'practice';
    const scope = isAdmin && ['practice', 'exam', 'all'].includes(rawScope) ? rawScope : 'practice';

    let rows;
    if (isAdmin) {
      const stmt = scope === 'all'
        ? DB.STMT.submissions.get_all
        : (scope === 'exam' ? DB.STMT.submissions.get_all_exam : DB.STMT.submissions.get_all_practice);
      [rows] = await DB.query(stmt);
    } else {
      [rows] = await DB.query(DB.STMT.submissions.get_by_user_practice, [req.user._id]);
    }

    const filterUserUuid = isAdmin && typeof req.query?.user_uuid === 'string' ? req.query.user_uuid.trim() : '';
    const filterQuestionUuid = typeof req.query?.question_uuid === 'string' ? req.query.question_uuid.trim() : '';
    const filterKeyword = typeof req.query?.keyword === 'string' ? req.query.keyword.trim().toLowerCase() : '';

    const filteredRows = rows.filter((row) => {
      if (filterUserUuid && row.user_uuid !== filterUserUuid) return false;
      if (filterQuestionUuid && row.question_uuid !== filterQuestionUuid) return false;
      if (filterKeyword) {
        const hay = `${row.username || ''} ${row.question_title || ''} ${row.exam_title || ''}`.toLowerCase();
        if (!hay.includes(filterKeyword)) return false;
      }
      return true;
    });

    // attach code & never expose internal file_path or exam_attempt_id
    const data = await Promise.all(
      filteredRows.map(async (row) => ({
        uuid: row.uuid,
        user_uuid: row.user_uuid,
        username: row.username,
        question_uuid: row.question_uuid,
        question_title: row.question_title,
        question_is_public: row.question_is_public === undefined ? true : Boolean(row.question_is_public),
        submission_type: row.exam_attempt_id ? 'exam' : 'practice',
        exam_uuid: row.exam_uuid || null,
        exam_title: row.exam_title || null,
        language: row.language,
        created_at: row.created_at instanceof Date ? row.created_at.toISOString() : row.created_at,
        code: await readCodeFileSafe(row.file_path),
      }))
    );

    return res.status(200).json({
      success: true,
      data,
    });
  } catch (e) {
    return next(e);
  }
};

// run Gemini single-submission grading on demand (admin only)
async function submission_gradeGemini(req, res, next) {
  if (!process.env.GEMINI_API_KEY) {
    return res.status(503).json({
      success: false,
      message: 'GEMINI_API_KEY 尚未設定',
    });
  }
  const uuid = req.params?.uuid;
  if (!isValidUUID(uuid)) {
    return res.status(400).json({
      success: false,
      message: 'Invalid submission UUID',
    });
  }
  try {
    const [rows] = await DB.query(DB.STMT.submissions.get_by_uuid, [uuid]);
    if (!rows.length) {
      return res.status(404).json({
        success: false,
        message: 'Submission not found',
      });
    }

    const submission = std_submissions_schema.parse(rows[0]);
    const [questionRows] = await DB.query(DB.STMT.questions.get, [submission.question_id]);
    if (!questionRows.length) {
      return res.status(404).json({
        success: false,
        message: 'Question not found',
      });
    }

    const rawQ = questionRows[0];
    const question = {
      uuid: rawQ.uuid,
      title: rawQ.title,
      description: rawQ.description,
      grades: typeof rawQ.grades === 'string' ? JSON.parse(rawQ.grades) : rawQ.grades,
    };

    const filePath = path.join(SBM_PATH, `${submission.file_path}.cpp`);
    const code = await fs.readFile(filePath, 'utf-8');

    let rawResponse = null;
    const aiStart = Date.now();
    try {
      const result = await callAI_grade(question.uuid, question, code, { skipCallLog: true });
      rawResponse = result?.text ?? null;
      const parsed = JSON.parse(rawResponse);
      await writeAICallLog({
        status: 'SUCCESS',
        durationMs: Date.now() - aiStart,
        source: 'submissions.gradeGemini',
        model: 'Gemini',
        questionUuid: question.uuid,
        userUuid: submission.user_uuid,
        requestPayload: { question, code },
        studentCode: code,
        aiRawResponse: rawResponse,
      });
      return res.status(200).json({
        success: true,
        data: parsed,
      });
    } catch (aiErr) {
      const errorType = rawResponse !== null
        ? 'AI_PARSE_ERROR'
        : (aiErr?.errorType || 'GEMINI_API_ERROR');
      await writeAICallLog({
        status: 'FAILED',
        durationMs: Date.now() - aiStart,
        source: 'submissions.gradeGemini',
        errorType,
        model: 'Gemini',
        questionUuid: question.uuid,
        userUuid: submission.user_uuid,
        requestPayload: { question, code },
        error: aiErr,
        studentCode: code,
        aiRawResponse: rawResponse,
      });
      return res.status(502).json({
        success: false,
        message: aiErr?.message || 'Gemini 評分失敗，詳細錯誤已寫入 .logs/',
      });
    }
  } catch (e) {
    return next(e);
  }
};

// update an existing general practice submission (exam_attempt_id IS NULL) owned by current user
async function submission_edit(req, res) {
  const uuid = req.params?.uuid;
  try {
    if (!isValidUUID(uuid)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid submission UUID.',
      });
    }

    const data = body_submission_edit_schema.parse(req.body);
    const [rows] = await DB.query(DB.STMT.submissions.get_by_uuid, [uuid]);
    if (!rows.length) {
      return res.status(404).json({
        success: false,
        message: 'Submission not found.',
      });
    }

    const submission = std_submissions_schema.parse(rows[0]);
    const isAdmin = req.user?.role === Users.Roles.Admin;
    if (!isAdmin && submission.user_id !== req.user?._id) {
      return res.status(404).json({
        success: false,
        message: 'Submission not found.',
      });
    }

    // strictly prevent modifying exam-scoped submissions via general practice endpoint
    if (submission.exam_attempt_id !== null && submission.exam_attempt_id !== undefined) {
      return res.status(403).json({
        success: false,
        message: '不可透過一般練習端點修改考試作答紀錄',
      });
    }

    // verify target question is still public for non-admin practice edits
    if (!isAdmin) {
      const [qRows] = await DB.query(DB.STMT.questions.resolve_id_and_visibility_by_uuid, [submission.question_uuid]);
      if (!qRows.length || !qRows[0].is_public) {
        return res.status(403).json({
          success: false,
          message: '此題目目前僅限考試作答，無法更新一般練習提交',
        });
      }
    }

    await fs.mkdir(SBM_PATH, { recursive: true });
    const filePath = path.join(SBM_PATH, `${submission.file_path}.cpp`);
    await fs.writeFile(filePath, data.code, { encoding: 'utf-8' });

    const nextLanguage = data.language ?? submission.language;
    await DB.query(DB.STMT.submissions.update_practice, [nextLanguage, submission.id]);

    const [updatedRows] = await DB.query(DB.STMT.submissions.get_by_uuid, [uuid]);
    const updatedSub = updatedRows.length ? std_submissions_schema.parse(updatedRows[0]) : {
      ...submission,
      language: nextLanguage,
      created_at: new Date(),
    };

    return res.status(200).json({
      success: true,
      uuid: updatedSub.uuid,
      data: toPublicSubmission(updatedSub, data.code),
    });
  } catch (e) {
    if (e instanceof z.ZodError) {
      return res.status(400).json({
        success: false,
        error: 'Invalid request payload',
        details: e.issues ?? e.errors,
      });
    }
    console.error(`[APP]❌/api/v1/submissions/${uuid}:>`, e);
    return res.status(500).json({
      success: false,
      message: '更新練習提交失敗',
    });
  }
};
async function submission_delete(req, res) { };



// auth
router.use(auth);
// create & role-scoped list (student gets own submissions, admin gets all)
router.route('/')
  .post(submissions_create)
  .get(submissions_list);
// gemini grading endpoint for a submission
router.post('/:uuid/gemini', checkRole(Users.Roles.Admin), submission_gradeGemini);

// /:uuid
router.route('/:uuid')
  .get(submission_get)       // get
  .put(submission_edit)      // edit
  .patch(submission_edit)    // edit
  .delete(submission_delete) // delete
  ;


export default router;
