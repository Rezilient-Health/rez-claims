BEGIN;
-- Certification references a version, so even a valid edit to that version
-- would change the meaning of a historical test. Corrections are new rows.
CREATE FUNCTION preserve_edi_draft() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Partner profile revisions are append only';
END;
$$;
CREATE TRIGGER immutable_edi_draft
  BEFORE UPDATE OR DELETE OR TRUNCATE ON edi_drafts
  FOR EACH STATEMENT EXECUTE FUNCTION preserve_edi_draft();

-- TRUNCATE bypasses the existing row trigger on certification evidence.
CREATE TRIGGER preserve_certification_history
  BEFORE TRUNCATE ON edi_certification
  FOR EACH STATEMENT EXECUTE FUNCTION preserve_certification();
-- Preserve earlier events as recorded. The original application timestamped
-- the two writes separately. Validate the shared time only on new saves.
CREATE UNIQUE INDEX partner_revision_event_once ON audit_events(entity, entity_id)
  WHERE entity IN ('edi_draft', 'edi_certification');
CREATE TRIGGER preserve_partner_event BEFORE UPDATE OR DELETE ON audit_events
  FOR EACH ROW WHEN (OLD.entity IN ('edi_draft', 'edi_certification'))
  EXECUTE FUNCTION preserve_edi_draft();

CREATE FUNCTION check_partner_event() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.actor NOT IN ('admin', 'sandbox') OR
     (NEW.employee_id IS NULL AND NEW.employee_role IS NOT NULL) OR
     (NEW.employee_id IS NOT NULL AND
       (NEW.employee_role IS DISTINCT FROM 'admin' OR NEW.actor <> 'admin')) THEN
    RAISE EXCEPTION 'Invalid partner event role';
  END IF;
  IF NEW.entity = 'edi_draft' THEN
    IF NEW.action <> 'EDI_DRAFT_SAVED' OR NOT EXISTS (
      SELECT 1 FROM edi_drafts WHERE id = NEW.entity_id
        AND author = NEW.actor AND created_at = NEW.at
    ) THEN
      RAISE EXCEPTION 'Invalid partner revision event';
    END IF;
  ELSIF NOT EXISTS (
    SELECT 1 FROM edi_certification WHERE id = NEW.entity_id
      AND NEW.action = 'CERTIFICATION_' || upper(entry->>'action')
  ) THEN
    RAISE EXCEPTION 'Invalid partner certification event';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER validate_partner_event BEFORE INSERT OR UPDATE ON audit_events
  FOR EACH ROW WHEN (NEW.entity IN ('edi_draft', 'edi_certification'))
  EXECUTE FUNCTION check_partner_event();
COMMIT;
