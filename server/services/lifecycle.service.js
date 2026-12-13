import { createSafeLogger } from './log-sanitizer.service.js';

export function withTimeout(operation, timeoutMs, label = 'Operation') {
  let timer;
  const task = Promise.resolve().then(() => (
    typeof operation === 'function' ? operation() : operation
  ));
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const error = new Error(`${label} timed out.`);
      error.code = 'ETIMEDOUT';
      reject(error);
    }, timeoutMs);
  });

  return Promise.race([task, deadline]).finally(() => clearTimeout(timer));
}

export async function initializeWorkerDependencies({
  connectPostgres,
  checkPostgres,
  pingRedis,
  timeoutMs = 10_000,
}) {
  await withTimeout(connectPostgres, timeoutMs, 'PostgreSQL connection');
  await withTimeout(checkPostgres, timeoutMs, 'PostgreSQL startup check');
  await withTimeout(pingRedis, timeoutMs, 'Redis connection');
}

export function registerProcessCrashHandlers({
  processName = 'cupback-process',
  proc = process,
  logger = console,
  exit = (code) => proc.exit(code),
} = {}) {
  const safeLogger = createSafeLogger(logger);
  let exiting = false;

  const handleFatal = (eventType, error, extra = {}) => {
    const normalizedError = error instanceof Error
      ? { name: error.name, message: error.message, stack: error.stack }
      : { value: error };
    safeLogger.error(`[${processName}] Fatal ${eventType}:`, {
      timestamp: new Date().toISOString(),
      pid: proc.pid,
      eventType,
      ...extra,
      error: normalizedError,
    });
    if (exiting) return;
    exiting = true;
    exit(1);
  };

  const onUnhandledRejection = (reason, promise) => {
    handleFatal('unhandledRejection', reason, {
      promise: promise ? String(promise) : undefined,
    });
  };

  const onUncaughtException = (error, origin) => {
    handleFatal('uncaughtException', error, { origin });
  };

  proc.on('unhandledRejection', onUnhandledRejection);
  proc.on('uncaughtException', onUncaughtException);

  return () => {
    proc.off('unhandledRejection', onUnhandledRejection);
    proc.off('uncaughtException', onUncaughtException);
  };
}

export function createShutdownCoordinator({
  steps,
  timeoutMs = 10_000,
  onError = (name, error) => console.error(`Shutdown step failed: ${name}`, error),
  onTimeout = (error) => console.error('Graceful shutdown timed out.', error),
}) {
  let shutdownInProgress;

  return function shutdown(signal) {
    if (shutdownInProgress) return shutdownInProgress;

    const cleanup = (async () => {
      let success = true;
      for (const { name, run } of steps) {
        try {
          await run(signal);
        } catch (error) {
          success = false;
          onError(name, error);
        }
      }
      return success;
    })();

    shutdownInProgress = withTimeout(cleanup, timeoutMs, 'Graceful shutdown')
      .then((success) => ({ ok: success }))
      .catch((error) => {
        if (error.code !== 'ETIMEDOUT') throw error;
        onTimeout(error);
        return { ok: false, timedOut: true };
      });

    return shutdownInProgress;
  };
}
