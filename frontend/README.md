# AI Code Grader — 前端架構說明

本目錄包含 AI Code Grader 的所有純 HTML / CSS / JavaScript 前端頁面與共用元件，採用無建置工具（No-Build）設計，直接由 Node.js Express 服務（`api/src/app.js`）以 **Clean URL** 與靜態資源路徑 `/assets/*` 託管。

---

## 目錄結構

```text
frontend/
├── pages/                    # HTML 頁面（由 api/src/app.js 的 PAGE_ROUTES 對應 Clean URL）
│   ├── landing.html          # 公開形象首頁（/）
│   ├── auth/                 # 登入、註冊與個人帳號設定（/login, /register, /profile）
│   ├── student/              # 學生總覽、教材、題庫練習、提交紀錄、成績與考試清單
│   ├── exam/                 # 正式線上考試 IDE、考試入口、C++ 練習器與考試成績統計
│   ├── teacher/              # 教師儀表板、出題設計器、考試管理、AI 評斷、專家複核、分析與帳號管理
│   ├── ta/                   # 助教首頁（/ta/dashboard）
│   └── legacy/               # 保留相容性之舊版頁面
└── assets/
    ├── css/                  # 依 common / exam / student / teacher / legacy 分類之樣式表
    └── js/                   # 依 common / auth / exam / student / teacher / legacy 分類之腳本
```

---

## 核心共用模組（`assets/js/common/`）

| 模組檔案 | 職責說明 |
| :--- | :--- |
| `shared.js` / `portal.js` | 封裝 `ACG` 與 `Portal.request()`，統一處理 `/api/v1/*` Cookie 請求、登入狀態同步與 UTC 時間轉本地顯示 |
| `navigation.js` | 依角色自動渲染頂部列與側邊導覽選單，並為助教（`ta`）提供一鍵切換「助教／學生」模式按鈕 |
| `theme.js` | 全站深淺色主題切換，並同步連動 Monaco Editor（`vs-dark` / `vs`） |
| `question_designer.js` | WYSIWYG / No-Code 視覺化出題設計器，支援文字／表格、圖片上傳、LaTeX 公式、I/O 測資區塊與 Raw HTML 語法高亮 |
| `question_renderer.js` | 白名單 HTML 安全消毒器（阻擋 `script`/`iframe`/`svg`/`on*` 等 XSS 風險，不誤判 C++ 角括號）＋ KaTeX 自動公式渲染 |
| `code_highlight.js` | 與 Monaco 主題對齊的唯讀 C/C++ 語法高亮檢視器（用於專家複核、成績與提交檢視） |
| `question_json.js` | 題目 JSON 匯入／匯出結構轉換工具 |
| `materials.js` / `teacher_material_table.js` | 課程講義清單、上傳與管理共用表格元件 |

---

## 前端引入之外部函式庫（CDN）

| 套件 | 版本 | 使用頁面與用途 |
| :--- | :--- | :--- |
| **Monaco Editor**（搭配 RequireJS `2.3.6`） | `0.43.0` | `/questions`、`/student/exam?exam=<uuid>`、`/student/exam/practice` — 線上 C/C++ 程式碼編輯器 |
| **KaTeX**（含 `auto-render`） | `0.16.11` | `/questions`、`/student/exam`、`/teacher/questions/create`、`/teacher/questions/edit` — 數學公式渲染 |
| **Tailwind CSS** | CDN Play | 登入頁與多數學生／教師管理儀表板版面樣式 |
| **Lucide Icons** | `latest` | 儀表板與教師評分介面向量圖示 |
| **Flatpickr**（含 `zh-tw` 語系與深色主題） | CDN | `/teacher/exam/create` — 考試排程日期選擇器 |
| **SheetJS (`xlsx`)** | `0.18.5` | `/teacher/grade/manage` — 一鍵匯出 `學生成績紀錄.xlsx` 成績報表 |

---

## 開發注意事項

- 靜態資源路徑一律以根目錄 `/assets/...` 引用，確保在多層次 Clean URL（如 `/teacher/questions/create`、`/student/exam/practice`）下不會破圖。
- 新增或調整頁面路由時，請同步更新 `api/src/app.js` 的 `PAGE_ROUTES` 權限白名單與根目錄 `README.md`。
