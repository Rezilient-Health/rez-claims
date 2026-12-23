BEGIN;
-- Protect the attribution alongside the append-only enrollment decision.
CREATE TRIGGER immutable_payee_audit BEFORE UPDATE OR DELETE ON audit_events
FOR EACH ROW WHEN (OLD.entity = 'payee_history')
EXECUTE FUNCTION preserve_payee_history();
CREATE TRIGGER prevent_payee_reclassification BEFORE UPDATE OF entity ON audit_events
FOR EACH ROW WHEN (NEW.entity = 'payee_history')
EXECUTE FUNCTION preserve_payee_history();
COMMIT;
