BEGIN;
CREATE TABLE local_reservation_groups (
  trace uuid PRIMARY KEY,
  batch_id uuid NOT NULL REFERENCES local_batches(id),
  total integer NOT NULL CHECK (total > 0),
  items jsonb NOT NULL CHECK (jsonb_typeof(items) = 'array' AND jsonb_array_length(items) > 0),
  created_at timestamptz(3) NOT NULL DEFAULT now()
);
CREATE INDEX local_reservation_groups_batch_id_idx ON local_reservation_groups(batch_id);
CREATE INDEX local_reservation_trace ON local_events(evidence_ref) WHERE action='RESERVE';
CREATE FUNCTION preserve_reservation_group() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Reservation groups are append only';
END;
$$;
CREATE TRIGGER preserve_reservation_group BEFORE UPDATE OR DELETE ON local_reservation_groups
  FOR EACH ROW EXECUTE FUNCTION preserve_reservation_group();
COMMIT;
