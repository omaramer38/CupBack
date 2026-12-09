-- Supports the legacy last-10-digit match in the platform test-push lookup.
CREATE INDEX IF NOT EXISTS idx_customer_accounts_phone_last10
  ON customer_accounts ((RIGHT(phone_number, 10)));
