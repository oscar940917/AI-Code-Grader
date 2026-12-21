// /db.js
import fs from "fs/promises";
import path from "path";
import MySQL from "mysql2/promise";
import bcrypt from "bcrypt";

import CONFIG from "../config.js";
import { cleanSQL } from "./utils.js";

const STMT = {
  users: {
    create: `
INSERT INTO users (uuid, username, password_hash, email)
VALUES (?, ?, ?, ?);
`,
    create_with_role: `
INSERT INTO users (uuid, username, password_hash, email, role_id)
SELECT ?, ?, ?, ?, id
FROM roles
WHERE name = ?;
`,
    get_by_id: `
SELECT
  u.id AS user_id,
  u.uuid,
  u.username,
  u.email,
  u.created_at,
  r.id AS role_id,
  r.name AS role
FROM users u
LEFT JOIN roles r ON u.role_id = r.id
WHERE u.id = ?;
`,
    get_by_uuid: `
SELECT
  u.id AS user_id,
  u.uuid,
  u.username,
  u.email,
  u.created_at,
  r.id AS role_id,
  r.name AS role
FROM users u
LEFT JOIN roles r ON u.role_id = r.id
WHERE u.uuid = ?;
`,
    resolve_id_by_uuid: `
SELECT id FROM users
WHERE uuid = ?;
`,
    get_by_username: `
SELECT
  u.id AS user_id,
  u.uuid,
  u.username,
  u.password_hash,
  u.email,
  u.created_at,
  r.id AS role_id,
  r.name AS role
FROM users u
LEFT JOIN roles r ON u.role_id = r.id
WHERE u.username = ?;
`,
    update_email: `
UPDATE users
SET email = ?
WHERE id = ?;
`,
    update_password: `
UPDATE users
SET password_hash = ?
WHERE id = ?;
`,
    list_staff: `
SELECT
  u.uuid,
  u.username,
  u.email,
  u.created_at,
  r.name AS role
FROM users u
JOIN roles r ON r.id = u.role_id
WHERE r.name IN ('admin', 'ta')
ORDER BY u.id;
`,
    list_students: `
SELECT
  u.uuid,
  u.username,
  u.email,
  u.created_at,
  r.name AS role
FROM users u
JOIN roles r ON r.id = u.role_id
WHERE r.name = 'member'
ORDER BY u.username ASC, u.id ASC;
`,
  },
  questions: {
    create: `
INSERT INTO questions (uuid, title, description, grades, is_public)
VALUES (?, ?, ?, ?, ?);
`,
    get: `
SELECT id, uuid, title, description, grades, is_public, created_at
FROM questions
WHERE id = ?;
`,
    get_by_uuid: `
SELECT id, uuid, title, description, grades, is_public, created_at
FROM questions
WHERE uuid = ?;
`,
    resolve_id_by_uuid: `
SELECT id FROM questions
WHERE uuid = ?;
`,
    resolve_id_and_visibility_by_uuid: `
SELECT id, is_public FROM questions
WHERE uuid = ?;
`,
    get_all: `
SELECT uuid, title, description, grades, is_public, created_at
FROM questions
ORDER BY created_at DESC, id DESC;
`,
    get_all_public: `
SELECT uuid, title, description, grades, is_public, created_at
FROM questions
WHERE is_public = 1
ORDER BY created_at DESC, id DESC;
`,
    update: `
UPDATE questions
SET title = ?, description = ?, grades = ?, is_public = ?
WHERE id = ?;
`,
    update_visibility: `
UPDATE questions
SET is_public = ?
WHERE id = ?;
`,
    delete: `
DELETE FROM questions
WHERE id = ?;
`,
    get_by_title: `
SELECT id, uuid, title, is_public
FROM questions
WHERE LOWER(TRIM(title)) = LOWER(TRIM(?))
ORDER BY id ASC
LIMIT 1;
`,
    get_referencing_exams: `
SELECT e.uuid, e.title
FROM exam_questions eq
JOIN exams e ON e.id = eq.exam_id
WHERE eq.question_id = ?
ORDER BY e.created_at DESC;
`,
    get_submissions_by_question: `
SELECT id, file_path
FROM submissions
WHERE question_id = ?;
`,
    delete_submissions_by_question: `
DELETE FROM submissions
WHERE question_id = ?;
`,
    count_grades_by_question: `
SELECT COUNT(*) AS cnt
FROM grades
WHERE question_id = ?;
`,
    delete_grades_by_question: `
DELETE FROM grades
WHERE question_id = ?;
`,
    count_other_asset_refs: `
SELECT COUNT(*) AS cnt
FROM questions
WHERE id != ?
  AND (description LIKE ? OR CAST(grades AS CHAR) LIKE ?);
`,
  },
  submissions: {
    save: `
INSERT INTO submissions (uuid, user_id, question_id, exam_attempt_id, language, file_path)
VALUES (?, ?, ?, ?, ?, ?);
`,
    update_practice: `
UPDATE submissions
SET language = ?, created_at = CURRENT_TIMESTAMP
WHERE id = ? AND exam_attempt_id IS NULL;
`,
    get: `
SELECT
  s.id,
  s.uuid,
  s.user_id,
  u.uuid AS user_uuid,
  s.question_id,
  q.uuid AS question_uuid,
  s.exam_attempt_id,
  ea.uuid AS exam_attempt_uuid,
  e.uuid AS exam_uuid,
  e.title AS exam_title,
  s.language,
  s.file_path,
  s.created_at
FROM submissions s
JOIN users u ON u.id = s.user_id
JOIN questions q ON q.id = s.question_id
LEFT JOIN exam_attempts ea ON ea.id = s.exam_attempt_id
LEFT JOIN exams e ON e.id = ea.exam_id
WHERE s.id = ?;
`,
    get_by_uuid: `
SELECT
  s.id,
  s.uuid,
  s.user_id,
  u.uuid AS user_uuid,
  s.question_id,
  q.uuid AS question_uuid,
  s.exam_attempt_id,
  ea.uuid AS exam_attempt_uuid,
  e.uuid AS exam_uuid,
  e.title AS exam_title,
  s.language,
  s.file_path,
  s.created_at
FROM submissions s
JOIN users u ON u.id = s.user_id
JOIN questions q ON q.id = s.question_id
LEFT JOIN exam_attempts ea ON ea.id = s.exam_attempt_id
LEFT JOIN exams e ON e.id = ea.exam_id
WHERE s.uuid = ?;
`,
    get_all: `
SELECT
  s.uuid,
  u.uuid AS user_uuid,
  q.uuid AS question_uuid,
  q.is_public AS question_is_public,
  s.exam_attempt_id,
  e.uuid AS exam_uuid,
  e.title AS exam_title,
  s.language,
  s.file_path,
  s.created_at,
  u.username,
  q.title AS question_title
FROM submissions s
JOIN users u ON u.id = s.user_id
JOIN questions q ON q.id = s.question_id
LEFT JOIN exam_attempts ea ON ea.id = s.exam_attempt_id
LEFT JOIN exams e ON e.id = ea.exam_id
ORDER BY s.id DESC;
`,
    get_all_practice: `
SELECT
  s.uuid,
  u.uuid AS user_uuid,
  q.uuid AS question_uuid,
  q.is_public AS question_is_public,
  s.exam_attempt_id,
  NULL AS exam_uuid,
  NULL AS exam_title,
  s.language,
  s.file_path,
  s.created_at,
  u.username,
  q.title AS question_title
FROM submissions s
JOIN users u ON u.id = s.user_id
JOIN questions q ON q.id = s.question_id
WHERE s.exam_attempt_id IS NULL
ORDER BY s.id DESC;
`,
    get_all_exam: `
SELECT
  s.uuid,
  u.uuid AS user_uuid,
  q.uuid AS question_uuid,
  q.is_public AS question_is_public,
  s.exam_attempt_id,
  e.uuid AS exam_uuid,
  e.title AS exam_title,
  s.language,
  s.file_path,
  s.created_at,
  u.username,
  q.title AS question_title
FROM submissions s
JOIN users u ON u.id = s.user_id
JOIN questions q ON q.id = s.question_id
JOIN exam_attempts ea ON ea.id = s.exam_attempt_id
JOIN exams e ON e.id = ea.exam_id
ORDER BY s.id DESC;
`,
    get_by_user: `
SELECT
  s.uuid,
  u.uuid AS user_uuid,
  q.uuid AS question_uuid,
  q.is_public AS question_is_public,
  s.exam_attempt_id,
  e.uuid AS exam_uuid,
  e.title AS exam_title,
  s.language,
  s.file_path,
  s.created_at,
  u.username,
  q.title AS question_title
FROM submissions s
JOIN users u ON u.id = s.user_id
JOIN questions q ON q.id = s.question_id
LEFT JOIN exam_attempts ea ON ea.id = s.exam_attempt_id
LEFT JOIN exams e ON e.id = ea.exam_id
WHERE s.user_id = ?
ORDER BY s.id DESC;
`,
    get_by_user_practice: `
SELECT
  s.uuid,
  u.uuid AS user_uuid,
  q.uuid AS question_uuid,
  q.is_public AS question_is_public,
  s.exam_attempt_id,
  NULL AS exam_uuid,
  NULL AS exam_title,
  s.language,
  s.file_path,
  s.created_at,
  u.username,
  q.title AS question_title
FROM submissions s
JOIN users u ON u.id = s.user_id
JOIN questions q ON q.id = s.question_id
WHERE s.user_id = ? AND s.exam_attempt_id IS NULL
ORDER BY s.id DESC;
`,
    get_by_qid: `
SELECT * FROM submissions
WHERE question_id = ? AND exam_attempt_id IS NULL;
`,
    get_practice_by_sub: `
SELECT * FROM submissions
WHERE user_id = ? AND question_id = ? AND exam_attempt_id IS NULL;
`,
    get_by_attempt_question: `
SELECT * FROM submissions
WHERE user_id = ? AND question_id = ? AND exam_attempt_id = ?;
`,
    get_latest_by_sub: `
SELECT uuid, language, file_path, created_at
FROM submissions
WHERE user_id = ? AND question_id = ?
ORDER BY (exam_attempt_id IS NULL) DESC, created_at DESC, id DESC
LIMIT 1;
`,
    get_by_exam_attempt: `
SELECT
  eq.order_index,
  eq.question_id,
  s.id AS submission_id,
  s.uuid AS submission_uuid,
  s.file_path,
  s.language,
  s.created_at
FROM exam_questions eq
JOIN submissions s
  ON s.question_id = eq.question_id
  AND s.exam_attempt_id = ?
WHERE eq.exam_id = ?
ORDER BY eq.order_index ASC;
`,
    get_by_exam: `
SELECT
  eq.order_index,
  eq.question_id,
  ea.user_id,
  ea.id AS exam_attempt_id,
  s.id AS submission_id,
  s.uuid AS submission_uuid,
  s.file_path,
  s.language,
  s.created_at
FROM exam_attempts ea
JOIN exam_questions eq
  ON eq.exam_id = ea.exam_id
JOIN submissions s
  ON s.question_id = eq.question_id
  AND s.exam_attempt_id = ea.id
WHERE ea.exam_id = ?
ORDER BY ea.user_id ASC, eq.order_index ASC;
`,
  },
  jobs: {
    create: `
INSERT INTO jobs (uuid, type, handler_id)
SELECT ?, jt.id, ?
FROM job_types jt
WHERE jt.name = ?;
`,
    get_by_uuid: `
SELECT
  j.uuid,
  u.uuid AS handler_uuid,
  j.created_at,
  jt.name as type,
  jst.name as status
FROM jobs j
LEFT JOIN users u ON j.handler_id = u.id
LEFT JOIN job_types jt ON j.type = jt.id
LEFT JOIN job_statuses jst ON j.status = jst.id
WHERE j.uuid = ?;
`,
    get_status: `
SELECT
  jst.name as status
FROM jobs j
LEFT JOIN job_statuses jst ON j.status = jst.id
WHERE j.uuid = ?;
`,
    update_status: `
UPDATE jobs j
JOIN job_statuses s ON s.name = ?
SET j.status = s.id
WHERE j.uuid = ?;
`,
  },
  grades: {
    create_s: `INSERT INTO grades (uuid, user_id, question_id, score, comment) VALUES ?;`,
    create: `
INSERT INTO grades (uuid, user_id, question_id, score, comment)
VALUES (?, ?, ?, ?, ?);
`,
    get_by_id: `
SELECT
  g.id,
  g.uuid,
  g.user_id,
  u.uuid AS user_uuid,
  u.username,
  g.question_id,
  q.uuid AS question_uuid,
  q.title AS question_title,
  q.grades AS question_grades,
  g.score,
  g.comment,
  g.created_at,
  g.updated_at,
  (
    SELECT s.uuid
    FROM submissions s
    WHERE s.user_id = g.user_id AND s.question_id = g.question_id
    ORDER BY (s.exam_attempt_id IS NULL) DESC, s.created_at DESC, s.id DESC
    LIMIT 1
  ) AS submission_uuid
FROM grades g
LEFT JOIN users u ON g.user_id = u.id
LEFT JOIN questions q ON g.question_id = q.id
WHERE g.id = ?;
`,
    get_by_uuid: `
SELECT
  g.id,
  g.uuid,
  g.user_id,
  u.uuid AS user_uuid,
  u.username,
  g.question_id,
  q.uuid AS question_uuid,
  q.title AS question_title,
  q.grades AS question_grades,
  g.score,
  g.comment,
  g.created_at,
  g.updated_at,
  (
    SELECT s.uuid
    FROM submissions s
    WHERE s.user_id = g.user_id AND s.question_id = g.question_id
    ORDER BY (s.exam_attempt_id IS NULL) DESC, s.created_at DESC, s.id DESC
    LIMIT 1
  ) AS submission_uuid
FROM grades g
LEFT JOIN users u ON g.user_id = u.id
LEFT JOIN questions q ON g.question_id = q.id
WHERE g.uuid = ?;
`,
    get_all_base: `
SELECT
  g.uuid,
  u.uuid AS user_uuid,
  u.username,
  q.uuid AS question_uuid,
  q.title AS question_title,
  q.grades AS question_grades,
  g.score,
  g.comment,
  g.created_at,
  g.updated_at,
  (
    SELECT s.uuid
    FROM submissions s
    WHERE s.user_id = g.user_id AND s.question_id = g.question_id
    ORDER BY (s.exam_attempt_id IS NULL) DESC, s.created_at DESC, s.id DESC
    LIMIT 1
  ) AS submission_uuid
FROM grades g
LEFT JOIN users u ON g.user_id = u.id
LEFT JOIN questions q ON g.question_id = q.id
`,
    get_exam_attempts_base: `
SELECT
  a.uuid,
  e.uuid AS exam_uuid,
  e.title AS exam_title,
  u.uuid AS user_uuid,
  u.username,
  a.status,
  a.score,
  a.result,
  a.created_at,
  a.updated_at,
  COALESCE(
    (SELECT SUM(eq.points) FROM exam_questions eq WHERE eq.exam_id = a.exam_id),
    0
  ) AS exam_max_score,
  (
    SELECT COUNT(*)
    FROM exam_questions eq
    WHERE eq.exam_id = a.exam_id
  ) AS question_count
FROM exam_attempts a
LEFT JOIN exams e ON e.id = a.exam_id
LEFT JOIN users u ON u.id = a.user_id
`,
    update: `
UPDATE grades
SET user_id = ?, question_id = ?, score = ?, comment = ?
WHERE id = ?;
`,
    delete_by_uuid: `
DELETE FROM grades
WHERE uuid = ?;
`,
    upsert: `
INSERT INTO grades (uuid, user_id, question_id, score, comment)
VALUES (?, ?, ?, ?, ?)
ON DUPLICATE KEY UPDATE score = VALUES(score), comment = COALESCE(VALUES(comment), comment);
`,
  },
  materials: {
    get_all: `
SELECT
  m.uuid,
  m.title,
  m.chapter,
  m.description,
  m.filename,
  m.size_bytes,
  m.published,
  m.sort_order,
  q.uuid AS question_uuid,
  m.created_at
FROM materials m
LEFT JOIN questions q ON q.id = m.question_id
ORDER BY m.sort_order, m.id;
`,
    get_published: `
SELECT
  m.uuid,
  m.title,
  m.chapter,
  m.description,
  m.filename,
  m.size_bytes,
  m.published,
  m.sort_order,
  q.uuid AS question_uuid,
  m.created_at
FROM materials m
LEFT JOIN questions q ON q.id = m.question_id
WHERE m.published = 1
ORDER BY m.sort_order, m.id;
`,
    get_by_uuid: `
SELECT
  m.*,
  q.uuid AS question_uuid
FROM materials m
LEFT JOIN questions q ON q.id = m.question_id
WHERE m.uuid = ?;
`,
    create: `
INSERT INTO materials (uuid, title, description, filename, storage_key, size_bytes)
VALUES (?, ?, ?, ?, ?, ?);
`,
    update: `
UPDATE materials
SET title = ?, chapter = ?, description = ?, published = ?, sort_order = ?, question_id = ?
WHERE id = ?;
`,
    delete: `
DELETE FROM materials
WHERE id = ?;
`,
  },
  exams: {
    get_by_owner: `
SELECT
  e.*,
  u.uuid AS owner_uuid
FROM exams e
JOIN users u ON u.id = e.owner_id
WHERE e.owner_id = ?
ORDER BY e.created_at DESC;
`,
    get_published: `
SELECT
  e.*,
  u.uuid AS owner_uuid
FROM exams e
JOIN users u ON u.id = e.owner_id
WHERE e.status = 'published'
ORDER BY e.created_at DESC;
`,
    get_by_id: `
SELECT
  e.*,
  u.uuid AS owner_uuid
FROM exams e
JOIN users u ON u.id = e.owner_id
WHERE e.id = ?;
`,
    get_by_uuid: `
SELECT
  e.*,
  u.uuid AS owner_uuid
FROM exams e
JOIN users u ON u.id = e.owner_id
WHERE e.uuid = ?;
`,
    resolve_id_by_uuid: `
SELECT id FROM exams WHERE uuid = ?;
`,
    get_by_uuid_for_update: `
SELECT
  e.*,
  u.uuid AS owner_uuid
FROM exams e
JOIN users u ON u.id = e.owner_id
WHERE e.uuid = ?
FOR UPDATE;
`,
    create: `
INSERT INTO exams (
  uuid, owner_id, title, description,
  start_time, end_time, status, mode, threshold, ai_grading_config
)
VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?);
`,
    update: `
UPDATE exams
SET
  title = ?,
  description = ?,
  start_time = ?,
  end_time = ?,
  status = ?,
  mode = ?,
  threshold = ?,
  ai_grading_config = ?
WHERE id = ?;
`,
    delete: `
DELETE FROM exams
WHERE id = ?;
`,
    count_attempts: `
SELECT COUNT(*) AS cnt
FROM exam_attempts
WHERE exam_id = ?;
`,
    get_attempt_submission_files: `
SELECT s.id, s.file_path
FROM submissions s
JOIN exam_attempts ea ON ea.id = s.exam_attempt_id
WHERE ea.exam_id = ?;
`,
    delete_submissions_by_exam: `
DELETE s FROM submissions s
JOIN exam_attempts ea ON ea.id = s.exam_attempt_id
WHERE ea.exam_id = ?;
`,
    delete_attempts_by_exam: `
DELETE FROM exam_attempts
WHERE exam_id = ?;
`,
    delete_questions_by_exam: `
DELETE FROM exam_questions
WHERE exam_id = ?;
`,
  },
  exam_questions: {
    get_by_exam: `
SELECT
  eq.exam_id,
  eq.question_id,
  eq.order_index,
  eq.points,
  eq.grading_rules,
  q.uuid AS question_uuid,
  q.title,
  q.description,
  q.grades
FROM exam_questions eq
JOIN questions q ON q.id = eq.question_id
WHERE eq.exam_id = ?
ORDER BY eq.order_index ASC;
`,
    count_other_exam_links: `
SELECT COUNT(*) AS link_count
FROM exam_questions
WHERE question_id = ? AND exam_id != ?;
`,
    upsert: `
INSERT INTO exam_questions (exam_id, question_id, order_index, points, grading_rules)
VALUES (?, ?, ?, ?, ?)
ON DUPLICATE KEY UPDATE
  order_index = VALUES(order_index),
  points = VALUES(points),
  grading_rules = VALUES(grading_rules);
`,
    delete_link: `
DELETE FROM exam_questions
WHERE exam_id = ? AND question_id = ?;
`,
  },
  exam_attempts: {
    ensure_draft: `
INSERT IGNORE INTO exam_attempts (uuid, exam_id, user_id, status)
VALUES (?, ?, ?, 'draft');
`,
    get_by_exam_user: `
SELECT * FROM exam_attempts
WHERE exam_id = ? AND user_id = ?;
`,
    get_by_exam_user_for_update: `
SELECT * FROM exam_attempts
WHERE exam_id = ? AND user_id = ?
FOR UPDATE;
`,
    queue_from_draft: `
UPDATE exam_attempts
SET status = 'queued'
WHERE exam_id = ? AND user_id = ? AND status = 'draft';
`,
    get_drafts_with_exam: `
SELECT
  a.exam_id,
  a.user_id,
  e.end_time
FROM exam_attempts a
JOIN exams e ON e.id = a.exam_id
WHERE a.status = 'draft';
`,
    fail_stale_grading: `
UPDATE exam_attempts
SET status = 'failed'
WHERE status = 'grading' AND updated_at < NOW() - INTERVAL 3 HOUR;
`,
    get_next_queued: `
SELECT
  a.*,
  u.uuid AS user_uuid
FROM exam_attempts a
JOIN users u ON u.id = a.user_id
WHERE a.status = 'queued'
LIMIT 1;
`,
    claim_queued: `
UPDATE exam_attempts
SET status = 'grading'
WHERE exam_id = ? AND user_id = ? AND status = 'queued';
`,
    claim_for_regrade: `
UPDATE exam_attempts
SET status = 'grading'
WHERE exam_id = ? AND user_id = ? AND status IN ('draft', 'confirmed', 'review', 'failed', 'queued');
`,
    save_grade_result: `
UPDATE exam_attempts
SET status = ?, result = ?, score = ?
WHERE exam_id = ? AND user_id = ?;
`,
    mark_failed: `
UPDATE exam_attempts
SET status = 'failed'
WHERE exam_id = ? AND user_id = ?;
`,
    get_results_by_exam: `
SELECT
  a.uuid,
  a.exam_id,
  e.uuid AS exam_uuid,
  a.user_id,
  u.uuid AS user_uuid,
  u.username,
  a.status,
  a.result,
  a.score,
  a.created_at,
  a.updated_at
FROM exam_attempts a
JOIN exams e ON e.id = a.exam_id
JOIN users u ON u.id = a.user_id
WHERE a.exam_id = ?
ORDER BY a.updated_at DESC;
`,
    get_results_by_exam_user: `
SELECT
  a.id,
  a.uuid,
  a.exam_id,
  e.uuid AS exam_uuid,
  a.user_id,
  u.uuid AS user_uuid,
  u.username,
  a.status,
  a.result,
  a.score,
  a.created_at,
  a.updated_at
FROM exam_attempts a
JOIN exams e ON e.id = a.exam_id
JOIN users u ON u.id = a.user_id
WHERE a.exam_id = ? AND a.user_id = ?;
`,
    retry_failed: `
UPDATE exam_attempts
SET status = 'queued'
WHERE exam_id = ? AND user_id = ? AND status = 'failed';
`,
    confirm_review: `
UPDATE exam_attempts
SET score = ?, result = COALESCE(?, result), status = 'confirmed'
WHERE exam_id = ? AND user_id = ? AND status IN ('review', 'failed');
`,
  },
};

class Database {
  constructor() {
    this.pool = null;
    this.isInitialized = false;
    this.STMT = STMT;
  }

  async begin(config) {
    if (this.isInitialized) return;
    try {
      this.pool = MySQL.createPool({
        /*
        host: config.HOST,
        port: config.PORT,
        user: config.USER,
        password: config.PASSWORD,
        database: config.DATABASE,
        */
        ...config,
        timezone: "Z", // keep all mysql2 date/timestamp conversions strictly in UTC
        waitForConnections: true,
        multipleStatements: true, // multi-command
        // enableKeepAlive: true,
        // keepAliveInitialDelay: 0,
        connectionLimit: 10,
        queueLimit: 0,
      });

      // lock every pooled MySQL session to UTC so NOW() and CURRENT_TIMESTAMP never drift
      this.pool.on("connection", (conn) => {
        conn.query("SET time_zone = '+00:00'");
      });

      // init SQL
      const rawSQL_init = await fs
        .readFile(path.join(CONFIG.PATH_SQL, "init.sql"), "utf-8")
        .catch((e) => {
          if (e.code === "ENOENT") return "";
          else throw e;
        });
      const SQL_init = cleanSQL(rawSQL_init);
      if (SQL_init) await this.pool.query(SQL_init);

      // idempotent column sync for existing DBs that already have a grades table w/o comment or updated_at
      const [gradeCols] = await this.pool.execute(
        `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'grades'
         AND COLUMN_NAME IN ('comment', 'updated_at')`
      );
      const existingGradeCols = new Set(gradeCols.map((row) => row.COLUMN_NAME));
      if (!existingGradeCols.has("comment")) {
        await this.pool.execute("ALTER TABLE grades ADD COLUMN comment TEXT NULL AFTER score");
        console.log("[DB] Added missing column grades.comment");
      }
      if (!existingGradeCols.has("updated_at")) {
        await this.pool.execute(
          "ALTER TABLE grades ADD COLUMN updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER created_at"
        );
        console.log("[DB] Added missing column grades.updated_at");
      }

      // idempotent column sync for existing DBs that already have an exams table w/o ai_grading_config
      const [examCols] = await this.pool.execute(
        `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'exams'
         AND COLUMN_NAME = 'ai_grading_config'`
      );
      if (!examCols.length) {
        await this.pool.execute("ALTER TABLE exams ADD COLUMN ai_grading_config JSON NULL AFTER threshold");
        console.log("[DB] Added missing column exams.ai_grading_config");
      }

      // idempotent column sync for existing DBs that already have exam_questions w/o grading_rules
      const [examQCols] = await this.pool.execute(
        `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'exam_questions'
         AND COLUMN_NAME = 'grading_rules'`
      );
      if (!examQCols.length) {
        await this.pool.execute("ALTER TABLE exam_questions ADD COLUMN grading_rules JSON NULL AFTER points");
        console.log("[DB] Added missing column exam_questions.grading_rules");
      }

      // idempotent migration for questions.is_public & questions.description MEDIUMTEXT
      const [questionCols] = await this.pool.execute(
        `SELECT COLUMN_NAME, DATA_TYPE FROM INFORMATION_SCHEMA.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'questions'
         AND COLUMN_NAME IN ('is_public', 'description')`
      );
      const questionColMap = new Map(questionCols.map((row) => [row.COLUMN_NAME, String(row.DATA_TYPE || '').toLowerCase()]));
      if (!questionColMap.has("is_public")) {
        await this.pool.execute(
          "ALTER TABLE questions ADD COLUMN is_public TINYINT(1) NOT NULL DEFAULT 1 AFTER grades"
        );
        console.log("[DB] Added missing column questions.is_public");
      }
      if (questionColMap.get("description") === "text") {
        await this.pool.execute("ALTER TABLE questions MODIFY COLUMN description MEDIUMTEXT NOT NULL");
        console.log("[DB] Upgraded questions.description to MEDIUMTEXT");
      }

      // idempotent migration for submissions practice vs exam_attempt_id isolation
      const [subCols] = await this.pool.execute(
        `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'submissions'
         AND COLUMN_NAME IN ('exam_attempt_id', 'attempt_scope_key')`
      );
      const existingSubCols = new Set(subCols.map((row) => row.COLUMN_NAME));
      if (!existingSubCols.has("exam_attempt_id")) {
        await this.pool.execute(
          "ALTER TABLE submissions ADD COLUMN exam_attempt_id INT NULL DEFAULT NULL AFTER question_id"
        );
        console.log("[DB] Added missing column submissions.exam_attempt_id");
      }
      if (!existingSubCols.has("attempt_scope_key")) {
        await this.pool.execute(
          "ALTER TABLE submissions ADD COLUMN attempt_scope_key INT GENERATED ALWAYS AS (IFNULL(exam_attempt_id, 0)) STORED AFTER exam_attempt_id"
        );
        console.log("[DB] Added missing generated column submissions.attempt_scope_key");
      }

      // inspect existing indexes on submissions before touching unique constraints
      const [subStats] = await this.pool.execute(
        `SELECT INDEX_NAME, NON_UNIQUE, SEQ_IN_INDEX, COLUMN_NAME
         FROM INFORMATION_SCHEMA.STATISTICS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'submissions'
         ORDER BY INDEX_NAME, SEQ_IN_INDEX`
      );
      const subIndexMap = new Map();
      for (const row of subStats) {
        if (!subIndexMap.has(row.INDEX_NAME)) {
          subIndexMap.set(row.INDEX_NAME, { nonUnique: Number(row.NON_UNIQUE), cols: [] });
        }
        subIndexMap.get(row.INDEX_NAME).cols.push(row.COLUMN_NAME);
      }

      // guard: only add uq_submissions_user_question_scope if absent, deduplicating any anomalous duplicates first
      if (!subIndexMap.has("uq_submissions_user_question_scope")) {
        const [dedupRes] = await this.pool.execute(
          `DELETE s1 FROM submissions s1
           INNER JOIN submissions s2
             ON s1.user_id = s2.user_id
             AND s1.question_id = s2.question_id
             AND s1.attempt_scope_key = s2.attempt_scope_key
             AND s1.id < s2.id`
        );
        if (dedupRes?.affectedRows > 0) {
          console.warn(`[DB] Cleaned ${dedupRes.affectedRows} duplicate submission row(s) before adding scoped unique key`);
        }
        await this.pool.execute(
          "ALTER TABLE submissions ADD UNIQUE KEY uq_submissions_user_question_scope (user_id, question_id, attempt_scope_key)"
        );
        console.log("[DB] Added unique index submissions.uq_submissions_user_question_scope");
      }

      if (!subIndexMap.has("idx_submissions_exam_attempt")) {
        await this.pool.execute(
          "ALTER TABLE submissions ADD INDEX idx_submissions_exam_attempt (exam_attempt_id)"
        );
        console.log("[DB] Added index submissions.idx_submissions_exam_attempt");
      }

      // safely drop legacy UNIQUE(user_id, question_id) now that uq_submissions_user_question_scope covers user_id FK
      for (const [idxName, info] of subIndexMap.entries()) {
        if (idxName === "PRIMARY" || idxName === "uq_submissions_user_question_scope") continue;
        if (info.nonUnique === 0 && info.cols.length === 2 && info.cols[0] === "user_id" && info.cols[1] === "question_id") {
          const safeIdx = idxName.replace(/`/g, "``");
          await this.pool.execute(`ALTER TABLE submissions DROP INDEX \`${safeIdx}\``);
          console.log(`[DB] Dropped legacy unique index submissions.${idxName}`);
        }
      }

      // idempotent FK constraint for submissions.exam_attempt_id -> exam_attempts(id)
      const [subFks] = await this.pool.execute(
        `SELECT CONSTRAINT_NAME
         FROM INFORMATION_SCHEMA.KEY_COLUMN_USAGE
         WHERE TABLE_SCHEMA = DATABASE()
           AND TABLE_NAME = 'submissions'
           AND COLUMN_NAME = 'exam_attempt_id'
           AND REFERENCED_TABLE_NAME = 'exam_attempts'`
      );
      if (!subFks.length) {
        const [orphanRes] = await this.pool.execute(
          `UPDATE submissions s
           LEFT JOIN exam_attempts ea ON ea.id = s.exam_attempt_id
           SET s.exam_attempt_id = NULL
           WHERE s.exam_attempt_id IS NOT NULL AND ea.id IS NULL`
        );
        if (orphanRes?.affectedRows > 0) {
          console.warn(`[DB] Nullified ${orphanRes.affectedRows} orphaned submission exam_attempt_id reference(s)`);
        }
        await this.pool.execute(
          `ALTER TABLE submissions
           ADD CONSTRAINT fk_submissions_exam_attempt
           FOREIGN KEY (exam_attempt_id) REFERENCES exam_attempts(id)
           ON DELETE RESTRICT`
        );
        console.log("[DB] Added foreign key submissions.fk_submissions_exam_attempt");
      }

      // Explicit opt-in for local development only. Never reset existing accounts.
      if (CONFIG.IS_IN_DEV && process.env.ACG_SEED_DEMO_TA === "true") {
        if (!process.env.PASSWORD_PEPPER) {
          console.warn("[DB] Demo TA skipped: PASSWORD_PEPPER is missing");
        } else {
          const [existing] = await this.pool.execute(
            "SELECT u.username, r.name AS role FROM users u JOIN roles r ON r.id = u.role_id WHERE u.username = ? OR u.email = ?",
            ["ta01", "ta01@example.com"],
          );
          if (existing.length) {
            console.log("[DB] Demo TA seed skipped: username or email already exists");
          } else {
            const hash = await bcrypt.hash("ta01" + process.env.PASSWORD_PEPPER, 10);
            try {
              await this.pool.execute(
                "INSERT INTO users (uuid, username, password_hash, email, role_id) SELECT ?, ?, ?, ?, id FROM roles WHERE name = ?",
                ["11111111-1111-4111-8111-111111111103", "ta01", hash, "ta01@example.com", "ta"],
              );
              console.log("[DB] Demo TA created: ta01");
            } catch (error) {
              if (error.code !== "ER_DUP_ENTRY") throw error;
              console.warn("[DB] Demo TA seed skipped: account already exists");
            }
          }
        }
      }

      // Explicit opt-in for local development only: seed teacher01 (admin) & student01 (member) matching current PASSWORD_PEPPER
      if (CONFIG.IS_IN_DEV && process.env.ACG_SEED_DEMO_ACCOUNTS === "true") {
        if (!process.env.PASSWORD_PEPPER) {
          console.warn("[DB] Demo accounts skipped: PASSWORD_PEPPER is missing");
        } else {
          const demoAccounts = [
            {
              uuid: "11111111-1111-4111-8111-111111111104",
              username: "teacher01",
              password: "teacher01",
              email: "teacher01@example.com",
              role: "admin",
            },
            {
              uuid: "11111111-1111-4111-8111-111111111105",
              username: "student01",
              password: "student01",
              email: "student01@example.com",
              role: "member",
            },
          ];
          for (const acct of demoAccounts) {
            const [existing] = await this.pool.execute(
              "SELECT id FROM users WHERE username = ? OR email = ?",
              [acct.username, acct.email],
            );
            if (existing.length) continue;
            const hash = await bcrypt.hash(acct.password + process.env.PASSWORD_PEPPER, 10);
            try {
              await this.pool.execute(
                "INSERT INTO users (uuid, username, password_hash, email, role_id) SELECT ?, ?, ?, ?, id FROM roles WHERE name = ?",
                [acct.uuid, acct.username, hash, acct.email, acct.role],
              );
              console.log(`[DB] Local demo account created: ${acct.username} (${acct.role})`);
            } catch (error) {
              if (error.code !== "ER_DUP_ENTRY") throw error;
            }
          }
        }
      }


      // once SQL
      const rawSQL_once = await fs
        .readFile(path.join(CONFIG.PATH_SQL, "once.sql"), "utf-8")
        .catch((e) => {
          if (e.code === "ENOENT") return "";
          else throw e;
        });
      const SQL_once = cleanSQL(rawSQL_once);
      if (SQL_once) {
        await this.pool.query(SQL_once);
        fs.rename(
          path.join(CONFIG.PATH_SQL, "once.sql"),
          path.join(CONFIG.PATH_SQL, "once.sql.d"),
        );
      }

      // const _f_recursive = async (cPath, node) => {
      //   try {
      //     const files = await fs.readdir(cPath, { withFileTypes: true });
      //     for (const file of files) {
      //       if (file.isDirectory()) {
      //         if (file.name.startsWith('.')) continue;
      //         node[file.name] ??= {};
      //         await _f_recursive(path.join(cPath, file.name), node[file.name]);
      //       } else {
      //         if (!file.name.endsWith('.sql')) continue;
      //         const str = await fs.readFile(path.join(cPath, file.name), 'utf-8');
      //         const stmt_name = path.basename(file.name, '.sql');
      //         node[stmt_name] = await this.pool.prepare(str);
      //       }
      //     }
      //   } catch (e) { console.error(`[DB]❌/begin()/_f_recursive():>\n`, e); }
      // };

      // await _f_recursive(CONFIG.PATH_SQL, this.STMT);
      this.isInitialized = true;
    } catch (e) {
      console.error(`[DB]❌/begin():>\n`, e);
    }
  }

  async close() {
    if (this.pool) {
      await this.pool.end();
      this.isInitialized = false;
    }
  }

  /**
   * Executor
   * @param {Object} executor pool/connection instance
   * @param {string} sql SQL stmt
   * @param {Array} params array params
   * @param {boolean} isBulk batch writing
   */
  async _run(executor, sql, params = [], isBulk = false) {
    if (!this.isInitialized) {
      throw new Error("Database is not ready");
    }

    // batch
    if (isBulk) {
      if (!Array.isArray(params) || params.length === 0) {
        return { affectedRows: 0 };
      }
      const result = await executor.query(sql, [params]);
      return result;
    }

    // standard
    const rows = await executor.execute(sql, params);
    return rows;
  }

  /**
   * Single query
   * @param {string} sql SQL stmt
   * @param {Array} params array params
   * @param {Object} options Options { isBulk: boolean }
   */
  async query(sql, params = [], { isBulk = false } = {}) {
    return this._run(this.pool, sql, params, isBulk);
  }

  /**
   * Complex transaction
   * @param {Function} callback transaction callback(tx)
   */
  async transaction(callback) {
    if (!this.isInitialized) {
      throw new Error("Database is not ready");
    }

    const conn = await this.pool.getConnection();
    await conn.beginTransaction();

    // for callback used interface
    const tx = {
      STMT: this.STMT,
      query: (sql, params = [], { isBulk = false } = {}) => {
        return this._run(conn, sql, params, isBulk);
      },
    };

    try {
      const result = await callback(tx);
      await conn.commit();
      return result;
    } catch (error) {
      await conn.rollback();
      throw error;
    } finally {
      conn.release();
    }
  }
}

export const database = new Database();
export default database;
