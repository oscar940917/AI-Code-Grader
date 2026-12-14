# 動態路由載入說明（`api/src/routes/`）

本目錄下所有 `.js` 模組會於伺服器啟動時，由 `api/src/app.js` 的 `registerRoutes()` 遞迴掃描並自動掛載至 Express 應用程式。

## 掛載規則

- 資料夾階層即對應 URL 路徑前綴，檔名（去除 `.js`）即為路由節點名稱。
- 範例：`api/src/routes/api/v1/exams.js` 會自動掛載為 `/api/v1/exams`。
- 非 `.js` 副檔名（例如 `.md`、`.del`）會自動略過。

## 路由模組開發規範

每個路由檔案必須以 ESM `export default router;` 匯出 `express.Router()` 實例，並遵循專案安全規範：

1. 外部路由參數與 JSON 回應一律使用 RFC 4122 `uuid`（搭配 `isValidUUID()` 檢查），不暴露內部整數主鍵。
2. 受保護端點須套用 `auth` 與 `checkRole()` 中介層。
3. 請求載荷優先以 `zod` 進行型別與範圍驗證。

## 目前已掛載的 v1 路由

- `/api/v1/ping`
- `/api/v1/tokens`
- `/api/v1/users`
- `/api/v1/questions`
- `/api/v1/submissions`
- `/api/v1/exams`
- `/api/v1/grades`
- `/api/v1/materials`
- `/api/v1/jobs`
