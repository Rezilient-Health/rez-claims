BEGIN;
ALTER TABLE audit_events ADD COLUMN report_receipt jsonb,
  ADD CONSTRAINT report_receipt_only CHECK (
    (entity <> 'report_export' AND report_receipt IS NULL) OR
    (entity = 'report_export' AND action IN ('PREPARE_REPORT_CSV','PREPARE_REPORT_PDF')
      AND report_receipt IS NOT NULL AND jsonb_typeof(report_receipt) = 'object'
      AND report_receipt ?& ARRAY['report','digest','recipient','purpose','scope','bytes']
      AND (report_receipt->>'digest' ~ '^[a-f0-9]{64}$') IS TRUE));
CREATE TRIGGER preserve_report_export BEFORE UPDATE OR DELETE ON audit_events
  FOR EACH ROW WHEN (OLD.entity = 'report_export')
  EXECUTE FUNCTION preserve_history_export();
CREATE TRIGGER prevent_report_reclassification BEFORE UPDATE OF entity ON audit_events
  FOR EACH ROW WHEN (NEW.entity = 'report_export')
  EXECUTE FUNCTION preserve_history_export();
COMMIT;
