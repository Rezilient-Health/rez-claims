BEGIN;
-- Earlier decisions have no attestation. Retain them without inventing evidence.
ALTER TABLE local_plan_events ADD COLUMN impact_snapshot jsonb,
  ADD CONSTRAINT plan_snapshot_decisions CHECK (
    CASE WHEN action IN ('publish', 'reject') THEN
      impact_snapshot IS NOT NULL AND
      (impact_snapshot->>'target' = request::text AND
       impact_snapshot->>'version' = version::text AND
       impact_snapshot->>'digest' ~ '^[0-9a-f]{64}$' AND
       jsonb_typeof(impact_snapshot->'rows') = 'array') IS TRUE
    ELSE impact_snapshot IS NULL END
  ) NOT VALID;

CREATE TABLE local_plan_rechecks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  decision uuid NOT NULL REFERENCES local_plan_events(id),
  claim uuid NOT NULL REFERENCES local_claims(id),
  revision integer NOT NULL CHECK (revision >= 0),
  line_no integer NOT NULL,
  finding text NOT NULL CHECK (finding IN ('BUNDLE','EXCLUSION','COST_SHARE')),
  at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (decision, claim, line_no, revision)
);
CREATE TRIGGER preserve_plan_rechecks BEFORE UPDATE OR DELETE ON local_plan_rechecks
  FOR EACH ROW EXECUTE FUNCTION preserve_review_confirmation();
COMMIT;
