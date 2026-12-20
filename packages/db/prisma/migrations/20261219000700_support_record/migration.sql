BEGIN;
ALTER TABLE local_review_actions ADD COLUMN support_record jsonb;
CREATE TRIGGER preserve_support_record BEFORE UPDATE OR DELETE ON local_review_actions
  FOR EACH ROW WHEN (OLD.support_record IS NOT NULL)
  EXECUTE FUNCTION preserve_review_confirmation();
CREATE TRIGGER preserve_support_event BEFORE UPDATE OR DELETE ON audit_events
  FOR EACH ROW WHEN (OLD.action LIKE 'PLAN_SUPPORT_%')
  EXECUTE FUNCTION preserve_review_confirmation();
CREATE UNIQUE INDEX support_event_once ON local_review_actions ((support_record->>'event'))
  WHERE support_record IS NOT NULL;
CREATE UNIQUE INDEX support_response_once ON local_review_actions
  (claim_id, (support_record->>'request'), (support_record->'reply'->>'source'))
  WHERE support_record->>'step' = 'RECEIVE';
COMMIT;
