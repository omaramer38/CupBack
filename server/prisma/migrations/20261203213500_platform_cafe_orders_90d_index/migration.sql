-- Index per-cafe 90-day order health scans in listAllCafes without full-history table scans.
CREATE INDEX IF NOT EXISTS idx_orders_cafe_updated_status
  ON orders ("cafeId", "updatedAt") INCLUDE (status);
