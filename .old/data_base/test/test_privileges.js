const mysql = require('mysql2');

// 使用受限制的 backend_user 進行連線測試
const db = mysql.createConnection({
  host: 'mysql-special-topic-chen950817-28a3.f.aivencloud.com',
  port: 24164,
  user: 'backend_user',      // 使用你限制權限的帳號
  password: '123456',          // 該帳號的密碼
  database: 'exam_system'
});

db.connect((err) => {
  if (err) {
    console.error('❌ 連線失敗：', err.message);
    return;
  }
  console.log('✅ 成功以 backend_user 連線至資料庫！');
  
  // 接著在下一步進行權限測試
  runTests();
});

function runTests() {
  // 測試 1：正常的寫入與查詢 (SELECT, INSERT)
  const testInsert = "INSERT INTO user (name, Account, password_hash, role) VALUES ('測試員', 'test01', 'pwd123', 'student')";
  
  db.query(testInsert, (err, result) => {
    if (err) {
      console.error('❌ [測試失敗] 預期要成功的 INSERT 遭到拒絕：', err.message);
    } else {
      console.log('🎉 [測試成功] 成功寫入資料，ID:', result.insertId);
    }

    // 測試 2：越權操作測試 (例如嘗試刪除資料庫或建立新帳號，這應該要被拒絕)
    const unauthorizedSql = "CREATE USER 'hacker'@'%' IDENTIFIED BY 'hacker123'";
    
    db.query(unauthorizedSql, (err, result) => {
      if (err) {
        console.log('🔒 [權限生效] 成功攔截越權操作！錯誤訊息：', err.message);
      } else {
        console.error('⚠️ [安全性警告] 權限限制失效！backend_user 竟然可以建立帳號！');
      }

      db.end();
    });
  });
}

// 測試檢視限制：查詢公開視圖
db.query('SELECT * FROM v_student_public_profile', (err, results) => {
  if (err) {
    console.error('❌ 查詢 View 失敗：', err.message);
  } else {
    console.log('📋 成功查詢檢視限制資料：');
    console.table(results);
    
    // 檢查第一筆資料是否包含密碼欄位
    if (results.length > 0 && results[0].password === undefined) {
      console.log('🛡️ [檢視限制成功] 資料中未包含密碼欄位！');
    } else {
      console.warn('⚠️ [注意] 查詢結果中仍包含敏感欄位，請檢查 View 設定。');
    }
  }
});