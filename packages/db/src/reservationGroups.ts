import { reservationAudit } from './reservationAudit.js';
import { Prisma } from './generated/prisma/client.js';
import { syntheticApprover, syntheticPreparer } from '@rez-claims/domain';

import type { LocalRuns } from '@rez-claims/contracts';
type Member = NonNullable<LocalRuns[number]['reservationGroups']>[number]['items'][number];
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
function groupQuery(batch?: string) {
  return Prisma.sql`
 WITH traces AS (
   SELECT batch_id,trace FROM local_reservation_groups ${batch ? Prisma.sql`WHERE batch_id=${batch}::uuid` : Prisma.empty}
   UNION
   SELECT c.batch_id,e.evidence_ref FROM local_events e JOIN local_claims c ON c.id=e.claim_id
   WHERE e.action='RESERVE' AND e.evidence_ref IS NOT NULL ${batch ? Prisma.sql`AND c.batch_id=${batch}::uuid` : Prisma.empty}
 )
 SELECT t.batch_id,t.trace, g.total,
   COALESCE(g.items,'[]'::jsonb) AS items,
   ARRAY(SELECT claim_id::text FROM local_events e JOIN local_claims c ON c.id=e.claim_id WHERE c.batch_id=t.batch_id AND action='RESERVE' AND evidence_ref=t.trace ORDER BY 1) AS observed,
   COALESCE(
     g.trace IS NOT NULL AND
     (SELECT count(*)=1 AND bool_and(actor='simulated approver') FROM audit_events WHERE entity='local_operations' AND entity_id=t.trace
       AND action='GROUP_RESERVED') AND
     (SELECT count(*) FROM local_events WHERE action='RESERVE' AND evidence_ref=t.trace)=jsonb_array_length(g.items) AND
     (SELECT count(DISTINCT item->>'id') FROM jsonb_array_elements(g.items) item)=jsonb_array_length(g.items) AND
     (SELECT sum((item->>'amount')::int) FROM jsonb_array_elements(g.items) item)=g.total AND
     NOT EXISTS (
       SELECT 1 FROM jsonb_array_elements(g.items) item
       LEFT JOIN local_claims c ON c.id=(item->>'id')::uuid AND c.batch_id=g.batch_id
       LEFT JOIN local_events a ON a.claim_id=c.id AND a.action='APPROVE'
       LEFT JOIN local_events r ON r.claim_id=c.id AND r.action='RESERVE'
       WHERE ((${reservationAudit}) AND c.claim_state='APPROVED' AND c.payment_state IN ('RESERVED','INITIATED','SETTLED','RECONCILED')
         AND c.review->'total'=item->'amount' AND a.consumed_at IS NOT NULL
         AND a.actor_id=${syntheticPreparer}::uuid AND r.actor_id=${syntheticApprover}::uuid
         AND r.evidence_ref=t.trace AND r.revision=(item->>'version')::int+1
         AND a.revision<r.revision AND a.amount=r.amount AND r.amount=(item->>'amount')::int) IS NOT TRUE
     ),false) AS verified
 FROM traces t LEFT JOIN local_reservation_groups g ON g.trace=t.trace AND g.batch_id=t.batch_id`;
}

export async function reservationGroups(tx: Prisma.TransactionClient, batch: string) {
  const rows=await tx.$queryRaw<(Result & {selected:boolean;released:boolean})[]>`
    SELECT trace,total,items,observed,verified AND
      (SELECT count(*)=0 OR (count(*)=1 AND bool_and(
        e.actor='simulated finance' AND
        ((e.employee_id IS NULL AND e.employee_role IS NULL) OR
         (e.employee_id IS NOT NULL AND e.employee_role IS NOT DISTINCT FROM 'finance'))))
       FROM audit_events e WHERE e.entity='local_operations' AND e.entity_id=checks.trace
        AND e.action='GROUP_RELEASE_AUTHORIZED') AS verified,
      EXISTS(SELECT FROM jsonb_array_elements(items) i WHERE i ? 'terms') AS selected,
      EXISTS(SELECT FROM audit_events e WHERE e.entity='local_operations' AND e.entity_id=checks.trace AND e.action='GROUP_RELEASE_AUTHORIZED') AS released
    FROM (${groupQuery(batch)}) checks ORDER BY trace`;
  return rows.map(({selected,released,...row})=>selected ? {...row,release: released?'AUTHORIZED' as const:'REQUIRED' as const}:row);
}

// Both the recorded list and the observed events can identify a blocked claim.
// Collapse duplicate traces so one claim occupies one queue row.
export const blockedReservations = Prisma.sql`
 SELECT batch_id, affected.id::uuid AS claim_id, bool_or(total IS NULL) AS missing_approval
 FROM (${groupQuery()}) checks
 CROSS JOIN LATERAL unnest(observed || ARRAY(SELECT item->>'id' FROM jsonb_array_elements(items) item)) AS affected(id)
 WHERE NOT verified GROUP BY batch_id, affected.id::uuid`;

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
