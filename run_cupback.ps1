[CmdletBinding()]
param(
  [ValidateSet('All', 'Backend', 'Web')]
  [string]$Mode = 'All',
  [switch]$CheckOnly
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

function Clear-StaleWorkerRegistrations {
  param(
    [array]$WorkerProcesses = @()
  )

  $livePids = @($WorkerProcesses | ForEach-Object { [int]$_.ProcessId })
  $livePidsJson = if ($livePids.Count -gt 0) { "[$($livePids -join ',')]" } else { '[]' }
  $dockerWorkerRunning = $false
  try {
    $dockerWorkerId = & docker ps -q --filter 'name=cupback_worker' --filter 'status=running' 2>$null
    if ($LASTEXITCODE -eq 0 -and -not [string]::IsNullOrWhiteSpace(($dockerWorkerId -join ''))) {
      $dockerWorkerRunning = $true
    }
  } catch {
    $dockerWorkerRunning = $false
  }

  $code = @"
import Redis from 'ioredis';
import { Queue } from 'bullmq';
import { getRedisUrl } from './config/environment.js';
import { WORKER_HEARTBEAT_KEY, WORKER_HEARTBEAT_TTL_SECONDS, parseWorkerHeartbeat } from './storage/catalog-cache.js';

const livePids = new Set($livePidsJson);
const dockerWorkerRunning = $($dockerWorkerRunning.ToString().ToLowerInvariant());
const connection = new Redis(getRedisUrl(), { maxRetriesPerRequest: null });
const queue = new Queue('cupback-events', { connection });
try {
  await queue.waitUntilReady();
  const rawHeartbeat = await connection.get(WORKER_HEARTBEAT_KEY);
  const parsed = parseWorkerHeartbeat(rawHeartbeat, null, Date.now());
  let liveHeartbeat = false;
  if (rawHeartbeat) {
    const pid = Number(parsed.pid);
    const pidAlive = parsed.present && (livePids.has(pid) || (pid === 1 && dockerWorkerRunning));
    const fresh = parsed.present && parsed.ageSeconds !== null && parsed.ageSeconds <= WORKER_HEARTBEAT_TTL_SECONDS;
    if (!fresh || !pidAlive) {
      await connection.del(WORKER_HEARTBEAT_KEY);
      console.log('CLEANED_HEARTBEAT');
    } else {
      liveHeartbeat = true;
    }
  }

  const workers = await queue.getWorkers();
  if (workers.length > 0 && livePids.size === 0 && !liveHeartbeat) {
    let killed = 0;
    const allClientsRaw = await connection.client('LIST');
    const lines = String(allClientsRaw || '').split(/\r?\n/).filter(Boolean);
    const bullPrefixes = [
      'bull:' + Buffer.from('cupback-events').toString('base64'),
      'bull:' + Buffer.from('cupback-customer-profile').toString('base64'),
      'bull:' + Buffer.from('cupback-marketing').toString('base64'),
    ];
    for (const line of lines) {
      const idMatch = line.match(/\bid=(\d+)/);
      const nameMatch = line.match(/\bname=(\S+)/);
      if (!idMatch || !nameMatch) continue;
      const name = nameMatch[1];
      if (bullPrefixes.some((prefix) => name === prefix || name.startsWith(prefix + ':w:'))) {
        try {
          await connection.client('KILL', 'ID', idMatch[1]);
          killed += 1;
        } catch {
          // Connection may already be closed.
        }
      }
    }
    console.log('CLEANED_CLIENTS:' + killed);
  }
} finally {
  await queue.close();
  connection.disconnect();
}
"@
  Push-Location $serverDirectory
  try {
    $output = $code | & node --env-file=.env --input-type=module
    if ($LASTEXITCODE -ne 0) {
      throw 'Could not clean up stale worker registrations in Redis.'
    }
    foreach ($line in $output) {
      if ($line -eq 'CLEANED_HEARTBEAT') {
        Write-Host 'SELF-HEAL: removed stale worker heartbeat key from Redis.'
      } elseif ($line -match '^CLEANED_CLIENTS:(\d+)$' -and [int]$Matches[1] -gt 0) {
        Write-Host "SELF-HEAL: removed $($Matches[1]) stale BullMQ worker client registration(s) from Redis."
      }
    }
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

  if ($CheckOnly) {
    if (!(Test-ApiReady)) {
      throw 'CupBack API is not ready.'
    }
  } elseif (!(Test-ApiReady)) {
    if (Get-ListeningPort -Port 3000) {
      throw 'Port 3000 is occupied, but CupBack API readiness is not healthy. Inspect the existing process; no duplicate API was started.'
    }
    Start-CommandWindow -Title 'CupBack API' -WorkingDirectory $serverDirectory -Command 'npm run start'
    Wait-Until -Condition { Test-ApiReady } -Description 'CupBack API with PostgreSQL and Redis'
  }
  Write-Host 'VERIFIED: API, PostgreSQL, and Redis are ready.'

  $workers = @(Get-WorkerProcesses)
  Clear-StaleWorkerRegistrations -WorkerProcesses $workers
  $workers = @(Get-WorkerProcesses)
  $queueWorkerCount = Get-QueueWorkerCount
  if ($workers.Count -gt 1 -or $queueWorkerCount -gt 1) {
    throw "Found $($workers.Count) worker processes and $queueWorkerCount Redis-registered workers. Stop duplicates before continuing."
  }
  if ($CheckOnly) {
    if ($workers.Count -ne 1 -or $queueWorkerCount -ne 1) {
      throw "Worker check failed: expected 1 live worker, found $($workers.Count) process(es) and $queueWorkerCount Redis-registered worker(s)."
    }
  } elseif ($workers.Count -eq 0 -and $queueWorkerCount -eq 0) {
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
