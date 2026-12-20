BEGIN;
ALTER TABLE local_review_actions ADD COLUMN plan_record jsonb;
CREATE TRIGGER preserve_plan_record BEFORE UPDATE OR DELETE ON local_review_actions
  FOR EACH ROW WHEN (OLD.plan_record IS NOT NULL)
  EXECUTE FUNCTION preserve_review_confirmation();
CREATE TRIGGER preserve_plan_event BEFORE UPDATE OR DELETE ON audit_events
  FOR EACH ROW WHEN (OLD.action LIKE 'PLAN_EVIDENCE_%')
  EXECUTE FUNCTION preserve_review_confirmation();
COMMIT;
