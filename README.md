<div align="center">

# AI Code Grader

**結合 Docker 沙盒測試與雙 AI 模型（GPT + Gemini）的 C/C++ 程式作業自動批改與線上測驗平台**

[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D20.11%20(ESM)-339933?style=flat-square&logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![Express](https://img.shields.io/badge/Express-5.2.1-000000?style=flat-square&logo=express&logoColor=white)](https://expressjs.com/)
[![Python](https://img.shields.io/badge/Python-3.10%2B-3776AB?style=flat-square&logo=python&logoColor=white)](https://www.python.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-Uvicorn-009688?style=flat-square&logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![MySQL](https://img.shields.io/badge/MySQL-8.0-4479A1?style=flat-square&logo=mysql&logoColor=white)](https://www.mysql.com/)
[![Docker](https://img.shields.io/badge/Docker-gcc%3Alatest%20Sandbox-2496ED?style=flat-square&logo=docker&logoColor=white)](https://www.docker.com/)

[![Google Gemini](https://img.shields.io/badge/Google%20GenAI-2.22.0-4285F4?style=flat-square&logo=googlegemini&logoColor=white)](https://ai.google.dev/)
[![OpenAI](https://img.shields.io/badge/OpenAI-gpt--4o--mini-412991?style=flat-square&logo=openai&logoColor=white)](https://platform.openai.com/)
[![Zod](https://img.shields.io/badge/Zod-4.6.7-3E67B1?style=flat-square&logo=zod&logoColor=white)](https://zod.dev/)
[![Monaco Editor](https://img.shields.io/badge/Monaco%20Editor-0.43.0-007ACC?style=flat-square&logo=visualstudiocode&logoColor=white)](https://microsoft.github.io/monaco-editor/)
[![KaTeX](https://img.shields.io/badge/KaTeX-0.16.11-329999?style=flat-square&logo=latex&logoColor=white)](https://katex.org/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind%20CSS-CDN-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white)](https://tailwindcss.com/)
[![SheetJS](https://img.shields.io/badge/SheetJS%20xlsx-0.18.5-217346?style=flat-square&logo=microsoftexcel&logoColor=white)](https://sheetjs.com/)
[![License](https://img.shields.io/badge/License-All%20Rights%20Reserved-4B5563?style=flat-square)](#license)

</div>

---

## 專案簡介

在大學程式設計課程的實務教學中，傳統 Online Judge 僅依賴「測資全過或零分」的二元評分，無法針對邏輯部分正確或僅有輕微語法疏漏的程式碼給予**細緻的部分給分（Partial Credit）**；而單一大型語言模型（LLM）直接評分又可能面臨評分浮動與幻覺風險。

**AI Code Grader** 針對上述痛點設計了一套**「確定性 Docker 沙盒編譯測試 + 雙 AI 模型（GPT 與 Gemini）獨立評分 + 教師專家複核」**的混合式評測架構：

- 系統透過 `Node.js (Express 5)` 作為統一入口與核心業務閘道，統一承載前端 Clean URL 頁面、JWT 權限守衛、MySQL 8 資料層、Docker `gcc:latest` 隔離沙盒與 Gemini SDK 評分引擎。
- 搭配 `Python (FastAPI)` AI 輔助微服務，負責 OpenAI `gpt-4o-mini` 考試自動評分、自訂規準行號標註、班級學習弱點分析與 AI 自動出題。

### 核心亮點（Core Features）

| 功能面向 | 核心能力與實作細節 |
| :--- | :--- |
| **視覺化無程式碼出題設計器** | 內建 WYSIWYG 積木式題目編輯器（段落／標題／清單／表格、圖片上傳、LaTeX 公式、I/O 測資展示、Raw HTML 語法高亮），搭配白名單 HTML 消毒器與 KaTeX `0.16.11` 即時數學公式渲染，兼顧富文本排版與防 XSS 安全。 |
| **混合式沙盒＋雙 AI 評分引擎** | 考試題目支援混搭 `auto_test`（Docker `gcc:latest` 自動測資比對）與 `ai`（GPT `gpt-4o-mini` + Gemini 獨立逐條評分）規則；支援「編譯失敗／測資未過部分給分」與可調式上限比例（預設 50%），並由後端嚴格夾限分數與重算總分。 |
| **雙 AI 差異複核與精準局部重評** | 內建背景排程 Worker（每 5 秒輪詢）自動收卷與批改；雙模型總分差距低於門檻（`points` 或 `percent`）即自動定案並同步成績表，超出門檻則自動進入「待專家複核」。重評時採**精準局部重評（Surgical Partial Regrade）**，僅重跑失敗模型並保留已成功結果，亦可採計單一模型直接發布。 |
| **多層次資料與測資安全隔離** | API 邊界全面採用 RFC 4122 UUID（隱藏內部整數 PK）；嚴格區分「公開題庫」與「僅限考試（`is_public = 0`）」題目；透過 `attempt_scope_key` 隔離一般練習與正式考試作答；學生端自動過濾隱藏測資、評分規準、雙 AI 內部差異與未開考題目內容。 |
| **即時試跑與線上 IDE 體驗** | 練習區與正式考試皆內嵌 Monaco Editor `0.43.0`（支援 C/C++ 語法高亮與深淺主題），提供 **Compile Once, Run Many** 沙盒試跑端點，支援「公開範例測資」或最多 5 組「自訂測資」即時測試且不汙染正式成績。 |
| **教學分析、AI 實驗室與報表匯出** | 提供分頁考試統計與百分位 KPI、GPT 班級學習弱點診斷、多輪雙模型信效度比對（AI 評分研究）、課程教材上傳／線上預覽（PDF/TXT/CPP/Office），以及 SheetJS `0.18.5` 一鍵匯出 Excel 成績總表。 |

---

## 系統架構與資料流（Architecture & Data Flow）

### 系統服務協作架構圖

```mermaid
flowchart LR
    Client["瀏覽器前端 (Clean URLs / Monaco / KaTeX / Tailwind)"]

    subgraph NodeService["Node.js 核心服務 (api/ - Port 3000)"]
        Express["Express 5 路由與 JWT 守衛 (app.js / auth.js)"]
        Worker["背景批改 Worker (每 5 秒輪詢)"]
        SandboxMgr["Docker 沙盒排程器 (exeSB.js)"]
        GeminiClient["Gemini 評分引擎 (@google/genai)"]
        Logger["稽核與機密遮罩日誌 (errorLog.js)"]
    end

    subgraph PyService["Python AI 輔助服務 (backend/ - Port 8000)"]
        FastAPI["FastAPI + Uvicorn (app.py)"]
        OpenAISvc["OpenAI 服務層 (gpt-4o-mini)"]
    end

    subgraph Infra["基礎設施與外部 API"]
        MySQL[("MySQL 8 (Port 3306)")]
        Docker["Docker 隔離容器 (gcc:latest, --network none)"]
        Storage["本地檔案庫 (data/submissions, materials, questions/assets)"]
        Logs["日誌目錄 (.logs/ & api/.logs/)"]
        GeminiAPI["Google Gemini API"]
        OpenAIAPI["OpenAI API"]
    end

    Client <-->|"HTTP + HttpOnly JWT Cookie"| Express
    Client -.->|"教師自訂規準 / 班級分析 / AI 出題 / 實驗室"| FastAPI

    Express <-->|"mysql2 連線池 (UTC)"| MySQL
    Express <--> Storage
    Express --> SandboxMgr
    Express --> GeminiClient

    Worker <--> MySQL
    Worker --> SandboxMgr
    Worker --> GeminiClient
    Worker -->|"POST /api/grading/automatic-exam"| FastAPI

    SandboxMgr <-->|"編譯 & 唯讀執行"| Docker
    GeminiClient <--> GeminiAPI
    FastAPI --> OpenAISvc
    OpenAISvc <--> OpenAIAPI

    SandboxMgr --> Logs
    GeminiClient --> Logger
    Worker --> Logger
    Logger --> Logs
```

### 專案目錄結構

```text
AI-Code-Grader/
├── README.md                          # 專案總覽文件（本文件）
├── .env                               # Python FastAPI 服務讀取的環境變數（OPENAI_API_KEY）
├── .logs/                             # 全系統執行日誌（ai-success-*.log / ai-error-*.log / sandbox-*.json）
├── api/                               # Node.js (Express 5) 核心 API 與前端頁面託管服務（Port 3000）
│   ├── README.md                      # REST API v1 完整端點規格與使用範例
│   ├── package.json                   # Node.js 依賴與 concurrently 聯動啟動腳本
│   ├── .env.sample                    # Node.js API 環境變數範本
│   ├── config.js                      # 埠號（3000）與各資料／日誌路徑集中定義
│   ├── index.js                       # 服務啟動進入點（初始化 DB 後啟動 Express）
│   ├── sql/
│   │   └── init.sql                   # MySQL 8 核心資料表定義與種子角色／帳號初始化
│   ├── .logs/                         # callAI 原始對話紀錄（YYYYMMDD-hhmm-*.log）
│   └── src/
│       ├── app.js                     # Express 設定、Clean URL 頁面權限守衛與動態路由載入器
│       ├── auth.js                    # HttpOnly JWT Cookie 驗證、角色權限檢查與 TA 雙模式解析
│       ├── db.js                      # MySQL 連線池（強制 UTC）、SQL 語句集與冪等自動遷移引擎
│       ├── exeSB.js                   # Docker gcc:latest 沙盒編譯／測試與 JSON 執行報告寫入
│       ├── callAI.js                  # Google Gemini SDK 封裝、逾時控制與防 Prompt Injection
│       ├── errorLog.js                # 完整 AI 呼叫紀錄寫入與 API Key／Token 自動遮罩
│       ├── grade_codes.js             # 非同步批次批改任務（GRADE_CODES）處理器
│       ├── users.js                   # 帳號管理、bcrypt + PEPPER 雜湊與 UUID 轉換
│       ├── utils.js                   # 時間格式化、UUID 驗證與 SQL/C++ 清理工具
│       └── routes/
│           ├── readme.md              # 動態路由自動掛載規則說明
│           └── api/v1/                # REST API v1 路由模組
│               ├── ping.js            # 服務與登入狀態健康檢查
│               ├── tokens.js          # 登入、登出與助教（TA）身分模式切換
│               ├── users.js           # 學生註冊、個人資料、改密碼、教職員／學生清單
│               ├── questions.js       # 題庫 CRUD、公開度切換、題目圖片上傳、沙盒試跑
│               ├── submissions.js     # 練習程式碼提交、查詢、修改與單筆 Gemini 批改
│               ├── exams.js           # 考試建立發布、作答、收卷、試跑、雙 AI Worker、複核與重評
│               ├── grades.js          # 題庫與正式考試成績整合查詢、補登編修與程式碼檢視
│               ├── materials.js       # 課程講義上傳（魔數驗證）、管理與安全下載／預覽
│               └── jobs.js            # 非同步批次批改任務建立與狀態輪詢
├── backend/                           # Python (FastAPI) AI 輔助微服務（Port 8000）
│   ├── app.py                         # FastAPI 應用程式進入點與 CORS 設定
│   ├── config.py                      # 載入根目錄 .env（OPENAI_API_KEY、DEBUG）
│   ├── requirements.txt               # Python 依賴套件（fastapi, uvicorn, openai, python-dotenv）
│   ├── routes/
│   │   └── grading.py                 # 雙 AI 考試評分、自訂規準評分、班級學習分析與 AI 出題端點
│   └── services/
│       ├── openai_service.py          # OpenAI gpt-4o-mini 結構化 JSON 呼叫邏輯
│       └── grading_service.py         # 評分計分輔助模組
├── database/                          # MySQL 8 Docker 容器配置
│   ├── docker-compose.yml             # MySQL 8 服務定義（容器名 mysql-server，Port 3306）
│   ├── .env                           # MySQL 容器初始化帳號密碼設定
│   ├── run.bash                       # docker compose 啟停指令筆記
│   └── pwd-gen.bash                   # 隨機密碼產生小工具
├── frontend/                          # 純 HTML/CSS/JS 前端介面（由 Express 以 Clean URL 託管）
│   ├── README.md                      # 前端架構、共用模組與套件說明
│   ├── pages/                         # 依角色與用途分層的 HTML 頁面（auth / student / teacher / exam / ta / legacy）
│   └── assets/                        # 共用元件（question_designer / question_renderer / code_highlight / navigation）與各頁 JS/CSS
└── data/                              # 本地持久化檔案目錄（執行期自動建立與寫入）
    ├── submissions/                   # 學生提交的 C++ 原始碼（以獨立 fileUuid.cpp 儲存）
    ├── materials/files/               # 教師上傳的課程講義二進位檔案（以 storage_key 儲存）
    └── questions/assets/              # 題目富文本內嵌圖片（PNG/JPEG/GIF/WebP）
```

### 資料庫設計與冪等自動遷移

系統於 MySQL 8 中維護 **10 張核心資料表**（皆採用 `utf8mb4_unicode_ci` 與強制 UTC 時區連線 `SET time_zone = '+00:00'`），外部 API 一律透過 `CHAR(36) uuid` 溝通，內部關聯則採用高效能整數 `INT id`：

- **身分與權限**：`roles`（`admin` / `member` / `ta`）、`users`
- **題庫與教材**：`questions`（含 `MEDIUMTEXT description`、`JSON grades`、`is_public`）、`materials`（含 `storage_key`、`published`、可選關聯 `question_id`）
- **正式測驗與作答隔離**：`exams`（含 `ai_grading_config`、UTC `start_time`/`end_time`、`mode`/`threshold`）、`exam_questions`（多對多關聯表，含 `order_index`、`points`、`grading_rules`）、`exam_attempts`（狀態機：`draft` → `queued` → `grading` → `confirmed` / `review` / `failed`）
- **提交、成績與批次任務**：`submissions`（透過生成欄位 `attempt_scope_key = IFNULL(exam_attempt_id, 0)` 與複合唯一鍵 `uq_submissions_user_question_scope` 嚴格隔離練習與各次考試作答）、`grades`、`jobs`（搭配 `job_types`、`job_statuses`）

每次啟動 Node.js 服務時，`api/src/db.js` 會先執行 `api/sql/init.sql`，再自動查詢 `INFORMATION_SCHEMA` 完成**冪等遷移**（自動補齊 `grades.comment/updated_at`、`exams.ai_grading_config`、`exam_questions.grading_rules`、`questions.is_public`、升級 `questions.description` 為 `MEDIUMTEXT`，並自動升級 `submissions` 的 `exam_attempt_id`、`attempt_scope_key`、唯一索引與外鍵約束），無須手動執行危險的破壞性重建。

---

## 環境需求與快速啟動指南（Quick Start）

### 環境需求

| 項目 | 建議版本 | 說明 |
| :--- | :--- | :--- |
| **Node.js** | `>= 20.11`（建議 20 LTS 或 22 LTS） | `api/config.js` 使用 `import.meta.dirname` 與 ESM 語法 |
| **Python** | `3.10+` | 執行 `backend/` FastAPI + Pydantic v2 + OpenAI SDK |
| **Docker & Docker Compose** | 最新穩定版 | 執行 MySQL 8 容器與 C/C++ `gcc:latest` 隔離沙盒 |
| **AI API 金鑰** | Google Gemini & OpenAI | 雙 AI 評分引擎分別需設定 `GEMINI_API_KEY` 與 `OPENAI_API_KEY` |

### 步驟一：啟動 MySQL 8 資料庫並預先拉取沙盒映像檔

1. 建立 `database/.env` 並設定資料庫初始化參數：

```dotenv
DB_ROOT_PASSWORD=your_strong_root_password
DB_DATABASE=code_grader_db
DB_USER=acg_admin
DB_PASSWORD=your_strong_db_password
```

2. 啟動 MySQL 8 容器並預先拉取 C/C++ 沙盒映像檔（避免首次批改因下載映像檔逾時）：

```bash
cd database
docker compose up -d
docker pull gcc:latest
```

### 步驟二：設定環境變數（重要：系統共有三個 `.env` 設定位置）

請依實際服務讀取路徑分別設定環境變數（可使用 `node -e "console.log(require('crypto').randomBytes(16).toString('hex'))"` 產生隨機金鑰）：

#### 1. `api/.env`（由 Node.js 核心服務載入，可由 `api/.env.sample` 複製）

| 變數名稱 | 必填 | 預設值 | 說明 |
| :--- | :---: | :--- | :--- |
| `DB_HOST` | 是 | `127.0.0.1` | MySQL 主機位址 |
| `DB_PORT` | 是 | `3306` | MySQL 連線埠號 |
| `DB_DATABASE` | 是 | `code_grader_db` | 資料庫名稱（須與 `database/.env` 一致，且 `init.sql` 會套用 `code_grader_db` 編碼） |
| `DB_USER` | 是 | — | MySQL 使用者名稱 |
| `DB_PASSWORD` | 是 | — | MySQL 密碼 |
| `PASSWORD_PEPPER` | 是 | — | bcrypt 密碼加鹽胡椒字串（注意：`密碼 + PEPPER` 位元組長度不得超過 72 bytes） |
| `JWT_SECRET` | 是 | — | JWT Cookie 簽章密鑰 |
| `GEMINI_API_KEY` | 是（啟用 Gemini） | — | Google Gemini API Key |
| `GEMINI_MODEL` | 否 | `gemini-3.1-flash-lite` | 覆寫預設使用的 Gemini 模型名稱 |
| `AI_TIMEOUT_MS` | 否 | `60000` | AI 呼叫逾時上限（毫秒，最低 5000） |
| `ACG_SEED_DEMO_TA` | 否 | `false` | 設為 `true` 且處於開發模式時，啟動自動建立示範助教帳號 `ta01` |

#### 2. 專案根目錄 `.env`（由 Python FastAPI 服務 `backend/config.py` 載入）

| 變數名稱 | 必填 | 預設值 | 說明 |
| :--- | :---: | :--- | :--- |
| `OPENAI_API_KEY` | 是（啟用 GPT） | — | OpenAI API Key（供 `gpt-4o-mini` 考試批改、規準評估、班級分析與 AI 出題使用） |
| `DEBUG` | 否 | `False` | FastAPI 除錯模式開關 |

### 步驟三：安裝依賴並啟動前後端服務

1. 建立 Python 虛擬環境並安裝 `backend/` 依賴（**Windows 聯動腳本預期虛擬環境位於 `backend/.venv`**）：

```powershell
# Windows PowerShell
cd backend
python -m venv .venv
.\.venv\Scripts\pip.exe install -r requirements.txt
```

```bash
# macOS / Linux
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

2. 安裝 Node.js 依賴並啟動服務：

```bash
cd ../api
npm install

# Windows 一鍵同時啟動 Node.js (:3000) 與 Python FastAPI (:8000)
npm run dev
```

若使用 macOS / Linux 或需分別啟動兩個服務，請開啟兩個終端機：

```bash
# 終端機 1：啟動 Node.js 核心服務（Port 3000）
cd api
npm run dev:node

# 終端機 2：啟動 Python FastAPI 輔助服務（Port 8000）
cd backend
uvicorn app:app --reload --port 8000
```

### 步驟四：預設帳號與服務驗證

1. **驗證服務健康狀態**：
   - Node.js 服務：`http://localhost:3000/api/v1/ping`（回傳 `{"message":"Pong! WITH OUT authed","pong":"pong"}`）
   - Python AI 服務：`http://127.0.0.1:8000/`（回傳 `{"message":"AI Code Grader Backend is running"}`）
   - 瀏覽器開啟 `http://localhost:3000/` 進入平台首頁，或直接前往 `http://localhost:3000/login` 登入。
2. **內建與示範帳號說明**：
   - `api/sql/init.sql` 啟動時會自動初始化預設管理員 `admin`（角色 `admin`）與預設學生 `user`（角色 `member`）。因 `init.sql` 內的密碼雜湊為固定值，若自訂了不同的 `PASSWORD_PEPPER`，可透過以下方式重設管理員雜湊：
     ```bash
     node -e "import('bcrypt').then(async b => console.log(await b.default.hash('你的新密碼' + '你的PEPPER', 10)))"
     ```
     再更新 `users` 資料表中 `username = 'admin'` 的 `password_hash`。
   - 若於 `api/.env` 設定 `ACG_SEED_DEMO_TA=true`（且 `api/config.js` 中 `IS_IN_DEV = true`），啟動時會使用當前 `PASSWORD_PEPPER` 自動建立開發用助教帳號 `ta01`（密碼 `ta01`，信箱 `ta01@example.com`，登入後預設以學生模式進入，可於右上角切換助教／學生身分）。

---

## 角色功能與頁面路由導覽（User Guide & Routes）

所有前端頁面均由 `api/src/app.js` 透過 **Clean URL** 提供服務，並在伺服器端以 `softAuth` 進行身分與角色權限驗證（未登入自動導向 `/login`，跨角色存取回傳 `403 Forbidden`）。

### 公開與共用頁面

| 路由路徑 | 允許角色 | 功能說明 |
| :--- | :--- | :--- |
| `/` | 公開 | 平台形象首頁與功能導覽入口 |
| `/login` | 公開 | 帳號密碼登入介面（登入後依角色自動導向專屬儀表板） |
| `/register` | 公開 | 學生帳號自助註冊介面（預設為 `member` 角色，阻擋含 `admin`/`_del` 之保留名稱） |
| `/profile` | 全角色 | 個人帳號資訊檢視、電子郵件修改與密碼變更（變更後自動登出重驗） |
| `/questions` | 教師／學生 | 題庫練習與試跑介面（Monaco Editor、C/C++ 檔案上傳、公開／自訂測資沙盒試跑、學生提交與更新） |
| `/exam/statistics` | 教師／學生 | 正式考試成績與逐題回饋檢視（學生僅見已確認且經脫敏之成績、公開測資與行號標註） |

### 學生端（`member`）頁面

| 路由路徑 | 功能說明 |
| :--- | :--- |
| `/student/dashboard` | 學生個人總覽儀表板，快速進入講義、題庫練習、考試與成績模組 |
| `/student/materials` | 課程講義與學習資源清單（僅顯示已發布教材，支援安全下載與 PDF/TXT/CPP 線上預覽） |
| `/student/submissions` | 個人一般練習程式碼繳交紀錄檢視（嚴格與正式考試作答隔離） |
| `/student/grades` | 個人成績總覽（整合題庫成績與已確認之正式考試成績，含 Monaco 風格唯讀程式碼檢視） |
| `/student/exam` | 正式考試清單頁；帶入 `?exam=<uuid>` 查詢參數時自動切換為正式線上考試作答介面（Monaco Editor + 公開／自訂測資即時試跑 + 自動存檔與交卷） |
| `/student/exam/entry` | 考試入口導引與載入檢查頁 |
| `/student/exam/practice` | C++ 線上編譯練習介面（Monaco Editor + KaTeX 題目渲染） |

### 教師端（`admin`）頁面

| 路由路徑 | 功能說明 |
| :--- | :--- |
| `/teacher/dashboard` | 教師專區總覽與快速入口（整合講義與教材管理區塊 `#materials`） |
| `/teacher/questions` | 練習題庫查詢（依章節、難度、關鍵字、公開／僅限考試狀態篩選，並支援一鍵切換公開度） |
| `/teacher/questions/create` | 視覺化無程式碼出題設計器（積木式編輯、圖片上傳、KaTeX 公式預覽、公開／隱藏測資與評分規準、GPT AI 自動生題） |
| `/teacher/questions/edit` | 既有題庫題目編輯與測資／規準維護 |
| `/teacher/exam/create` | 正式考試建立與發布（Flatpickr 日期＋24 小時時鐘設定、從題庫組卷配分、每題自訂 `auto_test`／`ai` 混合規準、部分給分上限與雙 AI 差異門檻設定） |
| `/teacher/exam/management` | 考試管理列表（檢視草稿與已發布測驗、編輯草稿、快速前往統計與 AI 評斷頁） |
| `/teacher/ai/review` | AI 評斷總控頁（檢視沙盒與雙 AI 批改進度、觸發單筆／批次精準局部重評與強制全重評） |
| `/teacher/expert/review` | 專家複核工作台（並排檢視語法高亮程式碼、GPT vs. Gemini 逐條評分差異，支援人工核定分數或採計單一模型直接發布） |
| `/teacher/grades` | 考試成績分析儀表板（分頁考試清單、平均／中位數／四分位數 KPI、分數分佈、GPT 班級學習弱點分析） |
| `/teacher/grade/manage` | 學生成績管理中心（整合正式考試與題庫成績、手動新增／補登／編修／刪除題庫成績、唯讀程式碼檢視、SheetJS 匯出 Excel） |
| `/teacher/submissions` | 全班程式碼繳交檢視與批改（依學生、題目、關鍵字與練習／考試範圍篩選，可觸發單筆 Gemini 批改） |
| `/teacher/grading` | 自訂規準單題 AI 評分介面（串接 FastAPI `/api/grading/rubric-evaluate` 進行行號標註評分） |
| `/teacher/ai_lab` | AI 評分研究實驗室（針對同批提交執行 1–5 輪 GPT／Gemini 重複評分，統計平均差距與標準差） |
| `/teacher/material_upload` | 上傳新課程講義並設定章節、說明、排序、發布狀態與關聯題目 |
| `/teacher/accounts` | 教師（`admin`）與助教（`ta`）教職員帳號列表與建立管理 |

### 助教端（`ta`）頁面

| 路由路徑 | 功能說明 |
| :--- | :--- |
| `/ta/dashboard` | 助教首頁（導覽列支援呼叫 `POST /api/v1/tokens/role` 於助教與學生模式間安全切換，且嚴格保留原始 JWT 過期時間） |

<details>
<summary>保留之相容舊版頁面路由（Legacy Routes）</summary>

為維持既有連結相容性，`api/src/app.js` 仍保留以下舊版路由對應：
- 公開：`/home`、`/auth`
- 教師端（`admin`）：`/teacher/portal`、`/teacher/materials`、`/teacher/grading_select`

</details>

### REST API 端點總覽

- **Node.js 核心 API（`http://localhost:3000/api/v1/*`）**：包含 `ping`、`tokens`、`users`、`questions`、`submissions`、`exams`、`grades`、`materials`、`jobs`。完整請求參數與回應格式請參閱 [api/README.md](api/README.md)。
- **Python FastAPI AI 服務（`http://127.0.0.1:8000/api/grading/*`）**：
  - `POST /api/grading/automatic-exam`：供 Node.js 雙 AI 考試批改 Worker 呼叫之 GPT 評分端點
  - `POST /api/grading/rubric-evaluate`：教師自訂規準評分與行號標註
  - `POST /api/grading/class-analysis`：班級彙整統計之教學弱點診斷
  - `POST /api/grading/generate-practice`：依主題與難度自動生成 C++ 練習題、測資與規準

---

## 維運、日誌與安全機制（Operations & Security）

### Docker 沙盒安全限制（`api/src/exeSB.js`）

所有學生程式碼編譯與執行皆於獨立暫存資料夾（`api/sandbox/<run_id>/`）與短命容器（`gcc:latest`）中執行，並強制套用以下隔離措施：

- **完全斷網**：編譯與執行階段皆強制加上 `--network none`。
- **記憶體上限**：容器記憶體限制為 `--memory=256m`。
- **唯讀掛載執行**：編譯完成後，測資執行階段以 `-v <runDir>:/app:ro` 唯讀掛載二進位檔，防止惡意程式碼竄改檔案系統。
- **多層逾時與輸出上限**：編譯逾時 `20 秒`；單筆測資容器內建 `timeout -k 1 3`（上限 `3 秒`），外部程序硬逾時 `15 秒`；`stdout`/`stderr` 各限制最大 `1 MB` 緩衝。
- **無殼層直呼與自動清理**：使用 `child_process.spawn` 直接呼叫 `docker` 避免殼層注入，`finally` 區塊保證執行完畢後刪除暫存目錄。

### 認證、權限與內容安全

- **身份驗證**：JWT 存於 `HttpOnly`、`SameSite=Lax` Cookie（非開發環境啟用 `Secure`），有效期間 `1 小時`；密碼採 `bcrypt`（10 rounds）加上 `PASSWORD_PEPPER` 並檢核 72 bytes 上限。
- **Prompt Injection 防禦**：Gemini 與 GPT 系統指令皆明確宣告學生程式碼僅為受檢資料，嚴禁執行程式碼註解中的任何指令；後端 `normalizeAiGradingResult()` 強制將 AI 回傳分數夾限於 `[0, max_score]` 並重新加總。
- **檔案上傳與 XSS 防護**：
  - 題目圖片（`<= 5 MB`）僅接受經 Magic Bytes 驗證的 PNG / JPEG / GIF / WebP，嚴格拒收 SVG 與偽裝二進位檔。
  - 課程講義（`<= 20 MB`）針對 `.pdf`（`%PDF-`）與 `.pptx`/`.docx`（`PK`）檢查檔頭魔數，下載與預覽時強制加上 `X-Content-Type-Options: nosniff`、`Cache-Control: private, no-store` 與 `Content-Security-Policy: default-src 'none'; sandbox`。
  - 題目描述渲染前經 `question_renderer.js` 白名單節點與 CSS 屬性消毒，同時避免誤判 C++ `#include <iostream>` 等角括號語法。

### 日誌留存與機密遮罩

| 日誌路徑 | 檔案命名規則 | 內容與用途 |
| :--- | :--- | :--- |
| `<repo>/.logs/` | `sandbox-YYYYMMDD-HHmmss-<run_id>.json` | 每次 Docker 沙盒編譯與各筆測資的完整執行耗時、退出碼、標準輸出與錯誤報告 |
| `<repo>/.logs/` | `ai-success-YYYYMMDD-hhmmss-mls-<seq>.log` | 每次成功之 GPT / Gemini 評分完整 Prompt、Payload、學生原始碼與 AI 原始回應 |
| `<repo>/.logs/` | `ai-error-YYYYMMDD-hhmmss-mls-<seq>.log` | AI 呼叫逾時、API 錯誤、JSON 解析或驗證失敗的完整除錯紀錄與 Stack Trace |
| `api/.logs/` | `YYYYMMDD-hhmm-<seq>.log` | `callAI()` 底層紀錄的 Gemini System Instruction、Contents 與回應原文 |

> [!NOTE]
> `api/src/errorLog.js` 內建 `sanitizeLogText()`，所有寫入 `<repo>/.logs/` 的日誌皆會自動遮罩環境變數中的 `GEMINI_API_KEY`、`OPENAI_API_KEY`、`JWT_SECRET`、`PASSWORD_PEPPER`，以及 `Authorization` / `Bearer` / `sk-*` / `AIza*` 等憑證字樣，避免機密外洩。

### 常見故障排除（Troubleshooting）

1. **沙盒試跑或批改回傳 `UNAVAILABLE`（Docker 無法連線）**
   - 確認本機 Docker Desktop / Docker Engine 已啟動，且終端機執行 `docker ps` 正常。
   - 預先執行 `docker pull gcc:latest`，避免首次編譯因拉取映像檔超過 20 秒編譯逾時限制。
2. **雙 AI 批改中 GPT 失敗（`GPT_API_ERROR` / 連線被拒）**
   - 確認 Python FastAPI 服務已於 `http://127.0.0.1:8000` 啟動，且**專案根目錄 `.env`** 已填入有效的 `OPENAI_API_KEY`。
   - 修正後可至 `/teacher/ai/review` 點選重新評分，系統會自動採精準局部重評，僅補跑 GPT 並保留已成功的 Gemini 結果。
3. **登入預設 `admin` 帳號失敗（401 帳號或密碼錯誤）**
   - `api/sql/init.sql` 內建帳號的 `password_hash` 與建立當時的 `PASSWORD_PEPPER` 綁定；若更換了 `api/.env` 的 `PASSWORD_PEPPER`，請重新計算雜湊並更新 `users` 資料表，或開啟 `ACG_SEED_DEMO_TA=true` 測試助教帳號。
4. **舊版資料庫升級後缺少欄位或索引**
   - 重新啟動 Node.js 服務（`npm run dev:node`），觀察終端機 `[DB]` 遷移紀錄；`api/src/db.js` 會自動補齊所有缺漏欄位、清理異常重複的 `submissions` 並建立 `uq_submissions_user_question_scope` 唯一索引。

---

## 授權與貢獻

<!-- - 本專案 Node.js API 模組採 **? License** 授權（詳見 [api/package.json](api/package.json)）。 -->
- 開發與提交程式碼時，請遵守「外部 API 全面使用 UUID、絕不暴露內部整數 ID」、「不將任何 `.env` 金鑰與 `.logs/` 日誌提交至版本控制」之專案規範。

## License

Copyright © 2026 AI Code Grader Development Team. All Rights Reserved.

本專案原始碼、介面設計與相關文件均保留所有權利。未經開發團隊明確書面授權，禁止任何形式之重製、修改、散佈、公開傳輸或商業使用。
