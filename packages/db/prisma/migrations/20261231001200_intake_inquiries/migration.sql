BEGIN;
ALTER TABLE local_employer_inquiries
  ALTER COLUMN task DROP NOT NULL,
  ADD COLUMN rejected_receipt uuid REFERENCES inbound_files(receipt_id),
  ADD COLUMN ordinal integer,
  ADD COLUMN rejection text,
  ADD COLUMN binding char(64),
  ADD COLUMN policy_revision integer,
  ADD CONSTRAINT inquiry_source CHECK (
    (task IS NOT NULL AND num_nonnulls(rejected_receipt,ordinal,rejection,binding,policy_revision)=0)
    OR (task IS NULL AND num_nonnulls(rejected_receipt,ordinal,rejection,binding,policy_revision)=5
        AND ordinal>0 AND policy_revision>0 AND rejection IN ('DUPLICATE','REUSED_CONTROL'))
  );
COMMIT;
