# TODO List

---

## Summary

- [ ] Textbooks
- [ ] Questions
- [ ] Exercises
  - [ ] Grades

10/27

codes (submissions) -> save at /data/codes by UID -> save UID in database

10/15

- [ ] receive code files API
  - [ ] uploads by user/admin
- [ ] API grade condition list in topic.json
  - [ ] AI mark where it is what matches conditions

10/01

- [ ] link topic.json about "相關授課章節"
- [ ] grade ( config-able by topic/*.json)
- [ ] RND test input
- [ ] pool topic from topic-lib
- [ ] paper GUI like exam in HTML

## Full-end

- [ ] HTML
  - [ ] paper GUI
    - [ ] clickable Question
    - [ ] textbook link
  - [ ] Questions
    - [ ] viewer
  - [ ] Textbooks
    - [ ] PDF viewer
    - [ ] PPT viewer
- [ ] DB
  - [ ] users
  - [ ] data (grade, ...)
  - [ ] exams
  - [ ] questions
- [ ] API
  - [ ] using RESTful format (see below) & abandon the old

<!-- ⬜🟦⏳⌛✅❌'├─'└─'　'&emsp;' -->
| State | Route | HTTP Method | Function | 中 |
| :--: | :-- | :-- | :-- | :-- |
| 🟢 | `/api/v1` | | root | |
| 🟦 | ├─`/users` | [GET\|POST] | profile/signup | 帳號資訊 |
| 🟦 | ├─`/users/:id` | [GET\|PUT\|PATCH] | profile+edit | 帳號資訊 |
| ✅ | ├─`/token` | [GET\|DELETE] | user .login/.logout | 登入/登出 |
| 🟦 | ├─`/questions` | [POST] | new | 創建題目 |
| 🟦 | ├─`/questions/:id` | [GET\|DELETE\|PUT\|PATCH] | get/del/new/edit | 題目 |
| 🟦 | ├─`/submissions` | [GET\|POST] | get/upload | 作答 |
| 🟦 | ├─`/submissions/:id/files` | [GET\|DELETE\|PUT\|PATCH] | get/del/new/edit | 作答之 |
| ⬜ | ├─`/textbooks` | [POST] | new | 教材 |
| ⬜ | ├─`/textbooks/:id` | [GET\|PUT\|PATCH\|DELETE] | get/edit/del | 教材 |
| ⬜ | └─`/` | | | |

/submissions {question_id, file} -> {submission_id}

/submissions/:id/files

- old (tmp del)
  - [x] /api/users      | Users
    - [x] /login {username, password}
    - [ ] /signup {username, password, key}
    - [x] /logout {}
    - [x] auth {token}
    - [ ] /profile
    - [ ] /:id
  - [ ] /api/admin      | Admin ctrl
    - [ ] /signup-key
      - [ ] /generate
      - [ ] /list
    - [ ] /users
      - [ ] /
  - [ ] /api/q          | Questions
    - [x] /:id
    - [ ] /admin
      - [x] create
      - [ ] edit
      - [ ] delete
    - [ ] /answer
  - [ ] /api/textbooks  | Textbooks
    - [ ] /:id
    - [ ] /admin
      - [ ] create
      - [ ] edit
      - [ ] delete

## APP

-> front-end HTML + User-interaction

-> API requires

-> back-end processing + Database interactions

-> Response

-> refresh front-end HTML

- [ ] use Docker to run Node.js App
- [ ] use Docker to run MySQL

###

@Hoyu

save password by hashing to avoid bad thing when a DB leak occurred; DO NOT save PWD as plain text!!

- [ ] change user table .password -> .password_hash

@Wen

HTML for client is required

- [ ] Login dialog
- [ ] Signin dialog
- [ ] Logout button

@youchen624

Error class is a good function in program, it should be exist

"/api/v1/tokens" on 'logout', token has not deleted(join black-list)

- [ ] Exams | TMP removed*
  - [ ] using UID
  - [ ] relate to Questions' ID
  - [ ] admin create/modify/cancel/start/stop, grade
- [ ] Mode  | TMP removed
  - [ ] classified users
  - [ ] admin change mode (exam/normal)
- [ ] RND std testing input
  - [ ] cases[].input \<string> -> \<{type, value}>
- [ ] Error type for global
- [ ] API rate limit 'express-rate-limit'

## Vote

### 2. Should configure the workflow (Node.js/SQL/PY)?

Yes/No - 0/0

### 4. Should submissions be able to submit multi times?

Yes/No - 0/0

### 5. Rebuild "testing cases settings" into "grades.conditions" to make it configurable

Yes/No - 0/0

### 1. SHOULD "/routes/api/users.js" merge to "/app.js"

!#ABANDONED

### 3. Should lock all services except the exam functions for users during an exam-mode?

!#ABANDONED
