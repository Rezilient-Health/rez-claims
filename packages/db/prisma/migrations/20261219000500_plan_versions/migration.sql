BEGIN;
CREATE TABLE local_plan_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request uuid NOT NULL, version integer NOT NULL CHECK (version>0),
  actor text NOT NULL, action text NOT NULL CHECK (action IN ('propose','link','publish','reject')),
  line jsonb NOT NULL, claim uuid REFERENCES local_claims(id), batch uuid REFERENCES local_batches(id),
  revision integer, at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX local_plan_events_request_idx ON local_plan_events(request);
CREATE UNIQUE INDEX plan_decision_once ON local_plan_events(request) WHERE action IN ('publish','reject');
CREATE UNIQUE INDEX plan_claim_once ON local_plan_events(request,claim) WHERE claim IS NOT NULL;
CREATE TRIGGER preserve_plan_history BEFORE UPDATE OR DELETE ON local_plan_events
  FOR EACH ROW EXECUTE FUNCTION preserve_review_confirmation();
COMMIT;
