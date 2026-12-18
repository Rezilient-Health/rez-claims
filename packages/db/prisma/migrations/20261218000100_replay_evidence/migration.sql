BEGIN;
-- Do not infer historical start evidence from today's mutable batch pointers.
CREATE TABLE local_replay_starts (
  batch_id uuid PRIMARY KEY REFERENCES local_batches(id),
  event_id uuid UNIQUE NOT NULL REFERENCES audit_events(id),
  employee_id uuid,
  started_at timestamptz(3) NOT NULL,
  original_id uuid NOT NULL REFERENCES local_claims(id),
  original_batch uuid NOT NULL REFERENCES local_batches(id),
  receipt_id uuid NOT NULL REFERENCES inbound_files(receipt_id),
  sha256 char(64) NOT NULL,
  scenario text NOT NULL,
  original_version text,
  replay_version text,
  CHECK (batch_id <> original_batch)
);
CREATE FUNCTION preserve_replay_start() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Replay start evidence is immutable';
END;
$$;
CREATE TRIGGER preserve_replay_start BEFORE UPDATE OR DELETE ON local_replay_starts
  FOR EACH ROW EXECUTE FUNCTION preserve_replay_start();

-- A detached source or missing event must still be identifiable as a replay.
CREATE VIEW local_replay_checks AS
SELECT b.id, p.original_id, p.receipt_id, p.scenario, p.original_version, p.replay_version,
  CASE WHEN p.batch_id IS NULL THEN 'UNVERIFIED'
       WHEN b.replay_of = p.original_id AND NOT b.s3_demo
        AND b.reference_version IS NOT DISTINCT FROM p.replay_version
        AND src.batch_id = p.original_batch AND src.receipt_id = p.receipt_id
        AND src.scenario = p.scenario AND f.sha256 = p.sha256
        AND origin.reference_version IS NOT DISTINCT FROM p.original_version
        AND a.entity = 'local_batch' AND a.entity_id = b.id AND a.action = 'REPLAY_STARTED'
        AND a.actor = 'local operator' AND a.at = p.started_at
        AND a.employee_id IS NOT DISTINCT FROM p.employee_id
        AND a.employee_role IS NOT DISTINCT FROM
          CASE WHEN p.employee_id IS NOT NULL THEN 'admin'::text END
        AND starts.total = 1 THEN 'VERIFIED'
       ELSE 'CONFLICT' END AS state
FROM local_batches b
LEFT JOIN local_replay_starts p ON p.batch_id = b.id
LEFT JOIN local_claims src ON src.id = p.original_id
LEFT JOIN inbound_files f ON f.receipt_id = p.receipt_id
LEFT JOIN local_batches origin ON origin.id = p.original_batch
LEFT JOIN audit_events a ON a.id = p.event_id
LEFT JOIN LATERAL (
  SELECT count(*) AS total FROM audit_events e
  WHERE e.entity = 'local_batch' AND e.entity_id = b.id AND e.action = 'REPLAY_STARTED'
) starts ON true
WHERE b.replay_of IS NOT NULL OR p.batch_id IS NOT NULL OR starts.total > 0;
COMMIT;
