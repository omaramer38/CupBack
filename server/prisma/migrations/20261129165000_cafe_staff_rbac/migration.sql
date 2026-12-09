-- Normalized Cafe Staff RBAC, Granular Permissions & Invitations (Self-Contained & Idempotent)

CREATE TABLE IF NOT EXISTS "permissions" (
  "id" BIGSERIAL PRIMARY KEY,
  "name" VARCHAR(100) NOT NULL,
  "guard_name" VARCHAR(50) NOT NULL DEFAULT 'api',
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS "uq_permissions_name_guard"
  ON "permissions" ("name", "guard_name");

CREATE TABLE IF NOT EXISTS "cafe_staff" (
  "id" TEXT PRIMARY KEY,
  "cafe_id" TEXT NOT NULL,
  "user_id" TEXT NOT NULL,
  "role_title" VARCHAR(80) NOT NULL DEFAULT 'staff',
  "is_active" BOOLEAN NOT NULL DEFAULT TRUE,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS "uq_cafe_staff_user"
  ON "cafe_staff" ("cafe_id", "user_id");

ALTER TABLE "cafe_staff"
  ADD COLUMN IF NOT EXISTS "role_key" VARCHAR(30) NOT NULL DEFAULT 'barista',
  ADD COLUMN IF NOT EXISTS "role_title_en" VARCHAR(80) NOT NULL DEFAULT 'Staff',
  ADD COLUMN IF NOT EXISTS "display_name_en" VARCHAR(150),
  ADD COLUMN IF NOT EXISTS "status" VARCHAR(20) NOT NULL DEFAULT 'active',
  ADD COLUMN IF NOT EXISTS "joined_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ADD COLUMN IF NOT EXISTS "last_activity_at" TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS "invited_by_user_id" TEXT,
  ADD COLUMN IF NOT EXISTS "deleted_at" TIMESTAMPTZ;

ALTER TABLE "cafe_staff"
  ALTER COLUMN "role_title" TYPE VARCHAR(80);

CREATE INDEX IF NOT EXISTS "idx_cafe_staff_cafe_status"
  ON "cafe_staff" ("cafe_id", "status", "created_at" DESC);

CREATE TABLE IF NOT EXISTS "staff_salaries" (
  "id" TEXT PRIMARY KEY,
  "staff_id" TEXT NOT NULL UNIQUE REFERENCES "cafe_staff"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "base_salary_piasters" BIGINT NOT NULL,
  "effective_from" DATE NOT NULL,
  "notes" TEXT,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "salary_payments" (
  "id" TEXT PRIMARY KEY,
  "staff_id" TEXT NOT NULL REFERENCES "cafe_staff"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "for_month" DATE NOT NULL,
  "amount_piasters" BIGINT NOT NULL,
  "payment_date" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "recorded_by_user_id" TEXT NOT NULL,
  "notes" TEXT,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS "idx_salary_payments_staff_month"
  ON "salary_payments" ("staff_id", "for_month");

CREATE TABLE IF NOT EXISTS "audit_logs" (
  "id" BIGSERIAL PRIMARY KEY,
  "actor_user_id" TEXT,
  "cafe_id" TEXT,
  "action" VARCHAR(100) NOT NULL,
  "resource_type" VARCHAR(100) NOT NULL,
  "resource_id" VARCHAR(100) NOT NULL,
  "old_values" JSONB,
  "new_values" JSONB,
  "ip_address" VARCHAR(45),
  "user_agent" TEXT,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS "idx_audit_logs_cafe"
  ON "audit_logs" ("cafe_id", "created_at" DESC);

CREATE TABLE IF NOT EXISTS "cafe_staff_permissions" (
  "staff_id" TEXT NOT NULL,
  "permission_id" BIGINT NOT NULL,
  "granted_by_user_id" TEXT,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT "cafe_staff_permissions_pkey" PRIMARY KEY ("staff_id", "permission_id"),
  CONSTRAINT "cafe_staff_permissions_staff_id_fkey"
    FOREIGN KEY ("staff_id") REFERENCES "cafe_staff"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "cafe_staff_permissions_permission_id_fkey"
    FOREIGN KEY ("permission_id") REFERENCES "permissions"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "idx_cafe_staff_perms_perm"
  ON "cafe_staff_permissions" ("permission_id");

CREATE TABLE IF NOT EXISTS "staff_invitations" (
  "id" TEXT PRIMARY KEY,
  "cafe_id" TEXT NOT NULL,
  "staff_id" TEXT NOT NULL,
  "phone_number" VARCHAR(20) NOT NULL,
  "token_hash" VARCHAR(128) NOT NULL,
  "expires_at" TIMESTAMPTZ NOT NULL,
  "accepted_at" TIMESTAMPTZ,
  "invited_by_user_id" TEXT,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT "staff_invitations_staff_id_fkey"
    FOREIGN KEY ("staff_id") REFERENCES "cafe_staff"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "staff_invitations_token_hash_key"
  ON "staff_invitations" ("token_hash");

CREATE INDEX IF NOT EXISTS "idx_staff_invitations_cafe_staff"
  ON "staff_invitations" ("cafe_id", "staff_id");

CREATE INDEX IF NOT EXISTS "idx_staff_invitations_expires"
  ON "staff_invitations" ("expires_at");

INSERT INTO "permissions" ("name", "guard_name", "updated_at")
VALUES
  ('orders', 'api', NOW()),
  ('cash_confirm', 'api', NOW()),
  ('stock', 'api', NOW()),
  ('menu', 'api', NOW()),
  ('customers', 'api', NOW()),
  ('customer_block', 'api', NOW()),
  ('reports', 'api', NOW()),
  ('payroll', 'api', NOW())
ON CONFLICT ("name", "guard_name") DO NOTHING;
