CREATE USER 'backend_user'@'%' IDENTIFIED BY '123456';	-- 建立新帳號
CREATE USER 'inspection'@'%' IDENTIFIED BY '123456';	-- 建立新帳號

GRANT SELECT, INSERT, UPDATE, DELETE ON exam_system.* TO 'backend_user'@'%'; -- 限制權限
GRANT SELECT ON exam_system.* TO 'inspection'@'%'; -- 限制權限
FLUSH PRIVILEGES; -- 重新整理

