# 前端目錄說明

以 project_latest(4).txt 為基礎。pages 依角色分類；assets/js、assets/css 依角色分類，common 為共用資源。原檔名及原網址不變，由 api/src/app.js 對應。頁面內原有 script/style 拆出，順序保留；HTML 標記保留原樣以減少版面變動。

## 安裝
停止 Node，將原 frontend 移到專案外備份，解壓至專案根目錄，覆蓋 api/src/app.js。重新啟動 Node，原登入網址不變。不要刪除 .env 或資料庫。

本次未改動其他後端或資料庫，未新增測試中心。尚未進行瀏覽器及真實 API 驗收。
