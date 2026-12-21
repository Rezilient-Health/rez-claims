CREATE TABLE local_payee_history (
  id uuid PRIMARY KEY REFERENCES audit_events(id),
  stream text NOT NULL,
  sequence integer NOT NULL CHECK (sequence > 0),
  entry jsonb NOT NULL,
  UNIQUE (stream, sequence)
);
CREATE FUNCTION preserve_payee_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Enrollment history is append only';
END;
$$;
CREATE TRIGGER immutable_payee_history BEFORE UPDATE OR DELETE ON local_payee_history
FOR EACH ROW EXECUTE FUNCTION preserve_payee_history();
