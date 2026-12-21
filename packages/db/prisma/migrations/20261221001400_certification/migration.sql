CREATE TABLE edi_certification (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 profile_key text NOT NULL,
 version integer NOT NULL,
 format text NOT NULL CHECK (format IN ('837P','837I','835')),
 sequence integer NOT NULL CHECK (sequence >= 0),
 entry jsonb NOT NULL,
 FOREIGN KEY (profile_key, version) REFERENCES edi_drafts(profile_key,version),
 UNIQUE(profile_key,version,format,sequence)
);
CREATE FUNCTION preserve_certification() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 RAISE EXCEPTION 'Certification evidence is append only';
END;
$$;
CREATE TRIGGER immutable_certification BEFORE UPDATE OR DELETE ON edi_certification
FOR EACH ROW EXECUTE FUNCTION preserve_certification();
