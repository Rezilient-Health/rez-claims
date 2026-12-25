BEGIN;
-- Validate each receipt locally first. Control reuse requires an independent
-- original, so owner verification never follows a chain or recurses.
CREATE VIEW intake_receipt_events AS
SELECT f.receipt_id, f.sha256, f.size, f.archive_ref, f.duplicate_of,
  (f.archive_ref = f.sha256 || '.bin'
   AND events.valid AND events.receipts = 1 AND events.archived_at >= f.received_at
   AND events.receipt_action = CASE WHEN f.duplicate_of IS NULL THEN 'FILE_ARCHIVED'
                                    ELSE 'DUPLICATE_RECEIVED' END
   AND CASE WHEN c.receipt_id IS NULL THEN events.controls = 0
            ELSE f.duplicate_of IS NULL AND c.sha256 = f.sha256 AND events.controls = 1
              AND events.checked_at >= events.archived_at
              AND events.control_action = CASE WHEN c.conflict_with IS NULL THEN 'TEST_837_CONTROL_REGISTERED'
                                               ELSE 'TEST_837_CONTROL_REUSED' END
       END) IS TRUE AS verified
FROM inbound_files f
LEFT JOIN test_interchange_controls c ON c.receipt_id = f.receipt_id
CROSS JOIN LATERAL (
  SELECT bool_and(actor = 'system' AND entity = 'inbound_file'
                  AND employee_id IS NULL AND employee_role IS NULL) AS valid,
         count(*) FILTER (WHERE receipt) AS receipts,
         min(at) FILTER (WHERE receipt) AS archived_at,
         min(action) FILTER (WHERE receipt) AS receipt_action,
         count(*) FILTER (WHERE NOT receipt) AS controls,
         min(at) FILTER (WHERE NOT receipt) AS checked_at,
         min(action) FILTER (WHERE NOT receipt) AS control_action
  FROM (
    SELECT actor, entity, employee_id, employee_role, action, at, action IN ('FILE_ARCHIVED','DUPLICATE_RECEIVED') AS receipt
    FROM audit_events WHERE entity_id = f.receipt_id AND action IN
      ('FILE_ARCHIVED','DUPLICATE_RECEIVED','TEST_837_CONTROL_REGISTERED','TEST_837_CONTROL_REUSED')
  ) a
) events;

-- Keep the existing columns and dependent intake_history view. This also
-- propagates a disputed owner to copies of the changed submission.
CREATE OR REPLACE VIEW intake_event_history AS
SELECT h.receipt_id, h.sha256, h.size, h.archive_ref, h.duplicate_of,
  h.verified AND (c.conflict_with IS NULL OR EXISTS (
    SELECT 1 FROM test_interchange_controls owner
    JOIN intake_receipt_events original ON original.receipt_id = owner.receipt_id
    WHERE owner.receipt_id = c.conflict_with AND owner.conflict_with IS NULL
      AND owner.scope_hash = c.scope_hash AND owner.sha256 <> c.sha256
      AND original.verified AND original.duplicate_of IS NULL
  )) AS verified
FROM intake_receipt_events h
LEFT JOIN test_interchange_controls c ON c.receipt_id = h.receipt_id;
COMMIT;
