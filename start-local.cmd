@echo off
chcp 65001 >nul
setlocal

cd /d "%~dp0"

if not exist ".env" (
  echo [ERROR] 找不到專案根目錄的 .env 檔案，請先從 .env.example 複製並填入 API Key。
  pause
  exit /b 1
)

findstr /b /c:"GEMINI_API_KEY=your_gemini_api_key" .env >nul 2>&1
if %errorlevel%==0 (
  echo [WARN] 偵測到 .env 中的 GEMINI_API_KEY 仍是預設值，請確認已填入有效的 Gemini API Key，否則 Gemini 評分會失敗。
)

findstr /b /c:"OPENAI_API_KEY=your_openai_api_key" .env >nul 2>&1
if %errorlevel%==0 (
  echo [WARN] 偵測到 .env 中的 OPENAI_API_KEY 仍是預設值，請確認已填入有效的 OpenAI API Key，否則 GPT 評分會失敗。
)

echo [1/3] 檢查 Docker 服務狀態...
docker info >nul 2>&1
if errorlevel 1 (
  echo [ERROR] 無法連線至 Docker，請先啟動 Docker Desktop 並等待引擎就緒後再執行。
  pause
  exit /b 1
)

echo [2/3] 檢查 C/C++ 沙盒映像檔 (gcc:latest)...
docker image inspect gcc:latest >nul 2>&1
if errorlevel 1 (
  echo 正在下載 gcc:latest（僅首次需要）...
  docker pull gcc:latest
  if errorlevel 1 (
    echo [WARN] 下載 gcc:latest 失敗，C++ 沙盒試跑可能無法正常執行。
  )
)

echo [3/3] 建置並啟動本機服務 (MySQL + FastAPI + Node.js)...
docker compose -f docker-compose.local.yml up -d --build
if errorlevel 1 (
  echo [ERROR] 服務啟動失敗，請查看上方錯誤訊息。
  pause
  exit /b 1
)

echo.
echo ============================================================
echo   AI Code Grader 本機測試環境已啟動！
echo   前端／Node API : http://localhost:3000
echo   登入頁面       : http://localhost:3000/login
echo   FastAPI AI     : http://127.0.0.1:8000
echo.
echo   本機測試帳號（密碼與帳號相同）：
echo     教師 (admin)  : teacher01 / teacher01
echo     學生 (member) : student01 / student01
echo     助教 (ta)     : ta01      / ta01
echo.
echo   查看日誌指令：docker compose -f docker-compose.local.yml logs -f
echo   停止服務指令：執行 stop-local.cmd
echo ============================================================
echo.
pause
