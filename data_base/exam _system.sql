create database `exam system`; 	 -- 創建資料庫

use `exam system`; -- 使用資料庫


create table `user`
(
	`user_id` int auto_increment primary key,
    `name` varchar(20),	
    `Account` varchar(20),			
    `password` varchar(20),
    `role` varchar(20)
);

select * from `user`; 					-- 顯示所有資