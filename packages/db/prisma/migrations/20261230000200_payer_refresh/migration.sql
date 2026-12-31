BEGIN;
CREATE TABLE sandbox_payer_refresh (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  platform_hash text NOT NULL REFERENCES sandbox_payer_accounts(platform_hash),
  connection uuid NOT NULL REFERENCES sandbox_payment_bindings(id),
  claim_id uuid NOT NULL REFERENCES local_claims(id),
  policy jsonb NOT NULL,
  available bigint NOT NULL CHECK (available >= 0),
  cents bigint NOT NULL CHECK (cents > 0),
  observed timestamptz NOT NULL,
  audit uuid NOT NULL UNIQUE REFERENCES audit_events(id)
);
CREATE INDEX payer_refresh_history ON sandbox_payer_refresh(platform_hash, observed);
CREATE TABLE sandbox_refresh_events (
  request uuid NOT NULL REFERENCES sandbox_payer_refresh(id),
  stage text NOT NULL CHECK (stage IN ('sending','confirmed','superseded')),
  reference text UNIQUE,
  audit uuid NOT NULL UNIQUE REFERENCES audit_events(id),
  PRIMARY KEY (request,stage),
  CHECK ((stage='confirmed' AND reference IS NOT NULL AND reference ~ '^pi_[a-zA-Z0-9]{4,}$')
      OR (stage<>'confirmed' AND reference IS NULL))
);
CREATE UNIQUE INDEX payer_refresh_closed ON sandbox_refresh_events(request) WHERE stage <> 'sending';
CREATE TRIGGER preserve_refresh BEFORE UPDATE OR DELETE ON sandbox_payer_refresh
 FOR EACH ROW EXECUTE FUNCTION preserve_payment_setup();
CREATE TRIGGER preserve_refresh_event BEFORE UPDATE OR DELETE ON sandbox_refresh_events
 FOR EACH ROW EXECUTE FUNCTION preserve_payment_setup();
COMMIT;
