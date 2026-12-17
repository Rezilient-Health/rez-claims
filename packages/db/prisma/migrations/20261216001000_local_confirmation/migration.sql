ALTER TABLE local_events ADD COLUMN bank_reference uuid UNIQUE,
 ADD CHECK (bank_reference IS NULL OR (action IN ('BANK_MISMATCH','SETTLE') AND amount IS NOT NULL));
