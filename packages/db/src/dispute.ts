import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { Adjustment, ScheduleCommand, type EmployeeAudit } from '@rez-claims/contracts';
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
// A case can escalate once, either before proposing an adjustment or
// after a decline. An authorization or no-change closure ends the decision path.
const successors: Record<string, string[]> = {
  OPEN: ['ESCALATE', 'PROPOSE', 'NO_CHANGE'],
  ESCALATE: ['PROPOSE', 'NO_CHANGE'],
  PROPOSE: ['DECLINE', 'AUTHORIZE'],
  DECLINE: ['ESCALATE', 'NO_CHANGE'],
};
const taskFields = { policy_hash: true, receipt_id: true, ordinal: true, evidence: true, revision: true } as const;

// Verify closed cases too. A no-change event must have the same ownership
// and evidence checks as an open dispute before the claim can move on.
export async function disputeHistory(tx: Prisma.TransactionClient, scopes: Scope[]) {
  const index = new Map(scopes.map(s => [s.receipt + '/' + s.ordinal, s]));
  const reviews = await tx.local_schedule_reviews.findMany({
    where: { outcome: 'DISPUTE', task: { receipt_id: { in: [...new Set(scopes.map(s => s.receipt))] } } },
    orderBy: { task: { revision: 'asc' } },
    include: {
      task: { select: taskFields },
      dispute_events: {
        orderBy: { sequence: 'asc' },
        include: { event: true, task: { select: taskFields } },
      },
    },
  });
  const active = new Map<string, (typeof reviews)[number]>();
  const invalid = new Set<string>();
  for (const review of reviews) {
    const key = review.task.receipt_id + '/' + review.task.ordinal;
    const scope = index.get(key);
    if (!scope) continue;
    const owner = (review.task.evidence as { owner?: string }).owner;
    const events = review.dispute_events;
    const first = events[0];
    let escalator: string | null = null;
    if (!owner || !review.confirmed || active.has(key) || !first?.deadline || !first.reason ||
        first.amount === null || first.task_id !== review.task_id || first.event_id !== review.event_id ||
        first.decision !== 'OPEN') invalid.add(key);
    for (const [i, e] of events.entries()) {
      const { task, event } = e;
      const evidence = task.evidence as Partial<Record<'owner'|'archive'|'organization'|'group'|'schedule', string>>;
      const prev = events[i - 1];
      if (e.decision === 'PROPOSE' || e.decision === 'AUTHORIZE') {
        const comparison = Adjustment.safeParse(e.adjustment).data;
        const saved = (task.evidence as { exposure?: { adjustment?: unknown } }).exposure;
        if (!comparison || comparison.kind === 'BALANCED' ||
            first?.amount !== BigInt(comparison.amount) ||
            !isDeepStrictEqual(saved?.adjustment, comparison) ||
            (e.decision === 'AUTHORIZE' && e.authorization_key !== createHash('sha256')
              .update(JSON.stringify([scope.organization, scope.group, comparison.original])).digest('hex')))
          invalid.add(key);
      }
      if ((prev && !successors[prev.decision]?.includes(e.decision)) ||
          e.sequence !== i + 1 || task.receipt_id !== scope.receipt || task.ordinal !== scope.ordinal ||
          task.revision < (prev?.task.revision ?? review.task.revision) || !evidence.schedule ||
          evidence.archive !== scope.archive || evidence.organization !== scope.organization ||
          evidence.group !== scope.group || evidence.owner !== owner ||
          event.entity !== 'schedule_task' || event.entity_id !== e.task_id ||
          event.actor !== owner || event.employee_role !== owner || !event.employee_id ||
          event.action !== (i ? 'DISPUTE_' + e.decision : 'DISPUTE') ||
          event.employee_id === escalator ||
          (e.decision === 'PROPOSE' && owner !== 'finance') ||
          (['AUTHORIZE','DECLINE'].includes(e.decision) &&
            (prev?.event.employee_id === event.employee_id || !isDeepStrictEqual(prev?.adjustment, e.adjustment))) ||
          (e.decision === 'AUTHORIZE' && prev?.task_id !== e.task_id))
        invalid.add(key);
      if (e.decision === 'ESCALATE') escalator = event.employee_id;
    }
    if (events.at(-1)?.decision !== 'NO_CHANGE') active.set(key, review);
  }
  return { active, invalid };
}

export async function activeDispute(tx: Prisma.TransactionClient, scope: Scope) {
  const { active, invalid } = await disputeHistory(tx, [scope]);
  if (invalid.size) throw Error('UNVERIFIED_DISPUTE');
  return active.get(scope.receipt + '/' + scope.ordinal) ?? null;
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
    !successors[current.dispute_events.at(-1)?.decision ?? '']?.includes(cmd.decision) ||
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
