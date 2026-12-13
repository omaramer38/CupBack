-- Normalize existing orders."customerPhone" and customer_accounts.phone_number to canonical 201[0125]xxxxxxxx format.
UPDATE orders o
SET "customerPhone" = CASE
  WHEN regexp_replace(o."customerPhone", '[^0-9]', '', 'g') ~ '^0020(1[0125][0-9]{8})$'
    THEN '20' || substring(regexp_replace(o."customerPhone", '[^0-9]', '', 'g') from 5)
  WHEN regexp_replace(o."customerPhone", '[^0-9]', '', 'g') ~ '^20(1[0125][0-9]{8})$'
    THEN regexp_replace(o."customerPhone", '[^0-9]', '', 'g')
  WHEN regexp_replace(o."customerPhone", '[^0-9]', '', 'g') ~ '^0(1[0125][0-9]{8})$'
    THEN '2' || regexp_replace(o."customerPhone", '[^0-9]', '', 'g')
  ELSE o."customerPhone"
END,
"updatedAt" = NOW()
WHERE o."customerPhone" IS NOT NULL
  AND o."customerPhone" <> ''
  AND o."customerPhone" !~ '^201[0125][0-9]{8}$'
  AND regexp_replace(o."customerPhone", '[^0-9]', '', 'g') ~ '^(0020|20|0)?1[0125][0-9]{8}$';

UPDATE customer_accounts a
SET phone_number = CASE
  WHEN regexp_replace(a.phone_number, '[^0-9]', '', 'g') ~ '^0020(1[0125][0-9]{8})$'
    THEN '20' || substring(regexp_replace(a.phone_number, '[^0-9]', '', 'g') from 5)
  WHEN regexp_replace(a.phone_number, '[^0-9]', '', 'g') ~ '^20(1[0125][0-9]{8})$'
    THEN regexp_replace(a.phone_number, '[^0-9]', '', 'g')
  WHEN regexp_replace(a.phone_number, '[^0-9]', '', 'g') ~ '^0(1[0125][0-9]{8})$'
    THEN '2' || regexp_replace(a.phone_number, '[^0-9]', '', 'g')
  ELSE a.phone_number
END,
updated_at = NOW()
WHERE a.phone_number IS NOT NULL
  AND a.phone_number <> ''
  AND a.phone_number !~ '^201[0125][0-9]{8}$'
  AND regexp_replace(a.phone_number, '[^0-9]', '', 'g') ~ '^(0020|20|0)?1[0125][0-9]{8}$'
  AND NOT EXISTS (
    SELECT 1 FROM customer_accounts existing
    WHERE existing.id <> a.id
      AND existing.deleted_at IS NULL
      AND existing.phone_number = CASE
        WHEN regexp_replace(a.phone_number, '[^0-9]', '', 'g') ~ '^0020(1[0125][0-9]{8})$'
          THEN '20' || substring(regexp_replace(a.phone_number, '[^0-9]', '', 'g') from 5)
        WHEN regexp_replace(a.phone_number, '[^0-9]', '', 'g') ~ '^20(1[0125][0-9]{8})$'
          THEN regexp_replace(a.phone_number, '[^0-9]', '', 'g')
        WHEN regexp_replace(a.phone_number, '[^0-9]', '', 'g') ~ '^0(1[0125][0-9]{8})$'
          THEN '2' || regexp_replace(a.phone_number, '[^0-9]', '', 'g')
        ELSE a.phone_number
      END
  );
