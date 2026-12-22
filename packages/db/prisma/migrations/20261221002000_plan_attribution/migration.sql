BEGIN;
-- Do not infer or overwrite attribution on older records. Duplicate evidence
-- must be reconciled before applying this migration.
CREATE UNIQUE INDEX plan_change_audit_once ON audit_events(entity_id)
  WHERE entity = 'plan_change';
CREATE TRIGGER preserve_plan_change_audit BEFORE UPDATE OR DELETE ON audit_events
  FOR EACH ROW WHEN (OLD.entity = 'plan_change')
  EXECUTE FUNCTION preserve_review_confirmation();
-- Earlier pairs used separate timestamps. Enforce the shared timestamp only
-- for new writes, without changing the original record of prior reviews.
CREATE FUNCTION validate_plan_change_audit() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE p local_plan_events;
BEGIN
  SELECT * INTO STRICT p FROM local_plan_events WHERE id = NEW.entity_id;
  IF NEW.at <> p.at OR NEW.actor <> p.actor OR
     NEW.action <> (CASE WHEN p.correction IS NOT NULL THEN 'PLAN_REQUEST_CHANGES'
                         ELSE 'PLAN_' || upper(p.action) END) OR
     (NEW.employee_id IS NULL) <> (NEW.employee_role IS NULL) OR
     (NEW.employee_id IS NOT NULL AND NEW.employee_role IS DISTINCT FROM p.actor) OR
     (p.actor = 'admin' AND NEW.employee_id IS NULL) OR
     (p.actor = 'sandbox' AND NEW.employee_id IS NOT NULL)
  THEN RAISE EXCEPTION 'Mismatched plan attribution'; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER validate_plan_change BEFORE INSERT OR UPDATE ON audit_events
  FOR EACH ROW WHEN (NEW.entity = 'plan_change')
  EXECUTE FUNCTION validate_plan_change_audit();
COMMIT;
