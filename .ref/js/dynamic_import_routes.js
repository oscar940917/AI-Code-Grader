import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const app = express();

// 基礎中間件設定
app.use(express.json());

// 💡 搭配你剛剛想用的「動態解析/自動掛載」寫法：
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const apiDir = path.join(__dirname, 'routes', 'api'); // 指向 src/routes/api

if (fs.existsSync(apiDir)) {
  const files = fs.readdirSync(apiDir);
  
  for (const file of files) {
    if (file.endsWith('.js')) {
      const routeName = path.basename(file, '.js');
      // 注意：ESM 的動態 import 需要完整的 file:// 協定或相對 app.js 的路徑
      const module = await import(`./routes/api/${file}`);
      
      // 自動加上 /api 前綴，例如：/api/users
      app.use(`/api/${routeName}`, module.default); 
      console.log(`[Router] 自動掛載成功: /api/${routeName}`);
    }
  }
}

export default app; // 把設定好的 app 匯出，交給外面的 index.js 啟動
