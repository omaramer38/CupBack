import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const serverDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const unreachableDatabaseUrl =
  'postgresql://startup-test:startup-test@127.0.0.1:1/cupback_startup_test?connect_timeout=1';
const unreachableRedisUrl = 'redis://:startup-test@127.0.0.1:1';

function runProcess(scriptPath, env, forbiddenOutput, timeoutMs = 15000) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [scriptPath], {
      cwd: serverDirectory,
      env: {
        ...process.env,
        NODE_ENV: 'test',
        STORAGE_DRIVER: 'postgres',
        DATABASE_URL: unreachableDatabaseUrl,
        REDIS_URL: unreachableRedisUrl,
        AUTH_TOKEN_SECRET: 'startup-auth-secret-for-test-only-0001',
        OTP_HASH_SECRET: 'startup-otp-secret-for-test-only-0002',
        SMS_PROVIDER: 'mock',
        PORT: '33129',
        ...env,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    let settled = false;
    let timedOut = false;
    let killTimer;
    const timer = setTimeout(() => {
      if (settled) return;
      timedOut = true;
      child.kill('SIGTERM');
      killTimer = setTimeout(() => child.kill('SIGKILL'), 1000);
    }, timeoutMs);

    const collect = (chunk) => {
      output += chunk.toString();
      if (!settled && forbiddenOutput.test(output)) child.kill();
    };
    child.stdout.on('data', collect);
    child.stderr.on('data', collect);
    child.once('error', (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      clearTimeout(killTimer);
      resolve({ code: null, timedOut: false, error, output });
    });
    child.once('exit', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      clearTimeout(killTimer);
      resolve({ code, timedOut, output });
    });
  });
}

test('API startup fails instead of listening on a JSON fallback when PostgreSQL is unavailable', async () => {
  const result = await runProcess(
    path.join(serverDirectory, 'index.js'),
    {},
    /fallback mode|CupBack API running/i,
  );

  assert.equal(result.timedOut, false);
  assert.equal(result.error, undefined);
  assert.notEqual(result.code, 0);
  assert.match(result.output, /Unable to initialize CupBack API/i);
  assert.doesNotMatch(result.output, /fallback mode|CupBack API running/i);
});

test('worker startup fails before dispatch when PostgreSQL is unavailable', async () => {
  const result = await runProcess(
    path.join(serverDirectory, 'jobs', 'worker.js'),
    {},
    /outbox dispatcher and queue worker started/i,
  );

  assert.equal(result.timedOut, false);
  assert.equal(result.error, undefined);
  assert.notEqual(result.code, 0);
  assert.match(result.output, /worker startup failed/i);
  assert.doesNotMatch(result.output, /outbox dispatcher and queue worker started/i);
});
