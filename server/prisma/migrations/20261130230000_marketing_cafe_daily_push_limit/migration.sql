ALTER TABLE marketing_policy
  ADD COLUMN IF NOT EXISTS cafe_daily_push_limit INTEGER NOT NULL DEFAULT 1000;

ALTER TABLE marketing_policy
  ADD CONSTRAINT marketing_policy_cafe_daily_push_limit_check
  CHECK (cafe_daily_push_limit BETWEEN 1 AND 10000);
