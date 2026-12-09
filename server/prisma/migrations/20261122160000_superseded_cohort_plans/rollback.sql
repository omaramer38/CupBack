-- Rollback for migration.sql in this directory.
-- Run only after confirming no recipient rows currently use 'superseded'.
-- This is intentionally not invoked by Prisma or the application.
-- Stop rather than discard history if superseded duplicates exist.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM campaign_recipients WHERE status='superseded') OR EXISTS (
    SELECT 1 FROM campaign_recipients GROUP BY campaign_id,customer_id HAVING COUNT(*) > 1
  ) OR EXISTS (
    SELECT 1 FROM campaign_recipients GROUP BY cohort_window_id,customer_id HAVING COUNT(*) > 1
  ) THEN
    RAISE EXCEPTION 'Rollback blocked: archive/remove superseded duplicate recipient rows before restoring unconditional UNIQUE constraints.';
  END IF;
END $$;

DROP INDEX uq_recipient_campaign_customer_active;
DROP INDEX uq_recipient_cohort_customer_active;

ALTER TABLE campaign_recipients
  DROP CONSTRAINT campaign_recipients_status_check;

ALTER TABLE campaign_recipients
  ADD CONSTRAINT uq_recipient_campaign_customer UNIQUE(campaign_id,customer_id),
  ADD CONSTRAINT uq_recipient_cohort_customer UNIQUE(cohort_window_id,customer_id);

ALTER TABLE campaign_recipients
  ADD CONSTRAINT campaign_recipients_status_check
  CHECK (status IN ('proposed','queued','reserved','sending','accepted','unknown','rejected','deferred','skipped','failed'));
