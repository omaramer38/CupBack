-- Covering and partial indexes matching getMarketingTelemetry() date and queue-status predicates.
CREATE INDEX IF NOT EXISTS idx_delivery_attempts_attempted_status
  ON delivery_attempts (attempted_at DESC) INCLUDE (provider_status);

CREATE INDEX IF NOT EXISTS idx_marketing_exposures_created_channel_outcome
  ON marketing_exposures (created_at DESC) INCLUDE (channel, outcome);

CREATE INDEX IF NOT EXISTS idx_campaign_recipients_active_queue_status
  ON campaign_recipients (status)
  WHERE status IN ('queued', 'deferred', 'sending');
