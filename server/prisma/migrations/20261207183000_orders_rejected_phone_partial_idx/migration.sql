-- Partial index driving Admin 'high_risk' (rejected non-POS orders) moderation view cleanly at scale
CREATE INDEX IF NOT EXISTS idx_orders_rejected_nonpos_phone_created
  ON orders ("customerPhone", "createdAt" DESC)
  WHERE status = 'rejected' AND COALESCE("orderType", '') <> 'pos';
