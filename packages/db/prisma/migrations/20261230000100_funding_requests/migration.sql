BEGIN;
CREATE TABLE sandbox_funding_requests (
  claim_id uuid PRIMARY KEY REFERENCES local_claims(id),
  connection uuid NOT NULL REFERENCES sandbox_payment_bindings(id),
  available bigint NOT NULL CHECK (available >= 0),
  shortfall bigint NOT NULL CHECK (shortfall > 0),
  audit uuid NOT NULL UNIQUE REFERENCES audit_events(id)
);
CREATE TRIGGER preserve_funding_request BEFORE UPDATE OR DELETE ON sandbox_funding_requests
 FOR EACH ROW EXECUTE FUNCTION preserve_payment_setup();
COMMIT;
