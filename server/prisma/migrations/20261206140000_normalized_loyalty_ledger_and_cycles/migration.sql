-- Normalized Loyalty Stamp Ledger + Order Loyalty Tracking + Unified Primary Program Sync

CREATE TABLE IF NOT EXISTS loyalty_stamp_ledger (
  id TEXT PRIMARY KEY,
  cafe_id TEXT NOT NULL REFERENCES cafes(id) ON DELETE CASCADE,
  customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  program_id TEXT NULL REFERENCES cafe_loyalty_programs(id) ON DELETE SET NULL,
  order_id TEXT NULL,
  event_type VARCHAR(32) NOT NULL,
  delta_stamps INT NOT NULL,
  note TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Enforce idempotency per order & event_type (cannot earn or redeem twice for the same order)
CREATE UNIQUE INDEX IF NOT EXISTS uq_loyalty_ledger_order_event
  ON loyalty_stamp_ledger (cafe_id, order_id, event_type)
  WHERE order_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_loyalty_ledger_cafe_cust_created
  ON loyalty_stamp_ledger (cafe_id, customer_id, created_at DESC);

-- Functional index for fast normalized phone lookups in GET /api/customer/loyalty (zero full-table scans)
CREATE INDEX IF NOT EXISTS idx_customers_phone_last9_cafe
  ON customers (right(regexp_replace(COALESCE(phone, ''), '[^0-9]', '', 'g'), 9), "cafeId")
  WHERE phone IS NOT NULL AND phone <> '';

-- Track loyalty reward consumption cleanly on relational orders so cancellations/rejections can safely revert
ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS loyalty_program_id TEXT NULL,
  ADD COLUMN IF NOT EXISTS loyalty_stamps_redeemed INT NOT NULL DEFAULT 0;

-- Ensure every existing cafe has a canonical primary row in cafe_loyalty_programs (single source of truth)
INSERT INTO cafe_loyalty_programs (
  id, "cafeId", title, "titleEn", description, "descriptionEn",
  "requiredOrders", "rewardType", "rewardValue", "maxRewardCap",
  scope, "targetCategory", "targetProduct", "minSpend", status, "isPrimary",
  "createdAt", "updatedAt"
)
SELECT
  'loy_default_' || c.id,
  c.id,
  'مشروبك القادم مجاناً',
  'Next Drink Free',
  'اجمع الأختام المطلوبة واحصل على مشروبك القادم مجاناً',
  'Collect the required stamps and enjoy your next drink free',
  GREATEST(2, LEAST(30, COALESCE(c."requiredOrdersForReward", 6))),
  'free_item',
  0,
  0,
  'entireMenu',
  '',
  '',
  0,
  'active',
  TRUE,
  NOW(),
  NOW()
FROM cafes c
WHERE NOT EXISTS (
  SELECT 1 FROM cafe_loyalty_programs p WHERE p."cafeId" = c.id
)
ON CONFLICT (id) DO NOTHING;

-- Keep cafes."requiredOrdersForReward" strictly synchronized with active primary loyalty program
UPDATE cafes c
SET "requiredOrdersForReward" = p."requiredOrders"
FROM cafe_loyalty_programs p
WHERE p."cafeId" = c.id
  AND p."isPrimary" = TRUE
  AND p.status = 'active'
  AND COALESCE(c."requiredOrdersForReward", 6) <> p."requiredOrders";
