BEGIN;
CREATE TABLE local_contact_routes (
 organization text NOT NULL,
 employer_group text NOT NULL,
 sequence integer NOT NULL CHECK(sequence>0),
 audit uuid UNIQUE NOT NULL REFERENCES audit_events(id),
 revision integer NOT NULL CHECK(revision>0),
 fingerprint char(64) NOT NULL,
 mailbox text,
 routes jsonb NOT NULL,
 enabled boolean NOT NULL,
 CHECK (NOT enabled OR mailbox IS NOT NULL),
 PRIMARY KEY(organization,employer_group,sequence)
);
CREATE TRIGGER preserve_contact_route BEFORE UPDATE OR DELETE ON local_contact_routes
 FOR EACH ROW EXECUTE FUNCTION preserve_correspondence();
COMMIT;
