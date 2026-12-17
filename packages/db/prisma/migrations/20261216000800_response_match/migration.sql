BEGIN;
ALTER TABLE local_claims DROP CONSTRAINT local_claims_remit_state_check;
ALTER TABLE local_claims ADD CONSTRAINT local_claims_remit_state_check
 CHECK(remit_state IN ('NONE','READY','SENT','ACKNOWLEDGED','REJECTED'));
ALTER TABLE local_documents
 ADD COLUMN response_kind TEXT,
 ADD COLUMN response_result TEXT,
 ADD COLUMN responded_at TIMESTAMPTZ(3),
 ADD CONSTRAINT local_response_valid CHECK(
 (response_kind IS NULL AND response_result IS NULL AND responded_at IS NULL)
 OR (kind='835' AND sent_at IS NOT NULL AND responded_at IS NOT NULL AND
 response_kind IS NOT NULL AND response_kind IN ('999','TA1') AND
 response_result IS NOT NULL AND response_result IN ('ACCEPTED','REJECTED')
 AND (response_kind='999' OR response_result='REJECTED')));
COMMIT;
