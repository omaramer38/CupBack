import { createSafeLogger } from './log-sanitizer.service.js';

function createBoundedCheck(name, operation, timeoutMs, logger) {
  return async () => {
    let timer;
    try {
      await Promise.race([
        Promise.resolve().then(() => {
          if (typeof operation !== 'function') {
            throw new Error(`${name} readiness check is not configured.`);
          }
          return operation();
        }),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error(`${name} readiness check timed out.`)), timeoutMs);
        }),
      ]);
      return true;
    } catch (error) {
      logger.error?.(`${name} readiness check failed:`, error);
      return false;
    } finally {
      clearTimeout(timer);
    }
  };
}

export function createHealthService({
  checkPostgres,
  checkRedis,
  checkWorkerHeartbeat,
  timeoutMs = 1000,
  logger = console,
}) {
  const safeLogger = createSafeLogger(logger);
  const boundedPostgresCheck = createBoundedCheck('PostgreSQL', checkPostgres, timeoutMs, safeLogger);
  const boundedRedisCheck = createBoundedCheck('Redis', checkRedis, timeoutMs, safeLogger);
  const hasHeartbeatCheck = typeof checkWorkerHeartbeat === 'function';
  let readinessInFlight;

  async function safeHeartbeatCheck() {
    let timer;
    try {
      const result = await Promise.race([
        Promise.resolve().then(() => checkWorkerHeartbeat()),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error('Worker heartbeat check timed out.')), timeoutMs);
        }),
      ]);
      return {
        present: Boolean(result?.present),
        ageSeconds: typeof result?.ageSeconds === 'number' && Number.isFinite(result.ageSeconds)
          ? result.ageSeconds
          : null,
      };
    } catch (error) {
      safeLogger.error?.('Worker heartbeat check failed:', error);
      return { present: false, ageSeconds: null };
    } finally {
      clearTimeout(timer);
    }
  }

  function live() {
    return {
      statusCode: 200,
      body: { status: 'alive' },
    };
  }

  function readiness() {
    if (readinessInFlight) return readinessInFlight;
    readinessInFlight = Promise.all([
      boundedPostgresCheck(),
      boundedRedisCheck(),
      hasHeartbeatCheck ? safeHeartbeatCheck() : Promise.resolve(undefined),
    ])
      .then(([postgresAvailable, redisAvailable, workerHeartbeat]) => ({
        statusCode: postgresAvailable ? 200 : 503,
        body: {
          status: postgresAvailable ? 'ready' : 'not_ready',
          checks: {
            postgres: postgresAvailable ? 'ok' : 'unavailable',
            redis: redisAvailable ? 'ok' : 'degraded',
          },
          ...(workerHeartbeat !== undefined ? { workerHeartbeat } : {}),
        },
      }))
      .finally(() => {
        readinessInFlight = undefined;
      });
    return readinessInFlight;
  }

  function strictHealth() {
    if (readinessInFlight) {
      return readinessInFlight.then((res) => {
        const pgOk = res.body?.checks?.postgres === 'ok';
        const redisOk = res.body?.checks?.redis === 'ok';
        const allOk = pgOk && redisOk;
        return {
          statusCode: allOk ? 200 : 503,
          body: {
            status: allOk ? 'ok' : 'unhealthy',
            checks: {
              postgres: pgOk ? 'ok' : 'unavailable',
              redis: redisOk ? 'ok' : 'unavailable',
            },
            ...(res.body?.workerHeartbeat !== undefined ? { workerHeartbeat: res.body.workerHeartbeat } : {}),
          },
        };
      });
    }
    return Promise.all([
      boundedPostgresCheck(),
      boundedRedisCheck(),
      hasHeartbeatCheck ? safeHeartbeatCheck() : Promise.resolve(undefined),
    ]).then(([postgresAvailable, redisAvailable, workerHeartbeat]) => {
      const allOk = postgresAvailable && redisAvailable;
      return {
        statusCode: allOk ? 200 : 503,
        body: {
          status: allOk ? 'ok' : 'unhealthy',
          checks: {
            postgres: postgresAvailable ? 'ok' : 'unavailable',
            redis: redisAvailable ? 'ok' : 'unavailable',
          },
          ...(workerHeartbeat !== undefined ? { workerHeartbeat } : {}),
        },
      };
    });
  }

  async function forPath(pathname) {
    if (pathname === '/health') return strictHealth();
    if (pathname === '/api/health/live') return live();
    if (pathname === '/api/health/ready' || pathname === '/api/health') {
      return readiness();
    }
    return null;
  }

  return Object.freeze({ live, readiness, strictHealth, forPath });
}
