-- Index orders by cafeId + customerPhone for marketing audience filters and listCampaigns attribution,
-- and index marketing_exposures for 90-day SQL activity pre-aggregation.
CREATE INDEX IF NOT EXISTS idx_orders_cafe_phone_created
  ON orders ("cafeId", "customerPhone", "createdAt" DESC)
  WHERE status NOT IN ('cancelled', 'rejected') AND "customerPhone" IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_marketing_exposures_cust_push_sent
  ON marketing_exposures (customer_id, sent_at DESC)
  WHERE channel = 'push';
