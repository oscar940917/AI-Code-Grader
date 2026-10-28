const mysql = require('mysql2');

// 建立 MySQL 資料庫連線
const db = mysql.createConnection({
  host: 'mysql-special-topic-chen950817-28a3.f.aivencloud.com',
  port: 24164,
  user: 'avnadmin',              
  password: 'AVNS_VYBNsxeWEzBwFHrlzzp',    
  database: 'exam_system'  
});

// 1. 測試連線
db.connect((err) => {
  if (err) {
    console.error('❌ 資料庫連線失敗：', err.message);
    return;
  }
  console.log('✅ 成功連線到 MySQL 資料庫 (`exam system`)！');

  // 2. 準備塞入一筆測試資料到 user 表格
  const insertSql = 'INSERT INTO user (name, Account, password, role) VALUES (?, ?, ?, ?)';
  const testData = ['王小明', 'student01', '123456', 'student'];

  db.query(insertSql, testData, (err, result) => {
    if (err) {
      console.error('❌ 寫入資料失敗：', err.message);
      db.end();
      return;
    }

    console.log('🎉 成功！已新增一筆使用者資料，ID:', result.insertId);

    // 3. 查詢 user 表格裡的所有資料，印出來看
    db.query('SELECT * FROM user', (err, results) => {
      if (err) {
        console.error('❌ 查詢資料失敗：', err.message);
      } else {
        console.log('📋 目前 `user` 資料表內的資料：');
        console.table(results); // 用漂亮的表格格式印出
      }

      // 測試完畢，關閉連線
      db.end();
    });
  });
});