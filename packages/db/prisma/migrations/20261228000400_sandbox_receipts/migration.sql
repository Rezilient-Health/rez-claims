BEGIN;
-- Synthetic bank book, independent of claim posting and settlement confirmation.
CREATE TABLE sandbox_bank_receipts (
 claim_id uuid PRIMARY KEY REFERENCES local_bank_dispatch(claim_id),
 account uuid NOT NULL,
 connection uuid NOT NULL,
 amount integer NOT NULL CHECK (amount > 0),
 reference uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
 received_at timestamptz(3) NOT NULL DEFAULT now(),
 FOREIGN KEY (account,connection) REFERENCES sandbox_payment_bindings(account,id)
);
CREATE INDEX sandbox_receipts_account ON sandbox_bank_receipts(account);
CREATE TABLE sandbox_bank_returns (
 claim_id uuid PRIMARY KEY REFERENCES sandbox_bank_receipts(claim_id),
 reference uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
 received_at timestamptz(3) NOT NULL DEFAULT now()
);
CREATE TRIGGER preserve_sandbox_receipt BEFORE UPDATE OR DELETE ON sandbox_bank_receipts
 FOR EACH ROW EXECUTE FUNCTION preserve_payment_setup();
CREATE TRIGGER preserve_sandbox_return BEFORE UPDATE OR DELETE ON sandbox_bank_returns
 FOR EACH ROW EXECUTE FUNCTION preserve_payment_setup();
COMMIT;
