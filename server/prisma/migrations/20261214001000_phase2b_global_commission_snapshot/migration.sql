ALTER TABLE "orders"
  ADD COLUMN IF NOT EXISTS "commission_bps" INT NOT NULL DEFAULT 800;

CREATE TABLE IF NOT EXISTS "platform_commission_settings" (
  "id" VARCHAR(40) PRIMARY KEY,
  "commission_bps" INT NOT NULL DEFAULT 800,
  "updated_by_admin_id" VARCHAR(120),
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT NOW()
);

INSERT INTO "platform_commission_settings" ("id", "commission_bps", "updated_at")
VALUES ('global', 800, NOW())
ON CONFLICT ("id") DO NOTHING;

CREATE TABLE IF NOT EXISTS "platform_commission_audit" (
  "id" TEXT PRIMARY KEY,
  "admin_id" VARCHAR(120) NOT NULL,
  "old_commission_bps" INT NOT NULL,
  "new_commission_bps" INT NOT NULL,
  "changed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS "idx_platform_commission_audit_changed"
  ON "platform_commission_audit" ("changed_at");

CREATE OR REPLACE FUNCTION prevent_immutable_order_fulfilment_payment_update()
RETURNS trigger AS $$
BEGIN
  IF NEW.fulfilment_type IS DISTINCT FROM OLD.fulfilment_type
     OR NEW.payment_type IS DISTINCT FROM OLD.payment_type
     OR NEW.self_collect IS DISTINCT FROM OLD.self_collect
     OR NEW.commission_bps IS DISTINCT FROM OLD.commission_bps THEN
    RAISE EXCEPTION 'Order fulfilment_type, payment_type, self_collect, and commission_bps are immutable after creation'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
