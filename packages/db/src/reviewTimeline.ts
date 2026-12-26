import { resolutionAuditValid } from './duplicateEvidence.js';
import { createHash } from 'node:crypto';
import { fixture } from './fixture.js';
import {
  InvestigationEvidence,
  reviewStatements,
  reviewEvidenceText,
  pricingReturnEvidenceText,
  PlanRecord,
  RosterRecord,
  SupportRecord,
  scenarios,
  TimelineRequest,
  timelineHeader,
  validClaimAttribution,
  type EmployeeAudit,
  type Operator,
} from '@rez-claims/contracts';
import type { Prisma } from './generated/prisma/client.js';

import { requireRunLedger } from './localLedger.js';
import { changedSources, replayChecks } from './originalSubmission.js';
import { bankFindings } from './bankEvidence.js';
import { responseIssues, validServiceAudit } from './responseEvidence.js';
import { identityEvidence, verifyRemittance } from './remittanceEvidence.js';

type Item = {
  plan_record?: unknown;
  roster_record?: unknown;
  support_record?: unknown;
  amount?: number | null;
  posting?: string | null;
  document?: string | null;
  origin?: string;
  reason?: string | null;
  recorded?: Date;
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
// Use the same archive and duplicate lineage checks for the worklist and export.
// The view counts conflicting events before filtering on the expected actor.
export async function receiptAuditEvents(tx: Prisma.TransactionClient, ids: string[]) {
  type Archive = {
    receipt: string; id: string; at: Date; actor: string;
    action: 'FILE_ARCHIVED' | 'DUPLICATE_RECEIVED';
  };
  const rows = await tx.$queryRaw<Archive[]>`
    SELECT h.receipt_id AS receipt, e.id, e.at, e.actor, e.action
    FROM intake_history h
    JOIN audit_events e ON e.entity_id=h.receipt_id
    WHERE h.receipt_id=ANY(${ids}::uuid[]) AND h.verified AND h.linked
      AND e.action IN ('FILE_ARCHIVED','DUPLICATE_RECEIVED')
      AND e.employee_id IS NULL AND e.employee_role IS NULL`;
  return new Map(rows.map(row => [row.receipt, row]));
}

async function lifecycleRows(
  tx: Prisma.TransactionClient,
  q: TimelineRequest,
  actions: Item[],
  receipt: { at: Date; action: string; actor: string; id: string },
): Promise<Item[]> {
  const claim = await tx.local_claims.findUniqueOrThrow({
    where: { id: q.claim },
    include: {
      ...identityEvidence,
      batch: { select: { trigger_at: true } },
      events: true,
      documents: { where: { kind: '835' } },
      service_reviews: { include: { event: true } },
    },
  });
  if (
    claim.events.length !== q.lifecycle?.events ||
    claim.service_reviews.length !== q.lifecycle.serviceReviews
  )
    throw Error('REFRESH_CLAIM');
  if (
    ['possible-duplicate', 'exact-duplicate'].includes(claim.scenario) &&
    !(await resolutionAuditValid(tx, claim.id))
  )
    throw Error('INVALID_HISTORY');
  const revisions = [...actions, ...claim.events].map((r) => r.revision).sort((a, b) => a - b);
  if (revisions.length !== q.version + 1 || revisions.some((r, i) => i !== r))
    throw Error('INVALID_HISTORY');
  if (claim.reasons.some((code) => !/^[A-Z0-9_]{1,80}$/.test(code))) throw Error('INVALID_HISTORY');
  await requireRunLedger(tx, q.batch);
  const bank = await bankFindings(tx, { claim: q.claim });
  if (
    bank.approvalAudit.has(q.claim) ||
    bank.issues.has(q.claim) ||
    (await changedSources(tx, q.batch, [q.claim])).has(q.claim) ||
    (await responseIssues(tx, { claim: q.claim })).has(q.claim)
  )
    throw Error('INVALID_HISTORY');
  const doc = claim.documents[0];
  if (
    !!doc?.sent_at !== claim.events.some((e) => e.action === 'REMITTANCE_SENT') ||
    !!doc !== (claim.remit_state !== 'NONE')
  )
    throw Error('INVALID_HISTORY');
  if (doc) verifyRemittance(doc, claim, !!doc.sent_at);
  const entries = await tx.local_ledger_entries.findMany({
    where: { claim_id: q.claim, batch_id: q.batch },
  });
  const shared = {
    owner: '',
    review: null,
    source: claim.receipt.sha256,
    roster: null,
    schedule: null,
    fingerprint: null,
  };
  const rows: Item[] = [
    {
      ...shared,
      revision: 0,
      at: receipt.at,
      action: receipt.action,
      role: receipt.actor,
      event: receipt.id,
      employee: null,
      employee_role: null,
      result: 'Receipt recorded',
      valid: true,
      origin: 'Receipt',
    },
  ];
  // local_events is unique per claim and action. Never resolve conflicting audit records by time.
  const audits = await tx.audit_events.findMany({
    where: {
      entity: 'local_claim',
      entity_id: q.claim,
      action: { in: claim.events.map((e) => e.action) },
    },
  });
  for (const e of claim.events) {
    const matches = audits.filter((a) => a.action === e.action);
    const a = matches[0];
    if (!a || matches.length !== 1 || a.actor !== e.actor ||
        !validClaimAttribution(e.action, e.actor, a.employee_id)) throw Error('INVALID_HISTORY');
    const posting = entries.find((l) => l.source_event === e.id);
    rows.push({
      ...shared,
      revision: e.revision,
      at: e.at,
      recorded: a.at,
      action: e.action,
      role: e.actor,
      event: a.id,
      employee: a.employee_id,
      employee_role: a.employee_role,
      valid: true,
      result:
        e.action === '999_ACCEPTED' ? 'Acknowledged by gateway' : e.action.replaceAll('_', ' '),
      reason:
        e.action === 'INTAKE_REJECTED' ||
        e.action === 'PRICING_EXHAUSTED' ||
        e.action === 'REVIEW_HELD'
          ? claim.reasons.join('|') ||
            (claim.events.some((v) => v.resolution === 'DISTINCT_SYNTHETIC_ENCOUNTER')
              ? 'POTENTIAL_DUPLICATE'
              : null)
          : e.resolution === 'DISTINCT_SYNTHETIC_ENCOUNTER'
            ? e.resolution
            : null,
      amount: e.amount,
      posting: posting?.kind ?? null,
      origin: 'Claim',
      document: ['REMITTANCE_SENT', '999_ACCEPTED', '999_REJECTED', 'TA1_REJECTED'].includes(
        e.action,
      )
        ? (doc?.sha256 ?? null)
        : null,
    });
  }
  for (const r of claim.service_reviews) {
    const a = r.event;
    rows.push({
      ...shared,
      revision: r.revision,
      at: a.at,
      action: a.action,
      role: a.actor,
      event: a.id,
      employee: a.employee_id,
      employee_role: a.employee_role,
      valid: validServiceAudit(q.claim, a) && r.document_id === doc?.id,
      result: 'Service correction requested',
      origin: 'Service review',
    });
  }
  return rows;
}
// Only digest-bound records can supply findings. Keep the same CSV columns
// for review-only and lifecycle readers and never copy a specialist's text.
function projectFinding(row: Item) {
  const { plan_record: plan, roster_record: roster, support_record: support } = row;
  if ([plan, roster, support].filter((value) => value != null).length > 1)
    throw Error('INVALID_HISTORY');
  function verify(record: PlanRecord | RosterRecord | SupportRecord, action: string) {
    if (!row.fingerprint || record.event !== row.event || record.employee !== row.employee ||
        row.action !== action) throw Error('INVALID_HISTORY');
  }
  if (roster != null) {
    const record = RosterRecord.parse(roster);
    verify(record, 'ROSTER_' + record.step);
    row.source = record.source;
    row.roster = record.roster;
    row.reason = record.result;
    row.result = 'Roster ' + record.result + ' / ' + record.version;
  } else if (plan != null) {
    const record = PlanRecord.parse(plan);
    verify(record, 'PLAN_EVIDENCE_' + record.step);
    row.reason = record.reason ?? null;
    row.result = ['Plan ' + record.step, record.reference?.kind, record.reason, record.ruleId]
      .filter(Boolean).join(' / ');
  } else if (support != null) {
    const record = SupportRecord.parse(support);
    const returned = record.step === 'SOURCE_DISPUTE';
    verify(record, returned ? 'REVIEW_RETURN' : 'PLAN_SUPPORT_' + record.step);
    if (returned && row.result !== 'Return confirmed') throw Error('INVALID_HISTORY');
    row.reason = record.step;
    row.schedule = record.pricing?.schedule ?? row.schedule;
    row.result = [
      returned && row.result, 'Evidence ' + record.step, 'plan ' + record.planEvent,
      'request ' + record.request, record.response && 'response ' + record.response,
    ].filter(Boolean).join(' / ');
  } else if (/^(ROSTER_|PLAN_EVIDENCE_|PLAN_SUPPORT_)/.test(row.action)) {
    throw Error('INVALID_HISTORY');
  }
}

function cell(value: unknown) {
  const text = String(value ?? '');
  if (/^\s*[=+@-]|[\r\n]/.test(text)) throw Error('INVALID_REVIEW_FIELD');
  return '"' + text.replaceAll('"', '""') + '"';
}
// Validate the selected claims together in the same snapshot as the download.
export async function checkedInvestigationSteps(tx: Prisma.TransactionClient, ids: string[]) {
  if (!ids.length) return [];
  const steps = await tx.$queryRaw<(Item & { evidence: unknown })[]>`
    SELECT s.revision,s.evidence,e.at,e.action,s.team AS role,s.team AS owner,e.id AS event,
      e.employee_id AS employee,e.employee_role,s.step AS result,s.review_id AS review,
      s.evidence->>'source' AS source,s.evidence->>'roster' AS roster,
      s.evidence->>'schedule' AS schedule,NULL::text AS fingerprint,
      (e.entity='local_claim' AND e.entity_id=s.claim_id AND e.action='INVESTIGATION_'||s.step
        AND e.actor='simulated '||lower(s.team)
        AND (e.employee_id IS NULL)=(e.employee_role IS NULL)
        AND s.revision<=c.version AND s.evidence->>'source'=f.sha256
        AND CASE WHEN s.step='REVIEWED' THEN s.summary IN (${reviewEvidenceText},${pricingReturnEvidenceText})
          ELSE EXISTS (
            SELECT FROM local_investigation_steps r JOIN audit_events a ON a.id=r.event_id
            WHERE r.review_id=s.review_id AND r.step='REVIEWED' AND r.claim_id=s.claim_id
              AND r.revision=s.revision AND r.team=s.team AND r.evidence=s.evidence
              AND r.summary=${reviewEvidenceText} AND a.at<=e.at
              AND a.employee_id IS NOT DISTINCT FROM e.employee_id
              AND a.employee_role IS NOT DISTINCT FROM e.employee_role
          ) END) AS valid
    FROM local_investigation_steps s JOIN audit_events e ON e.id=s.event_id
    JOIN local_claims c ON c.id=s.claim_id JOIN inbound_files f ON f.receipt_id=c.receipt_id
    WHERE s.claim_id=ANY(${ids}::uuid[]) ORDER BY e.at,s.step DESC`;
  // The step join cannot see an audit event whose investigation row is missing.
  const recorded = await tx.audit_events.count({
    where: { entity: 'local_claim', entity_id: { in: ids },
      action: { in: ['INVESTIGATION_REVIEWED', 'INVESTIGATION_DECLINED'] } },
  });
  if (recorded !== steps.length || steps.some(s => !s.valid || !InvestigationEvidence.safeParse(s.evidence).success))
    throw Error('INVALID_HISTORY');
  return steps;
}

async function reviewActions(tx: Prisma.TransactionClient, claim: string) {
  return tx.$queryRaw<(Item & { operation: string })[]>`
    SELECT r.action AS operation,r.revision,r.at,coalesce(e.action,'LEGACY_'||r.action) AS action,
      r.acting_role AS role,r.owner,e.id AS event,e.employee_id AS employee,e.employee_role,
      CASE WHEN f.event_id IS NOT NULL THEN 'Return confirmed'
        WHEN r.action='RETURN' THEN 'Confirmation unavailable'
        WHEN r.action='NOTE' THEN 'Note recorded'
        WHEN e.action='ESCALATION_TRANSFERRED' THEN 'Transferred'
        WHEN r.action='ESCALATE' THEN 'Escalated'
        ELSE 'Assigned' END AS result,
      r.review_id AS review,r.investigation->>'source' AS source,
      r.investigation->>'roster' AS roster,r.investigation->>'schedule' AS schedule,
      CASE WHEN r.audit_expected THEN r.plan_record END AS plan_record,
      CASE WHEN r.audit_expected THEN r.roster_record END AS roster_record,
      CASE WHEN r.audit_expected THEN r.support_record END AS support_record,
      e.review_digest AS fingerprint,
      CASE WHEN r.audit_expected THEN e.id IS NOT NULL AND e.review_digest=review_fingerprint(r,e)
        AND e.at=r.at AND e.entity='local_claim' AND (f.event_id IS NULL OR f.event_id=e.id)
        AND CASE WHEN r.action='RETURN' THEN e.action='REVIEW_RETURN' AND f.event_id=e.id
          AND (f.statement=${reviewStatements.CLAIM_EVIDENCE}
            OR (r.acting_role='PRICING' AND f.statement=${reviewStatements.SERVICE_RATE}))
          ELSE f.event_id IS NULL END
      ELSE e.review_revision IS NULL AND (e.id IS NULL OR (e.entity_id=r.claim_id AND e.entity='local_claim' AND e.at=r.at)) END AS valid
    FROM local_review_actions r
    LEFT JOIN local_review_confirmations f ON f.claim_id=r.claim_id AND f.revision=r.revision
    LEFT JOIN audit_events e ON (r.audit_expected AND e.entity_id=r.claim_id AND e.review_revision=r.revision)
      OR (NOT r.audit_expected AND e.id=f.event_id)
    WHERE r.claim_id=${claim}::uuid ORDER BY r.revision`;
}

// A restored claim flag alone cannot prove a specialist returned a finding.
// Use the same signed records as the audit export, including manual handoffs.
type ReviewState = { id: string; version: number; receipt: { sha256: string } };

export async function requireClosedReview(
  tx: Prisma.TransactionClient, claim: ReviewState, events: { revision: number }[],
) {
  if ((await verifiedRouting(tx, claim, events)).specialist) throw Error('REVIEW_BLOCKED');
}

// The current role check uses the claim projection. Before recording any new
// decision, reconcile that projection with the signed chain under the same lock.
export async function requireReviewRouting(
  tx: Prisma.TransactionClient,
  claim: ReviewState & { owner: string | null; escalated: boolean; events: { revision: number }[] },
) {
  const { owner, specialist } = await verifiedRouting(tx, claim, claim.events);
  if (owner !== claim.owner || Boolean(specialist) !== claim.escalated)
    throw Error('INVALID_HISTORY');
}

async function verifiedRouting(
  tx: Prisma.TransactionClient,
  claim: ReviewState,
  events: { revision: number }[],
) {
  const actions = await reviewActions(tx, claim.id);
  const revisions = [...actions, ...events].map(r => r.revision).sort((a,b) => a-b);
  if (revisions.length !== claim.version + 1 || revisions.some((revision, i) => revision !== i))
    throw Error('INVALID_HISTORY');
  const linked = await tx.audit_events.count({
    where: { entity_id: claim.id, review_revision: { not: null } },
  });
  if (linked !== actions.length) throw Error('INVALID_HISTORY');
  let specialist: string | undefined;
  for (const row of actions) {
    projectFinding(row);
    if (!row.valid || !row.fingerprint || (row.source && row.source !== claim.receipt.sha256) ||
        (row.employee === null) !== (row.employee_role === null) ||
        row.role !== (specialist ?? 'REVIEWER'))
      throw Error('INVALID_HISTORY');
    if (row.operation === 'RETURN') {
      if (!specialist || row.owner !== 'REVIEWER') throw Error('INVALID_HISTORY');
      specialist = undefined;
    } else if (row.operation === 'ESCALATE' || (specialist && row.operation === 'ASSIGN')) {
      if ((specialist && row.operation === 'ESCALATE') || !['PRICING','BENEFITS'].includes(row.owner))
        throw Error('INVALID_HISTORY');
      specialist = row.owner;
    } else if (specialist && row.owner !== specialist) throw Error('INVALID_HISTORY');
  }
  await checkedInvestigationSteps(tx, [claim.id]);
  return { specialist, owner: actions.at(-1)?.owner ?? null };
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
    select: { scenario: true, receipt_id: true, receipt: { select: { sha256: true, archive_ref: true } } },
  });
  if (!c) throw Error('REFRESH_CLAIM');
  const scenario = scenarios.find((s) => s === c.scenario);
  const replay = (await replayChecks(tx, [q.batch])).get(q.batch);
  if (
    !scenario ||
    (replay && replay.state !== 'VERIFIED') ||
    c.receipt.sha256 !==
      createHash('sha256')
        .update(fixture(q.batch, scenario, replay?.scenario ?? undefined))
        .digest('hex') ||
    c.receipt.archive_ref !== c.receipt.sha256 + '.bin'
  )
    throw Error('INVALID_HISTORY');
  const actions = await reviewActions(tx, q.claim);
  const steps = await checkedInvestigationSteps(tx, [q.claim]);
  const linked = await tx.audit_events.count({
    where: { entity_id: q.claim, review_revision: { not: null } },
  });
  if (
    actions.length !== q.updates ||
    steps.length !== q.investigations ||
    linked !== actions.filter((r) => r.fingerprint).length ||
    (!q.lifecycle && !actions.length && !steps.length)
  )
    throw Error('REFRESH_CLAIM');
  const receipt = (await receiptAuditEvents(tx, [c.receipt_id])).get(c.receipt_id);
  if (!receipt) throw Error('INVALID_HISTORY');
  const events = q.lifecycle ? await lifecycleRows(tx, q, actions, receipt) : [];
  const rows = [...events, ...actions, ...steps].sort(
    (a, b) => a.revision - b.revision || a.at.getTime() - b.at.getTime(),
  );
  const csv = [timelineHeader(!!q.lifecycle)];
  for (const r of rows) {
    if (!r.origin) projectFinding(r);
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
        ...(q.lifecycle
          ? [
              r.origin ?? 'Review',
              r.reason,
              r.amount,
              r.posting,
              r.document,
              (r.recorded ?? r.at).toISOString(),
            ]
          : []),
      ]
        .map(cell)
        .join(','),
    );
  }
  const contents = csv.join('\r\n') + '\r\n';
  await tx.audit_events.create({
    data: {
      export_revision: q.version,
      export_rows: rows.length,
      export_sha256: createHash('sha256').update(contents).digest('hex'),
      actor: role,
      employee_id: employee?.employeeId ?? null,
      employee_role: employee?.role ?? null,
      entity: 'review_export',
      entity_id: q.claim,
      action: q.lifecycle ? 'PREPARE_CLAIM_HISTORY' : 'PREPARE_REVIEW_HISTORY',
    },
  });
  return contents;
}
