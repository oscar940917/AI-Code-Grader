# TODO List

---

## Summary

- [ ] Textbooks
- [ ] Questions
- [ ] Exercises
  - [ ] Grades

11/18
/api/v1/token add revoke-able on DELETE by a black list in Database

11/12

SQL: change .sql to be in .js

/src/grade_codes.js:96 #TODO @here

11/05

code test with ai judge

CMP with diff AI tool

web HTML

show the diff on the HTML to view what AI generated from the input(codes AND prompt)

11/04

using work pool at the Sandbox docker queue default-size: 5

11/03

question.grade

1. recursive id setting
2. serialized each condition lists
3. await all condition lists
4. assign each scores
5. calculate the score
6. done

AI judge

1. build a systemInstruction
2. prepare content with all submissions data
3. serialized ID to all conditions
4. sent the formatted-list request to AI
5. parse and format the responses

AI received data (System Instructions)

```json
{
  question_id: n,
  judgement_rules: [
    {rule_id: n, prompt: ""},
    {rule_id: n, prompt: ""},
    ...
  ]
}
```

AI received data (User contents, possible unsafe)

```json
{
  question_id: n,
  submissions: [
    {submission_id: n, code: ""},
    {submission_id: n, code: ""},
    ...
  ]
}
```

AI result data

```json
{
  submission_id: {
    rule_id: {passed: t/f},
    rule_id: {passed: t/f},
    ...
  },
  ...
}
```

11/02

jobs create/get done; then-> jobs/compile & jobs/grade -> real AL judge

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
| 🟦 | ├─`/jobs` | [POST] | new | 創建工作 |
| 🟦 | ├─`/jobs/:id` | [GET] | get | 工作 |
| ⬜ | ├─`/textbooks` | [POST] | new | 教材 |
| ⬜ | ├─`/textbooks/:id` | [GET\|PUT\|PATCH\|DELETE] | get/edit/del | 教材 |
| ⬜ | └─`/` | | | |

/submissions {question_id, file} -> {submission_id}

/submissions/:id/files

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

- [ ] use AI Batch API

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
