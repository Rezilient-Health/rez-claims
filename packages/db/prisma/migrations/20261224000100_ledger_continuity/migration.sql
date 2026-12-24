BEGIN;
-- The sandbox supports full payouts and full returns. A balanced account can
-- still hide two claims with transposed amounts. Compare each step to the
-- preceding posting on its own claim, using revision order even on restore.
CREATE VIEW local_payment_discrepancies AS
SELECT p.batch_id, p.posting_key
FROM local_ledger_entries p
JOIN (VALUES
  ('PAYMENT_INITIATED','PAYMENT_RESERVED'),
  ('PAYMENT_SETTLED','PAYMENT_INITIATED'),
  ('PAYMENT_RETURNED','PAYMENT_SETTLED')
) step(kind, previous_kind) ON step.kind=p.kind
LEFT JOIN local_ledger_entries prior
  ON prior.posting_key=step.previous_kind || ':' || p.claim_id::text
  AND prior.batch_id=p.batch_id
LEFT JOIN local_events previous_event ON previous_event.id=prior.source_event
LEFT JOIN local_events current_event ON current_event.id=p.source_event
WHERE (prior.amount_cents=p.amount_cents
  AND previous_event.revision<current_event.revision
  AND (p.kind='PAYMENT_INITIATED' OR p.bank_ref IS NOT NULL)) IS NOT TRUE
UNION ALL
-- Settlement and return references share a namespace across runs. Flag
-- both owners, including a reference retained only in the posting journal.
SELECT p.batch_id, p.posting_key
FROM local_ledger_entries p
WHERE p.bank_ref IS NOT NULL AND EXISTS (
  SELECT FROM local_ledger_entries other
  WHERE other.bank_ref=p.bank_ref AND other.posting_key<>p.posting_key
);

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
SELECT batch_id, posting_key FROM local_shortfall_discrepancies
UNION
SELECT batch_id, posting_key FROM local_payment_discrepancies;
COMMIT;
