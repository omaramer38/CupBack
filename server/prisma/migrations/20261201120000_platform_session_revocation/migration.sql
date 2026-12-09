ALTER TABLE platform_admin_accounts
ADD COLUMN IF NOT EXISTS session_revoked_before TIMESTAMPTZ(6);
