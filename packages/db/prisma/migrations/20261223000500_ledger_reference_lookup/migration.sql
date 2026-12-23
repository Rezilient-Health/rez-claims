-- Retain conflicting historical rows for review. The writer checks ownership
-- under the cross-run reference lock before recording a new posting.
CREATE INDEX local_ledger_bank_reference ON local_ledger_entries(bank_ref)
  WHERE bank_ref IS NOT NULL;
