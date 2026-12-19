BEGIN;
CREATE TABLE local_service_reviews (
  event_id uuid PRIMARY KEY REFERENCES audit_events(id),
  claim_id uuid NOT NULL REFERENCES local_claims(id),
  document_id uuid NOT NULL REFERENCES local_documents(id),
  revision int NOT NULL CHECK (revision >= 0),
  evidence_key text NOT NULL CHECK (evidence_key ~ '^[a-f0-9]{64}$'),
  findings jsonb NOT NULL CHECK (jsonb_typeof(findings)='array' AND jsonb_array_length(findings)>0),
  UNIQUE(claim_id, evidence_key)
);
CREATE FUNCTION preserve_service_review() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Service review history is immutable';
END;
$$;
CREATE TRIGGER preserve_service_review BEFORE UPDATE OR DELETE ON local_service_reviews
  FOR EACH ROW EXECUTE FUNCTION preserve_service_review();
COMMIT;
