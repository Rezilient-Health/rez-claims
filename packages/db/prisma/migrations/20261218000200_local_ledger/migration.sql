BEGIN;
-- Only the synthetic batch account. Capture postings in the same transaction
-- as their source. A return compensates a settlement without changing it.
LOCK TABLE local_batches, local_events IN SHARE ROW EXCLUSIVE MODE;
CREATE TABLE local_ledger_entries (
  posting_key text PRIMARY KEY,
  batch_id uuid NOT NULL REFERENCES local_batches(id),
  claim_id uuid REFERENCES local_claims(id),
  source_event uuid UNIQUE,
  kind text NOT NULL CHECK (kind IN ('FUNDING_RECEIVED','PAYMENT_RESERVED',
    'PAYMENT_INITIATED','PAYMENT_SETTLED','PAYMENT_RETURNED')),
  amount_cents integer NOT NULL CHECK (amount_cents > 0),
  bank_ref uuid,
  source_at timestamptz(3) NOT NULL,
  source_actor text NOT NULL,
  source_actor_id uuid,
  reservation_ref uuid,
  reconstructed boolean NOT NULL DEFAULT false,
  CHECK ((claim_id IS NULL) = (source_event IS NULL)),
  CHECK (kind='FUNDING_RECEIVED' OR claim_id IS NOT NULL),
  CHECK (posting_key = kind || ':' ||
    CASE WHEN kind='FUNDING_RECEIVED' THEN batch_id ELSE claim_id END::text)
);
CREATE INDEX local_ledger_entries_batch_id_idx ON local_ledger_entries(batch_id);

CREATE VIEW local_posting_sources AS
SELECT 'FUNDING_RECEIVED:' || b.id AS posting_key, b.id AS batch_id, NULL::uuid AS claim_id,
  NULL::uuid AS source_event, 'FUNDING_RECEIVED'::text AS kind, b.opening_cents AS amount_cents,
  NULL::uuid AS bank_ref, b.created_at AS source_at,
  'simulated opening'::text AS source_actor, NULL::uuid AS source_actor_id, NULL::uuid AS reservation_ref
FROM local_batches b WHERE b.opening_cents > 0
UNION ALL
SELECT k.kind || ':' || CASE WHEN e.action='REPLENISH' THEN c.batch_id ELSE c.id END::text,
  c.batch_id, c.id, e.id, k.kind, e.amount,
  CASE WHEN e.action='PAYMENT_RETURNED' THEN e.evidence_ref ELSE e.bank_reference END, e.at, e.actor, e.actor_id,
  CASE WHEN e.action='RESERVE' THEN e.evidence_ref END
FROM local_events e JOIN local_claims c ON c.id=e.claim_id
JOIN (VALUES ('REPLENISH','FUNDING_RECEIVED'), ('RESERVE','PAYMENT_RESERVED'),
  ('INITIATE','PAYMENT_INITIATED'), ('SETTLE','PAYMENT_SETTLED'),
  ('PAYMENT_RETURNED','PAYMENT_RETURNED')) k(action,kind) ON k.action=e.action;

-- A reconstructed row is not independent historical proof. Keep incomplete
-- sources visible as discrepancies rather than making up missing amounts.
INSERT INTO local_ledger_entries
SELECT s.*, true FROM local_posting_sources s WHERE amount_cents > 0;

CREATE FUNCTION capture_local_posting() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME='local_batches' THEN
    INSERT INTO local_ledger_entries
      SELECT s.*, false FROM local_posting_sources s
      WHERE batch_id=NEW.id AND source_event IS NULL;
  ELSE
    INSERT INTO local_ledger_entries
      SELECT s.*, false FROM local_posting_sources s WHERE source_event=NEW.id;
  END IF;
  IF NOT FOUND THEN RAISE EXCEPTION 'Missing local posting source'; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER local_opening_posting AFTER INSERT ON local_batches
  FOR EACH ROW WHEN (NEW.opening_cents > 0) EXECUTE FUNCTION capture_local_posting();
CREATE TRIGGER local_payment_posting AFTER INSERT ON local_events
  FOR EACH ROW WHEN (NEW.action IN ('REPLENISH','RESERVE','INITIATE','SETTLE','PAYMENT_RETURNED'))
  EXECUTE FUNCTION capture_local_posting();

CREATE FUNCTION preserve_local_posting() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Local ledger entries are append-only';
END;
$$;
CREATE TRIGGER preserve_local_posting BEFORE UPDATE OR DELETE OR TRUNCATE ON local_ledger_entries
  FOR EACH STATEMENT EXECUTE FUNCTION preserve_local_posting();

-- Keep both missing postings and detached sources visible, including a
-- claim moved to a different batch. Never use a balance with discrepancies.
CREATE VIEW local_ledger_discrepancies AS
SELECT coalesce(p.batch_id,s.batch_id) AS batch_id, coalesce(p.posting_key,s.posting_key) AS posting_key
FROM local_ledger_entries p FULL JOIN local_posting_sources s USING (batch_id,posting_key)
WHERE p.posting_key IS NULL OR s.posting_key IS NULL OR
  (p.claim_id,p.source_event,p.amount_cents,p.bank_ref,p.source_at,p.source_actor,p.source_actor_id,p.reservation_ref)
  IS DISTINCT FROM (s.claim_id,s.source_event,s.amount_cents,s.bank_ref,s.source_at,s.source_actor,s.source_actor_id,s.reservation_ref);
-- The simulator keeps returned money separate until Finance decides disposition.
-- Initiation records progress, not another debit. No balance columns are stored.
CREATE VIEW local_ledger_balances AS
WITH totals AS (
  SELECT b.id AS batch_id,
    count(p.posting_key) AS entries,
    count(*) FILTER (WHERE p.reconstructed) AS reconstructed,
    coalesce(sum(amount_cents) FILTER (WHERE kind='FUNDING_RECEIVED'),0) AS funded,
    coalesce(sum(amount_cents) FILTER (WHERE kind='PAYMENT_RESERVED'),0) AS committed,
    coalesce(sum(amount_cents) FILTER (WHERE kind='PAYMENT_INITIATED'),0) AS initiated,
    coalesce(sum(amount_cents) FILTER (WHERE kind='PAYMENT_SETTLED'),0) AS settled,
    coalesce(sum(amount_cents) FILTER (WHERE kind='PAYMENT_RETURNED'),0) AS returned
  FROM local_batches b LEFT JOIN local_ledger_entries p ON p.batch_id=b.id
  GROUP BY b.id
), checked AS (
  SELECT t.*, funded>=committed AND committed>=initiated AND initiated>=settled
    AND settled>=returned AND NOT EXISTS (
      SELECT 1 FROM local_ledger_discrepancies d WHERE d.batch_id=t.batch_id
    ) AS matched
  FROM totals t
)
SELECT batch_id, entries, reconstructed, matched,
  CASE WHEN matched THEN funded END AS funded,
  CASE WHEN matched THEN funded-committed END AS available,
  CASE WHEN matched THEN committed-settled END AS reserved,
  CASE WHEN matched THEN initiated-settled END AS in_flight,
  CASE WHEN matched THEN settled-returned END AS net_paid,
  CASE WHEN matched THEN returned END AS returned
FROM checked;
COMMIT;
