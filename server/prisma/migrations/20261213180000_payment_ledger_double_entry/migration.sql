-- Phase 1a: Double-entry payment ledger, payment intents, and webhook idempotency

CREATE TABLE IF NOT EXISTS "payment_intents" (
  "id" TEXT NOT NULL,
  "order_id" VARCHAR(120) NOT NULL,
  "idempotency_key" VARCHAR(120) NOT NULL,
  "gateway_name" VARCHAR(50) NOT NULL,
  "gateway_intent_id" VARCHAR(120) NOT NULL,
  "gateway_transaction_id" VARCHAR(120),
  "amount_piasters" BIGINT NOT NULL,
  "items_subtotal_piasters" BIGINT NOT NULL,
  "delivery_fee_piasters" BIGINT NOT NULL DEFAULT 0,
  "commission_piasters" BIGINT NOT NULL DEFAULT 0,
  "gateway_fee_piasters" BIGINT NOT NULL DEFAULT 0,
  "refunded_piasters" BIGINT NOT NULL DEFAULT 0,
  "currency" VARCHAR(5) NOT NULL DEFAULT 'EGP',
  "status" VARCHAR(30) NOT NULL DEFAULT 'pending',
  "metadata" JSONB NOT NULL DEFAULT '{}',
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "payment_intents_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "uq_payment_intent_order_idempotency"
  ON "payment_intents"("order_id", "idempotency_key");

CREATE UNIQUE INDEX IF NOT EXISTS "uq_payment_intent_gateway_id"
  ON "payment_intents"("gateway_name", "gateway_intent_id");

CREATE INDEX IF NOT EXISTS "idx_payment_intents_order"
  ON "payment_intents"("order_id");

CREATE INDEX IF NOT EXISTS "idx_payment_intents_status_created"
  ON "payment_intents"("status", "created_at");

CREATE TABLE IF NOT EXISTS "payment_webhook_events" (
  "id" TEXT NOT NULL,
  "gateway_name" VARCHAR(50) NOT NULL,
  "gateway_event_id" VARCHAR(120) NOT NULL,
  "gateway_transaction_id" VARCHAR(120),
  "gateway_intent_id" VARCHAR(120),
  "event_type" VARCHAR(60) NOT NULL,
  "occurred_at" TIMESTAMPTZ(6) NOT NULL,
  "payload" JSONB NOT NULL,
  "processing_result" VARCHAR(40) NOT NULL,
  "processed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "payment_webhook_events_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "uq_payment_webhook_gateway_event"
  ON "payment_webhook_events"("gateway_name", "gateway_event_id");

CREATE INDEX IF NOT EXISTS "idx_payment_webhooks_intent"
  ON "payment_webhook_events"("gateway_name", "gateway_intent_id");

CREATE TABLE IF NOT EXISTS "ledger_entries" (
  "id" TEXT NOT NULL,
  "order_id" VARCHAR(120) NOT NULL,
  "payment_intent_id" TEXT,
  "refund_id" VARCHAR(120),
  "entry_type" VARCHAR(60) NOT NULL,
  "account" VARCHAR(60) NOT NULL,
  "amount_piasters" BIGINT NOT NULL,
  "currency" VARCHAR(5) NOT NULL DEFAULT 'EGP',
  "gateway_name" VARCHAR(50) NOT NULL,
  "gateway_transaction_id" VARCHAR(120) NOT NULL,
  "gateway_event_id" VARCHAR(120) NOT NULL,
  "metadata" JSONB NOT NULL DEFAULT '{}',
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ledger_entries_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ledger_entries_payment_intent_id_fkey"
    FOREIGN KEY ("payment_intent_id") REFERENCES "payment_intents"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "idx_ledger_entries_order"
  ON "ledger_entries"("order_id", "created_at");

CREATE INDEX IF NOT EXISTS "idx_ledger_entries_gateway_tx"
  ON "ledger_entries"("gateway_name", "gateway_transaction_id");

CREATE INDEX IF NOT EXISTS "idx_ledger_entries_gateway_event"
  ON "ledger_entries"("gateway_name", "gateway_event_id");
