BEGIN;
CREATE TABLE local_schedule_tasks (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 receipt_id uuid NOT NULL REFERENCES inbound_files(receipt_id),
 ordinal integer NOT NULL CHECK (ordinal>0),
 revision integer NOT NULL CHECK (revision>0),
 policy_revision integer NOT NULL CHECK (policy_revision>0),
 policy_hash char(64) NOT NULL,
 fingerprint char(64) NOT NULL,
 evidence jsonb NOT NULL,
 UNIQUE(receipt_id,ordinal,revision)
);
CREATE TABLE local_schedule_reviews (
 event_id uuid PRIMARY KEY REFERENCES audit_events(id),
 task_id uuid NOT NULL UNIQUE REFERENCES local_schedule_tasks(id),
 outcome text NOT NULL CHECK (outcome IN ('CONFIRM_COMPARISON','REQUEST_EVIDENCE','DISPUTE')),
 confirmed boolean NOT NULL CHECK (confirmed)
);
CREATE TRIGGER preserve_schedule_tasks BEFORE UPDATE OR DELETE ON local_schedule_tasks
 FOR EACH ROW EXECUTE FUNCTION preserve_review_confirmation();
CREATE TRIGGER preserve_schedule_reviews BEFORE UPDATE OR DELETE ON local_schedule_reviews
 FOR EACH ROW EXECUTE FUNCTION preserve_review_confirmation();
CREATE TRIGGER preserve_schedule_audit BEFORE UPDATE OR DELETE ON audit_events
 FOR EACH ROW WHEN (OLD.entity='schedule_task') EXECUTE FUNCTION preserve_review_confirmation();
COMMIT;
