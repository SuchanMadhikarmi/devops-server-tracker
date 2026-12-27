@echo off
cd /d "%~dp0"
if not exist node_modules (
  echo Installing, please wait...
  call npm install
)
echo.
echo Starting DevOps Server Tracker. Open the address printed below (port is set in config.json).
echo The first time, copy the one-time admin password printed below.
echo.
node server.js
pause
