import type { Prisma } from './generated/prisma/client.js';
import { syntheticApprover, syntheticPreparer } from '@rez-claims/domain';

type Member = { id: string; version: number; amount: number };
export async function recordGroup(
  tx: Prisma.TransactionClient,
  batch: string,
  trace: string,
  total: number,
  items: Member[],
) {
  await tx.local_reservation_groups.create({ data: { batch_id: batch, trace, total, items } });
}

type Result = {
  trace: string;
  total: number | null;
  items: Member[];
  observed: string[];
  verified: boolean;
};
// Include traces found only on events (legacy or unexpected) as well as groups
// whose events lost their trace. Check for extra members across batch boundaries.
export async function reservationGroups(tx: Prisma.TransactionClient, batch: string) {
  return tx.$queryRaw<Result[]>`
 WITH traces AS (
   SELECT trace FROM local_reservation_groups WHERE batch_id=${batch}::uuid
   UNION
   SELECT e.evidence_ref FROM local_events e JOIN local_claims c ON c.id=e.claim_id
   WHERE c.batch_id=${batch}::uuid AND e.action='RESERVE' AND e.evidence_ref IS NOT NULL
 )
 SELECT t.trace, g.total,
   COALESCE(g.items,'[]'::jsonb) AS items,
   ARRAY(SELECT claim_id::text FROM local_events e JOIN local_claims c ON c.id=e.claim_id WHERE c.batch_id=${batch}::uuid AND action='RESERVE' AND evidence_ref=t.trace ORDER BY 1) AS observed,
   COALESCE(
     g.trace IS NOT NULL AND
     (SELECT count(*) FROM audit_events WHERE entity='local_operations' AND entity_id=t.trace
       AND action='GROUP_RESERVED' AND actor='simulated approver')=1 AND
     (SELECT count(*) FROM local_events WHERE action='RESERVE' AND evidence_ref=t.trace)=jsonb_array_length(g.items) AND
     (SELECT count(DISTINCT item->>'id') FROM jsonb_array_elements(g.items) item)=jsonb_array_length(g.items) AND
     (SELECT sum((item->>'amount')::int) FROM jsonb_array_elements(g.items) item)=g.total AND
     NOT EXISTS (
       SELECT 1 FROM jsonb_array_elements(g.items) item
       LEFT JOIN local_claims c ON c.id=(item->>'id')::uuid AND c.batch_id=g.batch_id
       LEFT JOIN local_events a ON a.claim_id=c.id AND a.action='APPROVE'
       LEFT JOIN local_events r ON r.claim_id=c.id AND r.action='RESERVE'
       WHERE (c.claim_state='APPROVED' AND c.payment_state IN ('RESERVED','INITIATED','SETTLED','RECONCILED')
         AND c.review->'total'=item->'amount' AND a.consumed_at IS NOT NULL
         AND a.actor_id=${syntheticPreparer}::uuid AND r.actor_id=${syntheticApprover}::uuid
         AND r.evidence_ref=t.trace AND r.revision=(item->>'version')::int+1
         AND a.revision<r.revision AND a.amount=r.amount AND r.amount=(item->>'amount')::int) IS NOT TRUE
     ),false) AS verified
 FROM traces t LEFT JOIN local_reservation_groups g ON g.trace=t.trace AND g.batch_id=${batch}::uuid
 ORDER BY t.trace`;
}

export async function verifyGroup(tx: Prisma.TransactionClient, batch: string, claim?: string) {
  const groups = await reservationGroups(tx, batch);
  if (
    groups.some(
      (g) =>
        !g.verified &&
        (!claim || g.items.some((i) => i.id === claim) || g.observed.includes(claim)),
    )
  )
    throw Error('INVALID_GROUP_TRACE');
}
