BEGIN;
CREATE TABLE sandbox_deposit_evidence (
  seq bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  request uuid NOT NULL REFERENCES sandbox_payer_refresh(id),
  posting text NOT NULL CHECK (posting ~ '^txn_[A-Za-z0-9]+$'),
  net integer NOT NULL CHECK (net >= 0),
  fee integer NOT NULL CHECK (fee >= 0),
  refunded integer NOT NULL CHECK (refunded BETWEEN 0 AND net+fee),
  cleared boolean NOT NULL,
  disputed boolean NOT NULL,
  audit uuid NOT NULL UNIQUE REFERENCES audit_events(id)
);
CREATE INDEX deposit_history ON sandbox_deposit_evidence(request,seq DESC);
CREATE TRIGGER preserve_deposit_evidence BEFORE UPDATE OR DELETE ON sandbox_deposit_evidence
 FOR EACH ROW EXECUTE FUNCTION preserve_payment_setup();
COMMIT;
