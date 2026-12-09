ALTER TABLE cafes
  ADD COLUMN latitude DECIMAL(9, 6),
  ADD COLUMN longitude DECIMAL(9, 6),
  ADD COLUMN nearby_radius_meters INTEGER;

ALTER TABLE cafes
  ADD CONSTRAINT cafes_latitude_range CHECK (latitude IS NULL OR latitude BETWEEN -90 AND 90),
  ADD CONSTRAINT cafes_longitude_range CHECK (longitude IS NULL OR longitude BETWEEN -180 AND 180),
  ADD CONSTRAINT cafes_nearby_radius_range CHECK (nearby_radius_meters IS NULL OR nearby_radius_meters BETWEEN 50 AND 50000);

CREATE TABLE customer_marketing_state (
  customer_id TEXT PRIMARY KEY REFERENCES customer_accounts(id) ON DELETE CASCADE,
  updated_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE customer_marketing_preferences (
  customer_id TEXT PRIMARY KEY REFERENCES customer_accounts(id) ON DELETE CASCADE,
  marketing_consent BOOLEAN NOT NULL DEFAULT FALSE,
  disclosure_version VARCHAR(80),
  consent_source VARCHAR(40),
  consented_at TIMESTAMPTZ(6),
  revoked_at TIMESTAMPTZ(6),
  updated_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE customer_marketing_preference_history (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL REFERENCES customer_accounts(id) ON DELETE RESTRICT,
  marketing_consent BOOLEAN NOT NULL,
  disclosure_version VARCHAR(80),
  consent_source VARCHAR(40),
  changed_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_marketing_consent_history_customer
  ON customer_marketing_preference_history(customer_id, changed_at DESC);

CREATE TABLE customer_cafe_marketing_preferences (
  customer_id TEXT NOT NULL REFERENCES customer_accounts(id) ON DELETE CASCADE,
  cafe_id TEXT NOT NULL REFERENCES cafes(id) ON DELETE CASCADE,
  muted BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (customer_id, cafe_id)
);
CREATE INDEX idx_marketing_cafe_mute ON customer_cafe_marketing_preferences(cafe_id, muted);

CREATE TABLE marketing_policy (
  id VARCHAR(20) PRIMARY KEY DEFAULT 'global',
  timezone VARCHAR(50) NOT NULL DEFAULT 'Africa/Cairo',
  push_daily_limit INTEGER NOT NULL DEFAULT 4,
  min_gap_hours INTEGER NOT NULL DEFAULT 4,
  cafe_cooldown_hours INTEGER NOT NULL DEFAULT 240,
  cohort_windows_per_day INTEGER NOT NULL DEFAULT 4,
  in_app_cooldown_hours INTEGER NOT NULL DEFAULT 24,
  nearby_radius_meters INTEGER NOT NULL DEFAULT 200,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT marketing_policy_timezone_check CHECK (timezone = 'Africa/Cairo'),
  CONSTRAINT marketing_policy_daily_limit_check CHECK (push_daily_limit BETWEEN 1 AND 24),
  CONSTRAINT marketing_policy_min_gap_check CHECK (min_gap_hours BETWEEN 1 AND 24),
  CONSTRAINT marketing_policy_cafe_cooldown_check CHECK (cafe_cooldown_hours BETWEEN 0 AND 2160),
  CONSTRAINT marketing_policy_windows_check CHECK (cohort_windows_per_day BETWEEN 1 AND 24),
  CONSTRAINT marketing_policy_in_app_cooldown_check CHECK (in_app_cooldown_hours BETWEEN 0 AND 2160),
  CONSTRAINT marketing_policy_radius_check CHECK (nearby_radius_meters BETWEEN 50 AND 50000)
);
INSERT INTO marketing_policy(id) VALUES ('global') ON CONFLICT (id) DO NOTHING;

CREATE TABLE marketing_campaigns (
  id TEXT PRIMARY KEY,
  cafe_id TEXT NOT NULL REFERENCES cafes(id) ON DELETE RESTRICT,
  offer_id TEXT,
  kind VARCHAR(30) NOT NULL DEFAULT 'scheduled_offer',
  status VARCHAR(30) NOT NULL DEFAULT 'draft',
  version INTEGER NOT NULL DEFAULT 1,
  title VARCHAR(160) NOT NULL,
  body VARCHAR(1000) NOT NULL,
  title_en VARCHAR(160),
  body_en VARCHAR(1000),
  audience JSONB NOT NULL DEFAULT '{}'::jsonb,
  scheduled_at TIMESTAMPTZ(6),
  window_start TIMESTAMPTZ(6),
  expires_at TIMESTAMPTZ(6),
  priority INTEGER NOT NULL DEFAULT 100,
  approved_by TEXT,
  approved_at TIMESTAMPTZ(6),
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT marketing_campaigns_status_check CHECK (status IN ('draft','audience_preview','cohort_plan_proposed','pending_approval','scheduled','running','paused','completed','cancelled','expired','failed')),
  CONSTRAINT marketing_campaigns_kind_check CHECK (kind IN ('scheduled_offer','loyalty_reminder')),
  CONSTRAINT marketing_campaigns_window_check CHECK (expires_at IS NULL OR window_start IS NULL OR expires_at > window_start)
);
CREATE INDEX idx_marketing_campaign_schedule ON marketing_campaigns(status, scheduled_at);
CREATE INDEX idx_marketing_campaign_cafe_status ON marketing_campaigns(cafe_id, status);

CREATE TABLE campaign_state_history (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES marketing_campaigns(id) ON DELETE RESTRICT,
  actor_id TEXT,
  action VARCHAR(40) NOT NULL,
  reason TEXT,
  campaign_version INTEGER NOT NULL,
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_campaign_history_campaign ON campaign_state_history(campaign_id, created_at DESC);

CREATE TABLE campaign_recipients (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES marketing_campaigns(id) ON DELETE RESTRICT,
  customer_id TEXT NOT NULL REFERENCES customer_accounts(id) ON DELETE RESTRICT,
  cohort_window_id TEXT NOT NULL,
  plan_version INTEGER NOT NULL,
  planned_send_at TIMESTAMPTZ(6),
  status VARCHAR(20) NOT NULL DEFAULT 'proposed',
  reason_code VARCHAR(64),
  reserved_at TIMESTAMPTZ(6),
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT campaign_recipients_status_check CHECK (status IN ('proposed','queued','reserved','sending','accepted','unknown','rejected','deferred','skipped','failed')),
  CONSTRAINT uq_recipient_campaign_customer UNIQUE(campaign_id, customer_id),
  CONSTRAINT uq_recipient_cohort_customer UNIQUE(cohort_window_id, customer_id)
);
CREATE INDEX idx_recipient_campaign_status_schedule ON campaign_recipients(campaign_id, status, planned_send_at);
CREATE INDEX idx_recipient_customer_status ON campaign_recipients(customer_id, status);

CREATE TABLE marketing_exposures (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL REFERENCES customer_accounts(id) ON DELETE RESTRICT,
  cafe_id TEXT NOT NULL REFERENCES cafes(id) ON DELETE RESTRICT,
  campaign_id TEXT REFERENCES marketing_campaigns(id) ON DELETE RESTRICT,
  channel VARCHAR(12) NOT NULL,
  sent_at TIMESTAMPTZ(6),
  served_at TIMESTAMPTZ(6),
  outcome VARCHAR(24) NOT NULL,
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT marketing_exposures_channel_check CHECK (channel IN ('push','in_app')),
  CONSTRAINT marketing_exposures_channel_time_check CHECK
    ((channel = 'push' AND sent_at IS NOT NULL) OR (channel = 'in_app' AND served_at IS NOT NULL))
);
CREATE INDEX idx_exposure_customer_sent ON marketing_exposures(customer_id, sent_at DESC) WHERE channel='push';
CREATE INDEX idx_exposure_customer_cafe_sent ON marketing_exposures(customer_id, cafe_id, sent_at DESC) WHERE channel='push';
CREATE INDEX idx_exposure_customer_cafe_served ON marketing_exposures(customer_id, cafe_id, served_at DESC) WHERE channel='in_app';

CREATE TABLE delivery_attempts (
  id TEXT PRIMARY KEY,
  recipient_id TEXT NOT NULL REFERENCES campaign_recipients(id) ON DELETE RESTRICT,
  device_id VARCHAR(128) NOT NULL,
  provider_status VARCHAR(24) NOT NULL,
  error_code VARCHAR(120),
  provider_message_id VARCHAR(160),
  attempted_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_delivery_attempt_recipient ON delivery_attempts(recipient_id, attempted_at DESC);
