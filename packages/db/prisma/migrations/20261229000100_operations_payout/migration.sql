BEGIN;
CREATE TABLE sandbox_payout_events (
  claim_id uuid NOT NULL REFERENCES local_bank_dispatch(claim_id),
  connection uuid NOT NULL REFERENCES sandbox_payment_bindings(id),
  stage text NOT NULL CHECK (stage IN ('sending','transferred','paying','pending','in_transit','paid','failed','canceled')),
  reference text,
  recorded timestamptz(3) NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (claim_id, stage),
  CHECK (CASE WHEN stage IN ('sending','paying') THEN reference IS NULL
         WHEN stage='transferred' THEN reference IS NOT NULL AND reference ~ '^tr_[a-zA-Z0-9]{4,}$'
         ELSE reference IS NOT NULL AND reference ~ '^po_[a-zA-Z0-9]{4,}$' END)
);
CREATE UNIQUE INDEX sandbox_unique_transfer ON sandbox_payout_events(reference) WHERE stage='transferred';
CREATE TRIGGER preserve_sandbox_payout BEFORE UPDATE OR DELETE ON sandbox_payout_events
 FOR EACH ROW EXECUTE FUNCTION preserve_payment_setup();
COMMIT;
