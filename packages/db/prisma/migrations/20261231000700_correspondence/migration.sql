BEGIN;
CREATE TABLE local_correspondence (
  audit uuid PRIMARY KEY REFERENCES audit_events(id),
  organization text NOT NULL,
  employer_group text NOT NULL,
  request_id uuid NOT NULL,
  issue text NOT NULL,
  sequence integer NOT NULL CHECK(sequence>0),
  revision integer NOT NULL CHECK(revision>0),
  context char(64) NOT NULL,
  template text NOT NULL,
  edit text NOT NULL CHECK(edit IN ('STANDARD','INCLUDE_REFERENCE','REQUEST_TIMELINE')),
  state text NOT NULL CHECK(state IN ('DRAFT','SUBMITTED','MANUAL')),
  mailbox text,
  recipient text,
  approval uuid,
  message_id uuid UNIQUE,
  thread_id uuid,
  reference text CHECK(reference ~ '^SYN-[A-Z0-9-]{4,36}$'),
  UNIQUE(organization,employer_group,request_id,issue,sequence),
  UNIQUE(organization,employer_group,reference),
  CHECK ((state='MANUAL')=(reference IS NOT NULL)),
  CHECK ((state='SUBMITTED')=(message_id IS NOT NULL)),
  CHECK ((state='SUBMITTED')=(thread_id IS NOT NULL)),
  CHECK (state<>'SUBMITTED' OR (mailbox IS NOT NULL AND recipient IS NOT NULL AND approval IS NOT NULL))
);
CREATE UNIQUE INDEX one_contact_request ON local_correspondence(organization,employer_group,request_id,issue)
 WHERE state IN ('SUBMITTED','MANUAL');
CREATE FUNCTION preserve_correspondence() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Correspondence is append only';
END $$;
CREATE TRIGGER preserve_correspondence BEFORE UPDATE OR DELETE ON local_correspondence
 FOR EACH ROW EXECUTE FUNCTION preserve_correspondence();
COMMIT;
