-- Payment posting idempotency is scoped to the gateway transaction, independent
-- of which webhook/reconciliation event caused the posting.
CREATE UNIQUE INDEX IF NOT EXISTS "uq_ledger_payment_transaction_entry"
  ON "ledger_entries"("gateway_name", "gateway_transaction_id", "entry_type")
  WHERE "entry_type" IN (
    'customer_payment_received',
    'cupback_commission',
    'cafe_payable',
    'gateway_fee',
    'gateway_fee_clearing'
  );

ALTER TABLE "ledger_entries"
  ADD COLUMN IF NOT EXISTS "cafe_id" TEXT;

UPDATE "ledger_entries" AS le
SET "cafe_id" = o."cafeId"
FROM "orders" AS o
WHERE le."cafe_id" IS NULL
  AND o."id" = le."order_id";

DO $$
BEGIN
  IF to_regclass('public.cafe_order_records') IS NOT NULL THEN
    EXECUTE '
      UPDATE "ledger_entries" AS le
      SET "cafe_id" = cor."cafe_id"
      FROM "cafe_order_records" AS cor
      WHERE le."cafe_id" IS NULL
        AND cor."id" = le."order_id"
    ';
  END IF;

  IF EXISTS (SELECT 1 FROM "ledger_entries" WHERE "cafe_id" IS NULL) THEN
    RAISE EXCEPTION 'Cannot require ledger_entries.cafe_id: existing rows cannot resolve an order cafe';
  END IF;
END $$;

ALTER TABLE "ledger_entries"
  ALTER COLUMN "cafe_id" SET NOT NULL;

CREATE INDEX IF NOT EXISTS "idx_ledger_entries_cafe_account_created"
  ON "ledger_entries"("cafe_id", "account", "created_at");
