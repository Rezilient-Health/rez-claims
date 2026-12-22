import {
  MixedReply,
  requestOwner,
  type MixedWork,
  type MixedStage,
  type EmployeeAudit,
} from '@rez-claims/contracts';
import type { Prisma } from './generated/prisma/client.js';
type Request = MixedWork['requests'][number];
type Team = MixedWork['team'];
type State = { stage: MixedStage; team: Team };
export function replyState(request: Request): State {
  const recipient = requestOwner(request.action);
  const latest = request.replies.at(-1)?.decision;
  if (!latest) return { stage: 'respond', team: recipient };
  if (latest.action === 'clarify_reply') return { stage: 'clarify', team: recipient };
  if (latest.action === 'record_reply') return { stage: 'review', team: request.by };
  const prior = request.replies.at(-2)?.decision;
  if (
    latest.action === 'accept_reply' &&
    prior?.action === 'record_reply' &&
    prior.finding === 'correction'
  )
    return { stage: 'correct', team: recipient };
  return { stage: 'manual', team: request.by };
}
function check(
  request: Request,
  original: { claim: string; receipt: string; fingerprint: string },
  role: string,
  decision: MixedReply,
  dates: string[],
  day: string,
) {
  const state = replyState(request);
  if (
    state.team !== role ||
    decision.requestId !== request.id ||
    decision.claim !== original.claim ||
    decision.receipt !== original.receipt ||
    decision.fingerprint !== original.fingerprint ||
    decision.revision !== request.replies.length
  )
    throw Error('STALE');
  if (decision.action === 'record_reply') {
    if (
      !['respond', 'clarify'].includes(state.stage) ||
      decision.start > decision.end ||
      decision.received > day
    )
      throw Error('STALE');
    return;
  }
  if (!['review', 'respond', 'clarify'].includes(state.stage)) throw Error('STALE');
  const last = request.replies.at(-1)?.decision;
  if (state.stage !== 'review' || last?.action !== 'record_reply') throw Error('STALE');
  if (
    decision.action === 'accept_reply' &&
    (last.finding === 'inconclusive' || dates.some((d) => d < last.start || d > last.end))
  )
    throw Error('STALE');
}
export async function replyHistory(tx: Prisma.TransactionClient, claim: string, ids: string[]) {
  const rows = await tx.local_mixed_replies.findMany({
    where: { request_id: { in: ids } },
    orderBy: { revision: 'asc' },
  });
  const audit = await tx.audit_events.findMany({
    where: { entity: 'mixed_reply', entity_id: claim },
  });
  if (rows.length !== audit.length) throw Error('REPLY_HISTORY');
  return (
    request: Request,
    original: { claim: string; receipt: string; fingerprint: string },
    dates: string[],
  ) => {
    for (const row of rows.filter((r) => r.request_id === request.id)) {
      const parsed = MixedReply.safeParse(row.evidence);
      if (!parsed.success) throw Error('REPLY_HISTORY');
      const decision = parsed.data;
      const event = audit.find((e) => e.id === row.id);
      if (
        !event ||
        row.revision !== decision.revision + 1 ||
        event.action !== decision.action.toUpperCase() ||
        (event.employee_id ? event.employee_role !== event.actor : event.employee_role !== null)
      )
        throw Error('REPLY_HISTORY');
      const at = event.at.toISOString();
      try {
        check(request, original, event.actor, decision, dates, at.slice(0, 10));
      } catch (error) {
        if (error instanceof Error && error.message === 'STALE') throw Error('REPLY_HISTORY');
        throw error;
      }
      request.replies.push({ id: event.id, by: replyState(request).team, at, decision });
    }
  };
}
export async function saveReply(
  tx: Prisma.TransactionClient,
  request: Request,
  original: { claim: string; receipt: string; fingerprint: string },
  dates: string[],
  role: string,
  decision: MixedReply,
  employee?: EmployeeAudit,
) {
  if (!request.current || (employee && employee.role !== role)) throw Error('STALE');
  check(request, original, role, decision, dates, new Date().toISOString().slice(0, 10));
  const event = await tx.audit_events.create({
    data: {
      entity: 'mixed_reply',
      entity_id: original.claim,
      actor: role,
      action: decision.action.toUpperCase(),
      ...(employee && { employee_id: employee.employeeId, employee_role: employee.role }),
    },
  });
  await tx.local_mixed_replies.create({
    data: {
      id: event.id,
      request_id: request.id,
      revision: decision.revision + 1,
      evidence: decision,
    },
  });
}
