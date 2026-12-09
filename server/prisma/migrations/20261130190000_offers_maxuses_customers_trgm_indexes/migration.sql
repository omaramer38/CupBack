-- Add global max_uses cap on cafe_offers and pg_trgm GIN indexes for customer search
CREATE EXTENSION IF NOT EXISTS pg_trgm;

ALTER TABLE cafe_offers ADD COLUMN IF NOT EXISTS max_uses INTEGER;

CREATE INDEX IF NOT EXISTS idx_customers_email_trgm
  ON customers USING GIN (email gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_customers_fav_trgm
  ON customers USING GIN (fav gin_trgm_ops);
