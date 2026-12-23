BEGIN;
CREATE TABLE local_posting_confirmations (
 event_id uuid PRIMARY KEY REFERENCES audit_events(id),
 authorization_id uuid UNIQUE NOT NULL REFERENCES local_dispute_events(event_id),
 task_id uuid UNIQUE NOT NULL REFERENCES local_schedule_tasks(id),
 scope_key char(64) UNIQUE NOT NULL
);
CREATE TRIGGER preserve_posting_confirmation BEFORE UPDATE OR DELETE ON local_posting_confirmations
 FOR EACH ROW EXECUTE FUNCTION preserve_review_confirmation();
COMMIT;
