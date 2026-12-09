@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

echo Starting local PostgreSQL and Redis...
docker compose up -d postgres redis
if errorlevel 1 goto :failed

if not exist "server\node_modules\bullmq" (
  echo Installing backend dependencies...
  call npm --prefix server install
  if errorlevel 1 goto :failed
)

echo Applying additive database migrations...
call npm --prefix server run migrate:deploy
if errorlevel 1 goto :failed

echo Importing initial JSON data only when PostgreSQL is empty or matches the source...
call npm --prefix server run db:import-json
if errorlevel 1 goto :failed

echo Backfilling normalized cafe menus from the preserved runtime records...
call npm --prefix server run db:backfill-catalog -- --force
if errorlevel 1 goto :failed

echo Database setup finished. Existing JSON data has not been deleted.
pause
exit /b 0

:failed
echo Setup stopped. Review the message above; the database was not reset.
pause
exit /b 1
