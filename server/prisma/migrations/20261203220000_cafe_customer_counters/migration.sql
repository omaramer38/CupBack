-- O(1) per-cafe customer and VIP counters maintained by trigger on customers.
CREATE TABLE IF NOT EXISTS cafe_customer_counters (
  cafe_id TEXT PRIMARY KEY REFERENCES cafes(id) ON DELETE CASCADE,
  customers_count INTEGER NOT NULL DEFAULT 0,
  vip_customers_count INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Backfill existing cafes with accurate counts.
INSERT INTO cafe_customer_counters (cafe_id, customers_count, vip_customers_count, updated_at)
SELECT
  c.id,
  COALESCE(agg.customers_count, 0),
  COALESCE(agg.vip_customers_count, 0),
  NOW()
FROM cafes c
LEFT JOIN (
  SELECT
    "cafeId",
    COUNT(*)::int AS customers_count,
    COUNT(*) FILTER (WHERE "ordersCount" >= 10 OR "totalSpent" >= 1000)::int AS vip_customers_count
  FROM customers
  GROUP BY "cafeId"
) agg ON agg."cafeId" = c.id
ON CONFLICT (cafe_id) DO UPDATE SET
  customers_count = EXCLUDED.customers_count,
  vip_customers_count = EXCLUDED.vip_customers_count,
  updated_at = NOW();

CREATE OR REPLACE FUNCTION sync_cafe_customer_counters()
RETURNS TRIGGER AS $$
DECLARE
  old_vip INTEGER := 0;
  new_vip INTEGER := 0;
  vip_delta INTEGER := 0;
BEGIN
  IF TG_OP = 'INSERT' THEN
    new_vip := CASE WHEN COALESCE(NEW."ordersCount", 0) >= 10 OR COALESCE(NEW."totalSpent", 0) >= 1000 THEN 1 ELSE 0 END;
    IF EXISTS (SELECT 1 FROM cafes WHERE id = NEW."cafeId") THEN
      INSERT INTO cafe_customer_counters (cafe_id, customers_count, vip_customers_count, updated_at)
      VALUES (NEW."cafeId", 1, new_vip, NOW())
      ON CONFLICT (cafe_id) DO UPDATE SET
        customers_count = cafe_customer_counters.customers_count + 1,
        vip_customers_count = cafe_customer_counters.vip_customers_count + new_vip,
        updated_at = NOW();
    END IF;
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    old_vip := CASE WHEN COALESCE(OLD."ordersCount", 0) >= 10 OR COALESCE(OLD."totalSpent", 0) >= 1000 THEN 1 ELSE 0 END;
    UPDATE cafe_customer_counters
    SET
      customers_count = GREATEST(0, customers_count - 1),
      vip_customers_count = GREATEST(0, vip_customers_count - old_vip),
      updated_at = NOW()
    WHERE cafe_id = OLD."cafeId";
    RETURN OLD;
  ELSIF TG_OP = 'UPDATE' THEN
    old_vip := CASE WHEN COALESCE(OLD."ordersCount", 0) >= 10 OR COALESCE(OLD."totalSpent", 0) >= 1000 THEN 1 ELSE 0 END;
    new_vip := CASE WHEN COALESCE(NEW."ordersCount", 0) >= 10 OR COALESCE(NEW."totalSpent", 0) >= 1000 THEN 1 ELSE 0 END;
    IF OLD."cafeId" IS DISTINCT FROM NEW."cafeId" THEN
      UPDATE cafe_customer_counters
      SET
        customers_count = GREATEST(0, customers_count - 1),
        vip_customers_count = GREATEST(0, vip_customers_count - old_vip),
        updated_at = NOW()
      WHERE cafe_id = OLD."cafeId";
      IF EXISTS (SELECT 1 FROM cafes WHERE id = NEW."cafeId") THEN
        INSERT INTO cafe_customer_counters (cafe_id, customers_count, vip_customers_count, updated_at)
        VALUES (NEW."cafeId", 1, new_vip, NOW())
        ON CONFLICT (cafe_id) DO UPDATE SET
          customers_count = cafe_customer_counters.customers_count + 1,
          vip_customers_count = cafe_customer_counters.vip_customers_count + new_vip,
          updated_at = NOW();
      END IF;
    ELSIF old_vip <> new_vip THEN
      vip_delta := new_vip - old_vip;
      UPDATE cafe_customer_counters
      SET
        vip_customers_count = GREATEST(0, vip_customers_count + vip_delta),
        updated_at = NOW()
      WHERE cafe_id = NEW."cafeId";
    END IF;
    RETURN NEW;
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_sync_cafe_customer_counters ON customers;
CREATE TRIGGER trg_sync_cafe_customer_counters
AFTER INSERT OR UPDATE OF "cafeId", "ordersCount", "totalSpent" OR DELETE ON customers
FOR EACH ROW
EXECUTE FUNCTION sync_cafe_customer_counters();
