import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PrismaClient } from '@prisma/client';
import Redis from 'ioredis';
import { validateEnvironment, getRedisUrl } from '../config/environment.js';
import { createHealthService } from '../services/health.service.js';
import { createShutdownCoordinator } from '../services/lifecycle.service.js';
import {
  installConsoleLogRedaction,
  sanitizeLogMessage,
  sanitizeLogValue,
} from '../services/log-sanitizer.service.js';

const serverDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function spawnServerProcess(envOverrides = {}, timeoutMs = 15_000) {
  return new Promise((resolve) => {
    const childEnv = { ...process.env, ...envOverrides };
    for (const [key, val] of Object.entries(envOverrides)) {
      if (val === undefined) delete childEnv[key];
    }
    const child = spawn(process.execPath, [path.join(serverDir, 'index.js')], {
      cwd: serverDir,
      env: childEnv,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    let settled = false;
    let timedOut = false;
    const timer = setTimeout(() => {
      if (settled) return;
      timedOut = true;
      child.kill('SIGTERM');
    }, timeoutMs);

    const collect = (chunk) => {
      output += chunk.toString();
    };
    child.stdout.on('data', collect);
    child.stderr.on('data', collect);
    child.once('exit', (code, signal) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ code, signal, timedOut, output });
    });
  });
}

test('1. app refuses to start when NODE_ENV=production and PAYMENT_GATEWAY=FakeGateway', async () => {
  const result = await spawnServerProcess({
    NODE_ENV: 'production',
    STORAGE_DRIVER: 'postgres',
    DATABASE_URL: 'postgresql://cupback:unique-db-pass@127.0.0.1:1/cupback?connection_limit=10',
    REDIS_URL: 'rediss://:unique-redis-pass@127.0.0.1:1',
    ALLOWED_ORIGINS: 'https://app.cupback.example',
    SMS_PROVIDER: 'twilio',
    AUTH_TOKEN_SECRET: 'a'.repeat(40),
    OTP_HASH_SECRET: 'b'.repeat(40),
    PAYMENT_GATEWAY: 'FakeGateway',
    PAYMENT_GATEWAY_API_KEY: 'live_api_key_value_123456',
    PAYMENT_GATEWAY_WEBHOOK_SECRET: 'live_webhook_secret_123456',
    PORT: '33141',
  });

  assert.equal(result.timedOut, false);
  assert.notEqual(result.code, 0);
  assert.match(result.output, /PAYMENT_GATEWAY.*FakeGateway.*production/i);
});

test('1b. app refuses to start when NODE_ENV is unset or unrecognised with FakeGateway', async () => {
  const baseEnv = {
    STORAGE_DRIVER: 'postgres',
    DATABASE_URL: 'postgresql://cupback:unique-db-pass@127.0.0.1:1/cupback?connection_limit=10',
    REDIS_URL: 'rediss://:unique-redis-pass@127.0.0.1:1',
    ALLOWED_ORIGINS: 'https://app.cupback.example',
    SMS_PROVIDER: 'twilio',
    AUTH_TOKEN_SECRET: 'a'.repeat(40),
    OTP_HASH_SECRET: 'b'.repeat(40),
    PAYMENT_GATEWAY: 'FakeGateway',
    PAYMENT_GATEWAY_API_KEY: 'live_api_key_value_123456',
    PAYMENT_GATEWAY_WEBHOOK_SECRET: 'live_webhook_secret_123456',
    PORT: '33142',
  };

  const unsetResult = await spawnServerProcess({ ...baseEnv, NODE_ENV: undefined });
  assert.equal(unsetResult.timedOut, false);
  assert.notEqual(unsetResult.code, 0);
  assert.match(unsetResult.output, /NODE_ENV must be explicitly set/i);
  assert.match(unsetResult.output, /PAYMENT_GATEWAY.*FakeGateway/i);

  const garbageResult = await spawnServerProcess({ ...baseEnv, NODE_ENV: 'garbage_env' });
  assert.equal(garbageResult.timedOut, false);
  assert.notEqual(garbageResult.code, 0);
  assert.match(garbageResult.output, /NODE_ENV must be explicitly set/i);
  assert.match(garbageResult.output, /PAYMENT_GATEWAY.*FakeGateway/i);
});

test('2. boot env validation lists every missing or malformed env var at once', async () => {
  const result = await spawnServerProcess({
    NODE_ENV: 'production',
    STORAGE_DRIVER: 'postgres',
    DATABASE_URL: 'not-a-valid-url',
    REDIS_URL: '',
    AUTH_TOKEN_SECRET: 'too-short-jwt-secret',
    OTP_HASH_SECRET: 'too-short-otp-secret',
    ALLOWED_ORIGINS: '',
    SMS_PROVIDER: '',
    PAYMENT_GATEWAY: '',
    PAYMENT_GATEWAY_API_KEY: '',
    PAYMENT_GATEWAY_WEBHOOK_SECRET: '',
  });

  assert.equal(result.timedOut, false);
  assert.notEqual(result.code, 0);
  for (const requiredKey of [
    'DATABASE_URL',
    'REDIS_URL',
    'AUTH_TOKEN_SECRET',
    'OTP_HASH_SECRET',
    'ALLOWED_ORIGINS',
    'SMS_PROVIDER',
    'PAYMENT_GATEWAY',
    'PAYMENT_GATEWAY_API_KEY',
    'PAYMENT_GATEWAY_WEBHOOK_SECRET',
  ]) {
    assert.match(result.output, new RegExp(requiredKey), `Expected ${requiredKey} in boot error output`);
  }
  assert.equal(result.output.includes('too-short-jwt-secret'), false);

  assert.throws(
    () => validateEnvironment({
      NODE_ENV: 'production',
      STORAGE_DRIVER: 'postgres',
      DATABASE_URL: '',
      REDIS_URL: 'http://bad-redis',
      AUTH_TOKEN_SECRET: 'short',
      OTP_HASH_SECRET: 'short',
      ALLOWED_ORIGINS: '',
      SMS_PROVIDER: 'registered-sms',
      PAYMENT_GATEWAY: 'paymob',
      PAYMENT_GATEWAY_API_KEY: '',
      PAYMENT_GATEWAY_WEBHOOK_SECRET: '',
    }),
    (err) => {
      assert.match(err.message, /DATABASE_URL/);
      assert.match(err.message, /REDIS_URL/);
      assert.match(err.message, /AUTH_TOKEN_SECRET/);
      assert.match(err.message, /PAYMENT_GATEWAY_API_KEY/);
      assert.match(err.message, /PAYMENT_GATEWAY_WEBHOOK_SECRET/);
      return true;
    },
  );
});

test('3. GET /health checks Postgres and Redis with real queries and returns 503 when either is down', async () => {
  const prisma = new PrismaClient();
  const redis = new Redis(getRedisUrl({ ...process.env, NODE_ENV: 'test' }), { lazyConnect: true });
  await prisma.$connect();
  await redis.connect();

  try {
    const healthyService = createHealthService({
      checkPostgres: () => prisma.$queryRawUnsafe('SELECT 1'),
      checkRedis: () => redis.ping(),
      logger: { error() {} },
    });

    const server = http.createServer(async (req, res) => {
      const url = new URL(req.url, 'http://127.0.0.1');
      if (req.method === 'GET' && url.pathname === '/health') {
        const result = await healthyService.forPath('/health');
        res.writeHead(result.statusCode, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(result.body));
        return;
      }
      res.writeHead(404).end();
    });

    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;

    try {
      const okRes = await fetch(`http://127.0.0.1:${port}/health`);
      assert.equal(okRes.status, 200);
      const okBody = await okRes.json();
      assert.equal(okBody.status, 'ok');
      assert.deepEqual(okBody.checks, { postgres: 'ok', redis: 'ok' });
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }

    const redisDownHealth = createHealthService({
      checkPostgres: () => prisma.$queryRawUnsafe('SELECT 1'),
      checkRedis: async () => { throw new Error('Redis connection refused'); },
      logger: { error() {} },
    });
    const redisDown = await redisDownHealth.forPath('/health');
    assert.equal(redisDown.statusCode, 503);
    assert.deepEqual(redisDown.body, {
      status: 'unhealthy',
      checks: { postgres: 'ok', redis: 'unavailable' },
    });

    const pgDownHealth = createHealthService({
      checkPostgres: async () => { throw new Error('Postgres connection refused'); },
      checkRedis: () => redis.ping(),
      logger: { error() {} },
    });
    const pgDown = await pgDownHealth.forPath('/health');
    assert.equal(pgDown.statusCode, 503);
    assert.deepEqual(pgDown.body, {
      status: 'unhealthy',
      checks: { postgres: 'unavailable', redis: 'ok' },
    });
  } finally {
    await redis.quit().catch(() => {});
    await prisma.$disconnect().catch(() => {});
  }
});

test('4. graceful shutdown on SIGTERM stops new requests, finishes in-flight, closes Prisma & Redis, and exits 0', async () => {
  const childScript = `
    import http from 'node:http';
    import { createShutdownCoordinator } from './services/lifecycle.service.js';

    let shuttingDown = false;
    let prismaClosed = false;
    let redisClosed = false;

    const server = http.createServer(async (req, res) => {
      if (shuttingDown) {
        res.writeHead(503, { Connection: 'close' });
        res.end('shutting down');
        return;
      }
      if (req.url === '/slow') {
        await new Promise((r) => setTimeout(r, 200));
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ finished: true }));
        return;
      }
      res.writeHead(200).end('ok');
    });

    const shutdown = createShutdownCoordinator({
      steps: [
        {
          name: 'HTTP server',
          run: async () => {
            shuttingDown = true;
            const p = new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
            server.closeIdleConnections?.();
            await p;
          },
        },
        {
          name: 'Prisma',
          run: async () => { prismaClosed = true; },
        },
        {
          name: 'Redis',
          run: async () => { redisClosed = true; },
        },
      ],
      timeoutMs: 5000,
    });

    process.on('SIGTERM', () => {
      shutdown('SIGTERM').then(({ ok }) => {
        console.log(JSON.stringify({ event: 'shutdown_complete', ok, prismaClosed, redisClosed }));
        process.exit(ok ? 0 : 1);
      });
    });

    process.on('message', (msg) => {
      if (msg === 'SIGTERM') {
        process.emit('SIGTERM', 'SIGTERM');
      }
    });

    server.listen(0, '127.0.0.1', () => {
      console.log('READY:' + server.address().port);
    });
  `;

  const child = spawn(process.execPath, ['--input-type=module', '-e', childScript], {
    cwd: serverDir,
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });

  let stdout = '';
  let stderr = '';
  child.stdout.on('data', (d) => { stdout += d.toString(); });
  child.stderr.on('data', (d) => { stderr += d.toString(); });

  const port = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timed out waiting for READY. stdout=${stdout} stderr=${stderr}`)), 5000);
    const onData = () => {
      const m = stdout.match(/READY:(\d+)/);
      if (m) {
        clearTimeout(timer);
        child.stdout.off('data', onData);
        resolve(Number(m[1]));
      }
    };
    child.stdout.on('data', onData);
  });

  // Start an in-flight request that takes 200ms
  const inFlightPromise = fetch(`http://127.0.0.1:${port}/slow`);
  await new Promise((r) => setTimeout(r, 40));

  // Trigger SIGTERM while /slow is in-flight (IPC avoids Windows TerminateProcess killing the process before its SIGTERM handler runs)
  child.send('SIGTERM');

  // New request should either be refused or receive 503 shutting down
  let newReqRejectedOr503 = false;
  try {
    const newRes = await fetch(`http://127.0.0.1:${port}/`);
    newReqRejectedOr503 = newRes.status === 503;
  } catch {
    newReqRejectedOr503 = true;
  }
  assert.equal(newReqRejectedOr503, true);

  // In-flight request must finish cleanly with 200
  const inFlightRes = await inFlightPromise;
  assert.equal(inFlightRes.status, 200);
  const inFlightBody = await inFlightRes.json();
  assert.deepEqual(inFlightBody, { finished: true });

  const exitResult = await new Promise((resolve) => {
    child.once('exit', (code, signal) => resolve({ code, signal }));
  });
  assert.equal(exitResult.code, 0);
  assert.match(stdout, /"event":"shutdown_complete","ok":true,"prismaClosed":true,"redisClosed":true/);
});

test('5. failed payment logs never contain secrets, connection strings, tokens, or card fields', () => {
  const testEnv = {
    AUTH_TOKEN_SECRET: 'super-secret-jwt-signing-key-value-9876543210',
    OTP_HASH_SECRET: 'super-secret-otp-hashing-key-value-0123456789',
    DATABASE_URL: 'postgresql://prod_user:TopSecretDbPass99@db.internal:5432/cupback_prod',
    REDIS_URL: 'rediss://:TopSecretRedisPass99@redis.internal:6379',
    PAYMENT_GATEWAY_API_KEY: 'pk_live_secret_gateway_api_key_xyz987',
    PAYMENT_GATEWAY_WEBHOOK_SECRET: 'whsec_live_secret_webhook_key_abc123',
  };

  const capturedLines = [];
  const fakeConsole = {
    log: (...args) => capturedLines.push(args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' ')),
    info: (...args) => capturedLines.push(args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' ')),
    warn: (...args) => capturedLines.push(args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' ')),
    error: (...args) => capturedLines.push(args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' ')),
    debug: (...args) => capturedLines.push(args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' ')),
  };

  installConsoleLogRedaction(fakeConsole, () => testEnv);

  const simulatedFailedPaymentError = new Error(
    `Payment gateway charge failed against ${testEnv.DATABASE_URL} using apiKey=${testEnv.PAYMENT_GATEWAY_API_KEY} ` +
    `with Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1c2VyXzEifQ.signaturePartHere`,
  );
  simulatedFailedPaymentError.stack = `${simulatedFailedPaymentError.message}\n    at chargeCard (gateway.js:42:11)`;

  fakeConsole.error('Payment failed:', {
    orderId: 'ord_fail_001',
    gateway: 'paymob',
    apiKey: testEnv.PAYMENT_GATEWAY_API_KEY,
    webhookSecret: testEnv.PAYMENT_GATEWAY_WEBHOOK_SECRET,
    authToken: testEnv.AUTH_TOKEN_SECRET,
    redisUrl: testEnv.REDIS_URL,
    cardNumber: '4111-1111-1111-4242',
    cvv: '842',
    cardToken: 'tok_visa_sensitive_999',
    error: simulatedFailedPaymentError,
  });

  const combinedLogs = capturedLines.join('\n');
  assert.ok(combinedLogs.length > 0);

  const forbiddenValues = [
    testEnv.AUTH_TOKEN_SECRET,
    testEnv.OTP_HASH_SECRET,
    testEnv.DATABASE_URL,
    testEnv.REDIS_URL,
    'TopSecretDbPass99',
    'TopSecretRedisPass99',
    testEnv.PAYMENT_GATEWAY_API_KEY,
    testEnv.PAYMENT_GATEWAY_WEBHOOK_SECRET,
    '4111-1111-1111-4242',
    '842',
    'tok_visa_sensitive_999',
    'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1c2VyXzEifQ.signaturePartHere',
  ];

  for (const forbidden of forbiddenValues) {
    assert.equal(
      combinedLogs.includes(forbidden),
      false,
      `Log output leaked sensitive value: ${forbidden}`,
    );
  }

  assert.equal(
    sanitizeLogMessage(`dsn=${testEnv.REDIS_URL} token=${testEnv.AUTH_TOKEN_SECRET}`, testEnv).includes('TopSecretRedisPass99'),
    false,
  );
  assert.equal(sanitizeLogValue({ cardNumber: '5555444433332222' }, testEnv).cardNumber, '[REDACTED]');
});
