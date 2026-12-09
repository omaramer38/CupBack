CREATE TABLE customer_favorite_cafes (
  customer_id TEXT NOT NULL REFERENCES customer_accounts(id) ON DELETE CASCADE,
  cafe_id TEXT NOT NULL REFERENCES cafes(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (customer_id, cafe_id)
);

CREATE INDEX idx_customer_favorite_cafes_cafe_customer
  ON customer_favorite_cafes(cafe_id, customer_id);
