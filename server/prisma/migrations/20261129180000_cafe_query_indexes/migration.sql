CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE INDEX IF NOT EXISTS idx_cafe_customer_reviews_search_trgm
  ON cafe_customer_reviews USING GIN (customer_name gin_trgm_ops, comment gin_trgm_ops, order_id gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_customers_cafe_stamps
  ON customers ("cafeId", "stampsCount");
