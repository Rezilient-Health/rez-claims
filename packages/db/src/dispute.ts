import { isDeepStrictEqual } from 'node:util';
import { type Adjustment, ScheduleCommand, type EmployeeAudit } from '@rez-claims/contracts';
import type { Prisma } from './generated/prisma/client.js';

export type DisputeDecision = Extract<
  ScheduleCommand,
  { action: 'DISPUTE_DECISION' | 'ADJUSTMENT' }
>;
type Scope = {
  receipt: string;
  ordinal: number;
  organization: string;
  group: string;
  archive: string;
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
        AND: ['organization', 'group', 'archive'].map((key) => ({
          evidence: { path: [key], equals: scope[key as keyof Scope] },
        })),
      },
      dispute_events: { some: { decision: 'OPEN' }, none: { decision: 'NO_CHANGE' } },
    },
    orderBy: { task: { revision: 'asc' } },
    include: { task: { select: { evidence: true } }, dispute_events: { orderBy: { sequence: 'asc' }, include: { event: true } } },
  });
}
export async function decideDispute(
  tx: Prisma.TransactionClient,
  actor: EmployeeAudit,
  input: DisputeDecision,
  current: Awaited<ReturnType<typeof activeDispute>>,
  adjustment?: Adjustment,
  authorizationKey?: string,
) {
  const cmd = ScheduleCommand.parse(input);
  if (
    (cmd.action !== 'DISPUTE_DECISION' && cmd.action !== 'ADJUSTMENT') ||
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
  const events = current.dispute_events;
  const last = events.at(-1)!;
  const proposal = last.decision === 'PROPOSE';
  if (last.decision === 'AUTHORIZE') throw Error('STALE_REVIEW');
  if (cmd.action === 'ADJUSTMENT') {
    if (
      actor.role !== 'finance' ||
      !actor.employeeId ||
      (cmd.decision === 'PROPOSE'
        ? proposal ||
          !adjustment ||
          !authorizationKey ||
          adjustment.kind === 'BALANCED' ||
          BigInt(adjustment.amount) !== events[0]!.amount ||
          !['PAYMENT', 'REMITTANCE', 'RATE'].includes(events[0]!.reason ?? '')
        : !proposal || last.event.employee_id === actor.employeeId)
    )
      throw Error('REVIEW_NOT_ALLOWED');
    if (
      cmd.decision === 'AUTHORIZE' &&
      (!authorizationKey ||
        last.task_id !== cmd.taskId ||
        !isDeepStrictEqual(adjustment, last.adjustment) ||
        (await tx.local_schedule_steps.findFirst({
          where: { original_key: authorizationKey, step: { in: ['REVERSE', 'VOID_UNPAID'] } },
        })))
    )
      throw Error('STALE_REVIEW');
  } else if (proposal) throw Error('REVIEW_NOT_ALLOWED');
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
      ...(cmd.action === 'ADJUSTMENT'
        ? {
            adjustment:
              cmd.decision === 'DECLINE' ? (last.adjustment as Prisma.InputJsonValue) : adjustment!,
            ...(cmd.decision === 'AUTHORIZE' ? { authorization_key: authorizationKey! } : {}),
          }
        : {}),
      decision: cmd.decision,
      reference: cmd.reference,
    },
  });
}
