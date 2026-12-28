BEGIN;
-- Existing receipts retain unknown file metadata. New Finance exports must
-- identify the final evidence revision and the exact prepared bytes.
ALTER TABLE audit_events DROP CONSTRAINT history_export_fields,
  ADD CONSTRAINT history_export_fields CHECK (
    (export_revision IS NULL AND export_rows IS NULL AND export_sha256 IS NULL)
    OR (((entity = 'review_export' AND action IN ('PREPARE_REVIEW_HISTORY', 'PREPARE_CLAIM_HISTORY'))
      OR (entity = 'correction_export' AND action = 'PREPARE_CORRECTION_AUDIT'
        AND actor = 'finance' AND employee_role IS NOT DISTINCT FROM 'finance' AND employee_id IS NOT NULL))
      AND export_revision IS NOT NULL AND export_revision >= 0
      AND export_rows IS NOT NULL AND export_rows > 0
      AND export_sha256 IS NOT NULL AND export_sha256 ~ '^[a-f0-9]{64}$')
  );
CREATE TRIGGER require_correction_export BEFORE INSERT ON audit_events
  FOR EACH ROW WHEN (NEW.entity = 'correction_export' AND NEW.export_sha256 IS NULL)
  EXECUTE FUNCTION preserve_history_export();
CREATE TRIGGER preserve_correction_export BEFORE UPDATE OR DELETE ON audit_events
  FOR EACH ROW WHEN (OLD.entity = 'correction_export')
  EXECUTE FUNCTION preserve_history_export();
CREATE TRIGGER prevent_correction_export_reclassification BEFORE UPDATE OF entity ON audit_events
  FOR EACH ROW WHEN (NEW.entity = 'correction_export')
  EXECUTE FUNCTION preserve_history_export();
COMMIT;
