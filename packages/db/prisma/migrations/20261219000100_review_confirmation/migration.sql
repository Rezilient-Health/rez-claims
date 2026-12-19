BEGIN;
-- Historical returns have no checkbox evidence and remain unconfirmed.
CREATE TABLE local_review_confirmations (
  event_id uuid PRIMARY KEY REFERENCES audit_events(id),
  claim_id uuid NOT NULL,
  revision int NOT NULL,
  statement text NOT NULL CHECK (length(statement) BETWEEN 1 AND 160),
  UNIQUE (claim_id, revision),
  FOREIGN KEY (claim_id, revision) REFERENCES local_review_actions(claim_id, revision)
);
CREATE FUNCTION check_review_confirmation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM audit_events e JOIN local_review_actions r
      ON r.claim_id = e.entity_id AND r.at = e.at
    WHERE e.id = NEW.event_id AND e.entity = 'local_claim' AND e.action = 'REVIEW_RETURN'
      AND r.claim_id = NEW.claim_id AND r.revision = NEW.revision
      AND r.action = 'RETURN' AND r.owner = 'REVIEWER'
      AND r.acting_role IN ('PRICING', 'BENEFITS')
      AND ((e.employee_id IS NULL AND e.employee_role IS NULL)
        OR (e.employee_id IS NOT NULL AND e.employee_role = lower(r.acting_role)))
  ) THEN RAISE EXCEPTION 'Review confirmation does not match the return event';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER check_review_confirmation BEFORE INSERT ON local_review_confirmations
  FOR EACH ROW EXECUTE FUNCTION check_review_confirmation();
CREATE FUNCTION preserve_review_confirmation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Review confirmation is immutable';
END;
$$;
CREATE TRIGGER preserve_review_confirmation BEFORE UPDATE OR DELETE ON local_review_confirmations
  FOR EACH ROW EXECUTE FUNCTION preserve_review_confirmation();
CREATE TRIGGER preserve_review_return BEFORE UPDATE OR DELETE ON local_review_actions
  FOR EACH ROW WHEN (OLD.action = 'RETURN') EXECUTE FUNCTION preserve_review_confirmation();
CREATE TRIGGER preserve_return_event BEFORE UPDATE OR DELETE ON audit_events
  FOR EACH ROW WHEN (OLD.action = 'REVIEW_RETURN') EXECUTE FUNCTION preserve_review_confirmation();
COMMIT;
