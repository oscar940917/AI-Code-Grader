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

CREATE TABLE IF NOT EXISTS users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  username VARCHAR(32) UNIQUE NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  email VARCHAR(128) UNIQUE NOT NULL,
  role_id INT NOT NULL DEFAULT 2,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_users_role FOREIGN KEY (role_id) REFERENCES roles(id)
    ON DELETE RESTRICT ON UPDATE CASCADE
);

INSERT INTO users (id, username, password_hash, email, role_id) VALUES
(1, 'admin', '$2b$10$EDiGwAK8Y80r3fT3ooSQvuclFs1AYc/B7Cq6XTOdYkiVM4eDx1aLe', 'test@tmail.com', 1),
(2, 'user', '$2b$10$EDiGwAK8Y80r3fT3ooSQvuclFs1AYc/B7Cq6XTOdYkiVM4eDx1aLe', 'test2@tmail.com', 2)
ON DUPLICATE KEY UPDATE username = VALUES(username);

CREATE TABLE IF NOT EXISTS questions (
  id INT AUTO_INCREMENT PRIMARY KEY,
  title VARCHAR(255) NOT NULL,
  description TEXT NOT NULL,
  grades JSON NOT NULL
);

CREATE TABLE IF NOT EXISTS submissions (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  question_id INT NOT NULL,
  language VARCHAR(32) NOT NULL DEFAULT 'C/C++',
  file_path VARCHAR(512) NOT NULL,  -- relative path
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (user_id, question_id),
  CONSTRAINT fk_submissions_user FOREIGN KEY (user_id) REFERENCES users(id)
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_submissions_question FOREIGN KEY (question_id) REFERENCES questions(id)
    ON DELETE RESTRICT ON UPDATE CASCADE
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
  uuid VARCHAR(36) UNIQUE NOT NULL,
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
  user_id INT NOT NULL,
  question_id INT NOT NULL,
  score INT NOT NULL DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (user_id, question_id),
  CONSTRAINT fk_grades_user_id FOREIGN KEY (user_id) REFERENCES users(id)
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_grades_quetions_id FOREIGN KEY (question_id) REFERENCES questions(id)
    ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS materials (
 id INT AUTO_INCREMENT PRIMARY KEY,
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
