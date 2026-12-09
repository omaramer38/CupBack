-- Store recurring auto-area campaign schedule configuration on marketing_policy
ALTER TABLE marketing_policy
  ADD COLUMN IF NOT EXISTS auto_area_schedule JSONB NOT NULL DEFAULT '{}'::jsonb;
