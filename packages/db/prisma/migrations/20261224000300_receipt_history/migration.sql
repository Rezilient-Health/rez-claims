BEGIN;
-- Count contradictory events too. Filtering on actor or entity before the count
-- could leave one apparently valid record alongside conflicting evidence.
CREATE INDEX receipt_history_events ON audit_events(entity_id)
WHERE action IN ('FILE_ARCHIVED','DUPLICATE_RECEIVED','TEST_837_CONTROL_REGISTERED','TEST_837_CONTROL_REUSED');

-- A restored digest with only copies must not acquire a new original on retry.
CREATE INDEX receipt_digest_lineage ON inbound_files(sha256, duplicate_of NULLS FIRST);

CREATE VIEW intake_event_history AS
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
  SELECT bool_and(actor = 'system' AND entity = 'inbound_file') AS valid,
         count(*) FILTER (WHERE receipt) AS receipts,
         min(at) FILTER (WHERE receipt) AS archived_at,
         min(action) FILTER (WHERE receipt) AS receipt_action,
         count(*) FILTER (WHERE NOT receipt) AS controls,
         min(at) FILTER (WHERE NOT receipt) AS checked_at,
         min(action) FILTER (WHERE NOT receipt) AS control_action
  FROM (
    SELECT actor, entity, action, at, action IN ('FILE_ARCHIVED','DUPLICATE_RECEIVED') AS receipt
    FROM audit_events WHERE entity_id = f.receipt_id AND action IN
      ('FILE_ARCHIVED','DUPLICATE_RECEIVED','TEST_837_CONTROL_REGISTERED','TEST_837_CONTROL_REUSED')
  ) a
) events;
CREATE VIEW intake_history AS
SELECT h.*, (h.duplicate_of IS NULL OR
  (o.verified AND o.duplicate_of IS NULL AND o.sha256=h.sha256 AND o.size=h.size
    AND o.archive_ref=h.archive_ref)) IS TRUE AS linked
FROM intake_event_history h LEFT JOIN intake_event_history o ON o.receipt_id=h.duplicate_of;
COMMIT;
