-- This file ("init.sql") will be executed every time when the database starts up.
-- This behavior is handled by "/src/db.js".

ALTER DATABASE code_grader_db
CHARACTER SET = utf8mb4
COLLATE = utf8mb4_unicode_ci;
-- ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci


CREATE TABLE IF NOT EXISTS roles (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(32) UNIQUE NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

INSERT INTO roles (id, name) VALUES
(1, 'admin'),
(2, 'member')
ON DUPLICATE KEY UPDATE name = VALUES(name);

-- make sure ta role is always here too
INSERT INTO roles (name) VALUES
('ta')
ON DUPLICATE KEY UPDATE name = VALUES(name);

CREATE TABLE IF NOT EXISTS users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  uuid CHAR(36) UNIQUE NOT NULL,
  username VARCHAR(32) UNIQUE NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  email VARCHAR(128) UNIQUE NOT NULL,
  role_id INT NOT NULL DEFAULT 2,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_users_role FOREIGN KEY (role_id) REFERENCES roles(id)
    ON DELETE RESTRICT ON UPDATE CASCADE
);

-- seed users with fixed v4-format UUIDs so external API never touches internal id
INSERT INTO users (id, uuid, username, password_hash, email, role_id) VALUES
(1, '11111111-1111-4111-8111-111111111101', 'admin', '$2b$10$EDiGwAK8Y80r3fT3ooSQvuclFs1AYc/B7Cq6XTOdYkiVM4eDx1aLe', 'test@tmail.com', 1),
(2, '11111111-1111-4111-8111-111111111102', 'user', '$2b$10$EDiGwAK8Y80r3fT3ooSQvuclFs1AYc/B7Cq6XTOdYkiVM4eDx1aLe', 'test2@tmail.com', 2)
ON DUPLICATE KEY UPDATE username = VALUES(username);

CREATE TABLE IF NOT EXISTS questions (
  id INT AUTO_INCREMENT PRIMARY KEY,
  uuid CHAR(36) UNIQUE NOT NULL,
  title VARCHAR(255) NOT NULL,
  description MEDIUMTEXT NOT NULL,
  grades JSON NOT NULL,
  is_public TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- exams tables: internal INT id for fast joins, external CHAR(36) uuid for API boundary
-- exam settings live in exams; question contents live in questions; linked M2M via exam_questions
CREATE TABLE IF NOT EXISTS exams (
  id INT AUTO_INCREMENT PRIMARY KEY,
  uuid CHAR(36) UNIQUE NOT NULL,
  owner_id INT NOT NULL,
  title VARCHAR(255) NOT NULL,
  description TEXT NOT NULL,
  start_time VARCHAR(64) NOT NULL DEFAULT '',
  end_time VARCHAR(64) NOT NULL DEFAULT '',
  status VARCHAR(20) NOT NULL DEFAULT 'draft',
  mode VARCHAR(20) NOT NULL DEFAULT 'points',
  threshold DOUBLE NOT NULL DEFAULT 0,
  ai_grading_config JSON NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_exams_owner FOREIGN KEY (owner_id) REFERENCES users(id)
    ON DELETE RESTRICT ON UPDATE CASCADE
);

-- many-to-many join table so one exam has many questions and questions can be reused across exams
CREATE TABLE IF NOT EXISTS exam_questions (
  id INT AUTO_INCREMENT PRIMARY KEY,
  exam_id INT NOT NULL,
  question_id INT NOT NULL,
  order_index INT NOT NULL DEFAULT 0,
  points INT NOT NULL DEFAULT 100,
  grading_rules JSON NULL,
  UNIQUE (exam_id, question_id),
  INDEX idx_exam_questions_order (exam_id, order_index),
  CONSTRAINT fk_exam_questions_exam FOREIGN KEY (exam_id) REFERENCES exams(id)
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT fk_exam_questions_question FOREIGN KEY (question_id) REFERENCES questions(id)
    ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS exam_attempts (
  id INT AUTO_INCREMENT PRIMARY KEY,
  uuid CHAR(36) UNIQUE NOT NULL,
  exam_id INT NOT NULL,
  user_id INT NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'draft',
  result JSON NULL,
  score DOUBLE NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE (exam_id, user_id),
  CONSTRAINT fk_exam_attempts_exam FOREIGN KEY (exam_id) REFERENCES exams(id)
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT fk_exam_attempts_user FOREIGN KEY (user_id) REFERENCES users(id)
    ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS submissions (
  id INT AUTO_INCREMENT PRIMARY KEY,
  uuid CHAR(36) UNIQUE NOT NULL,
  user_id INT NOT NULL,
  question_id INT NOT NULL,
  exam_attempt_id INT NULL DEFAULT NULL,
  attempt_scope_key INT GENERATED ALWAYS AS (IFNULL(exam_attempt_id, 0)) STORED,
  language VARCHAR(32) NOT NULL DEFAULT 'C/C++',
  file_path VARCHAR(512) NOT NULL,  -- relative path
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_submissions_user_question_scope (user_id, question_id, attempt_scope_key),
  INDEX idx_submissions_exam_attempt (exam_attempt_id),
  CONSTRAINT fk_submissions_user FOREIGN KEY (user_id) REFERENCES users(id)
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_submissions_question FOREIGN KEY (question_id) REFERENCES questions(id)
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_submissions_exam_attempt FOREIGN KEY (exam_attempt_id) REFERENCES exam_attempts(id)
    ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS job_types (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(32) UNIQUE NOT NULL
);

INSERT INTO job_types (id, name) VALUES
(1, 'COMPILE_CODE'),
(2, 'GRADE_CODES')
ON DUPLICATE KEY UPDATE name = VALUES(name);

CREATE TABLE IF NOT EXISTS job_statuses (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(32) UNIQUE NOT NULL
);

INSERT INTO job_statuses (id, name) VALUES
(1, 'pending'),
(2, 'processing'),
(3, 'completed'),
(4, 'failed'),
(5, 'cancelled'),
(6, 'pausing')
ON DUPLICATE KEY UPDATE name = VALUES(name);

CREATE TABLE IF NOT EXISTS jobs (
  id INT AUTO_INCREMENT PRIMARY KEY,
  uuid CHAR(36) UNIQUE NOT NULL,
  -- uuid UUID UNIQUE NOT NULL, -- ALT
  type INT NOT NULL,
  status INT NOT NULL DEFAULT 1,
  handler_id INT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_jobs_type FOREIGN KEY (type) REFERENCES job_types(id)
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_jobs_status FOREIGN KEY (status) REFERENCES job_statuses(id)
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_jobs_handler FOREIGN KEY (handler_id) REFERENCES users(id)
    ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS grades (
  id INT AUTO_INCREMENT PRIMARY KEY,
  uuid CHAR(36) UNIQUE NOT NULL,
  user_id INT NOT NULL,
  question_id INT NOT NULL,
  score INT NOT NULL DEFAULT 0,
  comment TEXT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE (user_id, question_id),
  CONSTRAINT fk_grades_user_id FOREIGN KEY (user_id) REFERENCES users(id)
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_grades_quetions_id FOREIGN KEY (question_id) REFERENCES questions(id)
    ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS materials (
  id INT AUTO_INCREMENT PRIMARY KEY,
  uuid CHAR(36) UNIQUE NOT NULL,
  title VARCHAR(255) NOT NULL,
  chapter VARCHAR(120) NOT NULL DEFAULT '',
  description TEXT NOT NULL,
  filename VARCHAR(255) NOT NULL,
  storage_key CHAR(36) NOT NULL UNIQUE,
  size_bytes INT NOT NULL,
  published BOOLEAN NOT NULL DEFAULT FALSE,
  sort_order INT NOT NULL DEFAULT 0,
  question_id INT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (question_id) REFERENCES questions(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
