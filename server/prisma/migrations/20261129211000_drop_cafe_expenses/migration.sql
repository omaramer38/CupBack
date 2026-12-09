-- Preserve any pre-existing production records for manual export/migration before removal.
DO $$
DECLARE has_rows BOOLEAN;
BEGIN
  IF to_regclass('public.cafe_expenses') IS NOT NULL THEN
    EXECUTE 'SELECT EXISTS (SELECT 1 FROM public.cafe_expenses)' INTO has_rows;
    IF has_rows THEN
      RAISE EXCEPTION 'cafe_expenses contains data; export or migrate it before dropping this table.';
    END IF;
  END IF;
END $$;

-- Do not CASCADE: fail safely if other objects depend on this table.
DROP TABLE IF EXISTS "cafe_expenses";
