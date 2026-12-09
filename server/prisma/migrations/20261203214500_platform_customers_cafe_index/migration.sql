-- Index customers by cafeId for fast per-cafe customer counts in listAllCafes.
CREATE INDEX IF NOT EXISTS idx_customers_cafe_id
  ON customers ("cafeId");
