-- Platform-wide Customer Block & Anti-Abuse Registry
CREATE TABLE IF NOT EXISTS platform_customer_blocks (
  id TEXT PRIMARY KEY,
  phone_key VARCHAR(24) NOT NULL,
  phone_number VARCHAR(20) NOT NULL,
  customer_account_id TEXT NULL REFERENCES customer_accounts(id) ON DELETE SET NULL,
  customer_name VARCHAR(150) NOT NULL DEFAULT '',
  reason TEXT NOT NULL DEFAULT '',
  blocked_by_admin_id TEXT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  unblocked_at TIMESTAMPTZ NULL,
  unblocked_by_admin_id TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_platform_customer_blocks_active_phone_key
  ON platform_customer_blocks (phone_key)
  WHERE is_active = TRUE;

CREATE INDEX IF NOT EXISTS idx_platform_customer_blocks_status_created
  ON platform_customer_blocks (is_active, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_customer_accounts_status_created
  ON customer_accounts (status, created_at DESC)
  WHERE deleted_at IS NULL;
