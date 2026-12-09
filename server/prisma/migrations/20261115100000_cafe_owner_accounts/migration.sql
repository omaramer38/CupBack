CREATE TABLE IF NOT EXISTS "cafe_owner_accounts" (
    "id" TEXT NOT NULL,
    "phone" VARCHAR(20) NOT NULL,
    "display_name" VARCHAR(150) NOT NULL,
    "cafe_id" VARCHAR(80) NOT NULL,
    "password_hash" VARCHAR(255) NOT NULL,
    "role" VARCHAR(30) NOT NULL DEFAULT 'cafe_owner',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "cafe_owner_accounts_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "cafe_owner_accounts_phone_key"
ON "cafe_owner_accounts"("phone");

CREATE INDEX IF NOT EXISTS "idx_cafe_owner_accounts_cafe_active"
ON "cafe_owner_accounts"("cafe_id", "is_active");
