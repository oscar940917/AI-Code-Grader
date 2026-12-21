@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo 正在停止 AI Code Grader 本機容器...
docker compose -f docker-compose.local.yml down
echo 完成。
pause
