-- Support fast paginated customer filters (top, newest, recent 3h) and prefix order lookups per cafe.
CREATE INDEX IF NOT EXISTS idx_customers_cafe_orders
  ON customers ("cafeId", "ordersCount" DESC, "totalSpent" DESC);

CREATE INDEX IF NOT EXISTS idx_customers_cafe_created
  ON customers ("cafeId", "createdAt" DESC);

CREATE INDEX IF NOT EXISTS idx_customers_cafe_updated
  ON customers ("cafeId", "updatedAt" DESC);

CREATE INDEX IF NOT EXISTS idx_runtime_records_collection_prefix_updated
  ON runtime_records (collection, record_id text_pattern_ops, updated_at DESC);
