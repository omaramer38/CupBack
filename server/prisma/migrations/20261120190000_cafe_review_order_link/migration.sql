ALTER TABLE cafe_customer_reviews
  ADD COLUMN IF NOT EXISTS order_id VARCHAR(255),
  ADD COLUMN IF NOT EXISTS tags JSONB NOT NULL DEFAULT '[]'::jsonb;

CREATE UNIQUE INDEX IF NOT EXISTS idx_cafe_reviews_cafe_order
  ON cafe_customer_reviews(cafe_id, order_id)
  WHERE order_id IS NOT NULL;
