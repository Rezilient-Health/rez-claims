BEGIN;
CREATE TABLE local_mixed_requests (
  id uuid PRIMARY KEY REFERENCES audit_events(id),
  claim_id uuid NOT NULL REFERENCES local_mixed_claims(id),
  fingerprint char(64) NOT NULL,
  evidence jsonb NOT NULL,
  UNIQUE (claim_id, fingerprint)
);
CREATE TRIGGER preserve_mixed_requests BEFORE UPDATE OR DELETE ON local_mixed_requests
  FOR EACH ROW EXECUTE FUNCTION preserve_review_confirmation();
CREATE TRIGGER preserve_mixed_request_audit BEFORE UPDATE OR DELETE ON audit_events
  FOR EACH ROW WHEN (OLD.entity = 'mixed_request') EXECUTE FUNCTION preserve_review_confirmation();
COMMIT;
