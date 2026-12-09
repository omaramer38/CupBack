-- Owner dashboard schema is provisioned at deploy time, not by application requests.
ALTER TABLE cafe_offers ADD COLUMN IF NOT EXISTS "titleEn" TEXT NOT NULL DEFAULT '';
ALTER TABLE cafe_offers ADD COLUMN IF NOT EXISTS "descriptionEn" TEXT NOT NULL DEFAULT '';
ALTER TABLE cafe_offers ADD COLUMN IF NOT EXISTS "minOrder" DOUBLE PRECISION NOT NULL DEFAULT 0;
ALTER TABLE cafe_offers ADD COLUMN IF NOT EXISTS "maxCap" DOUBLE PRECISION NOT NULL DEFAULT 0;
ALTER TABLE cafe_offers ADD COLUMN IF NOT EXISTS "validFrom" TEXT NOT NULL DEFAULT '';
ALTER TABLE cafe_offers ADD COLUMN IF NOT EXISTS "validUntil" TEXT NOT NULL DEFAULT '';
ALTER TABLE cafe_offers ADD COLUMN IF NOT EXISTS "maxPerUser" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE cafe_offers ADD COLUMN IF NOT EXISTS "conflictPolicy" TEXT NOT NULL DEFAULT 'best_offer';
ALTER TABLE cafe_offers ADD COLUMN IF NOT EXISTS "status" TEXT NOT NULL DEFAULT 'active';
ALTER TABLE cafe_offers ADD COLUMN IF NOT EXISTS "channel" TEXT NOT NULL DEFAULT 'تطبيق + QR';
ALTER TABLE orders ADD COLUMN IF NOT EXISTS "offerId" TEXT NOT NULL DEFAULT '';
ALTER TABLE orders ADD COLUMN IF NOT EXISTS "offerCode" TEXT NOT NULL DEFAULT '';
ALTER TABLE orders ADD COLUMN IF NOT EXISTS "idempotencyKey" TEXT;
ALTER TABLE customers ADD COLUMN IF NOT EXISTS "nameEn" TEXT NOT NULL DEFAULT '';
ALTER TABLE customers ADD COLUMN IF NOT EXISTS email TEXT NOT NULL DEFAULT '';
ALTER TABLE customers ADD COLUMN IF NOT EXISTS fav TEXT NOT NULL DEFAULT '';
ALTER TABLE customers ADD COLUMN IF NOT EXISTS "favEn" TEXT NOT NULL DEFAULT '';
ALTER TABLE customers ADD COLUMN IF NOT EXISTS discount TEXT NOT NULL DEFAULT 'لا يوجد';
ALTER TABLE customers ADD COLUMN IF NOT EXISTS "discountEn" TEXT NOT NULL DEFAULT 'None';
ALTER TABLE customers ADD COLUMN IF NOT EXISTS "discountTitle" TEXT NOT NULL DEFAULT '';
ALTER TABLE customers ADD COLUMN IF NOT EXISTS "minOrder" DOUBLE PRECISION NOT NULL DEFAULT 0;
ALTER TABLE customers ADD COLUMN IF NOT EXISTS "maxCap" DOUBLE PRECISION NOT NULL DEFAULT 0;
ALTER TABLE customers ADD COLUMN IF NOT EXISTS "validFrom" TEXT NOT NULL DEFAULT '';
ALTER TABLE customers ADD COLUMN IF NOT EXISTS "validUntil" TEXT NOT NULL DEFAULT '';
ALTER TABLE customers ADD COLUMN IF NOT EXISTS "maxUsages" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE customers ADD COLUMN IF NOT EXISTS "usedCount" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE customers ADD COLUMN IF NOT EXISTS "loyaltyPoints" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE customers ADD COLUMN IF NOT EXISTS "lastOrderAt" TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_cafe_offers_cafe_active
  ON cafe_offers ("cafeId", "isActive", "createdAt" DESC);
CREATE INDEX IF NOT EXISTS idx_orders_cafe_offer
  ON orders ("cafeId", "offerId") WHERE COALESCE("offerId", '') <> '';
CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_idempotency
  ON orders ("cafeId", "idempotencyKey") WHERE "idempotencyKey" IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_orders_cafe_created ON orders ("cafeId", "createdAt" DESC);
CREATE INDEX IF NOT EXISTS idx_orders_cafe_completed_created
  ON orders ("cafeId", "createdAt" DESC)
  WHERE status IN ('done','completed','Done','Completed','DONE','COMPLETED','مكتمل','تم الاستلام');
CREATE INDEX IF NOT EXISTS idx_orders_id_trgm ON orders USING gin (id gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_orders_customer_name_trgm ON orders USING gin ("customerName" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_orders_customer_phone_trgm ON orders USING gin ("customerPhone" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_orders_customer_phone_status ON orders ("customerPhone", status);
CREATE INDEX IF NOT EXISTS idx_customers_cafe_spent ON customers ("cafeId", "totalSpent" DESC, "ordersCount" DESC);
CREATE INDEX IF NOT EXISTS idx_customers_cafe_phone ON customers ("cafeId", phone);
CREATE INDEX IF NOT EXISTS idx_customers_cafe_last_order ON customers ("cafeId", "lastOrderAt" DESC);
CREATE INDEX IF NOT EXISTS idx_customers_name_trgm ON customers USING gin (name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_customers_phone_trgm ON customers USING gin (phone gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_catalog_products_cafe_order ON catalog_products (cafe_id, display_order);
CREATE INDEX IF NOT EXISTS idx_catalog_categories_cafe_order ON catalog_categories (cafe_id, display_order);

-- Reconcile legacy orders that were committed to runtime_records before relational persistence succeeded.
INSERT INTO orders (
  id, "cafeId", "customerName", "customerPhone", "customerNotes", total, subtotal,
  discount, "offerId", "offerCode", "idempotencyKey", "orderType", "paymentMethod",
  status, "createdAt", "updatedAt"
)
WITH candidates AS (
  SELECT r.*,
         ROW_NUMBER() OVER (
           PARTITION BY split_part(r.record_id, ':', 1), NULLIF(r.payload #>> '{value,idempotencyKey}', '')
           ORDER BY r.record_id
         ) AS idempotency_rank
  FROM runtime_records r
  WHERE r.collection = 'orders'
)
SELECT r.payload #>> '{value,id}', split_part(r.record_id, ':', 1),
       COALESCE(r.payload #>> '{value,customerName}', r.payload #>> '{value,customer}', 'عميل'),
       NULLIF(r.payload #>> '{value,customerPhone}', ''),
       NULLIF(r.payload #>> '{value,customerNotes}', ''),
       COALESCE(NULLIF(r.payload #>> '{value,amount}', '')::double precision, 0),
       COALESCE(NULLIF(r.payload #>> '{value,subtotal}', '')::double precision,
                NULLIF(r.payload #>> '{value,amount}', '')::double precision, 0),
       COALESCE(NULLIF(r.payload #>> '{value,discount}', '')::double precision, 0),
       COALESCE(r.payload #>> '{value,offerId}', ''),
       COALESCE(r.payload #>> '{value,offerCode}', ''),
       CASE WHEN NULLIF(r.payload #>> '{value,idempotencyKey}', '') IS NOT NULL AND r.idempotency_rank = 1
            THEN NULLIF(r.payload #>> '{value,idempotencyKey}', '') ELSE NULL END,
       COALESCE(r.payload #>> '{value,orderType}', 'pickup'),
       COALESCE(r.payload #>> '{value,paymentMethod}', 'cash'),
       COALESCE(r.payload #>> '{value,state}', 'new'),
       COALESCE(NULLIF(r.payload #>> '{value,createdAt}', '')::timestamp, NOW()),
       COALESCE(NULLIF(r.payload #>> '{value,createdAt}', '')::timestamp, NOW())
FROM candidates r
WHERE NULLIF(r.payload #>> '{value,id}', '') IS NOT NULL
  AND EXISTS (SELECT 1 FROM cafes c WHERE c.id = split_part(r.record_id, ':', 1))
ON CONFLICT DO NOTHING;

-- Relational order line snapshots used by sales and discount analytics.
ALTER TABLE order_items ADD COLUMN IF NOT EXISTS "listUnitPrice" DOUBLE PRECISION NOT NULL DEFAULT 0;
ALTER TABLE order_items ADD COLUMN IF NOT EXISTS "productDiscount" DOUBLE PRECISION NOT NULL DEFAULT 0;
ALTER TABLE order_items ADD COLUMN IF NOT EXISTS "costUnitPrice" DOUBLE PRECISION;
ALTER TABLE order_items ADD COLUMN IF NOT EXISTS "lineTotal" DOUBLE PRECISION NOT NULL DEFAULT 0;
ALTER TABLE order_items ADD COLUMN IF NOT EXISTS metadata JSONB NOT NULL DEFAULT '{}'::jsonb;
UPDATE order_items SET "listUnitPrice" = "unitPrice" WHERE "listUnitPrice" = 0;
UPDATE order_items SET "lineTotal" = "unitPrice" * quantity WHERE "lineTotal" = 0;
INSERT INTO order_items (
  id, "orderId", "productId", name, quantity, "unitPrice", "selectedSize",
  "listUnitPrice", "productDiscount", "costUnitPrice", "lineTotal", metadata
)
SELECT o.id || '_' || item.ordinality::text,
       o.id,
       NULLIF(item.value->>'productId', ''),
       COALESCE(NULLIF(item.value->>'name', ''), NULLIF(item.value->>'nameAr', ''), 'منتج'),
       GREATEST(1, COALESCE(NULLIF(item.value->>'quantity', '')::integer, 1)),
       GREATEST(0, COALESCE(NULLIF(item.value->>'unitPrice', '')::double precision, 0)),
       NULLIF(item.value->>'selectedSize', ''),
       GREATEST(0, COALESCE(NULLIF(item.value->>'listUnitPrice', '')::double precision,
                            NULLIF(item.value->>'unitPrice', '')::double precision, 0)),
       GREATEST(0, COALESCE(NULLIF(item.value->>'productDiscount', '')::double precision, 0)),
       NULLIF(item.value->>'costUnitPrice', '')::double precision,
       GREATEST(0, COALESCE(NULLIF(item.value->>'unitPrice', '')::double precision, 0))
         * GREATEST(1, COALESCE(NULLIF(item.value->>'quantity', '')::integer, 1)),
       jsonb_build_object(
         'name', COALESCE(item.value->>'name', item.value->>'nameAr', ''),
         'nameEn', COALESCE(item.value->>'nameEn', ''),
         'category', COALESCE(item.value->>'category', ''),
         'emoji', COALESCE(item.value->>'emoji', '☕')
       )
FROM orders o
JOIN runtime_records r
  ON r.collection = 'orders' AND r.record_id = (o."cafeId" || ':' || o.id)
CROSS JOIN LATERAL jsonb_array_elements(
  CASE WHEN jsonb_typeof(r.payload #> '{value,itemsDetails}') = 'array'
       THEN r.payload #> '{value,itemsDetails}' ELSE '[]'::jsonb END
) WITH ORDINALITY AS item(value, ordinality)
WHERE NOT EXISTS (SELECT 1 FROM order_items oi WHERE oi."orderId" = o.id);
CREATE INDEX IF NOT EXISTS idx_order_items_product_order ON order_items ("productId", "orderId");

CREATE TABLE IF NOT EXISTS cafe_loyalty_programs (
  id TEXT PRIMARY KEY,
  "cafeId" TEXT NOT NULL REFERENCES cafes(id) ON DELETE CASCADE ON UPDATE CASCADE,
  title TEXT NOT NULL,
  "titleEn" TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  "descriptionEn" TEXT NOT NULL DEFAULT '',
  "requiredOrders" INTEGER NOT NULL DEFAULT 6 CHECK ("requiredOrders" BETWEEN 2 AND 30),
  "rewardType" TEXT NOT NULL DEFAULT 'free_item',
  "rewardValue" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "maxRewardCap" DOUBLE PRECISION NOT NULL DEFAULT 0,
  scope TEXT NOT NULL DEFAULT 'entireMenu',
  "targetCategory" TEXT NOT NULL DEFAULT '',
  "targetProduct" TEXT NOT NULL DEFAULT '',
  "minSpend" DOUBLE PRECISION NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active',
  "isPrimary" BOOLEAN NOT NULL DEFAULT FALSE,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_cafe_loyalty_cafe
  ON cafe_loyalty_programs ("cafeId", "isPrimary" DESC, "createdAt" DESC);

CREATE TABLE IF NOT EXISTS cafe_owner_settings (
  cafe_id TEXT PRIMARY KEY REFERENCES cafes(id) ON DELETE CASCADE ON UPDATE CASCADE,
  settings JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_by TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE cafe_customer_reviews ADD COLUMN IF NOT EXISTS owner_reply TEXT NOT NULL DEFAULT '';
ALTER TABLE cafe_customer_reviews ADD COLUMN IF NOT EXISTS owner_reply_at TIMESTAMPTZ;
ALTER TABLE cafe_customer_reviews ADD COLUMN IF NOT EXISTS is_hidden BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE cafe_customer_reviews ADD COLUMN IF NOT EXISTS hidden_by_admin_id TEXT NOT NULL DEFAULT '';
ALTER TABLE cafe_customer_reviews ADD COLUMN IF NOT EXISTS hidden_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_cafe_reviews_cafe_created_id
  ON cafe_customer_reviews (cafe_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_platform_invoices_cafe_period
  ON platform_invoices (cafe_id, period_end DESC, created_at DESC) WHERE status <> 'VOID';
CREATE INDEX IF NOT EXISTS idx_billing_contracts_cafe_active
  ON cafe_billing_contracts (cafe_id, updated_at DESC, created_at DESC);

