CREATE TABLE IF NOT EXISTS cafe_review_reports (
  id TEXT PRIMARY KEY,
  review_id VARCHAR(255) NOT NULL,
  cafe_id VARCHAR(80) NOT NULL,
  reporter_key VARCHAR(120) NOT NULL,
  reason VARCHAR(40) NOT NULL DEFAULT 'inappropriate',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (review_id, reporter_key)
);

CREATE INDEX IF NOT EXISTS idx_cafe_review_reports_cafe_created
  ON cafe_review_reports (cafe_id, created_at DESC);
