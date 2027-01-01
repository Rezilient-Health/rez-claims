BEGIN;
CREATE TABLE sandbox_transfer_recovery (
  claim_id uuid NOT NULL REFERENCES local_bank_dispatch(claim_id),
  connection uuid NOT NULL REFERENCES sandbox_payment_bindings(id),
  stage text NOT NULL CHECK (stage IN ('rejected','retrying','retry_rejected')),
  request_id text UNIQUE,
  source text NOT NULL CHECK (source IN ('stripe_response','host_log','finance')),
  recorded timestamptz(3) NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (claim_id,stage),
  CHECK (CASE WHEN stage='retrying' THEN source='finance' AND request_id IS NULL
    ELSE source<>'finance' AND request_id IS NOT NULL AND request_id ~ '^req_[A-Za-z0-9]{8,64}$' END)
);
CREATE TRIGGER preserve_transfer_recovery BEFORE UPDATE OR DELETE ON sandbox_transfer_recovery
 FOR EACH ROW EXECUTE FUNCTION preserve_payment_setup();
COMMIT;
