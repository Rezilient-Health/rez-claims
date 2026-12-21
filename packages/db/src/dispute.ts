import { ScheduleCommand, type EmployeeAudit } from '@rez-claims/contracts';
import type { Prisma } from './generated/prisma/client.js';

export type DisputeDecision = Extract<ScheduleCommand, { action: 'DISPUTE_DECISION' }>;
type Scope = {
  receipt: string;
  ordinal: number;
  organization: string;
  group: string;
  archive: string;
  owner: string;
};
// The schedule task transaction locks the receipt and revalidates the active
// revision. Retain the opening contract even when a newer schedule is active.
export async function activeDispute(tx: Prisma.TransactionClient, scope: Scope) {
  return tx.local_schedule_reviews.findFirst({
    where: {
      outcome: 'DISPUTE',
      task: {
        receipt_id: scope.receipt,
        ordinal: scope.ordinal,
        AND: ['organization', 'group', 'archive', 'owner'].map((key) => ({
          evidence: { path: [key], equals: scope[key as keyof Scope] },
        })),
      },
      dispute_events: { some: { decision: 'OPEN' }, none: { decision: 'NO_CHANGE' } },
    },
    include: { dispute_events: { orderBy: { sequence: 'asc' }, include: { event: true } } },
  });
}
export async function decideDispute(
  tx: Prisma.TransactionClient,
  actor: EmployeeAudit,
  input: DisputeDecision,
  current: Awaited<ReturnType<typeof activeDispute>>,
) {
  const cmd = ScheduleCommand.parse(input);
  if (
    cmd.action !== 'DISPUTE_DECISION' ||
    !current ||
    current.task_id !== cmd.requestId ||
    current.dispute_events.length !== cmd.sequence ||
    current.dispute_events.some((e) => e.reference === cmd.reference || e.decision === cmd.decision)
  )
    throw Error('STALE_REVIEW');
  if (
    current.dispute_events.some(
      (e) => e.decision === 'ESCALATE' && e.event.employee_id === actor.employeeId,
    )
  )
    throw Error('INDEPENDENT_REVIEW_REQUIRED');
  const event = await tx.audit_events.create({
    data: {
      actor: actor.role,
      employee_id: actor.employeeId,
      employee_role: actor.role,
      entity: 'schedule_task',
      entity_id: cmd.taskId,
      action: 'DISPUTE_' + cmd.decision,
    },
  });
  await tx.local_dispute_events.create({
    data: {
      event_id: event.id,
      task_id: cmd.taskId,
      request_id: cmd.requestId,
      sequence: cmd.sequence + 1,
      decision: cmd.decision,
      reference: cmd.reference,
    },
  });
}
