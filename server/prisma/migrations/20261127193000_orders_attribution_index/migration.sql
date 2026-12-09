-- Composite index for 4-hour post-notification order attribution queries
CREATE INDEX IF NOT EXISTS idx_orders_cafe_phone_created
  ON orders("cafeId", "customerPhone", "createdAt" DESC);
