-- Partial index with a distinct name (idx_orders_cafe_phone_created already exists in 20261127193000)
CREATE INDEX IF NOT EXISTS idx_orders_cafe_phone_active_created
  ON orders ("cafeId", "customerPhone", "createdAt" DESC)
  WHERE status NOT IN ('cancelled', 'rejected') AND "customerPhone" IS NOT NULL;
