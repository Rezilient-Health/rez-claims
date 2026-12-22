import { replyHistory, replyState, saveReply } from './mixedReplies.js';
import type { MixedCommand } from '@rez-claims/contracts';
import { createHash } from 'node:crypto';
import {
  MixedRequest,
  MixedWork,
  requestOwner,
  type EmployeeAudit,
  type MixedEligibility,
  type Operator,
  type SpecialistHold,
} from '@rez-claims/contracts';
import type { Prisma } from './generated/prisma/client.js';

export type Followup = { request: MixedCommand; employee: EmployeeAudit | undefined };
const savedRequest = MixedRequest.extend({ outcome: MixedWork.shape.outcome });
const specialist = (outcome: SpecialistHold['outcome']) =>
  outcome === 'Funding conflict' ? 'finance' : 'pricing';

export async function mixedWork(
  tx: Prisma.TransactionClient,
  receipt: string,
  claim: string,
  review: MixedEligibility,
  role: Operator | undefined,
  write?: Followup,
): Promise<{ work?: MixedWork; priorRequests?: MixedWork['requests'] } | undefined> {
  const match = MixedWork.shape.outcome.safeParse(review.outcome);
  // Verify the trail for every comparison, including read-only reviewers.
  // Visibility controls which entries can leave the transaction.
  const visible = role && ['pricing', 'finance', 'benefits', 'admin'].includes(role);
  const outcome = match.data;
  // Exclude UI permissions, include verified route and site revisions, dates and rate findings.
  const lines = review.lines.map(({ site, ...line }) => [line, site?.context, site?.comparison]);
  const fingerprint = createHash('sha256')
    .update(JSON.stringify([receipt, claim, outcome, lines]))
    .digest('hex');
  const rows = await tx.local_mixed_requests.findMany({ where: { claim_id: claim } });
  const events = await tx.audit_events.findMany({
    where: { entity: 'mixed_request', entity_id: claim },
    orderBy: { at: 'asc' },
  });
  if (rows.length !== events.length) throw Error('REQUEST_HISTORY');
  const requests: MixedWork['requests'] = [];
  const dates = [...new Set(review.lines.map((l) => l.date))].sort();
  const restore = await replyHistory(
    tx,
    claim,
    rows.map((r) => r.id),
  );
  for (const event of events) {
    const row = rows.find((r) => r.id === event.id);
    const result = savedRequest.safeParse(row?.evidence);
    if (!result.success) throw Error('REQUEST_HISTORY');
    const saved = result.data;
    const actor = specialist(saved.outcome);
    if (
      !row ||
      saved.receipt !== receipt ||
      saved.claim !== claim ||
      row.fingerprint !== saved.fingerprint ||
      event.actor !== actor ||
      event.action !== saved.action.toUpperCase() ||
      (event.employee_id ? event.employee_role !== event.actor : event.employee_role !== null)
    )
      throw Error('REQUEST_HISTORY');
    const entry: MixedWork['requests'][number] = {
      id: event.id,
      action: saved.action,
      at: event.at.toISOString(),
      by: actor,
      outcome: saved.outcome,
      current: saved.fingerprint === fingerprint,
      replies: [],
    };
    restore(entry, saved, dates);
    if (role === actor || role === requestOwner(saved.action)) requests.push(entry);
  }
  if (!visible || !role) {
    if (write) throw Error('STALE');
    return;
  }
  const historic = requests.length ? { priorRequests: requests } : {};
  if (!outcome || (role !== specialist(outcome) && role !== 'admin' && role !== 'benefits')) {
    if (write) throw Error('FORBIDDEN');
    return historic;
  }
  const by = specialist(outcome);
  const active = rows.find((row) => row.fingerprint === fingerprint);
  const current = requests.find((r) => r.current);
  const state = current && replyState(current);
  const team = state?.team ?? by;
  if (active && !current) {
    if (write) throw Error('FORBIDDEN');
    return historic;
  }
  const canRespond =
    !!state && team === role && ['review', 'respond', 'clarify'].includes(state.stage);
  if (role !== by && role !== team) {
    if (write) throw Error('FORBIDDEN');
    return historic;
  }
  const options: MixedWork['options'] = [];
  if (!active && role === by) {
    if (outcome === 'Funding conflict') options.push('verify_route', 'verify_site');
    else if (outcome === 'No dated route') options.push('verify_route');
    else {
      const holds = review.lines.map((l) => l.site?.comparison?.hold).filter(Boolean);
      if (holds.some((h) => h !== 'ZERO_PAY_REVIEW')) options.push('verify_rate');
      if (holds.includes('ZERO_PAY_REVIEW')) options.push('verify_policy');
    }
  }
  if (write) {
    const { request, employee } = write;
    if ('requestId' in request) {
      if (!current || !canRespond) throw Error('STALE');
      await saveReply(tx, current, { receipt, claim, fingerprint }, dates, role, request, employee);
    } else {
      if (
        request.receipt !== receipt ||
        request.claim !== claim ||
        request.fingerprint !== fingerprint ||
        !options.includes(request.action) ||
        (employee && employee.role !== role)
      )
        throw Error('STALE');
      const event = await tx.audit_events.create({
        data: {
          entity: 'mixed_request',
          entity_id: claim,
          actor: role,
          action: request.action.toUpperCase(),
          ...(employee && { employee_id: employee.employeeId, employee_role: employee.role }),
        },
      });
      await tx.local_mixed_requests.create({
        data: { id: event.id, claim_id: claim, fingerprint, evidence: { ...request, outcome } },
      });
    }
  }
  return {
    work: { team, outcome, fingerprint, options, requests, stage: state?.stage, canRespond, dates },
  };
}
