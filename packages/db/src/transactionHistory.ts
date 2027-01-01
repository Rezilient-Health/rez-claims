import type { Prisma } from './generated/prisma/client.js';
import type { Overview } from '@rez-claims/contracts';

type Tx = Prisma.TransactionClient;
type Entry = NonNullable<Overview['transactions']>[number];

export async function transactionHistory(tx: Tx) {
  const records = await tx.$queryRaw<(Omit<Entry, 'processedAt'> & { processedAt: Date })[]>`
    SELECT p.source_event AS id, p.claim_id AS claim, p.batch_id AS batch,
      o.receipt, o.schedule, o.adapter, o.connection, rem.id AS remittance, p.kind, p.amount_cents AS cents, p.source_at AS "processedAt",
      p.reconstructed, p.bank_ref AS "bankReference",
      o.organization, o.employer_group AS "groupId", o.employer_name AS "groupName",
      o.payer, coalesce(o.attribution,'legacy') AS attribution,
      (o.reservation IS NOT NULL AND (o.connection IS DISTINCT FROM c.payment_connection OR o.receipt<>c.receipt_id OR o.schedule::text IS DISTINCT FROM c.review->>'schedule')) AS discrepancy
    FROM local_ledger_entries p
    JOIN local_claims c ON c.id=p.claim_id
    LEFT JOIN local_documents rem ON rem.claim_id=p.claim_id AND rem.kind='835'
    LEFT JOIN local_transaction_owners o ON o.reservation='PAYMENT_RESERVED:' || p.claim_id::text
    WHERE p.kind IN ('PAYMENT_RESERVED','PAYMENT_INITIATED','PAYMENT_SETTLED','PAYMENT_RETURNED')
    ORDER BY p.source_at DESC, p.posting_key DESC`;
  return records.map((r) => ({ ...r, processedAt: r.processedAt.toISOString() }));
}
