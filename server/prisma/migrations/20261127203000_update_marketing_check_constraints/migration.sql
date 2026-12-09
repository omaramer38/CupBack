-- Allow auto_preferred_area campaign kind and delivered/opened recipient statuses
ALTER TABLE marketing_campaigns DROP CONSTRAINT IF EXISTS marketing_campaigns_kind_check;
ALTER TABLE marketing_campaigns ADD CONSTRAINT marketing_campaigns_kind_check
  CHECK (kind IN ('scheduled_offer', 'loyalty_reminder', 'auto_preferred_area'));

ALTER TABLE campaign_recipients DROP CONSTRAINT IF EXISTS campaign_recipients_status_check;
ALTER TABLE campaign_recipients ADD CONSTRAINT campaign_recipients_status_check
  CHECK (status IN (
    'proposed', 'queued', 'reserved', 'sending', 'accepted',
    'delivered', 'opened', 'unknown', 'rejected', 'deferred',
    'skipped', 'failed', 'superseded'
  ));
