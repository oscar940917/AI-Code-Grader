# AI Code Grader — Node.js API v1 文件

本目錄為 AI Code Grader 的核心後端服務（Node.js ESM + Express `5.2.1` + MySQL 8），預設監聽於 `http://localhost:3000`，同時負責託管 `../frontend` 的 Clean URL 頁面與提供 `/api/v1/*` RESTful API。

> 所有 API 邊界皆嚴格採用 **RFC 4122 UUID** 識別資源，絕不暴露資料庫內部整數主鍵（`id`）。

---

## 認證與通用規範

- **驗證機制**：透過 `POST /api/v1/tokens` 核發 JWT 並寫入 `HttpOnly`、`SameSite=Lax` Cookie（名稱為 `token`，效期 `1 小時`）。前端呼叫受保護端點時須攜帶 `credentials: 'include'`。
- **角色權限**：
  - `admin`：教師／系統管理員（擁有題庫、考試、教材、批改、複核、成績與教職員帳號管理權限）
  - `member`：學生（僅可瀏覽公開題庫與已發布教材／考試，且僅能存取個人提交與已確認之脫敏成績）
  - `ta`：助教（登入預設進入 `member` 學生模式，可透過 `POST /api/v1/tokens/role` 於 `ta` / `member` 間切換，且不延長原 JWT 效期）
- **JSON 請求上限**：`2mb`（供題目富文本 HTML 描述使用）；題目圖片上傳上限 `5 MB`（`express.raw` 封包上限 `6mb`）；教材檔案上傳上限 `20 MB`。

---

## 啟動與常用指令

```bash
# 複製環境變數範本並填入資料庫與 API 金鑰
cp .env.sample .env

# 安裝依賴
npm install

# 僅啟動 Node.js API（Port 3000）
npm run dev:node

# Windows 同時啟動 Node.js (:3000) 與 Python FastAPI (:8000)
npm run dev
```

---

## REST API v1 端點總覽

### 1. 健康檢查（`/api/v1/ping`）

| 方法 | 路徑 | 權限 | 說明 |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/ping` | 公開（`softAuth`） | 檢查服務連線與目前 Cookie 登入狀態（回傳 `pong` 與是否已認證訊息） |

### 2. 認證與身分切換（`/api/v1/tokens`）

| 方法 | 路徑 | 權限 | 說明 |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/v1/tokens` | 公開 | 使用 `{ username, password }` 登入，設定 HttpOnly `token` Cookie 並回傳 `{ success, user: { uuid, role, account_role, username } }` |
| `DELETE` | `/api/v1/tokens` | 公開 | 登出並清除 `token` Cookie（即使 JWT 已過期仍可清除） |
| `POST` | `/api/v1/tokens/role` | 已登入（限 `ta` 帳號） | 以 `{ role: "member" \| "ta" }` 切換作用中角色，保留原始 JWT 過期時間 |

### 3. 使用者與帳號管理（`/api/v1/users`）

| 方法 | 路徑 | 權限 | 說明 |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/v1/users` | 公開 | 學生註冊（`{ username, password, email }`；密碼 `8–72` 字元且加上 `PASSWORD_PEPPER` 不超過 72 bytes；阻擋含 `admin`/`_del` 名稱） |
| `GET` | `/api/v1/users/me` | 已登入 | 取得當前登入使用者資訊 |
| `PATCH` | `/api/v1/users/me` | 已登入 | 更新本人電子郵件（`{ email }`） |
| `POST` | `/api/v1/users/password` | 已登入 | 變更密碼（`{ current_password, new_password }`），成功後自動清除 Cookie 要求重新登入 |
| `GET` | `/api/v1/users/staff` | `admin` | 列出所有教師（`admin`）與助教（`ta`）帳號 |
| `POST` | `/api/v1/users/staff` | `admin` | 建立新教職員帳號（`{ username, password, email, role: "admin" \| "ta" }`） |
| `GET` | `/api/v1/users/students` | `admin` | 列出所有學生（`member`）帳號 |
| `GET` | `/api/v1/users` | 已登入 | 取得本人基本資料 |
| `GET` | `/api/v1/users/:uuid` | 本人或 `admin` | 查詢指定 UUID 之使用者資料 |
| `PATCH` | `/api/v1/users/:uuid` | 本人或 `admin` | 更新指定 UUID 之電子郵件（`{ email }`） |

### 4. 題庫、富文本圖片與沙盒試跑（`/api/v1/questions`）

| 方法 | 路徑 | 權限 | 說明 |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/questions` | 已登入 | 列出題庫題目（`admin` 可見全部與隱藏測資；非 `admin` 僅見 `is_public = 1` 且自動剔除 `hidden: true` 測資） |
| `POST` | `/api/v1/questions` | `admin` | 新增題目（`{ title, description, is_public?, grades: { total, rules, rubrics?, input?, output?, tests?, chapter?, difficulty?, keywords? } }`） |
| `GET` | `/api/v1/questions/:uuid` | 已登入 | 取得單題詳情（非公開題目對非 `admin` 回傳 `403`，隱藏測資自動過濾） |
| `PUT` / `PATCH` | `/api/v1/questions/:uuid` | `admin` | 更新題目內容、測資、規則與公開度 |
| `PATCH` | `/api/v1/questions/:uuid/visibility` | `admin` | 切換題目公開狀態（`{ is_public: boolean }`，於「公開題庫」與「僅限考試」間切換） |
| `POST` | `/api/v1/questions/assets` | `admin` | 上傳題目內嵌圖片（支援 `multipart/form-data` 或 raw binary；上限 `5 MB`；Magic Bytes 驗證 PNG/JPEG/GIF/WebP） |
| `GET` | `/api/v1/questions/assets/:filename` | 已登入 | 安全讀取題目圖片（附加 `nosniff` 與 `CSP: default-src 'none'; sandbox`） |
| `POST` | `/api/v1/questions/:uuid/run` | `admin` / `member` | Docker 沙盒即時試跑（`{ code, mode: "default" \| "custom", custom_tests? }`；`default` 嚴格僅跑公開測資、`custom` 最多 5 組；不寫入資料庫） |

### 5. 一般練習提交（`/api/v1/submissions`）

| 方法 | 路徑 | 權限 | 說明 |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/v1/submissions` | 已登入 | 建立一般練習提交（`{ question_uuid, language, code }`；`exam_attempt_id = NULL`，與正式考試完全隔離；僅限公開題目或 `admin`） |
| `GET` | `/api/v1/submissions` | `admin` / `member` | 列出提交紀錄（`member` 僅見個人一般練習提交；`admin` 支援 `?scope=practice\|exam\|all&user_uuid=&question_uuid=&keyword=`） |
| `GET` | `/api/v1/submissions/:uuid` | 本人或 `admin` | 取得單筆提交詳情與原始碼 |
| `PUT` / `PATCH` | `/api/v1/submissions/:uuid` | 本人或 `admin` | 更新既有一般練習提交之原始碼與語言（禁止修改正式考試作答紀錄） |
| `POST` | `/api/v1/submissions/:uuid/gemini` | `admin` | 對單筆提交即時執行 Gemini 評分並寫入 `<repo>/.logs/` |

### 6. 正式考試、作答與雙 AI 評分（`/api/v1/exams`）

| 方法 | 路徑 | 權限 | 說明 |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/exams` | `admin` / `member` | 教師取得自己建立的考試；學生取得已發布考試（自動隱藏規則、`ai_grading_config`、隱藏測資與未開考題目內容） |
| `POST` | `/api/v1/exams` | `admin` | 建立或更新草稿／發布考試（透過 `exam_questions` 綁定題庫 `question_uuid`、設定配分、混合 `auto_test`/`ai` 規則、UTC 時間窗、部分給分上限與雙 AI 差異門檻） |
| `GET` | `/api/v1/exams/:uuid` | `admin` / `member` | 取得單場考試詳情（學生僅於開考時間窗內可存取，並回傳個人既有作答與作答狀態） |
| `POST` | `/api/v1/exams/:uuid/questions/:questionUuid/run` | `admin` / `member` | 考試期間沙盒試跑（適用 `is_public = 0` 之考試題，嚴格僅跑公開範例或自訂測資，交卷後停用） |
| `POST` | `/api/v1/exams/:uuid/answer` | `member` | 儲存單題考試作答程式碼（`{ q: order_index, code }`，嚴格綁定該次 `exam_attempt_id`） |
| `POST` | `/api/v1/exams/:uuid/finish` | `member` | 正式交卷並進入 `queued` 狀態，由背景 Worker（每 5 秒輪詢）執行沙盒＋雙 AI 評分 |
| `GET` | `/api/v1/exams/:uuid/results` | `admin` / `member` | 查詢考試成績與逐題回饋（學生端僅見 `confirmed` 狀態且經脫敏之結果、公開測資與 `hidden_tests_summary`） |
| `POST` | `/api/v1/exams/:uuid/review/:userUuid` | `admin` | 專家複核或重試（支援 `{ retry: true }`、`{ score }` 或 `{ adopt_model: "gpt" \| "gemini", score? }` 單模型採計發布） |
| `POST` | `/api/v1/exams/:uuid/regrade/:userUuid` | `admin` | 精準局部重評（預設僅重跑失敗模型／缺漏測資並保留成功結果；傳入 `{ force_all: true }` 可強制全面重評） |

### 7. 成績管理（`/api/v1/grades`）

| 方法 | 路徑 | 權限 | 說明 |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/grades` | 已登入 | 查詢成績（支援 `?user_uuid=&question_uuid=&exam_uuid=&include_exams=1&limit=&offset=`；學生僅能查本人） |
| `POST` | `/api/v1/grades` | `admin` | 新增／補登題庫成績（`{ user_uuid, question_uuid, score, comment? }`） |
| `GET` | `/api/v1/grades/:uuid` | 本人或 `admin` | 查詢單筆題庫成績 |
| `GET` | `/api/v1/grades/:uuid/submission` | 本人或 `admin` | 查詢該成績對應之最新提交原始碼 |
| `PUT` / `PATCH` | `/api/v1/grades/:uuid` | `admin` | 完整替換或局部更新題庫成績與評語 |
| `DELETE` | `/api/v1/grades/:uuid` | `admin` | 刪除題庫成績紀錄 |

### 8. 課程講義與教材（`/api/v1/materials`）

| 方法 | 路徑 | 權限 | 說明 |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/materials` | `admin` / `member` | 列出教材（學生僅見 `published = 1` 項目） |
| `POST` | `/api/v1/materials?filename=...` | `admin` | 上傳二進位教材（`Content-Type: application/octet-stream`，上限 `20 MB`，支援 `.pdf`/`.pptx`/`.docx`/`.txt`/`.cpp` 含魔數驗證） |
| `PATCH` | `/api/v1/materials/:uuid` | `admin` | 更新教材標題、章節、說明、發布狀態、排序與關聯 `question_uuid` |
| `DELETE` | `/api/v1/materials/:uuid` | `admin` | 刪除教材紀錄與實體檔案 |
| `GET` | `/api/v1/materials/:uuid/file` | `admin` / `member` | 下載教材（帶 `?preview=1` 時對 `.pdf`/`.txt`/`.cpp` 採 `inline` 安全預覽） |

### 9. 非同步批次任務（`/api/v1/jobs`）

| 方法 | 路徑 | 權限 | 說明 |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/v1/jobs` | 已登入（`GRADE_CODES` 限 `admin`） | 建立非同步批次任務（`{ type: "COMPILE_CODE" \| "GRADE_CODES", question_uuid }`），回傳 `202 Accepted` 與任務 `uuid` |
| `GET` | `/api/v1/jobs/:uuid` | 已登入 | 輪詢任務狀態（`pending` / `processing` / `completed` / `failed` / `cancelled` / `pausing`） |

---

## 呼叫範例

```js
// 登入範例（取得 HttpOnly JWT Cookie）
const loginRes = await fetch('/api/v1/tokens', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  credentials: 'include',
  body: JSON.stringify({ username: 'admin', password: 'your_password' }),
});
const loginData = await loginRes.json();

// 沙盒即時試跑（公開範例測資）
const runRes = await fetch(`/api/v1/questions/${questionUuid}/run`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  credentials: 'include',
  body: JSON.stringify({
    code: '#include <iostream>\nint main(){ std::cout << "Hello"; }',
    mode: 'default',
  }),
});
const runData = await runRes.json();
```
