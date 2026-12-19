BEGIN;
-- One original per pair and at most one successor to each review.
DROP INDEX prior_comparison_pair;
CREATE UNIQUE INDEX prior_comparison_pair ON local_review_actions
  (claim_id, (comparison->'prior'->>'id'), (coalesce((comparison->>'reassesses')::integer, 0)))
  WHERE comparison IS NOT NULL;
ALTER TABLE local_comparison_audit DROP CONSTRAINT local_comparison_audit_claim_id_prior_id_key;
CREATE UNIQUE INDEX comparison_successor ON local_comparison_audit
  (claim_id, prior_id, (coalesce((evidence->>'reassesses')::integer, 0)));
CREATE FUNCTION validate_comparison_successor() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.evidence ? 'reassesses' AND NOT EXISTS (
    SELECT FROM local_comparison_audit prev
    WHERE prev.claim_id = NEW.claim_id AND prev.prior_id = NEW.prior_id
      AND prev.revision = (NEW.evidence->>'reassesses')::integer
      AND prev.revision < NEW.revision
      AND (prev.evidence->'prior'->>'state', prev.evidence->'prior'->>'payment')
        IS DISTINCT FROM (NEW.evidence->'prior'->>'state', NEW.evidence->'prior'->>'payment')
  ) THEN
    RAISE EXCEPTION 'Invalid comparison predecessor';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER comparison_successor_check BEFORE INSERT ON local_comparison_audit
  FOR EACH ROW EXECUTE FUNCTION validate_comparison_successor();
COMMIT;
