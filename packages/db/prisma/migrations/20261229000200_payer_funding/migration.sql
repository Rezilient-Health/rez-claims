BEGIN;
-- One Stripe sandbox platform per payer in this installation. Never infer
-- ownership from a positive platform balance or from the provider account.
CREATE TABLE sandbox_payer_accounts (
  platform_hash text PRIMARY KEY,
  organization text NOT NULL,
  employer_group text NOT NULL,
  payer text NOT NULL,
  UNIQUE (organization, employer_group, payer)
);
CREATE TABLE sandbox_payer_batches (
  batch uuid PRIMARY KEY REFERENCES local_batches(id),
  platform_hash text NOT NULL REFERENCES sandbox_payer_accounts(platform_hash)
);
CREATE TABLE sandbox_funding_events (
  claim_id uuid NOT NULL REFERENCES local_claims(id),
  connection uuid NOT NULL REFERENCES sandbox_payment_bindings(id),
  stage text NOT NULL CHECK (stage IN ('requested','confirmed')),
  cents integer NOT NULL CHECK (cents BETWEEN 50 AND 500000),
  employee uuid NOT NULL,
  reference text UNIQUE,
  recorded timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (claim_id,stage),
  CHECK ((stage='requested' AND reference IS NULL) OR
         (stage='confirmed' AND reference IS NOT NULL AND reference ~ '^pi_[a-zA-Z0-9]{4,}$'))
);
CREATE TRIGGER preserve_payer_account BEFORE UPDATE OR DELETE ON sandbox_payer_accounts
 FOR EACH ROW EXECUTE FUNCTION preserve_payment_setup();
CREATE TRIGGER preserve_payer_batch BEFORE UPDATE OR DELETE ON sandbox_payer_batches
 FOR EACH ROW EXECUTE FUNCTION preserve_payment_setup();
CREATE TRIGGER preserve_funding_event BEFORE UPDATE OR DELETE ON sandbox_funding_events
 FOR EACH ROW EXECUTE FUNCTION preserve_payment_setup();
COMMIT;
