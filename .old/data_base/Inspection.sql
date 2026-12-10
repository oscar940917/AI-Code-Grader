-- 建立學生公開資料的視圖（隱藏密碼與帳號敏感欄位）
CREATE VIEW `v_student_public_profile` AS
SELECT `user_id`, `name`, `Account`, `role`
FROM `user`
WHERE `role` = 'student';

-- 測試查詢視圖
SELECT * FROM `v_student_public_profile`;