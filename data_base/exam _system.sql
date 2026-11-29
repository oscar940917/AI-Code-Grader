drop database `exam_system`; -- 刪除資料庫
create database `exam_system`; 	 -- 創建資料庫

use `exam_system`; -- 使用資料庫





create table `user`
(
	`user_id` int auto_increment primary key,
    `name` varchar(20),	
    `Account` varchar(20),			
    `password_hash` varchar(255),
    `role` varchar(20)
);

select * from `user`; 					-- 顯示所有資


create table `classes`
(
	`class_id` int auto_increment primary key,
    `class_name` varchar(20),	
    `semester` varchar(20),			
    `teacher_id` int,
    foreign key(`teacher_id`) references`user`(`user_id`) on delete cascade
);

create table `classes_members`
(
	`member_id` int auto_increment primary key,
    `class_id` int,	
    `user_id` int,			
	foreign key(`class_id`) references`classes`(`class_id`) on delete cascade,
    foreign key(`user_id`) references`user`(`user_id`) on delete cascade
);

create table `exams`
(
	`exam_id` int auto_increment primary key,
    `class_id` int,	
    `exam_name` varchar(150),			
	`description` text ,	
    `start_time` timestamp,
    `end_time` timestamp,
	foreign key(`class_id`) references`classes`(`class_id`) on delete cascade
);

create table `topics`
(
	`topic_id` int auto_increment primary key,
    `title` varchar(150),	
    `description` text,			
	`Difficulty` int 
);

create table `lecture_notes`
(
	`lecture_notes_id` int auto_increment primary key,
    `name` varchar(150)
	
);


