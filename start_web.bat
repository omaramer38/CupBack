@echo off
setlocal
cd /d "%~dp0"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0run_cupback.ps1" -Mode Web
if errorlevel 1 (
  echo CupBack web startup failed. Read the error above.
  pause
  exit /b 1
)
