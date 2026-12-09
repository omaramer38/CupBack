@echo off
title CupBack Cafe Owner Web Portal
echo ======================================================
echo       CupBack - Cafe Owner Web Portal & API Runner
echo ======================================================
echo.

echo 1. Starting CupBack Realtime API Backend on http://localhost:3000 ...
start "CupBack API Server" cmd /k "cd /d "%~dp0" && node server/index.js"

echo.
echo 2. Launching Cafe Owner Web Portal on http://localhost:5173 ...
echo.

cd /d "%~dp0cafe_owner_web"

if not exist "node_modules" (
    echo Installing dependencies for the first time...
    call npm install
)

echo Starting Vite development server...
start http://localhost:5173
call npm run dev

pause
