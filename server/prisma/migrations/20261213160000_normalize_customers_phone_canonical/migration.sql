-- Normalize existing customers.phone values to canonical Egyptian 201[0125]xxxxxxxx format.
-- Skip any row whose target canonical phone already exists for the same cafeId to avoid unique conflicts.
UPDATE customers c
SET phone = CASE
  WHEN regexp_replace(c.phone, '[^0-9]', '', 'g') ~ '^0020(1[0125][0-9]{8})$'
    THEN '20' || substring(regexp_replace(c.phone, '[^0-9]', '', 'g') from 5)
  WHEN regexp_replace(c.phone, '[^0-9]', '', 'g') ~ '^20(1[0125][0-9]{8})$'
    THEN regexp_replace(c.phone, '[^0-9]', '', 'g')
  WHEN regexp_replace(c.phone, '[^0-9]', '', 'g') ~ '^0(1[0125][0-9]{8})$'
    THEN '2' || regexp_replace(c.phone, '[^0-9]', '', 'g')
  ELSE c.phone
END,
"updatedAt" = NOW()
WHERE c.phone IS NOT NULL
  AND c.phone <> ''
  AND c.phone !~ '^201[0125][0-9]{8}$'
  AND (
    regexp_replace(c.phone, '[^0-9]', '', 'g') ~ '^(0020|20|0)?1[0125][0-9]{8}$'
  )
  AND NOT EXISTS (
    SELECT 1 FROM customers existing
    WHERE existing."cafeId" = c."cafeId"
      AND existing.id <> c.id
      AND existing.phone = CASE
        WHEN regexp_replace(c.phone, '[^0-9]', '', 'g') ~ '^0020(1[0125][0-9]{8})$'
          THEN '20' || substring(regexp_replace(c.phone, '[^0-9]', '', 'g') from 5)
        WHEN regexp_replace(c.phone, '[^0-9]', '', 'g') ~ '^20(1[0125][0-9]{8})$'
          THEN regexp_replace(c.phone, '[^0-9]', '', 'g')
        WHEN regexp_replace(c.phone, '[^0-9]', '', 'g') ~ '^0(1[0125][0-9]{8})$'
          THEN '2' || regexp_replace(c.phone, '[^0-9]', '', 'g')
        ELSE c.phone
      END
  );
