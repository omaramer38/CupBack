-- Cafe Expenses table for real-time 1+1=2 Net Profit calculation

CREATE TABLE IF NOT EXISTS "cafe_expenses" (
  "id" TEXT PRIMARY KEY,
  "cafe_id" TEXT NOT NULL,
  "title" VARCHAR(180) NOT NULL,
  "category" VARCHAR(40) NOT NULL DEFAULT 'general',
  "amount_piasters" BIGINT NOT NULL,
  "payment_method" VARCHAR(20) NOT NULL DEFAULT 'cash',
  "expense_date" DATE NOT NULL DEFAULT CURRENT_DATE,
  "notes" TEXT,
  "recorded_by_user_id" TEXT,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "deleted_at" TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS "idx_cafe_expenses_cafe_date"
  ON "cafe_expenses" ("cafe_id", "expense_date" DESC, "created_at" DESC);

CREATE INDEX IF NOT EXISTS "idx_orders_cafe_status_created"
  ON "orders" ("cafeId", "status", "createdAt" DESC);
