@echo off
setlocal
cd /d "%~dp0"

rem --- make sure the production bundle exists -------------------------------
if not exist "dist\index.html" (
  echo 正在构建 Edge Reader...
  call pnpm build
)

rem --- serve dist on 127.0.0.1:5199 (no-op if already running) --------------
start "" /b node "%~dp0server.cjs"
timeout /t 1 /nobreak >nul

rem --- open a chromeless Edge window as the app shell -----------------------
set "EDGE=%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"
if not exist "%EDGE%" set "EDGE=%ProgramFiles%\Microsoft\Edge\Application\msedge.exe"
if not exist "%EDGE%" (
  echo 未找到 Microsoft Edge。请安装 Edge 后再运行，或使用 "pnpm tauri build" 打包原生应用。
  pause
  exit /b 1
)

start "" "%EDGE%" --app=http://127.0.0.1:5199 --window-size=1440,900 --user-data-dir="%LOCALAPPDATA%\EdgeReader\Window" --no-first-run --no-default-browser-check
