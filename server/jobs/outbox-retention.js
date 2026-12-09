export const OUTBOX_RETENTION_BATCH_SIZE = 5000;
export const OUTBOX_RETENTION_INTERVAL_MS = 10 * 60_000;
export const OUTBOX_RETENTION_PAUSE_MS = 50;

const DELETE_EXPIRED_OUTBOX_BATCH_SQL = `
  WITH expired AS (
    SELECT id
    FROM outbox_events
    WHERE published_at < NOW() - INTERVAL '7 days'
    LIMIT $1
  )
  DELETE FROM outbox_events AS event
  USING expired
  WHERE event.id = expired.id
`;

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Deletes published outbox rows older than 7 days in bounded batches so cleanup
 * never holds long table/row locks or spikes database I/O.
 */
export async function prunePublishedOutboxEvents(
  prisma,
  {
    batchSize = OUTBOX_RETENTION_BATCH_SIZE,
    pauseMs = OUTBOX_RETENTION_PAUSE_MS,
    shouldStop = () => false,
    sleep = defaultSleep,
    logger = console,
  } = {},
) {
  const safeBatchSize = Math.max(
    1,
    Math.min(OUTBOX_RETENTION_BATCH_SIZE, Math.floor(Number(batchSize) || OUTBOX_RETENTION_BATCH_SIZE)),
  );
  const safePauseMs = Math.max(0, Number(pauseMs) || 0);
  const batchCounts = [];
  let totalDeleted = 0;

  while (!shouldStop()) {
    const deleted = Number(
      await prisma.$executeRawUnsafe(DELETE_EXPIRED_OUTBOX_BATCH_SQL, safeBatchSize),
    ) || 0;

    if (deleted === 0) break;

    batchCounts.push(deleted);
    totalDeleted += deleted;

    if (deleted < safeBatchSize || shouldStop()) break;
    if (safePauseMs > 0) {
      await sleep(safePauseMs);
    }
  }

  if (totalDeleted > 0) {
    logger.log(JSON.stringify({
      event: 'worker.outbox.retention_cleanup',
      timestamp: new Date().toISOString(),
      batches: batchCounts.length,
      batchCounts,
      totalDeleted,
      batchSize: safeBatchSize,
    }));
  }

  return {
    batches: batchCounts.length,
    batchCounts,
    totalDeleted,
  };
}
