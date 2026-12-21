CREATE TABLE local_service_log (
  id uuid PRIMARY KEY REFERENCES audit_events(id),
  employer text NOT NULL,
  case_key text NOT NULL,
  sequence integer NOT NULL CHECK (sequence >= 0),
  entry jsonb NOT NULL,
  UNIQUE(employer,case_key,sequence)
);
CREATE FUNCTION preserve_service_log() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 RAISE EXCEPTION 'Service evidence is append only';
END;
$$;
CREATE TRIGGER immutable_service_log BEFORE UPDATE OR DELETE ON local_service_log
FOR EACH ROW EXECUTE FUNCTION preserve_service_log();
