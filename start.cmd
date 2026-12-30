@echo off
setlocal
cd /d "%~dp0"
where node.exe >nul 2>nul
if errorlevel 1 goto missing
if not exist "node_modules\express\package.json" (
  where npm.cmd >nul 2>nul
  if errorlevel 1 goto missing
  call npm.cmd ci
  if errorlevel 1 goto failed
)
node server.js
if errorlevel 1 goto failed
exit /b 0

:missing
echo Install Node.js 24 LTS with npm and run this file again.
:failed
pause
exit /b 1
