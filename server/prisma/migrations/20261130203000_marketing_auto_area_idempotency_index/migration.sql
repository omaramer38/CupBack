-- Enforce atomic uniqueness on auto_preferred_area idempotency keys across concurrent workers
CREATE UNIQUE INDEX IF NOT EXISTS uq_marketing_auto_area_idempotency
  ON marketing_campaigns ((audience->>'idempotencyKey'))
  WHERE kind = 'auto_preferred_area' AND audience->>'idempotencyKey' IS NOT NULL;
