-- Bound dashboard scans to indexed time ranges and make ILIKE substring search indexable.
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE INDEX IF NOT EXISTS idx_orders_updated_cafe_status
  ON orders ("updatedAt", "cafeId") INCLUDE (status);

CREATE INDEX IF NOT EXISTS idx_product_daily_stats_date
  ON product_daily_stats (stat_date, cafe_id, product_id);

CREATE INDEX IF NOT EXISTS idx_cafe_suspensions_active_cafe
  ON cafe_suspensions (cafe_id) WHERE lifted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_cafes_name_trgm
  ON cafes USING GIN (name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_cafes_name_en_trgm
  ON cafes USING GIN ("nameEn" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_cafes_phone_trgm
  ON cafes USING GIN (phone gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_cafes_id_trgm
  ON cafes USING GIN (id gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_platform_invoices_number_trgm
  ON platform_invoices USING GIN (invoice_number gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_platform_payments_receipt_trgm
  ON platform_payments USING GIN (receipt_number gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_platform_payments_reference_trgm
  ON platform_payments USING GIN (transaction_reference gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_marketing_campaigns_title_trgm
  ON marketing_campaigns USING GIN (title gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_marketing_campaigns_title_en_trgm
  ON marketing_campaigns USING GIN (title_en gin_trgm_ops);
