BEGIN;
CREATE TABLE local_service_sites (
  id uuid PRIMARY KEY REFERENCES audit_events(id),
  claim_id uuid NOT NULL REFERENCES local_mixed_claims(id),
  line_no integer NOT NULL CHECK (line_no > 0),
  revision integer NOT NULL CHECK (revision > 0),
  evidence jsonb NOT NULL,
  UNIQUE (claim_id, line_no, revision)
);
CREATE TRIGGER preserve_service_sites BEFORE UPDATE OR DELETE ON local_service_sites
  FOR EACH ROW EXECUTE FUNCTION preserve_review_confirmation();
CREATE TRIGGER preserve_site_audit BEFORE UPDATE OR DELETE ON audit_events
  FOR EACH ROW WHEN (OLD.entity = 'service_site') EXECUTE FUNCTION preserve_review_confirmation();
COMMIT;
