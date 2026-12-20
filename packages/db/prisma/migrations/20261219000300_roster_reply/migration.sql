BEGIN;
ALTER TABLE local_review_actions ADD COLUMN roster_record jsonb;
CREATE UNIQUE INDEX roster_reply_once ON local_review_actions
  (claim_id, (roster_record->>'version'), (roster_record->>'step'))
  WHERE roster_record IS NOT NULL;
CREATE TRIGGER preserve_roster_reply BEFORE UPDATE OR DELETE ON local_review_actions
  FOR EACH ROW WHEN (OLD.roster_record IS NOT NULL)
  EXECUTE FUNCTION preserve_review_confirmation();
CREATE TRIGGER preserve_roster_event BEFORE UPDATE OR DELETE ON audit_events
  FOR EACH ROW WHEN (OLD.action IN ('ROSTER_RECEIVED','ROSTER_CHECKED'))
  EXECUTE FUNCTION preserve_review_confirmation();
COMMIT;
