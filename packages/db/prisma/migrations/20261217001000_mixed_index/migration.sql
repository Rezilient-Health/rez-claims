BEGIN;
-- Separate shadow evidence. No link to a payment, pricing job or release queue.
CREATE TABLE local_mixed_claims (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  receipt_id uuid NOT NULL REFERENCES inbound_files(receipt_id),
  segment integer NOT NULL CHECK (segment > 0),
  job_key char(64) NOT NULL UNIQUE CHECK (job_key ~ '^[a-f0-9]{64}$'),
  canonical jsonb NOT NULL,
  indexed_at timestamptz(3) NOT NULL DEFAULT now(),
  UNIQUE(receipt_id, segment),
  CHECK ((canonical #>> '{source,receiptId}' = receipt_id::text AND
          canonical #> '{source,claimSegment}' = to_jsonb(segment) AND
          canonical #>> '{source,version}' = 'FIXTURE' AND
          canonical->>'payerId' = 'SYN-P' AND
          canonical->>'memberId' ~ '^SYN-M[0-9]+$') IS TRUE)
);
CREATE FUNCTION preserve_mixed_claim() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Mixed claim evidence is immutable';
END;
$$;
CREATE TRIGGER preserve_mixed_claim BEFORE UPDATE OR DELETE ON local_mixed_claims
  FOR EACH ROW EXECUTE FUNCTION preserve_mixed_claim();
COMMIT;
