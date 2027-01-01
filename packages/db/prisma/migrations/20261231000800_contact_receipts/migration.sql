BEGIN;
CREATE TABLE local_contact_receipts (
  seq bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  organization text NOT NULL,
  employer_group text NOT NULL,
  mailbox text NOT NULL,
  audit uuid UNIQUE NOT NULL REFERENCES audit_events(id),
  event_id uuid,
  digest char(64) NOT NULL,
  message_id uuid REFERENCES local_correspondence(message_id),
  occurred timestamptz,
  outcome text NOT NULL CHECK(outcome IN ('MALFORMED','UNMATCHED','CONFLICT','OUT_OF_ORDER','UNKNOWN','BOUNCED','DELIVERED','REPLY')),
  CHECK ((message_id IS NOT NULL)=(outcome IN ('UNKNOWN','BOUNCED','DELIVERED','REPLY'))),
  UNIQUE(organization,employer_group,mailbox,digest)
);
CREATE INDEX contact_receipts_events ON local_contact_receipts(organization,employer_group,mailbox,event_id);
CREATE INDEX contact_receipts_history ON local_contact_receipts(message_id,seq DESC);
CREATE TRIGGER preserve_contact_receipt BEFORE UPDATE OR DELETE ON local_contact_receipts
 FOR EACH ROW EXECUTE FUNCTION preserve_correspondence();
COMMIT;
