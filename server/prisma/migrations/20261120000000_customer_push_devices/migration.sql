CREATE TABLE IF NOT EXISTS customer_push_devices (
  device_id VARCHAR(128) PRIMARY KEY,
  customer_phone VARCHAR(20) NOT NULL,
  push_token TEXT NOT NULL,
  platform VARCHAR(20) NOT NULL DEFAULT 'android',
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_customer_push_token
  ON customer_push_devices(push_token);
CREATE INDEX IF NOT EXISTS idx_customer_push_phone_enabled
  ON customer_push_devices(customer_phone, enabled);
