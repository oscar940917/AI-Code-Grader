<div align="center">

# AI Code Grader

**C/C++ 程式設計線上考試與雙 AI 智慧批改平台**

[![Node.js](https://img.shields.io/badge/Node.js-18%2B-339933?style=flat-square&logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![Express](https://img.shields.io/badge/Express-5.x-000000?style=flat-square&logo=express&logoColor=white)](https://expressjs.com/)
[![Python](https://img.shields.io/badge/Python-3.10%2B-3776AB?style=flat-square&logo=python&logoColor=white)](https://www.python.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-0.110%2B-009688?style=flat-square&logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![MySQL](https://img.shields.io/badge/MySQL-8.0%2B-4479A1?style=flat-square&logo=mysql&logoColor=white)](https://www.mysql.com/)
[![Docker](https://img.shields.io/badge/Docker-Sandbox-2496ED?style=flat-square&logo=docker&logoColor=white)](https://www.docker.com/)
[![Monaco Editor](https://img.shields.io/badge/Editor-Monaco-007ACC?style=flat-square&logo=visualstudiocode&logoColor=white)](https://microsoft.github.io/monaco-editor/)
[![KaTeX](https://img.shields.io/badge/Math-KaTeX-329894?style=flat-square)](https://katex.org/)

結合 **Docker 無網路隔離執行沙盒** 與 **雙大型語言模型（GPT + Gemini）交叉評分**，<br>
提供從視覺化出題、線上計時考試、即時測資驗證到雙向程式碼高亮分析報告的完整教學閉環。

</div>

---

## 核心特色

| 模組 | 關鍵能力說明 |
| :--- | :--- |
| **HTML / LaTeX 視覺化出題設計器** | 支援積木式 No-Code 編輯（段落/標題/清單/表格、圖片上傳、KaTeX 數學公式、I/O 範例測資卡片）與語法上色 Raw HTML 雙模式切換；支援 `.html` 與 `.json` 匯入／匯出及未儲存離開防呆。 |
| **測資與作答資料嚴格隔離** | • **題目可見度控制**：教師可隨時切換「題庫公開」或「僅限考試」，未公開考題在一般題庫列表與試跑端點自動隔離。<br>• **練習與考試分離**：資料庫層級透過 `exam_attempt_id` 隔離一般練習與各場考試作答紀錄，程式碼與成績互不覆蓋。<br>• **隱藏測資防護**：學生端 API、沙盒試跑與匯出報告皆嚴格過濾 `hidden: true` 隱藏測資。 |
| **沙盒執行 ＋ 雙 AI 交叉批改** | 透過無網路、記憶體受限的 Docker C++ 容器編譯並執行多筆測資（每次執行獨立留存 JSON 報告至 `/.logs/`）；結合 GPT 與 Gemini 依自訂規準逐條給分並標記程式碼正誤行號，遇單一模型異常時支援教師直接採計另一模型或微調發布。 |
| **即時試跑與分析報告匯出** | 題庫（`/questions`）與考場（`/student/exam`）皆支援預設範例測資與自訂測資即時驗證；考後分析頁（`/exam/statistics`）支援點擊規則聯動高亮程式碼（正向翠綠 / 錯誤紅橘），並可一鍵下載離線自包含 **HTML** 或 **PDF** 完整報告。 |

---

## 系統架構與目錄結構

```text
AI-Code-Grader/
├── api/                 # Node.js (Express 5) 核心 API、權限驗證、Docker 沙盒與評分調度
│   ├── sql/             # MySQL 初始化結構 (init.sql)
│   └── src/             # v1 REST API 路由、資料庫遷移、沙盒執行器 (exeSB.js) 與 AI 呼叫模組
├── backend/             # Python (FastAPI) 輔助 AI 評分服務
├── frontend/            # 前端頁面與共用模組 (Monaco Editor、KaTeX、題目設計器、分析報表)
├── database/            # MySQL Docker Compose 部署設定
├── data/                # 題目圖片資產 (questions/assets)、學生繳交程式碼與課程講義
└── .logs/               # 沙盒每次編譯與測資執行的獨立 JSON 報告與系統錯誤日誌
```

---

## 環境需求與快速啟動

### 1. 前置環境
* **Node.js** `>= 18`
* **Python** `>= 3.10`
* **MySQL** `>= 8.0`（或使用 `database/docker-compose.yml` 啟動）
* **Docker**（需預先拉取 C++ 編譯沙盒映像檔：`docker pull gcc:latest`）

### 2. 啟動資料庫
```bash
cd database
docker-compose up -d
```

### 3. 設定並啟動 Node.js API 與前端服務
```bash
cd api
cp .env.sample .env   # 填入資料庫連線資訊、JWT 密鑰與 AI API Key
npm install
npm start
```
> 系統啟動時會自動執行 `api/sql/init.sql` 與冪等資料表結構遷移；若資料庫尚無管理員帳號，將自動建立預設管理員（詳見啟動終端機提示）。

### 4. 啟動 Python AI 評分服務（選用／雙模型服務）
```bash
cd backend
pip install -r requirements.txt
uvicorn app:app --host 0.0.0.0 --port 8000
```

---

## 主要頁面導覽

### 學生端（`member`）
| 路由 | 功能說明 |
| :--- | :--- |
| `/student/dashboard` | 個人學習總覽儀表板、核心指標與近期測驗動態 |
| `/student/materials` | 課程講義檢視與下載 |
| `/questions` | 公開題庫練習（支援 Monaco 編輯器、`.cpp` 上傳、預設/自訂測資試跑與接續編輯繳交） |
| `/student/exam` | 線上考試列表（支援狀態與已評分/未評分篩選）與計時作答考場（支援自動暫存與公開測資試跑） |
| `/student/grades` | 歷次測驗與題庫練習成績總覽 |
| `/exam/statistics` | 單場考試成績診斷、雙欄程式碼高亮對照與離線 **HTML / PDF** 報告下載 |

### 教師端（`admin`）
| 路由 | 功能說明 |
| :--- | :--- |
| `/teacher/dashboard` | 教學管理總覽 |
| `/teacher/questions` | 題庫管理（支援「題庫公開／僅限考試」即時切換、UUID 一鍵複製） |
| `/teacher/questions/create` | HTML / LaTeX 視覺化出題設計器 |
| `/teacher/questions/edit` | 題目編輯、積木塊複製/重複、Raw HTML 語法上色編輯與 `.html` 匯出 |
| `/teacher/exams/create` | 建立考試、設定開放時段、作答須知與題目配分 |
| `/teacher/exam/management` | 考試管理列表、狀態徽章與考場預覽 |
| `/teacher/grades` | 單場考試全班成績統計分析（KPI 橫向總覽、成績分布與個案診斷） |
| `/teacher/expert/review` | 雙模型差異比對、單模型採計發布與教師人工調分複核 |
| `/teacher/grade/manage` | 跨考試與題庫之全體學生成績總表管理與匯出 |
