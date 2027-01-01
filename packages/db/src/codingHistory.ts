import { isDeepStrictEqual } from 'node:util';
import type { Submission } from '@rez-claims/x12';
import { codingRoutes, rejectedMapping, type MappingEvidence } from '@rez-claims/contracts';
import type { Prisma } from './generated/prisma/client.js';

type Scope = { receipt: string; ordinal: number; archive: string; assignmentHash: string | undefined; submitted?: Submission };
type Evidence = MappingEvidence & {
  archive: string; assignmentHash: string; organization: string; group: string;
  owner: string; form: string; lines: unknown; rateEvidence?: ReturnType<typeof submittedRateFields>;
  gate: MappingEvidence['gate'] & { status: string; line?: string };
};
// Only the selected archive and command paths read the original 837. Never
// use the latest fee schedule to reconstruct what the provider submitted.
export function submittedRateFields(item: Submission, line: Submission['lines'][number]) {
  return {
    line: line.number,
    service: line.code,
    modifiers: line.modifiers,
    date: line.dates[0]!.replace(/^(....)(..)(..)$/, '$1-$2-$3'),
    location: item.form === '837P' ? line.pos : item.facility,
    setting: item.form === '837P' ? 'PROFESSIONAL' : 'OUTPATIENT',
  };
}

export function matchesSubmission(proof: Evidence, item: Submission) {
  const rate = proof.rateEvidence;
  if (!rate || item.form !== proof.form || item.frequency !== '1' ||
      !(item.form === '837P' || (item.form === '837I' && item.facility === '13'))) return false;
  const matches = item.lines.filter(l => l.number === rate.line);
  const line = matches[0];
  if (matches.length !== 1 || !line?.dates[0]) return false;
  const { service, modifiers, date, location, setting } = rate;
  return isDeepStrictEqual({line: rate.line, service, modifiers, date, location, setting},
    submittedRateFields(item, line)) && isDeepStrictEqual(proof.lines, item.lines.map(l => ({
      line: l.number, billedCents: l.cents, units: l.units, dates: l.dates,
    })));
}

type Signature = {
  actor: string; employee_id: string | null; employee_role: string | null;
  entity: string; entity_id: string; action: string; at: Date;
};

function signed(a: Signature, task: string, action: string) {
  return a.entity === 'schedule_task' && a.entity_id === task && a.action === action &&
    a.actor === 'pricing' && a.employee_role === 'pricing' && !!a.employee_id;
}

// Rebuild the chain from the original request. A restored CLOSED row alone
// cannot release a coding hold. Use the same check for reads and writes.
export async function invalidCodingHistory(
  tx: Prisma.TransactionClient,
  policy: { organization: string; group: string },
  scopes: Scope[],
) {
  const indexed = new Map(scopes.map(s => [s.receipt + '/' + s.ordinal, s]));
  const invalid = new Set<string>();
  if (!indexed.size) return invalid;
  const receipts = [...new Set(scopes.map(s => s.receipt))];
  // An incomplete restore can also leave the signature without its response.
  const orphans = await tx.$queryRaw<{ claim: string }[]>`
    SELECT DISTINCT t.receipt_id::text || '/' || t.ordinal AS claim
    FROM local_schedule_tasks t
    JOIN audit_events a ON a.entity='schedule_task' AND a.entity_id=t.id
    LEFT JOIN local_coding_events c ON c.event_id=a.id
    LEFT JOIN local_schedule_reviews r ON r.event_id=a.id
    WHERE t.receipt_id=ANY(${receipts}::uuid[])
      AND ((a.action IN ('SOURCE_CODING','INTERNAL_MAPPING') AND r.task_id IS DISTINCT FROM t.id)
        OR (left(a.action,7)='CODING_' AND c.task_id IS DISTINCT FROM t.id))`;
  for (const row of orphans) if (indexed.has(row.claim)) invalid.add(row.claim);
  const requests = await tx.local_schedule_reviews.findMany({
    where: {
      task: { receipt_id: { in: receipts } },
      OR: [{ outcome: { in: [...codingRoutes] } }, { coding_events: { some: {} } }],
    },
    include: {
      event: true,
      task: { include: { steps: { where: { step: 'INSPECT' }, include: { event: true } } } },
      coding_events: { orderBy: { sequence: 'asc' }, include: { event: true, task: true } },
    },
  });
  for (const request of requests) {
    const original = request.task;
    const key = original.receipt_id + '/' + original.ordinal;
    const scope = indexed.get(key);
    if (!scope) continue;
    const proof = original.evidence as Evidence;
    const inScope = (e: Evidence) => e.owner === 'pricing' && e.organization === policy.organization &&
      e.group === policy.group && e.archive === scope.archive && !!scope.assignmentHash &&
      e.assignmentHash === scope.assignmentHash;
    const line = proof?.rateEvidence?.line;
    const source = request.outcome === 'SOURCE_CODING';
    if (!line || proof.gate?.line !== line || !inScope(proof) || !request.confirmed || (!source && request.outcome !== 'INTERNAL_MAPPING') ||
        (scope.submitted && !matchesSubmission(proof, scope.submitted)) ||
        !signed(request.event, original.id, request.outcome) ||
        !original.steps.some(s => signed(s.event, original.id, 'INSPECT') &&
          s.event.employee_id === request.event.employee_id && s.event.at <= request.event.at)) {
      invalid.add(key);
      continue;
    }
    let revision = original.revision;
    let received = request.event.at.toISOString().slice(0, 10);
    const rejected: Evidence[] = [];
    for (const [i, reply] of request.coding_events.entries()) {
      const current = reply.task.evidence as Evidence;
      const previous = request.coding_events[i - 1];
      const closed = reply.result === 'CLOSED';
      if (reply.sequence !== i + 1 || reply.task.receipt_id !== original.receipt_id ||
          reply.task.ordinal !== original.ordinal || reply.task.revision < revision || !inScope(current) ||
          reply.event.at < (previous?.event.at ?? request.event.at) ||
          !signed(reply.event, reply.task_id, 'CODING_' + reply.result) ||
          previous?.result === 'CLOSED' ||
          (closed && (previous?.result !== (source ? 'CODE_CONFIRMED' : 'MAPPING_CONFIRMED') ||
            (!source && previous.task_id !== reply.task_id))) ||
          (reply.result === 'CODE_CONFIRMED' && !source) ||
          (reply.result === 'MAPPING_CONFIRMED' && (source || reply.task.revision <= original.revision ||
            current.gate?.status !== 'REVIEW_REQUIRED' || !Array.isArray(current.gate.matches) ||
            current.gate.matches.filter(m => m.line === line).length !== 1 ||
            rejectedMapping(line, current, rejected)))) {
        invalid.add(key);
        break;
      }
      if (!closed) {
        const date = reply.received?.toISOString().slice(0, 10);
        if (!date || date < received || date > reply.event.at.toISOString().slice(0, 10)) {
          invalid.add(key);
          break;
        }
        received = date;
      }
      if (reply.result === 'CORRECTION_REQUIRED') rejected.push(current);
      revision = reply.task.revision;
    }
  }
  return invalid;
}
