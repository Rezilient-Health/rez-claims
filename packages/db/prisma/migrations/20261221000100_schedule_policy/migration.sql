BEGIN;
CREATE TABLE local_schedule_policies (
 organization text NOT NULL,
 employer_group text NOT NULL,
 revision integer NOT NULL CHECK (revision > 0),
 policy_hash char(64) NOT NULL,
 event_id uuid NOT NULL UNIQUE REFERENCES audit_events(id),
 PRIMARY KEY (organization, employer_group, revision)
);
CREATE TRIGGER preserve_schedule_policy BEFORE UPDATE OR DELETE ON local_schedule_policies
 FOR EACH ROW EXECUTE FUNCTION preserve_review_confirmation();
CREATE TRIGGER preserve_policy_audit BEFORE UPDATE OR DELETE ON audit_events
 FOR EACH ROW WHEN (OLD.entity='schedule_policy') EXECUTE FUNCTION preserve_review_confirmation();
COMMIT;
