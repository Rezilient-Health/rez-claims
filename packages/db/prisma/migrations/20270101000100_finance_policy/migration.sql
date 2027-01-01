BEGIN;
-- A payer account is pinned to one organization, employer group and payer.
CREATE TABLE sandbox_finance_policy (
  platform_hash text NOT NULL REFERENCES sandbox_payer_accounts(platform_hash),
  revision integer NOT NULL CHECK (revision > 0),
  target integer NOT NULL CHECK (target > 0),
  threshold integer NOT NULL CHECK (threshold BETWEEN 0 AND target),
  reserve integer NOT NULL CHECK (reserve BETWEEN 0 AND threshold AND reserve < target),
  audit uuid NOT NULL UNIQUE REFERENCES audit_events(id),
  PRIMARY KEY (platform_hash, revision)
);
CREATE TRIGGER preserve_finance_policy BEFORE UPDATE OR DELETE ON sandbox_finance_policy
 FOR EACH ROW EXECUTE FUNCTION preserve_payment_setup();
COMMIT;
