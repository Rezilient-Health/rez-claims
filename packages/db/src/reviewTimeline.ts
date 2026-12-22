import { TimelineRequest, type EmployeeAudit, type Operator } from '@rez-claims/contracts';
import type { Prisma } from './generated/prisma/client.js';

type Item = {
  revision: number;
  at: Date;
  action: string;
  role: string | null;
  owner: string;
  event: string | null;
  employee: string | null;
  employee_role: string | null;
  result: string;
  review: string | null;
  source: string | null;
  roster: string | null;
  schedule: string | null;
  fingerprint: string | null;
  valid: boolean;
};
function cell(value: unknown) {
  const text = String(value ?? '');
  if (/^\s*[=+@-]|[\r\n]/.test(text)) throw Error('INVALID_REVIEW_FIELD');
  return '"' + text.replaceAll('"', '""') + '"';
}
// One claim, one repeatable database snapshot. Never infer an employee by timestamp.
// Free-text notes and patient, bank and raw EDI fields stay outside the projection.
export async function reviewTimeline(
  tx: Prisma.TransactionClient,
  input: TimelineRequest,
  role: Operator,
  employee?: EmployeeAudit,
) {
  if (
    !['admin', 'observer', 'sandbox'].includes(role) ||
    (role !== 'sandbox' && !employee) ||
    (employee && employee.role !== role)
  )
    throw Error('SERVICE_DENIED');
  const q = TimelineRequest.parse(input);
  const c = await tx.local_claims.findFirst({
    where: {
      id: q.claim,
      batch_id: q.batch,
      version: q.version,
      batch: { ready: true, s3_demo: false },
    },
    select: { receipt_id: true, receipt: { select: { sha256: true } } },
  });
  if (!c) throw Error('REFRESH_CLAIM');
  const actions = await tx.$queryRaw<Item[]>`
    SELECT r.revision,r.at,coalesce(e.action,'LEGACY_'||r.action) AS action,
      r.acting_role AS role,r.owner,e.id AS event,e.employee_id AS employee,e.employee_role,
      CASE WHEN f.event_id IS NOT NULL THEN 'Return confirmed'
        WHEN r.action='RETURN' THEN 'Confirmation unavailable'
        WHEN r.action='NOTE' THEN 'Note recorded'
        WHEN r.action='ESCALATE' THEN 'Escalated'
        WHEN e.action='ESCALATION_TRANSFERRED' THEN 'Transferred'
        ELSE 'Assigned' END AS result,
      r.review_id AS review,r.investigation->>'source' AS source,
      r.investigation->>'roster' AS roster,r.investigation->>'schedule' AS schedule,
      e.review_digest AS fingerprint,
      CASE WHEN r.audit_expected THEN e.id IS NOT NULL AND e.review_digest=review_fingerprint(r,e)
        AND e.at=r.at AND e.entity='local_claim' AND (f.event_id IS NULL OR f.event_id=e.id)
        AND (r.action<>'RETURN' OR f.event_id IS NOT NULL)
      ELSE e.review_revision IS NULL AND (e.id IS NULL OR (e.entity_id=r.claim_id AND e.entity='local_claim' AND e.at=r.at)) END AS valid
    FROM local_review_actions r
    LEFT JOIN local_review_confirmations f ON f.claim_id=r.claim_id AND f.revision=r.revision
    LEFT JOIN audit_events e ON (r.audit_expected AND e.entity_id=r.claim_id AND e.review_revision=r.revision)
      OR (NOT r.audit_expected AND e.id=f.event_id)
    WHERE r.claim_id=${q.claim}::uuid ORDER BY r.revision`;
  const steps = await tx.$queryRaw<Item[]>`
    SELECT s.revision,e.at,e.action,s.team AS role,s.team AS owner,e.id AS event,
      e.employee_id AS employee,e.employee_role,s.step AS result,s.review_id AS review,
      s.evidence->>'source' AS source,s.evidence->>'roster' AS roster,
      s.evidence->>'schedule' AS schedule,NULL::text AS fingerprint,
      (e.entity='local_claim' AND e.entity_id=s.claim_id AND e.action='INVESTIGATION_'||s.step) AS valid
    FROM local_investigation_steps s JOIN audit_events e ON e.id=s.event_id
    WHERE s.claim_id=${q.claim}::uuid ORDER BY e.at,s.step DESC`;
  const linked = await tx.audit_events.count({
    where: { entity_id: q.claim, review_revision: { not: null } },
  });
  if (
    actions.length !== q.updates ||
    steps.length !== q.investigations ||
    linked !== actions.filter((r) => r.fingerprint).length ||
    (!actions.length && !steps.length)
  )
    throw Error('REFRESH_CLAIM');
  const rows = [...actions, ...steps].sort(
    (a, b) => a.revision - b.revision || a.at.getTime() - b.at.getTime(),
  );
  const csv = [
    'claim,receipt,source_837_sha256,revision,at_utc,action,role,assigned_to,result,identity,employee,employee_role,event,review,evidence_source,roster,schedule,review_digest',
  ];
  for (const r of rows) {
    if (
      !r.valid ||
      r.revision > q.version ||
      (r.employee === null) !== (r.employee_role === null) ||
      (r.source && r.source !== c.receipt.sha256)
    )
      throw Error('INVALID_HISTORY');
    const identity = r.employee ? 'Employee' : r.event ? 'Simulation' : 'Unverified';
    csv.push(
      [
        q.claim,
        c.receipt_id,
        c.receipt.sha256,
        r.revision,
        r.at.toISOString(),
        r.action,
        r.role,
        r.owner,
        r.result,
        identity,
        r.employee,
        r.employee_role,
        r.event,
        r.review,
        r.source,
        r.roster,
        r.schedule,
        r.fingerprint,
      ]
        .map(cell)
        .join(','),
    );
  }
  await tx.audit_events.create({
    data: {
      actor: role,
      employee_id: employee?.employeeId ?? null,
      employee_role: employee?.role ?? null,
      entity: 'review_export',
      entity_id: q.claim,
      action: 'PREPARE_REVIEW_HISTORY',
    },
  });
  return csv.join('\r\n') + '\r\n';
}
