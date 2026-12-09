@echo off
setlocal enabledelayedexpansion
chcp 65001 > nul
title CupBack Mobile Runner

cd /d "%~dp0cupback_mobile"

where flutter >nul 2>nul
if %errorlevel% neq 0 (
    if exist "C:\Users\FreeComp\flutter\flutter\bin" (
        set "PATH=C:\Users\FreeComp\flutter\flutter\bin;!PATH!"
    )
)

if defined CUPBACK_API_BASE_URL (
    call flutter run --dart-define=CUPBACK_API_BASE_URL=%CUPBACK_API_BASE_URL%
) else (
    call flutter run
)
pause
