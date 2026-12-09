-- Replace advisory-lock trigger with lock-free BIGSERIAL seq for SSE ordering & replay.
DROP TRIGGER IF EXISTS trg_outbox_events_monotonic_id ON outbox_events;
DROP FUNCTION IF EXISTS assign_outbox_event_monotonic_id();
DROP SEQUENCE IF EXISTS outbox_events_id_seq;

ALTER TABLE outbox_events
  ALTER COLUMN id DROP DEFAULT;

ALTER TABLE outbox_events
  ADD COLUMN IF NOT EXISTS seq BIGSERIAL NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_outbox_events_seq
  ON outbox_events (seq);

CREATE INDEX IF NOT EXISTS idx_outbox_replay_window
  ON outbox_events (created_at, seq);
