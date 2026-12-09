CREATE TABLE "customer_accounts" (
  "id" TEXT NOT NULL,
  "full_name" VARCHAR(150) NOT NULL,
  "phone_number" VARCHAR(20) NOT NULL,
  "phone_verified_at" TIMESTAMPTZ,
  "status" VARCHAR(20) NOT NULL DEFAULT 'active',
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deleted_at" TIMESTAMPTZ,
  CONSTRAINT "customer_accounts_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "customer_accounts_phone_number_key"
  ON "customer_accounts"("phone_number");

CREATE TABLE "customer_otp_challenges" (
  "id" VARCHAR(64) NOT NULL,
  "phone_number" VARCHAR(20) NOT NULL,
  "purpose" VARCHAR(24) NOT NULL,
  "customer_id" TEXT,
  "full_name" VARCHAR(150) NOT NULL DEFAULT '',
  "code_hash" VARCHAR(64) NOT NULL,
  "request_ip_hash" CHAR(64) NOT NULL,
  "phone_hash" CHAR(64) NOT NULL,
  "account_hash" CHAR(64) NOT NULL,
  "status" VARCHAR(20) NOT NULL DEFAULT 'pending',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "max_attempts" INTEGER NOT NULL DEFAULT 5,
  "provider_message_id" VARCHAR(160),
  "expires_at" TIMESTAMPTZ NOT NULL,
  "sent_at" TIMESTAMPTZ,
  "consumed_at" TIMESTAMPTZ,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "customer_otp_challenges_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "customer_otp_challenges_customer_id_fkey"
    FOREIGN KEY ("customer_id") REFERENCES "customer_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "customer_otp_attempts_nonnegative" CHECK ("attempts" >= 0 AND "max_attempts" > 0)
);

CREATE INDEX "idx_customer_otp_phone_purpose_created"
  ON "customer_otp_challenges"("phone_number", "purpose", "created_at");
CREATE INDEX "idx_customer_otp_customer_purpose_created"
  ON "customer_otp_challenges"("customer_id", "purpose", "created_at");
CREATE INDEX "idx_customer_otp_expires_at"
  ON "customer_otp_challenges"("expires_at");

CREATE TABLE "customer_auth_rate_limits" (
  "scope" VARCHAR(40) NOT NULL,
  "key_hash" CHAR(64) NOT NULL,
  "request_count" INTEGER NOT NULL DEFAULT 0,
  "window_started_at" TIMESTAMPTZ NOT NULL,
  "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "customer_auth_rate_limits_pkey" PRIMARY KEY ("scope", "key_hash"),
  CONSTRAINT "customer_auth_rate_limits_count_nonnegative" CHECK ("request_count" >= 0)
);
CREATE INDEX "idx_customer_auth_rate_limit_updated"
  ON "customer_auth_rate_limits"("updated_at");

CREATE TABLE "customer_sessions" (
  "id" TEXT NOT NULL,
  "customer_id" TEXT NOT NULL,
  "token_hash" VARCHAR(64) NOT NULL,
  "expires_at" TIMESTAMPTZ NOT NULL,
  "revoked_at" TIMESTAMPTZ,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "customer_sessions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "customer_sessions_customer_id_fkey"
    FOREIGN KEY ("customer_id") REFERENCES "customer_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "customer_sessions_token_hash_key"
  ON "customer_sessions"("token_hash");
CREATE INDEX "idx_customer_sessions_customer_active"
  ON "customer_sessions"("customer_id", "revoked_at");
CREATE INDEX "idx_customer_sessions_expires"
  ON "customer_sessions"("expires_at");
