CREATE INDEX IF NOT EXISTS idx_runtime_order_customer_created
ON runtime_records (
  (
    right(
      regexp_replace(
        COALESCE(payload #>> '{value,customerPhone}', payload #>> '{value,phone}'),
        '[^0-9]',
        '',
        'g'
      ),
      9
    )
  ),
  (payload #>> '{value,createdAt}') DESC
)
WHERE collection = 'orders';
