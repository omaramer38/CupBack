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
  const boundedPostgresCheck = createBoundedCheck('PostgreSQL', checkPostgres, timeoutMs, logger);
  const boundedRedisCheck = createBoundedCheck('Redis', checkRedis, timeoutMs, logger);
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
      logger.error?.('Worker heartbeat check failed:', error);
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

  async function forPath(pathname) {
    if (pathname === '/api/health/live') return live();
    if (pathname === '/api/health/ready' || pathname === '/api/health') {
      return readiness();
    }
    return null;
  }

  return Object.freeze({ live, readiness, forPath });
}
