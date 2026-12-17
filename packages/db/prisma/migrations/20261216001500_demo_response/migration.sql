ALTER TABLE local_documents
 ADD COLUMN requested_response text,
 ADD COLUMN response_failed_at timestamptz(3),
 ADD CHECK (requested_response IS NULL OR
   (kind='835' AND sent_at IS NOT NULL AND response_kind IS NULL AND requested_response IN ('999_ACCEPTED','999_REJECTED','TA1_REJECTED'))),
 ADD CHECK (response_failed_at IS NULL OR requested_response IS NOT NULL);
