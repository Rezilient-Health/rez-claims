BEGIN;
-- Existing unbound instructions retain the original single-bank path.
ALTER TABLE local_claims ADD COLUMN payment_connection uuid;
CREATE FUNCTION preserve_payment_connection() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='INSERT' THEN
    IF NEW.payment_connection IS NULL THEN RETURN NEW; END IF;
  ELSIF OLD.payment_connection IS NOT DISTINCT FROM NEW.payment_connection OR
    (OLD.payment_connection IS NULL AND OLD.payment_state IN ('NONE','AWAITING_FUNDS')
     AND NEW.payment_state='RESERVED') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Payment connection is immutable outside initial reservation';
END;
$$;
CREATE TRIGGER preserve_payment_connection BEFORE INSERT OR UPDATE OF payment_connection ON local_claims
  FOR EACH ROW EXECUTE FUNCTION preserve_payment_connection();
COMMIT;
