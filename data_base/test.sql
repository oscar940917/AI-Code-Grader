create database `test`; 	 -- 創建資料庫
show databases;		-- 顯示資料庫
drop database `exam_system`; -- 刪除資料庫
use `test`; -- 使用資料庫

DROP USER '使用者名稱'@'localhost';   -- 限制本機連線的帳號
DROP USER 'inspection'@'%';           -- 允許任何 IP 連線的帳號



-- INT				 -- 整數
-- DECIMAL (m, n) 	 -- 有小數點的數
-- VARCHAR(n)		 --  字串
-- BLOB			 -- (Binary Large Object) 圖片 影片檔案...
-- DATE			 -- 'YYYY-MM-DD' 日期
-- TIMESTAMP		 -- 'YYYY-MM-DD HH:MM:SS' 紀錄時間


describe `USER`;		-- 顯示表格
describe `Classes`;
drop table `USER`;		-- 刪除表格
drop table `Classes`;
alter table `USER` add c DECIMAL (3, 1) ;	-- 增加屬性
alter table `USER` drop column c ;	-- 刪除屬性



create table `USER`
(
	`USER_id` int primary key,
    `name` varchar(20),		-- `name` varchar(20) not null,	-- 新增限制不可是0	-- default  0 預設值為0
    `Account` varchar(20),			-- `score` INT(3) unique,	-- 新增限制不可重複
    `password` varchar(20),
    `role` varchar(20)
);
insert into `USER` values(1,'hoyu','41343132','1234','student');	-- 儲存資料
insert into `USER` values(2,'A','41343133','1234',"student");	-- 儲存資料
insert into `USER` values(3,'B','41343134','1234',"student");	-- 儲存資料
insert into `USER` values(4,'C','123456','1234',"teacher");	
insert into `USER` values(5,'D','2468','1234',"teacher");
insert into `USER` values(6,'E','13579','1234',"teacher");-- 儲存資料



create table `Classes`
(
	`Classes_id` int primary key,
    `name` varchar(20),			
	`teacher`int,
    FOREIGN KEY (`teacher`) REFERENCES `USER`(`USER_id`)
);
insert into `Classes` values(1,'data',4);	-- 儲存資料
insert into `Classes` values(2,'123',5);


select * from `Classes`; 	





insert into `USER`(`name`,`score`,`student_id`) values('C',60,4);	-- 儲存資料
insert into `USER`(`name`,`student_id`) values('D',5);	-- 儲存資料

select * from `USER`; 					-- 顯示所有資料
select * from `Classes`; 	
select `name`,`Account` from `USER`; 		-- 顯示name跟score的資料
select * from `USER` order by `role` desc;	-- 顯示資料score排序  加desc為倒敘
select * from `USER` where`role`='student';		-- 顯示資料ABC為F的

-- update `student`		-- 更改資料成績為60分的ABC變為F
-- set `ABC`="F"		-- 更改資料成績為60分的ABC變為F
-- where`score`= 60;	-- 更改資料成績為60分的ABC變為F

-- delete from `USER`	-- 刪除資料
-- where `score` < 60;		-- 刪除資料


select * from `USER` join `Classes` on `USER_id`= `teacher`;	-- 取得有課程的老師