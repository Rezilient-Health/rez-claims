import type { Prisma } from './generated/prisma/client.js';
import { claimLedgerIssue, LocalLedger } from '@rez-claims/contracts';

// Read within the same repeatable snapshot as claims. Only disclose a claim
// link for a current member of this run, never the underlying posting key.
export async function localLedgers(tx: Prisma.TransactionClient, ids: string[]) {
  const result = new Map<string, LocalLedger>();
  if (!ids.length) return result;
  const [schema] = await tx.$queryRaw<{ ready: boolean }[]>`
    SELECT to_regclass('local_ledger_balances') IS NOT NULL
      AND to_regclass('local_funding_discrepancies') IS NOT NULL
      AND to_regclass('local_shortfall_discrepancies') IS NOT NULL
      AND to_regclass('local_payment_discrepancies') IS NOT NULL AS ready`;
  if (!schema?.ready) return result;
  const rows = await tx.$queryRaw<{ batch_id: string; ledger: unknown }[]>`
    SELECT b.batch_id, jsonb_build_object(
      'entries', b.entries, 'reconstructed', b.reconstructed,
      'balances', CASE WHEN b.matched THEN jsonb_build_object(
        'funded', b.funded, 'available', b.available, 'reserved', b.reserved,
        'inFlight', b.in_flight, 'netPaid', b.net_paid, 'returned', b.returned
      ) END,
      'issues', coalesce(issues.items, '[]'::jsonb)
    ) AS ledger
    FROM local_ledger_balances b
    LEFT JOIN (
      SELECT d.batch_id, jsonb_agg(jsonb_build_object(
        'kind', split_part(d.posting_key, ':', 1), 'claim', c.id
      ) || CASE
        WHEN p.kind='PAYMENT_SETTLED' AND p.bank_ref IS NULL
          THEN '{"gap":"SETTLEMENT_REFERENCE"}'::jsonb
        WHEN d.posting_key='FUNDING_RECEIVED:' || d.batch_id::text AND EXISTS (
          SELECT FROM local_events e JOIN local_claims member ON member.id=e.claim_id
          WHERE member.batch_id=d.batch_id AND e.action='FUNDING_SHORTFALL' AND e.actor_id IS NULL
        ) THEN '{"gap":"SHORTFALL_ACTOR"}'::jsonb
        ELSE '{}'::jsonb END ORDER BY d.posting_key) AS items
      FROM local_ledger_discrepancies d
      LEFT JOIN local_ledger_entries p ON p.batch_id=d.batch_id AND p.posting_key=d.posting_key
      LEFT JOIN local_claims c ON c.batch_id=d.batch_id
        AND c.id::text=split_part(d.posting_key, ':', 2)
      WHERE d.batch_id=ANY(${ids}::uuid[]) GROUP BY d.batch_id
    ) issues ON issues.batch_id=b.batch_id
    WHERE b.batch_id=ANY(${ids}::uuid[])`;
  for (const row of rows) result.set(row.batch_id, LocalLedger.parse(row.ledger));
  return result;
}

// Writers lock the batch first. Outbound preflight also checks before transport
// and repeats the check under the lock when recording publication.
export async function requireRunLedger(tx: Prisma.TransactionClient, batch: string) {
  const ledger = (await localLedgers(tx, [batch])).get(batch);
  if (!ledger?.balances || ledger.issues.length || ledger.reconstructed > ledger.entries)
    throw Error('LEDGER_CONFLICT');
  return ledger.balances;
}

// An 835 describes one claim. Keep an independent settlement deliverable
// when a different reservation group in the same run needs investigation.
export async function requireRemittanceLedger(tx: Prisma.TransactionClient, batch: string, claim: string) {
  const ledger = (await localLedgers(tx, [batch])).get(batch);
  if (claimLedgerIssue(ledger, claim)) throw Error('LEDGER_CONFLICT');
}
