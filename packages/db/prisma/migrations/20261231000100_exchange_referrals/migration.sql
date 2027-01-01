BEGIN;
CREATE TABLE local_exchange_referrals (
  seq bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  audit uuid NOT NULL UNIQUE REFERENCES audit_events(id),
  claim_id uuid NOT NULL REFERENCES local_claims(id),
  receipt uuid NOT NULL REFERENCES inbound_files(receipt_id),
  revision integer NOT NULL CHECK (revision >= 0),
  document uuid REFERENCES local_documents(id),
  issue text NOT NULL CHECK (issue IN ('SOURCE','INTAKE','ACCEPTANCE','APPROVAL')),
  stage text NOT NULL CHECK (stage IN ('OPERATIONS','INTEGRATION','REQUESTED','RECEIVED','LEAD','AUDIT_ADMIN')),
  CHECK (CASE WHEN issue='APPROVAL' THEN stage IN ('LEAD','AUDIT_ADMIN') ELSE stage<>'AUDIT_ADMIN' END),
  previous uuid UNIQUE REFERENCES local_exchange_referrals(audit),
  reference text CHECK (reference ~ '^[A-Z0-9][A-Z0-9.-]{2,31}$'),
  CHECK ((stage IN ('REQUESTED','RECEIVED')) = (reference IS NOT NULL)),
  CHECK (issue='ACCEPTANCE' OR document IS NULL)
);
CREATE INDEX exchange_referral_history ON local_exchange_referrals(claim_id,issue,seq DESC);
CREATE FUNCTION preserve_exchange_referral() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Exchange referrals are append only';
END $$;
CREATE TRIGGER preserve_exchange_referral BEFORE UPDATE OR DELETE ON local_exchange_referrals
 FOR EACH ROW EXECUTE FUNCTION preserve_exchange_referral();
COMMIT;
