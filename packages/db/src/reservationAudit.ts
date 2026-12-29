import { Prisma } from './generated/prisma/client.js';
import { syntheticApprover, syntheticPreparer } from '@rez-claims/domain';

// The exception is recorded atomically with a single sandbox reservation.
export const sandboxSigner = Prisma.sql`SELECT op.employee_id FROM audit_events op
  WHERE op.entity='sandbox_operator' AND op.entity_id=c.id AND op.employee_role='finance'
    AND op.action='STRIPE_SINGLE_OPERATOR' AND op.actor=c.payment_connection::text
    AND r.evidence_ref IS NULL AND NOT EXISTS (
      SELECT FROM local_batches lb WHERE lb.id=c.batch_id AND lb.s3_demo)`;

// Shared by the bank and the group checks. c, a and r are the claim,
// approval and reservation. Audit timestamps can differ from journal times.
export const reservationAudit = Prisma.sql`
  (c.claim_state='APPROVED') = (a.id IS NOT NULL)
  AND (r.id IS NOT NULL) = (c.payment_state IN ('RESERVED','INITIATED','SETTLED','RECONCILED'))
  AND (a.id IS NULL OR (a.actor='simulated reviewer' AND a.actor_id=${syntheticPreparer}::uuid
    AND a.revision<=c.version))
  AND (r.id IS NULL OR (r.actor='simulated approver' AND r.actor_id=${syntheticApprover}::uuid
    AND a.consumed_at IS NOT NULL AND a.amount>0 AND a.amount=r.amount
    AND to_jsonb(a.amount)=c.review->'total'
    AND a.revision>=0 AND a.revision<r.revision AND r.revision<=c.version))
  AND (
    SELECT count(*)=num_nonnulls(a.id,r.id)
      AND count(DISTINCT t.action)=count(*)
      AND (count(*)=0 OR bool_and((CASE t.action
        WHEN 'APPROVE' THEN a.id IS NOT NULL AND t.actor=a.actor
          AND t.employee_role IS NOT DISTINCT FROM
            CASE WHEN t.employee_id IS NOT NULL THEN 'reviewer' END
        WHEN 'RESERVE' THEN r.id IS NOT NULL AND t.actor=r.actor
          AND t.employee_role IS NOT DISTINCT FROM
            CASE WHEN t.employee_id IS NOT NULL THEN 'finance' END
          AND (r.evidence_ref IS NULL OR EXISTS (
            SELECT FROM audit_events g WHERE g.entity='local_operations'
              AND g.entity_id=r.evidence_ref AND g.action='GROUP_RESERVED'
              AND g.employee_id IS NOT DISTINCT FROM t.employee_id
              AND g.employee_role IS NOT DISTINCT FROM t.employee_role))
        END) IS TRUE))
      AND (count(employee_id)=0 OR count(DISTINCT employee_id)=count(*) OR
        (count(*)=2 AND count(employee_id)=2 AND bool_and(employee_id IN (${sandboxSigner}))))
    FROM audit_events t
    WHERE t.entity='local_claim' AND t.entity_id=c.id AND t.action IN ('APPROVE','RESERVE')
  )`;
