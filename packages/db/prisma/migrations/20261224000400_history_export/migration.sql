BEGIN;
-- Earlier export events retain their original attribution with unknown file details.
ALTER TABLE audit_events
  ADD COLUMN export_revision integer,
  ADD COLUMN export_rows integer,
  ADD COLUMN export_sha256 char(64),
  ADD CONSTRAINT history_export_fields CHECK (
    (export_revision IS NULL AND export_rows IS NULL AND export_sha256 IS NULL)
    OR (entity = 'review_export'
      AND action IN ('PREPARE_REVIEW_HISTORY', 'PREPARE_CLAIM_HISTORY')
      AND export_revision IS NOT NULL AND export_revision >= 0
      AND export_rows IS NOT NULL AND export_rows > 0
      AND export_sha256 IS NOT NULL AND export_sha256 ~ '^[a-f0-9]{64}$')
  );

CREATE FUNCTION preserve_history_export() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'History export evidence is immutable and required';
END;
$$;
CREATE TRIGGER require_history_export BEFORE INSERT ON audit_events
  FOR EACH ROW WHEN (NEW.entity = 'review_export' AND NEW.export_sha256 IS NULL)
  EXECUTE FUNCTION preserve_history_export();
CREATE TRIGGER preserve_history_export BEFORE UPDATE OR DELETE ON audit_events
  FOR EACH ROW WHEN (OLD.entity = 'review_export')
  EXECUTE FUNCTION preserve_history_export();
CREATE TRIGGER prevent_history_reclassification BEFORE UPDATE OF entity ON audit_events
  FOR EACH ROW WHEN (NEW.entity = 'review_export')
  EXECUTE FUNCTION preserve_history_export();
CREATE TRIGGER prevent_history_export_truncate BEFORE TRUNCATE ON audit_events
  FOR EACH STATEMENT EXECUTE FUNCTION preserve_history_export();
COMMIT;
