CREATE TABLE IF NOT EXISTS cafe_customer_reviews (
  id VARCHAR(255) PRIMARY KEY,
  cafe_id VARCHAR(80) NOT NULL,
  order_id VARCHAR(255) NOT NULL,
  customer_phone VARCHAR(20) NOT NULL,
  customer_name VARCHAR(120) NOT NULL,
  rating SMALLINT NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment VARCHAR(1000) NOT NULL DEFAULT '',
  tags JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(cafe_id, order_id)
);

CREATE INDEX IF NOT EXISTS idx_cafe_reviews_cafe_created
  ON cafe_customer_reviews(cafe_id, created_at DESC);
