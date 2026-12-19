BEGIN;
-- Older notes have no independently recorded event ID. Do not infer it from timestamps.
CREATE TABLE local_comparison_audit (
  event_id uuid PRIMARY KEY REFERENCES audit_events(id),
  claim_id uuid NOT NULL,
  revision int NOT NULL,
  prior_id uuid NOT NULL REFERENCES local_claims(id),
  employee_id uuid,
  confirmed_at timestamptz(3) NOT NULL,
  action text NOT NULL CHECK (action IN ('ASSIGN','NOTE')),
  evidence jsonb NOT NULL,
  UNIQUE (claim_id,revision),
  UNIQUE (claim_id,prior_id),
  FOREIGN KEY (claim_id,revision) REFERENCES local_review_actions(claim_id,revision),
  CHECK (claim_id <> prior_id AND
    (evidence->'current'->>'id')::uuid IS NOT DISTINCT FROM claim_id AND
    (evidence->'prior'->>'id')::uuid IS NOT DISTINCT FROM prior_id)
);
CREATE INDEX comparison_history ON local_comparison_audit(prior_id);
CREATE FUNCTION preserve_comparison_audit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Prior comparison evidence is immutable';
END;
$$;
CREATE TRIGGER preserve_comparison_audit BEFORE UPDATE OR DELETE ON local_comparison_audit
  FOR EACH ROW EXECUTE FUNCTION preserve_comparison_audit();
COMMIT;
