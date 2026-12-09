@echo off
setlocal
cd /d "%~dp0"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0run_cupback.ps1" -Mode All
if errorlevel 1 (
  echo CupBack startup failed. Read the error above; no migrations or data imports were run.
  pause
  exit /b 1
)
