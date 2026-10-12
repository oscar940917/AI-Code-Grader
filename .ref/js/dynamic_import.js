import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const mainRouter = express.Router();

// 取得目前檔案的絕對路徑
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// 讀取目前資料夾下的所有檔案
const files = fs.readdirSync(__dirname);

for (const file of files) {
  // 排除 index.js 本身，且只抓取 .js 檔案
  if (file !== 'index.js' && file.endsWith('.js')) {
    const routeName = path.basename(file, '.js'); // 例如: 'users'
    const filePath = `./${file}`;                 // 動態路徑

    // 使用動態 import()，它會回傳一個 Promise
    const module = await import(filePath);
    
    // 自動掛載：/api/users -> users.js 的 default export
    mainRouter.use(`/${routeName}`, module.default);
    
    console.log(`[路由自動載入] 已掛載: /api/${routeName}`);
  }
}

export default mainRouter;
