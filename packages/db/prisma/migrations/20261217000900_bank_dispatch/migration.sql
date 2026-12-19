BEGIN;
CREATE TABLE local_bank_dispatch (
  claim_id uuid PRIMARY KEY REFERENCES local_claims(id),
  version integer NOT NULL CHECK (version > 0),
  amount integer NOT NULL CHECK (amount > 0),
  employee_id uuid NOT NULL,
  authorized_at timestamptz(3) NOT NULL DEFAULT now(),
  bank_reference uuid UNIQUE,
  outcome text CHECK (outcome IN ('ACCEPTED','REJECTED')),
  CONSTRAINT bank_dispatch_result CHECK ((bank_reference IS NULL) = (outcome IS NULL))
);
CREATE FUNCTION preserve_bank_dispatch() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' OR OLD.outcome IS NOT NULL OR NEW.outcome IS NULL OR
    (NEW.claim_id, NEW.version, NEW.amount, NEW.employee_id, NEW.authorized_at)
      IS DISTINCT FROM (OLD.claim_id, OLD.version, OLD.amount, OLD.employee_id, OLD.authorized_at)
  THEN
    RAISE EXCEPTION 'Bank dispatch is immutable after confirmation';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER preserve_bank_dispatch BEFORE UPDATE OR DELETE ON local_bank_dispatch
  FOR EACH ROW EXECUTE FUNCTION preserve_bank_dispatch();
COMMIT;
