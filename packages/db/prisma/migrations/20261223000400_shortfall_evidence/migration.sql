BEGIN;
-- A grouped hold cannot later be reclassified as an individual shortfall.
CREATE TRIGGER preserve_shortfall BEFORE UPDATE OR DELETE ON local_events
FOR EACH ROW WHEN (OLD.action = 'FUNDING_SHORTFALL')
EXECUTE FUNCTION preserve_reservation_group();
CREATE INDEX local_shortfall_trace ON local_events(evidence_ref)
  WHERE action = 'FUNDING_SHORTFALL' AND evidence_ref IS NOT NULL;

-- Check every member, including claims other than the one recording a deposit.
-- Individual holds have their own Finance decision and no group reference.
CREATE VIEW local_shortfall_discrepancies AS
SELECT DISTINCT c.batch_id, 'FUNDING_RECEIVED:' || c.batch_id AS posting_key
FROM local_events h JOIN local_claims c ON c.id=h.claim_id
LEFT JOIN local_events a ON a.claim_id=h.claim_id AND a.action='APPROVE'
WHERE h.action='FUNDING_SHORTFALL' AND (
  h.actor='simulated approver' AND h.actor_id='00000000-0000-4000-8000-000000000002'::uuid
  AND a.revision<h.revision AND h.revision<=c.version
  AND (SELECT count(*)=1 AND bool_and((
    t.actor=h.actor AND
    t.employee_role IS NOT DISTINCT FROM CASE WHEN t.employee_id IS NOT NULL THEN 'finance' END
    AND (h.evidence_ref IS NULL OR (
      SELECT count(*)=1 AND bool_and(g.actor=h.actor
        AND g.employee_id IS NOT DISTINCT FROM t.employee_id
        AND g.employee_role IS NOT DISTINCT FROM t.employee_role)
      FROM audit_events g WHERE g.entity='local_operations' AND g.entity_id=h.evidence_ref
        AND g.action='GROUP_SHORTFALL'
    ))) IS TRUE)
    FROM audit_events t WHERE t.entity='local_claim' AND t.entity_id=c.id
      AND t.action='FUNDING_SHORTFALL')
  AND NOT EXISTS (
    SELECT FROM local_events other JOIN local_claims sibling ON sibling.id=other.claim_id
    WHERE other.action='FUNDING_SHORTFALL' AND other.evidence_ref=h.evidence_ref
      AND sibling.batch_id<>c.batch_id)
) IS NOT TRUE;

-- Keep the original ledger view and its dependents intact.
CREATE OR REPLACE VIEW local_ledger_discrepancies AS
SELECT coalesce(p.batch_id,s.batch_id) AS batch_id, coalesce(p.posting_key,s.posting_key) AS posting_key
FROM local_ledger_entries p FULL JOIN local_posting_sources s USING (batch_id,posting_key)
WHERE p.posting_key IS NULL OR s.posting_key IS NULL OR
  (p.claim_id,p.source_event,p.amount_cents,p.bank_ref,p.source_at,p.source_actor,p.source_actor_id,p.reservation_ref)
  IS DISTINCT FROM (s.claim_id,s.source_event,s.amount_cents,s.bank_ref,s.source_at,s.source_actor,s.source_actor_id,s.reservation_ref)
UNION
SELECT batch_id, posting_key FROM local_funding_discrepancies
UNION
SELECT batch_id, posting_key FROM local_shortfall_discrepancies;
COMMIT;
