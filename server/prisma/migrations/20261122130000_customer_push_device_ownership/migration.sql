ALTER TABLE customer_push_devices
  ADD COLUMN customer_id TEXT;

ALTER TABLE customer_push_devices
  ADD CONSTRAINT fk_customer_push_devices_customer
  FOREIGN KEY (customer_id)
  REFERENCES customer_accounts(id)
  ON DELETE SET NULL;

CREATE INDEX idx_customer_push_customer_enabled
  ON customer_push_devices(customer_id, enabled);
