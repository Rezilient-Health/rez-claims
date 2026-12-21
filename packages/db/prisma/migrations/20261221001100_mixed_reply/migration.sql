BEGIN;
CREATE TABLE local_mixed_replies (
  id uuid PRIMARY KEY REFERENCES audit_events(id),
  request_id uuid NOT NULL REFERENCES local_mixed_requests(id),
  revision integer NOT NULL CHECK (revision > 0),
  evidence jsonb NOT NULL,
  UNIQUE (request_id, revision)
);
CREATE TRIGGER preserve_mixed_replies BEFORE UPDATE OR DELETE ON local_mixed_replies
  FOR EACH ROW EXECUTE FUNCTION preserve_review_confirmation();
CREATE TRIGGER preserve_mixed_reply_audit BEFORE UPDATE OR DELETE ON audit_events
  FOR EACH ROW WHEN (OLD.entity = 'mixed_reply') EXECUTE FUNCTION preserve_review_confirmation();
COMMIT;
