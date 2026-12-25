BEGIN;
-- Preserve previous signatures. New events identify the enrollment stream
-- even if a restore omits the last history row.
ALTER TABLE audit_events ADD COLUMN enrollment_scope char(64)
  CHECK (enrollment_scope IS NULL OR
    (entity = 'payee_history' AND enrollment_scope ~ '^[0-9a-f]{64}$'));
CREATE INDEX payee_audit_stream ON audit_events(enrollment_scope, entity_id)
  WHERE entity = 'payee_history';
COMMIT;
