BEGIN;
-- One immutable allocation per reservation. Keep the original journal as the
-- only source of money, event times, and lifecycle transitions.
CREATE TABLE local_transaction_owners (
  reservation text PRIMARY KEY REFERENCES local_ledger_entries(posting_key),
  receipt uuid NOT NULL REFERENCES inbound_files(receipt_id),
  schedule uuid NOT NULL REFERENCES fee_schedules(id),
  connection uuid,
  adapter text NOT NULL CHECK (adapter IN ('sandbox-bank','sandbox-alternate','stripe-connect-test','local','test-route')),
  organization text,
  employer_group text,
  employer_name text,
  payer text,
  attribution text NOT NULL CHECK (attribution IN ('route','historical-route','coverage','unknown')),
  CHECK (reservation LIKE 'PAYMENT_RESERVED:%'),
  CHECK ((attribution IN ('route','historical-route')) = (organization IS NOT NULL)),
  CHECK (attribution NOT IN ('route','historical-route') OR connection IS NOT NULL),
  CHECK (attribution <> 'coverage' OR employer_group IS NOT NULL),
  CHECK (payer IS NULL OR attribution IN ('route','historical-route')),
  CHECK (attribution <> 'unknown' OR (employer_group IS NULL AND employer_name IS NULL))
);
CREATE FUNCTION check_transaction_owner() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM local_ledger_entries l JOIN local_claims c ON c.id=l.claim_id
    WHERE l.posting_key=NEW.reservation AND l.kind='PAYMENT_RESERVED'
      AND c.receipt_id=NEW.receipt AND c.batch_id=l.batch_id
      AND c.payment_connection IS NOT DISTINCT FROM NEW.connection
      AND c.review->>'schedule'=NEW.schedule::text
  ) THEN RAISE EXCEPTION 'Invalid reservation context'; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER check_transaction_owner BEFORE INSERT ON local_transaction_owners
 FOR EACH ROW EXECUTE FUNCTION check_transaction_owner();
CREATE TRIGGER preserve_transaction_owner BEFORE UPDATE OR DELETE ON local_transaction_owners
 FOR EACH ROW EXECUTE FUNCTION preserve_payment_setup();
CREATE TRIGGER preserve_all_transaction_owners BEFORE TRUNCATE ON local_transaction_owners
 FOR EACH STATEMENT EXECUTE FUNCTION preserve_payment_setup();
CREATE INDEX transaction_owner_group ON local_transaction_owners(organization,employer_group);
-- Recover only a claim-specific Stripe reservation with matching records
-- written by the same transaction. xmin is an additional exclusion check
-- during this migration only and is never persisted as a business key.
INSERT INTO local_transaction_owners
  (reservation, receipt, schedule, connection, adapter, organization, employer_group, payer, attribution)
SELECT l.posting_key,c.receipt_id,s.id,c.payment_connection,'stripe-connect-test',
       a.organization,a.employer_group,a.payer,'historical-route'
FROM local_ledger_entries l
JOIN local_claims c ON c.id=l.claim_id AND c.batch_id=l.batch_id
JOIN fee_schedules s ON s.id::text=c.review->>'schedule'
JOIN sandbox_payment_bindings b ON b.id=c.payment_connection AND b.account=c.batch_id
JOIN sandbox_payer_batches p ON p.batch=c.batch_id
JOIN sandbox_payer_accounts a ON a.platform_hash=p.platform_hash
JOIN local_events e ON e.id=l.source_event AND e.claim_id=c.id AND e.action='RESERVE'
WHERE l.kind='PAYMENT_RESERVED' AND NOT l.reconstructed AND l.source_at=e.at::timestamptz(3) AND l.amount_cents=e.amount
 AND NOT EXISTS (SELECT 1 FROM local_ledger_discrepancies d WHERE d.batch_id=c.batch_id)
 AND 1=(SELECT count(*) FROM audit_events op
        JOIN audit_events r ON r.entity='local_claim' AND r.entity_id=c.id AND r.action='RESERVE'
          AND r.employee_id=op.employee_id AND r.at>=l.source_at AND r.xmin=l.xmin AND r.employee_role='finance'
        WHERE op.entity='sandbox_operator' AND op.entity_id=c.id AND op.actor=b.id::text
          AND op.action='STRIPE_SINGLE_OPERATOR' AND op.at<=l.source_at AND op.xmin=l.xmin AND op.employee_role='finance')
 AND b.id=(SELECT step.connection FROM sandbox_payment_steps step
           WHERE step.account=c.batch_id AND step.result='selected' AND step.created_at<=l.source_at
           ORDER BY step.revision DESC LIMIT 1);
COMMIT;
