const express = require('express');
const { rateLimit } = require('express-rate-limit');

const app = express();

// 設定 Rate Limiter
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 分鐘
  max: 100, // 每個 IP 在 15 分鐘內最多 100 個請求
  standardHeaders: 'draft-7', // 回傳標準的 RateLimit headers (RateLimit-Limit, RateLimit-Remaining...)
  legacyHeaders: false, // 停用舊版的 X-RateLimit-* headers
  message: {
    status: 429,
    error: '請求過於頻繁，請稍後再試。'
  }
});

// 套用到所有 API 路由
app.use('/api/', limiter);

app.get('/api/data', (req, res) => {
  res.json({ message: '請求成功！' });
});

app.listen(3000, () => {
  console.log('伺服器執行在 http://localhost:3000');
});
