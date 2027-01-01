BEGIN;
CREATE TABLE local_contact_reviews (
 receipt uuid NOT NULL REFERENCES local_contact_receipts(audit),
 audit uuid UNIQUE NOT NULL REFERENCES audit_events(id),
 sequence integer NOT NULL CHECK(sequence IN (1,2)),
 revision integer NOT NULL CHECK(revision>0),
 decision text NOT NULL CHECK(decision IN ('VERIFY_SOURCE','KEEP_ISOLATED','SECURE_FOLLOWUP')),
 reference text NOT NULL CHECK(reference ~ '^SYN-[A-Z0-9-]{4,36}$'),
 PRIMARY KEY(receipt,sequence)
);
CREATE TRIGGER preserve_contact_review BEFORE UPDATE OR DELETE ON local_contact_reviews
 FOR EACH ROW EXECUTE FUNCTION preserve_correspondence();
COMMIT;
