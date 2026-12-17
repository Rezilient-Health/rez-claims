-- Each unique APPROVE event doubles as a pending result for the reservation consumer.
ALTER TABLE local_events ADD COLUMN consumed_at timestamptz(3),
 ADD CHECK (consumed_at IS NULL OR action='APPROVE');
-- Preserve original approval events and historical reservation times.
UPDATE local_events a SET consumed_at=r.at FROM local_events r
 WHERE a.action='APPROVE' AND r.action='RESERVE' AND a.claim_id=r.claim_id;
CREATE INDEX local_unreserved ON local_events(at) WHERE action='APPROVE' AND consumed_at IS NULL;
