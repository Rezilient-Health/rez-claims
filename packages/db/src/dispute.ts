import { correctionEvidence, verifyCorrection } from './correctionAudit.js';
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
const referral = (decision: string) => decision === 'ESCALATE' || decision === 'APPEAL';
const successors: Record<string, string[]> = {
  OPEN: ['ESCALATE', 'APPEAL', 'PROPOSE', 'NO_CHANGE'],
  APPEAL: ['PROPOSE', 'NO_CHANGE'],
  ESCALATE: ['PROPOSE', 'NO_CHANGE'],
  PROPOSE: ['DECLINE', 'AUTHORIZE'],
  DECLINE: ['ESCALATE', 'APPEAL', 'NO_CHANGE'],
};


// Verify closed cases too. A no-change event must have the same ownership
// and evidence checks as an open dispute before the claim can move on.
export async function disputeHistory(tx: Prisma.TransactionClient, scopes: Scope[]) {
  const index = new Map(scopes.map(s => [s.receipt + '/' + s.ordinal, s]));
  const reviews = await tx.local_schedule_reviews.findMany({
    where: { outcome: 'DISPUTE', task: { receipt_id: { in: [...new Set(scopes.map(s => s.receipt))] } } },
    orderBy: { task: { revision: 'asc' } },
    include: correctionEvidence,
  });
  const authorized = reviews.filter(r => r.dispute_events.some(e => e.decision === 'AUTHORIZE'));
  // Read historical policies once for the batch, including earlier revisions.
  const policies = authorized.length ? await tx.local_schedule_policies.findMany({
    where: {
      organization: { in: [...new Set(scopes.map(s => s.organization))] },
      employer_group: { in: [...new Set(scopes.map(s => s.group))] },
      revision: { in: [...new Set(authorized.flatMap(r =>
        r.dispute_events.map(e => e.task.policy_revision)))] },
    },
    select: { organization: true, employer_group: true, revision: true, policy_hash: true },
  }) : [];
  const active = new Map<string, (typeof reviews)[number]>();
  const invalid = new Set<string>();
  // An audit event can survive a partial restore without its result. Never
  // offer a second confirmation just because the result row is missing.
  // Include every requested receipt. The missing result can be the opening
  // itself or a decline that would otherwise expose the proposal again.
  if (scopes.length) {
    const receipts = [...new Set(scopes.map(s => s.receipt))];
    const orphans = await tx.$queryRaw<Array<{ claim: string }>>`
      SELECT t.receipt_id::text || '/' || t.ordinal AS claim
      FROM local_schedule_tasks t JOIN audit_events a
        ON a.entity = 'schedule_task' AND a.entity_id = t.id
      WHERE t.receipt_id = ANY(${receipts}::uuid[])
        AND ((a.action IN ('DISPUTE','DISPUTE_ESCALATE','DISPUTE_APPEAL','DISPUTE_NO_CHANGE',
          'DISPUTE_PROPOSE','DISPUTE_AUTHORIZE','DISPUTE_DECLINE') AND NOT EXISTS (
          SELECT 1 FROM local_dispute_events d
          JOIN local_schedule_reviews r ON r.task_id = d.request_id AND r.outcome = 'DISPUTE'
          JOIN local_schedule_tasks origin ON origin.id = r.task_id
          WHERE d.event_id = a.id AND d.task_id = t.id
            AND origin.receipt_id = t.receipt_id AND origin.ordinal = t.ordinal
        )) OR (a.action = 'CONFIRM_POSTING' AND NOT EXISTS (
          SELECT 1 FROM local_posting_confirmations pc WHERE pc.event_id = a.id AND pc.task_id = t.id
        )) OR (a.action = 'STAGE_CORRECTION' AND NOT EXISTS (
          SELECT 1 FROM local_correction_chains c JOIN local_dispute_events d
            ON d.event_id = c.authorization_id WHERE c.event_id = a.id AND d.task_id = t.id
        )))`;
    for (const row of orphans) if (index.has(row.claim)) invalid.add(row.claim);
  }
  for (const review of reviews) {
    const key = review.task.receipt_id + '/' + review.task.ordinal;
    const scope = index.get(key);
    if (!scope) continue;
    const owner = (review.task.evidence as { owner?: string }).owner;
    const events = review.dispute_events;
    if (events.some(e => e.correction_chain || e.posting_confirmation)) {
      try {
        verifyCorrection(review, scope, policies.filter(p =>
          p.organization === scope.organization && p.employer_group === scope.group));
      } catch {
        invalid.add(key);
      }
    }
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
      if (referral(e.decision)) {
        if (escalator) invalid.add(key);
        escalator = event.employee_id;
      }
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
    current.dispute_events.some((e) => e.reference === cmd.reference || e.decision === cmd.decision ||
      (referral(e.decision) && referral(cmd.decision)))
  )
    throw Error('STALE_REVIEW');
  if (
    current.dispute_events.some(
      (e) => referral(e.decision) && e.event.employee_id === actor.employeeId,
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
