ALTER TABLE "orders"
  ADD COLUMN IF NOT EXISTS "fulfilment_type" VARCHAR(20) NOT NULL DEFAULT 'in_cafe',
  ADD COLUMN IF NOT EXISTS "payment_type" VARCHAR(20) NOT NULL DEFAULT 'cash',
  ADD COLUMN IF NOT EXISTS "self_collect" BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS "rejected_by_user_id" VARCHAR(120),
  ADD COLUMN IF NOT EXISTS "rejected_by_role" VARCHAR(30),
  ADD COLUMN IF NOT EXISTS "rejected_at" TIMESTAMPTZ(6),
  ADD COLUMN IF NOT EXISTS "rejection_reason" VARCHAR(300),
  ADD COLUMN IF NOT EXISTS "handed_over_by_user_id" VARCHAR(120),
  ADD COLUMN IF NOT EXISTS "handed_over_at" TIMESTAMPTZ(6),
  ADD COLUMN IF NOT EXISTS "customer_phone_updated_by_user_id" VARCHAR(120),
  ADD COLUMN IF NOT EXISTS "customer_phone_updated_by_role" VARCHAR(30),
  ADD COLUMN IF NOT EXISTS "customer_phone_updated_at" TIMESTAMPTZ(6);

CREATE OR REPLACE FUNCTION prevent_immutable_order_fulfilment_payment_update()
RETURNS trigger AS $$
BEGIN
  IF NEW.fulfilment_type IS DISTINCT FROM OLD.fulfilment_type
     OR NEW.payment_type IS DISTINCT FROM OLD.payment_type
     OR NEW.self_collect IS DISTINCT FROM OLD.self_collect THEN
    RAISE EXCEPTION 'Order fulfilment_type, payment_type, and self_collect are immutable after creation'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_orders_immutable_fulfilment_payment ON "orders";
CREATE TRIGGER trg_orders_immutable_fulfilment_payment
BEFORE UPDATE ON "orders"
FOR EACH ROW
EXECUTE FUNCTION prevent_immutable_order_fulfilment_payment_update();
