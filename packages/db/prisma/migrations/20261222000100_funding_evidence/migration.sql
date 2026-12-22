BEGIN;
-- Verify the empty-account transition separately from the immutable posting.
-- A funding conflict applies to every claim in the batch.
CREATE VIEW local_funding_discrepancies AS
SELECT b.id AS batch_id, 'FUNDING_RECEIVED:' || b.id AS posting_key
FROM local_batches b
LEFT JOIN local_ledger_entries p ON p.posting_key='FUNDING_RECEIVED:' || b.id
LEFT JOIN local_events e ON e.id=p.source_event
LEFT JOIN local_claims c ON c.id=e.claim_id
WHERE (
  CASE
    WHEN b.opening_cents > 0 THEN b.replenished_at IS NULL AND p.source_event IS NULL
    WHEN b.replenished_at IS NULL THEN p.posting_key IS NULL
    ELSE p.batch_id=b.id AND c.batch_id=b.id AND e.action='REPLENISH'
      AND e.amount=500000 AND e.actor='local bank' AND e.revision<=c.version
      AND EXISTS (SELECT FROM local_events h WHERE h.claim_id=c.id
        AND h.action='FUNDING_SHORTFALL' AND h.revision<e.revision
        AND h.actor='simulated approver')
      AND (SELECT count(*)=2 AND count(DISTINCT a.action)=2
        AND bool_and(a.actor=CASE WHEN a.action='REPLENISH' THEN e.actor ELSE 'simulated approver' END
          AND ((a.employee_id IS NULL AND a.employee_role IS NULL) OR
               (a.employee_id IS NOT NULL AND a.employee_role='finance')))
        FROM audit_events a WHERE a.entity='local_claim'
          AND a.entity_id=c.id AND a.action IN ('REPLENISH','FUNDING_SHORTFALL'))
  END
) IS NOT TRUE;

-- Keep the existing view identity so balances and reports inherit this check.
CREATE OR REPLACE VIEW local_ledger_discrepancies AS
SELECT coalesce(p.batch_id,s.batch_id) AS batch_id, coalesce(p.posting_key,s.posting_key) AS posting_key
FROM local_ledger_entries p FULL JOIN local_posting_sources s USING (batch_id,posting_key)
WHERE p.posting_key IS NULL OR s.posting_key IS NULL OR
  (p.claim_id,p.source_event,p.amount_cents,p.bank_ref,p.source_at,p.source_actor,p.source_actor_id,p.reservation_ref)
  IS DISTINCT FROM (s.claim_id,s.source_event,s.amount_cents,s.bank_ref,s.source_at,s.source_actor,s.source_actor_id,s.reservation_ref)
UNION
SELECT batch_id, posting_key FROM local_funding_discrepancies;
COMMIT;
