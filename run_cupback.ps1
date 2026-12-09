[CmdletBinding()]
param(
  [ValidateSet('All', 'Backend', 'Web')]
  [string]$Mode = 'All'
)

$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$serverDirectory = Join-Path $root 'server'
$webDirectory = Join-Path $root 'cafe_owner_web'

function Test-ApiReady {
  try {
    $health = Invoke-RestMethod -Uri 'http://127.0.0.1:3000/api/health/ready' -TimeoutSec 3
    return $health.status -eq 'ready' -and
      $health.checks.postgres -eq 'ok' -and
      $health.checks.redis -eq 'ok'
  } catch {
    return $false
  }
}

function Test-WebReady {
  try {
    $response = Invoke-WebRequest -UseBasicParsing -Uri 'http://localhost:5173/' -TimeoutSec 3
    return $response.StatusCode -eq 200
  } catch {
    return $false
  }
}

function Get-ListeningPort {
  param([int]$Port)
  return @(Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue)
}

function Wait-Until {
  param(
    [scriptblock]$Condition,
    [string]$Description,
    [int]$TimeoutSeconds = 60
  )

  $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
  while ((Get-Date) -lt $deadline) {
    if (& $Condition) {
      return
    }
    Start-Sleep -Seconds 2
  }
  throw "$Description did not become ready within $TimeoutSeconds seconds."
}

function Start-CommandWindow {
  param(
    [string]$Title,
    [string]$WorkingDirectory,
    [string]$Command
  )

  Start-Process -FilePath $env:ComSpec `
    -ArgumentList @('/k', "title $Title & $Command") `
    -WorkingDirectory $WorkingDirectory | Out-Null
}

function Get-WorkerProcesses {
  return @(Get-CimInstance Win32_Process -Filter "Name='node.exe'" |
    Where-Object { [string]$_.CommandLine -match 'jobs[\\/]worker\.js' })
}

function Get-QueueWorkerCount {
  $code = @'
import Redis from 'ioredis';
import { Queue } from 'bullmq';
import { getRedisUrl } from './config/environment.js';
const connection = new Redis(getRedisUrl(), { maxRetriesPerRequest: null });
const queue = new Queue('cupback-events', { connection });
try {
  await queue.waitUntilReady();
  console.log(await queue.getWorkersCount());
} finally {
  await queue.close();
  connection.disconnect();
}
'@
  Push-Location $serverDirectory
  try {
    $output = $code | & node --env-file=.env --input-type=module
    if ($LASTEXITCODE -ne 0) {
      throw 'Could not verify the BullMQ worker registration in Redis.'
    }
    return [int](($output | Select-Object -Last 1).Trim())
  } finally {
    Pop-Location
  }
}

if (!(Get-Command node -ErrorAction SilentlyContinue)) {
  throw 'Node.js is required. Install the project-supported Node.js 22 runtime and reopen the terminal.'
}
if (!(Get-Command npm -ErrorAction SilentlyContinue)) {
  throw 'npm is not available on PATH. Repair the Node.js installation.'
}

if ($Mode -ne 'Web') {
  if (!(Test-Path (Join-Path $serverDirectory '.env'))) {
    throw 'server\.env is missing. Create it from server\.env.example and configure local credentials.'
  }
  if (!(Test-Path (Join-Path $serverDirectory 'node_modules\@prisma\client'))) {
    throw 'Backend dependencies are missing. Run: npm --prefix server ci'
  }
  if (!(Get-Command docker -ErrorAction SilentlyContinue)) {
    throw 'Docker Desktop is required for the PostgreSQL and Redis development services.'
  }

  Push-Location $root
  try {
    & docker compose --profile development up -d --wait --wait-timeout 60 postgres redis
    if ($LASTEXITCODE -ne 0) {
      throw 'PostgreSQL and Redis did not start healthy. Check Docker Desktop and container logs.'
    }
    & npm --prefix server run migrate:status
    if ($LASTEXITCODE -ne 0) {
      throw 'Database migration status check failed. The launcher does not apply migrations automatically.'
    }
  } finally {
    Pop-Location
  }

  if (!(Test-ApiReady)) {
    if (Get-ListeningPort -Port 3000) {
      throw 'Port 3000 is occupied, but CupBack API readiness is not healthy. Inspect the existing process; no duplicate API was started.'
    }
    Start-CommandWindow -Title 'CupBack API' -WorkingDirectory $serverDirectory -Command 'npm run start'
    Wait-Until -Condition { Test-ApiReady } -Description 'CupBack API with PostgreSQL and Redis'
  }
  Write-Host 'VERIFIED: API, PostgreSQL, and Redis are ready.'

  $workers = @(Get-WorkerProcesses)
  $queueWorkerCount = Get-QueueWorkerCount
  if ($workers.Count -gt 1 -or $queueWorkerCount -gt 1) {
    throw "Found $($workers.Count) worker processes and $queueWorkerCount Redis-registered workers. Stop duplicates before continuing."
  }
  if ($workers.Count -eq 0 -and $queueWorkerCount -eq 0) {
    Start-CommandWindow -Title 'CupBack Worker' -WorkingDirectory $serverDirectory -Command 'npm run worker'
    Wait-Until -Condition {
      (@(Get-WorkerProcesses)).Count -eq 1 -and (Get-QueueWorkerCount) -eq 1
    } `
      -Description 'CupBack PostgreSQL outbox and Redis worker' -TimeoutSeconds 20
  } elseif ($workers.Count -ne 1 -or $queueWorkerCount -ne 1) {
    throw "Worker process/Redis registration mismatch: $($workers.Count) process(es), $queueWorkerCount registered worker(s). Inspect the worker terminal."
  }
  Write-Host 'VERIFIED: exactly one worker process is registered with BullMQ in Redis.'
}
elseif (!(Test-ApiReady)) {
  throw 'The API is not ready. Start CupBack with start_cupback.bat or start_backend.bat before the web-only launcher.'
}

if ($Mode -ne 'Backend') {
  if (!(Test-Path (Join-Path $webDirectory 'node_modules\vite'))) {
    throw 'Web dependencies are missing. Run: npm --prefix cafe_owner_web ci'
  }
  if (!(Test-WebReady)) {
    if (Get-ListeningPort -Port 5173) {
      throw 'Port 5173 is occupied, but the CupBack web portal is not responding. No duplicate Vite server was started.'
    }
    Start-CommandWindow -Title 'CupBack Web Portal' -WorkingDirectory $webDirectory `
      -Command 'npm run dev -- --host 127.0.0.1'
    Wait-Until -Condition { Test-WebReady } -Description 'CupBack web portal' -TimeoutSeconds 30
  }
  Write-Host 'VERIFIED: web portal is available at http://localhost:5173.'
  if ($Mode -eq 'All') {
    Start-Process 'http://localhost:5173'
  }
}

Write-Host ''
Write-Host 'Startup checks finished. Keep the API, worker, and web terminal windows open.'
Write-Host 'Stop each application window with Ctrl+C, then stop only local dependencies with:'
Write-Host 'docker compose --profile development stop postgres redis'
