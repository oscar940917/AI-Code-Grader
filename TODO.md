# TODO List

---

## Summary

- [ ] Textbooks
- [ ] Questions
- [ ] Exercises/Exams
  - [ ] Grades

- [ ] link topic.json about "相關授課章節"
- [ ] grade ( config-able by topic/*.json)
- [ ] RND test input
- [ ] pool topic from topic-lib
- [ ] paper GUI like exam in HTML

## Full-end

- [ ] HTML
  - [ ] exam paper GUI
    - [ ] clickable Question
    - [ ] textbook link (w/o exam-mode)
  - [ ] Textbooks
    - [ ] PDF viewer
    - [ ] PPT viewer
- [ ] DB
  - [ ] account
  - [ ] data (grade, ...)
- [ ] API
  - [x] /routes/api/users
    - [x] /login {username, password}
    - [ ] /signin {username, password, key}
    - [x] /logout {}
    - [x] auth {token}
    - [ ] /profile
  - [ ] /routes/api/admin
    - [ ] /
  - [ ] /routes/api/q Questions
    - [x] /:id
    - [ ] /admin
      - [x] create
      - [ ] edit
      - [ ] delete
    - [ ] /user
      - [ ] /answer
  - [ ] /routes/api/textbooks Textbooks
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

###

@Hoyu

save password w/ hashing to avoid DB leak; DO NOT save as plain text!!

- [ ] change user table .password -> .password_hash

@Wen

HTML for client is required

- [ ] Login dialog
- [ ] Signin dialog
- [ ] Logout button

@youchen624

Error class is a good function in program, it should be exist

- [ ] Mode
  - [ ] classified users
  - [ ] admin change mode (exam/normal)
- [ ] Error type
- [ ] API rate limit 'express-rate-limit'

## Vote

### 1. SHOULD "/routes/api/users.js" merge to "/app.js"

all login/logout/auth will turn into the default actions

Yes/No - 0/0

### 2. Should configure the workflow (Node.js)?

Yes/No - 0/0
