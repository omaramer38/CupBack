DO $$
BEGIN
  IF to_regclass('public.cafe_order_records') IS NOT NULL THEN
    CREATE INDEX IF NOT EXISTS idx_cafe_order_customer_created
      ON cafe_order_records(customer_phone, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_cafe_order_customer_state
      ON cafe_order_records(customer_phone, state, created_at DESC);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_runtime_records_collection_record
  ON runtime_records(collection, record_id);

CREATE INDEX IF NOT EXISTS idx_runtime_records_payload_gin
  ON runtime_records USING GIN(payload jsonb_path_ops);
