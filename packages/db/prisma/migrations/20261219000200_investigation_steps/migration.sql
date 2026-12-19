BEGIN;
CREATE TABLE local_investigation_steps (
  event_id uuid PRIMARY KEY REFERENCES audit_events(id),
  claim_id uuid NOT NULL REFERENCES local_claims(id),
  revision int NOT NULL CHECK (revision >= 0),
  review_id uuid NOT NULL,
  step text NOT NULL CHECK (step IN ('REVIEWED','DECLINED')),
  team text NOT NULL CHECK (team IN ('REVIEWER','PRICING','BENEFITS')),
  evidence jsonb NOT NULL,
  summary text NOT NULL,
  UNIQUE (review_id,step)
);
CREATE INDEX investigation_history ON local_investigation_steps(claim_id,revision);
CREATE TRIGGER immutable_investigation_step BEFORE UPDATE OR DELETE ON local_investigation_steps
  FOR EACH ROW EXECUTE FUNCTION preserve_review_confirmation();
CREATE TRIGGER immutable_investigation_event BEFORE UPDATE OR DELETE ON audit_events
  FOR EACH ROW WHEN (OLD.action IN ('INVESTIGATION_REVIEWED','INVESTIGATION_DECLINED'))
  EXECUTE FUNCTION preserve_review_confirmation();
COMMIT;
