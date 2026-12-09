ALTER TABLE campaign_recipients
  DROP CONSTRAINT campaign_recipients_status_check;

ALTER TABLE campaign_recipients
  ADD CONSTRAINT campaign_recipients_status_check
  CHECK (status IN ('proposed','queued','reserved','sending','accepted','unknown','rejected','deferred','skipped','failed','superseded'));

-- Preserve superseded plan rows while enforcing one live campaign/customer and one
-- live recipient per cohort/customer. Sent/unknown/in-flight rows remain protected.
ALTER TABLE campaign_recipients
  DROP CONSTRAINT uq_recipient_campaign_customer,
  DROP CONSTRAINT uq_recipient_cohort_customer;

CREATE UNIQUE INDEX uq_recipient_campaign_customer_active
  ON campaign_recipients(campaign_id, customer_id)
  WHERE status <> 'superseded';

CREATE UNIQUE INDEX uq_recipient_cohort_customer_active
  ON campaign_recipients(cohort_window_id, customer_id)
  WHERE status <> 'superseded';
