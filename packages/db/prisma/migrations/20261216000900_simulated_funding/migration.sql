ALTER TABLE local_batches
 ADD COLUMN opening_cents integer NOT NULL DEFAULT 500000 CHECK (opening_cents IN (0,500000)),
 ADD COLUMN replenished_at timestamptz(3),
 ADD CHECK (replenished_at IS NULL OR opening_cents=0);
ALTER TABLE local_claims DROP CONSTRAINT local_claims_payment_state_check,
 ADD CHECK(payment_state IN ('NONE','AWAITING_FUNDS','RESERVED','INITIATED','SETTLED','RECONCILED'));
