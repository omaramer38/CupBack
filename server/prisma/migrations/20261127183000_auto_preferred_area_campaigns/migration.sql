-- Make cafe_id nullable on marketing_campaigns and marketing_exposures for multi-cafe/area campaigns
ALTER TABLE marketing_campaigns ALTER COLUMN cafe_id DROP NOT NULL;
ALTER TABLE marketing_exposures ALTER COLUMN cafe_id DROP NOT NULL;

-- Extend campaign_recipients with accurate attempt, delivery, and open telemetry
ALTER TABLE campaign_recipients
  ADD COLUMN IF NOT EXISTS attempt_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_attempt_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS last_error_code VARCHAR(120),
  ADD COLUMN IF NOT EXISTS delivered_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS opened_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_recipient_campaign_status_created
  ON campaign_recipients(campaign_id, status, created_at DESC);

-- Customer preferred areas (reuses platform_areas)
CREATE TABLE IF NOT EXISTS customer_preferred_areas (
  customer_id TEXT NOT NULL REFERENCES customer_accounts(id) ON DELETE CASCADE,
  area_id TEXT NOT NULL REFERENCES platform_areas(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (customer_id, area_id)
);

CREATE INDEX IF NOT EXISTS idx_customer_pref_areas_area
  ON customer_preferred_areas(area_id, customer_id);

-- Historical snapshot of offers automatically selected per area for a campaign
CREATE TABLE IF NOT EXISTS campaign_area_offers (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES marketing_campaigns(id) ON DELETE CASCADE,
  area_id TEXT NOT NULL REFERENCES platform_areas(id) ON DELETE RESTRICT,
  cafe_id TEXT NOT NULL REFERENCES cafes(id) ON DELETE RESTRICT,
  offer_id TEXT NOT NULL REFERENCES cafe_offers(id) ON DELETE RESTRICT,
  offer_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
  selection_rank INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_campaign_area_offer UNIQUE (campaign_id, area_id, offer_id)
);

CREATE INDEX IF NOT EXISTS idx_campaign_area_offers_area
  ON campaign_area_offers(campaign_id, area_id);
CREATE INDEX IF NOT EXISTS idx_campaign_area_offers_cafe
  ON campaign_area_offers(campaign_id, cafe_id);

-- Normalized attribution linking each unique recipient notification to all matched area/cafe/offer items
CREATE TABLE IF NOT EXISTS campaign_recipient_offers (
  id TEXT PRIMARY KEY,
  recipient_id TEXT NOT NULL REFERENCES campaign_recipients(id) ON DELETE CASCADE,
  campaign_id TEXT NOT NULL REFERENCES marketing_campaigns(id) ON DELETE CASCADE,
  area_id TEXT NOT NULL REFERENCES platform_areas(id) ON DELETE RESTRICT,
  cafe_id TEXT NOT NULL REFERENCES cafes(id) ON DELETE RESTRICT,
  offer_id TEXT NOT NULL REFERENCES cafe_offers(id) ON DELETE RESTRICT,
  viewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_campaign_recipient_offer UNIQUE (recipient_id, area_id, offer_id)
);

CREATE INDEX IF NOT EXISTS idx_cro_campaign_area ON campaign_recipient_offers(campaign_id, area_id);
CREATE INDEX IF NOT EXISTS idx_cro_campaign_cafe ON campaign_recipient_offers(campaign_id, cafe_id);
CREATE INDEX IF NOT EXISTS idx_cro_campaign_offer ON campaign_recipient_offers(campaign_id, offer_id);
CREATE INDEX IF NOT EXISTS idx_cro_recipient ON campaign_recipient_offers(recipient_id);
