-- Partial index for pending outbox dispatch.
-- Kept as a single-statement migration so Prisma executes it outside a transaction block.
CREATE INDEX CONCURRENTLY idx_outbox_pending_dispatch
  ON outbox_events (priority ASC, created_at ASC, available_at)
  WHERE published_at IS NULL;
