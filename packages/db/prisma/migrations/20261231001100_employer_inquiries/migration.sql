BEGIN;
CREATE TABLE local_employer_inquiries (
  audit uuid PRIMARY KEY REFERENCES audit_events(id),
  organization text NOT NULL, employer_group text NOT NULL,
  inquiry uuid NOT NULL, sequence integer NOT NULL CHECK(sequence>0),
  task uuid NOT NULL REFERENCES local_schedule_tasks(id),
  policy_hash char(64) NOT NULL,
  kind text NOT NULL CHECK(kind IN ('OPEN','FOLLOW_UP','LEAD','CLOSE')),
  reason text NOT NULL CHECK(reason IN ('STATUS','DELAY','CORRECTION')),
  reference text NOT NULL CHECK(reference ~ '^SYN-[A-Z0-9]{4,24}$'),
  confirmed boolean NOT NULL CHECK(confirmed),
  CHECK((sequence=1)=(kind='OPEN')),
  UNIQUE(inquiry,sequence),
  UNIQUE(organization,employer_group,reference)
);
CREATE TRIGGER preserve_inquiry BEFORE UPDATE OR DELETE ON local_employer_inquiries
 FOR EACH ROW EXECUTE FUNCTION preserve_correspondence();
COMMIT;
