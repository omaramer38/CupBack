-- Stop deployment if either table contains pre-existing salary history that has not been exported.
DO $$
DECLARE has_rows BOOLEAN;
BEGIN
  IF to_regclass('public.salary_payments') IS NOT NULL THEN
    EXECUTE 'SELECT EXISTS (SELECT 1 FROM public.salary_payments)' INTO has_rows;
    IF has_rows THEN
      RAISE EXCEPTION 'salary_payments contains data; export or migrate it before dropping these tables.';
    END IF;
  END IF;
  IF to_regclass('public.staff_salaries') IS NOT NULL THEN
    EXECUTE 'SELECT EXISTS (SELECT 1 FROM public.staff_salaries)' INTO has_rows;
    IF has_rows THEN
      RAISE EXCEPTION 'staff_salaries contains data; export or migrate it before dropping these tables.';
    END IF;
  END IF;
END $$;

-- Drop in dependency order without CASCADE so dependent objects are not silently removed.
DROP TABLE IF EXISTS "salary_payments";
DROP TABLE IF EXISTS "staff_salaries";
