import { payerPosition, type FundingPolicy, type PayerObligation } from '@rez-claims/domain';
import type { Prisma } from './generated/prisma/client.js';

type Tx = Prisma.TransactionClient;
type Balance = { cash: number; observed: number; transfers: number };

// Serialize commitments across all runs sharing this funding source. Do not hold
// this lock across a network call. A concurrent transfer invalidates the read.
export async function lockPayer(tx: Tx, key: string) {
  await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${key}, 1890))`;
}

export async function transferCount(tx: Tx, key: string) {
  const [row] = await tx.$queryRaw<{count:number}[]>`
    SELECT count(*)::int AS count FROM sandbox_payout_events e
    JOIN local_claims c ON c.id=e.claim_id JOIN sandbox_payer_batches b ON b.batch=c.batch_id
    WHERE b.platform_hash=${key} AND e.stage='transferred'`;
  if (!row) throw Error('BANK_MISMATCH');
  return row.count;
}

export async function readPosition(tx: Tx, key: string, sample: Balance, policy: FundingPolicy,
  demand: number, fixture: (batch:string, connection:string)=>boolean, rejected?:string) {
  const rows = await tx.$queryRaw<{
    id:string; batch:string; connection:string; amount:number|null; payment:string;
    sent:boolean; transferred:boolean; failed:boolean; returned:boolean
  }[]>`
    SELECT c.id, b.batch, c.payment_connection AS connection, r.amount, c.payment_state AS payment,
      EXISTS(SELECT FROM sandbox_payout_events e WHERE e.claim_id=c.id AND e.stage='sending')
      AND NOT EXISTS(SELECT FROM sandbox_transfer_recovery t WHERE t.claim_id=c.id
        AND t.connection=c.payment_connection AND t.stage='rejected' AND NOT EXISTS
          (SELECT FROM sandbox_transfer_recovery x WHERE x.claim_id=c.id AND x.stage='retrying')) AS sent,
      EXISTS(SELECT FROM sandbox_payout_events e WHERE e.claim_id=c.id AND e.stage='transferred') AS transferred,
      EXISTS(SELECT FROM sandbox_payout_events e WHERE e.claim_id=c.id AND e.stage IN ('failed','canceled')) AS failed,
      EXISTS(SELECT FROM local_events e WHERE e.claim_id=c.id AND e.action='PAYMENT_RETURNED') AS returned
    FROM sandbox_payer_batches b JOIN local_claims c ON c.batch_id=b.batch
    LEFT JOIN local_events r ON r.claim_id=c.id AND r.action='RESERVE'
    WHERE b.platform_hash=${key} AND c.payment_connection IS NOT NULL`;
  const obligations: PayerObligation[] = [];
  for (const r of rows) {
    if (fixture(r.batch,r.connection)) continue;
    if (!r.amount) throw Error('BANK_MISMATCH');
    const state = r.returned ? 'returned' : r.failed ? 'unknown' :
      r.transferred ? (['SETTLED','RECONCILED'].includes(r.payment) ? 'settled' : 'committed') :
      r.sent || r.payment !== 'RESERVED' ? 'unknown' : 'reserved';
    obligations.push({account:key,claim:r.id,cents:r.amount,state});
  }
  const [deposit] = await tx.$queryRaw<{pending:bigint; first:boolean}[]>`
    SELECT COALESCE(sum(f.cents) FILTER (WHERE f.stage='requested' AND NOT EXISTS
      (SELECT FROM sandbox_funding_events d WHERE d.claim_id=f.claim_id AND d.stage='confirmed')),0) AS pending,
      count(*)=0 AS first
    FROM sandbox_funding_events f JOIN local_claims c ON c.id=f.claim_id
    JOIN sandbox_payer_batches b ON b.batch=c.batch_id WHERE b.platform_hash=${key}`;
  if (!deposit) throw Error('BANK_MISMATCH');
  const [refresh] = await tx.$queryRaw<{pending:bigint; first:boolean; disputed:boolean}[]>`
    SELECT COALESCE(sum(r.cents) FILTER (WHERE e.stage='sending' AND r.id IS DISTINCT FROM ${rejected??null}::uuid AND COALESCE(d.cleared,false)=false),0)::bigint AS pending,
      count(*) FILTER (WHERE e.stage='confirmed')=0 AS first,
      COALESCE(bool_or(d.disputed),false) AS disputed
    FROM sandbox_payer_refresh r JOIN sandbox_refresh_events e ON e.request=r.id
    LEFT JOIN LATERAL (SELECT cleared,disputed FROM sandbox_deposit_evidence
      WHERE request=r.id ORDER BY seq DESC LIMIT 1) d ON true
    WHERE r.platform_hash=${key}`;
  if (!refresh) throw Error('BANK_MISMATCH');
  const position = payerPosition({account:key, cash:sample.cash, observed:sample.observed, now:Date.now(),
    obligations, pending:Number(deposit.pending+refresh.pending), firstDeposit:deposit.first && refresh.first, demand, policy});
  if (sample.transfers !== await transferCount(tx,key)) return null;
  return refresh.disputed ? {...position,available:null,shortage:null,request:null,due:null} : position;
}
