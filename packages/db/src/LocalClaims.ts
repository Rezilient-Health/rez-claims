import { amountAlerts } from "./amountAlerts.js";
import { transactionHistory } from './transactionHistory.js';
import { exchangeHistory, recordReferral } from './exchangeReferrals.js';
import { selectedTerms, checkSelectedRelease } from './financeSelection.js';
import type { StoredPaymentRoutes } from './paymentSetup.js';
import { publicationFields, workerPublication } from './publicationAudit.js';
import { requirePlanCorrespondence } from './planHistory.js';
import { incidentRecovery } from './incidentRecovery.js';
import type { RecoveryCase } from '@rez-claims/contracts';
import { deliveryRecovery } from './deliveryRecovery.js';
import { isDeepStrictEqual } from 'node:util';
import { checkedInvestigationSteps, requireClosedReview, requireReviewRouting, receiptAuditEvents, reviewTimeline } from './reviewTimeline.js';
import { localFundingExample, type DeliveryCase, type TimelineRequest } from '@rez-claims/contracts';
import { clarificationRequest, clarificationReasons, withdrawalReasons, supportNotes, type SupportRecord } from '@rez-claims/contracts';
import { compareWrittenRate } from '@rez-claims/domain/schedule-preview';
import { SupportRecord as SavedSupport } from '@rez-claims/contracts';
import { recordPlanSupport } from './planSupport.js';
import { currentPlanFinding, planManager, savePlanChange } from './planManager.js';
import { activeRosterUpdate, rosterWork, rosterNotes, type RosterRecord } from '@rez-claims/contracts';
import { checkRosterReply } from './rosterReply.js';
import { previousPlanReference, PolicyAbsence, canRecordPolicyAbsence, planActions, latestPlan, planNote, planPrefix, planPending, planProgress, PlanRecord, planReferenceApplies } from '@rez-claims/contracts';
import { ediDrafts } from './ediDrafts.js';
import { priorClaims, eligibleForComparison, comparisonQueue, checkedComparisons, checkedUpdates } from './priorClaims.js';
import { priorNotes, type PriorSearch } from '@rez-claims/contracts';
import { localLedgers, requireRemittanceLedger, requireRunLedger } from './localLedger.js';
import { changedSource, changedSources, replayChecks, requireOriginalSubmission, type ReplayCheck } from './originalSubmission.js';
import { duplicateChecks, verifyDuplicate } from './duplicateEvidence.js';
import { ledgerGaps, claimLedgerIssue, escalationTiming, reviewerReturn, type RegistryQuery } from '@rez-claims/contracts';
import { patientLinkFindings, patientLinkIssues } from './patientLinkIssues.js';
import { claimsPatients, registryPage } from './claimsPatients.js';
import { confirmDispatch, dispatchStep } from './bankDispatch.js';
import {
  dispatchReserved,
  verifiedBankRecord,
  type BankRecord,
  type BankStep,
  type SyntheticClaimBank, type ClaimRoute,
  type PaymentRoutes,
} from '@rez-claims/domain';
import { verifiedEmployerHistory, enrollmentEvidence } from './employerEvidence.js';
import { bankFindings, bankIssues, verifyBank, bankPosting, lockBankReference, postedEvent } from './bankEvidence.js';
import { type PendingReply, expectedReply, labReplyReceipts, responseIssues, serviceAction, validServiceAudit } from './responseEvidence.js';
import { acknowledgmentIssues, verifyAcknowledgments } from './acknowledgmentEvidence.js';
import {
  verifiedReference,
  verifiedImports,
  localProposal,
  matchesProposal,
  verifiedSchedule,
  verifiedRoster,
  referenceIndex,
  issueLookup,
} from './localReference.js';
import {
  blockedReservations,
  recordGroup,
  verifyGroup,
  reservationGroups,
} from './reservationGroups.js';
import { identityEvidence, serviceFindings, verifyRemittance } from './remittanceEvidence.js';
import { createHash, randomUUID } from 'node:crypto';
import { claimsAdapter } from './claimsAdapter.js';
import { PrismaClient, Prisma } from './generated/prisma/client.js';
import {
  TestBenchmark,
  type ServicePeriod,
  type ReplayFinding,
  IntakeStage,
  ServiceFinding,
  serviceWork,
  type ServiceWork,
  ScheduleLines,
  EmployerDirectory,
  EmployerChange,
  Overview,
  ReportReceipt,
  type AuditFilter,
  AuditPage,
  ownsEscalation,
  investigationDraft, reviewEvidenceText, reviewStatements, ReviewConfirmation,
  investigationPrefix,
  savedSpecialistFinding, singleZeroService, canReviewPricingReturn, pricingReturnEvidenceText,
  returnedReferral,
  allowed,
  type Operator,
  type EmployeeAudit,
  defaults,
  Settings,
  type OpsCommand,
  Alerts,
  AlertSettings,
  alertTeams,
  integrationAlerts,
  remittanceTeam,
  Reference,
  ReferenceDraft,
  referenceTemplate,
  LocalRuns,
  exchangeScenarios,
  WorkPage,
  WorkFilter,
  LocalReview,
  CanonicalClaim,
  parseCanonicalClaim,
  scenarios,
  LocalCommand,
  type Scenario,
} from '@rez-claims/contracts';
import {
  previewLineProposal,
  reservationEvidence,
  syntheticPreparer as preparer,
  syntheticApprover as approver,
  coverageLookup,
  registeredReport,
  fixtureSite,
  firstServiceInPeriod,
  scheduleCoverage,
  recordedPricing,
  checkEmployerChange,
  intakeChecks,
  priceLocal,
  requireGrant,
  reviewPreflight,
  checkFunding,
  assertBalanced,
} from '@rez-claims/domain';
import { createJobStore, enqueueInTransaction, jobKey } from './JobStore.js';
type Tx = Prisma.TransactionClient;

function replayIssue(check?: ReplayCheck) {
  return check && check.state !== 'VERIFIED' ? check.state : undefined;
}

// The database view decides integrity. Only explain its conflicts, never expose
// the alternative claim, receipt hash or employee identity in the overview.
async function replayFindings(tx: Tx, checks: Map<string, ReplayCheck>) {
  const ids = [...checks.values()].filter((c) => c.state === 'CONFLICT').map((c) => c.id);
  if (!ids.length) return new Map<string, ReplayFinding[]>();
  const rows = await tx.$queryRaw<{ id: string; findings: ReplayFinding[] }[]>`
    SELECT p.batch_id AS id, array_remove(ARRAY[
      CASE WHEN b.replay_of IS DISTINCT FROM p.original_id OR b.s3_demo
        OR src.batch_id IS DISTINCT FROM p.original_batch OR src.scenario IS DISTINCT FROM p.scenario
        THEN 'SOURCE' END,
      CASE WHEN src.receipt_id IS DISTINCT FROM p.receipt_id OR f.sha256 IS DISTINCT FROM p.sha256
        THEN 'RECEIPT' END,
      CASE WHEN origin.reference_version IS DISTINCT FROM p.original_version THEN 'ORIGINAL_VERSION' END,
      CASE WHEN b.reference_version IS DISTINCT FROM p.replay_version THEN 'REPLAY_VERSION' END,
      CASE WHEN a.entity IS DISTINCT FROM 'local_batch' OR a.entity_id IS DISTINCT FROM b.id
        OR a.action IS DISTINCT FROM 'REPLAY_STARTED' OR a.at IS DISTINCT FROM p.started_at
        OR (SELECT count(*) FROM audit_events e WHERE e.entity='local_batch' AND e.entity_id=b.id
            AND e.action='REPLAY_STARTED') <> 1 THEN 'START' END,
      CASE WHEN a.id IS NOT NULL AND (a.actor <> 'local operator'
        OR a.employee_id IS DISTINCT FROM p.employee_id
        OR a.employee_role IS DISTINCT FROM CASE WHEN p.employee_id IS NOT NULL THEN 'admin'::text END)
        THEN 'OPERATOR' END
    ], NULL) AS findings
    FROM local_replay_starts p
    JOIN local_batches b ON b.id=p.batch_id
    LEFT JOIN local_claims src ON src.id=p.original_id
    LEFT JOIN local_batches origin ON origin.id=p.original_batch
    LEFT JOIN inbound_files f ON f.receipt_id=p.receipt_id
    LEFT JOIN audit_events a ON a.id=p.event_id
    WHERE p.batch_id=ANY(${ids}::uuid[])`;
  return new Map(rows.filter((r) => r.findings.length).map((r) => [r.id, r.findings]));
}

// A replay generates multiple scenarios. Only the same scenario in the new
// batch with a different receipt is the counterpart of the initiating claim.
const replayJoin = Prisma.sql`
  FROM local_replay_checks b
  JOIN local_claims src ON b.state = 'VERIFIED' AND src.id = b.original_id
  LEFT JOIN local_claims dest ON dest.batch_id = b.id AND dest.scenario = src.scenario
    AND dest.receipt_id <> src.receipt_id`;

async function readAudit(tx: Tx, { cursor, search, entity }: AuditFilter) {
  const query = { contains: search, mode: 'insensitive' as const };
  const identifier = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(search);
  // Include existing batch events before pagination. Never synthesize a claim
  // event or merge a second page of events into a previously sorted page.
  const linked = identifier
    ? await tx.$queryRaw<{ id: string }[]>`
        SELECT b.id ${replayJoin}
        WHERE src.id = ${search}::uuid OR dest.id = ${search}::uuid`
    : [];
  const comparisonEvents = identifier
    ? await tx.local_comparison_audit.findMany({
        where: { OR: [{ prior_id: search }, { claim_id: search }] }, select: { event_id: true },
      })
    : [];
  const pricing = identifier
    ? await tx.local_claims.findUnique({ where: { id: search }, select: { job_id: true } })
    : null;
  const rows = await tx.audit_events.findMany({
    where: {
      ...(entity ? { entity } : {}),
      OR: [
        ...(comparisonEvents.length ? [{ id: { in: comparisonEvents.map((c) => c.event_id) } }] : []),
        { actor: query },
        { action: query },
        { entity: query },
        ...(identifier ? [{ entity_id: search }, { employee_id: search }] : []),
        ...(pricing?.job_id ? [{ entity: 'claim_job', entity_id: pricing.job_id }] : []),
        ...(linked.length
          ? [
              {
                entity: 'local_batch',
                action: 'REPLAY_STARTED',
                entity_id: { in: linked.map((r) => r.id) },
              },
            ]
          : []),
      ],
    },
    orderBy: [{ at: 'desc' }, { id: 'desc' }],
    take: 51,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
  });
  const page = rows.slice(0, 50);
  const replayIds = page
    .filter((row) => row.entity === 'local_batch' && row.action === 'REPLAY_STARTED')
    .map((row) => row.entity_id);
  type Replay = NonNullable<AuditPage['rows'][number]['replay']>;
  const pairs = replayIds.length
    ? await tx.$queryRaw<(Replay & { id: string })[]>`
        SELECT b.id, src.id AS original, dest.id AS replacement,
          b.original_version AS "originalVersion", b.replay_version AS "replayVersion"
        ${replayJoin} WHERE b.id IN (${Prisma.join(replayIds.map((id) => Prisma.sql`${id}::uuid`))})`
    : [];
  const byBatch = new Map(pairs.map(({ id, ...pair }) => [id, pair]));
  const confirmations = await checkedComparisons(tx, { event_id: { in: page.map((e) => e.id) } });
  const byEvent = new Map(confirmations.map((c) => [c.event, c.result]));
  return AuditPage.parse({
    rows: page.map((e) => ({
      ...e,
      ...byEvent.get(e.id),
      at: e.at.toISOString(),
      ...(e.entity === 'local_batch' && e.action === 'REPLAY_STARTED'
        ? { replay: byBatch.get(e.entity_id) }
        : {}),
    })),
    next: rows.length > 50 ? rows[49]!.id : null,
  });
}

// Both alert and worklist queries use c for the claim and b for the original run.
async function queueChecks(tx: Tx, batch?: string) {
  const versions = await tx.$queryRaw<
    { version: string | null }[]
  >`SELECT DISTINCT reference_version AS version FROM local_batches WHERE ready AND (${batch ?? null}::uuid IS NULL OR id=${batch ?? null}::uuid)`;
  const catalog = await referenceIndex(
    tx,
    versions.map((v) => v.version),
  );
  const { issues: bank, approvalAudit } = await bankFindings(tx, batch ? { batches: [batch] } : undefined);
  const pending = new Map<string, PendingReply>();
  const replies = await responseIssues(tx, batch ? { batches: [batch] } : undefined, pending);
  // The verified lookup has at most one receipt per claim. Use the same
  // snapshot for its arrival time and for the alert and worklist decisions.
  const receipts = Object.fromEntries([...pending].map(([id, reply]) => [id, reply.receiptId]));
  const affected = await acknowledgmentIssues(tx, batch ? [batch] : undefined);
  const changed = await changedSources(tx, batch);
  const patientFindings = await patientLinkFindings(tx, batch ? [batch] : undefined);
  const patients = new Set(patientFindings.keys());
  const duplicates = await duplicateChecks(tx, patients, affected, batch ? [batch] : undefined);
  const services = await serviceQueue(tx, replies, new Set([...patients, ...changed]), affected, duplicates.issues, approvalAudit);
  const findings = Object.fromEntries([...replies].map(([id, finding]) => [id, {
    ...finding, team: remittanceTeam(finding.responseProblem, finding.missingAcceptance),
    serviceWork: services.get(id),
  }]));
  const { disputes } = await comparisonQueue(tx, batch);
  const checks = Prisma.sql` LEFT JOIN jsonb_to_recordset(${JSON.stringify(catalog)}::jsonb) p(version text,valid boolean,schedule text,roster text) ON p.version IS NOT DISTINCT FROM b.reference_version
 LEFT JOIN inbound_files reply_file ON reply_file.receipt_id=(${JSON.stringify(receipts)}::jsonb ->> c.id::text)::uuid
 CROSS JOIN LATERAL (SELECT
 reply_file.received_at AS reply_received,
 c.id=ANY(${[...changed]}::uuid[]) AS bad_source,
 c.id=ANY(${[...patients]}::uuid[]) AS bad_patient,
 c.id=ANY(${[...duplicates.issues]}::uuid[]) AS bad_duplicate,
 c.id=ANY(${[...disputes]}::uuid[]) AS bad_comparison,
 c.id=ANY(${[...bank]}::uuid[]) AS bad_bank,
 c.id=ANY(${[...approvalAudit]}::uuid[]) AS bad_approval_audit,
 c.id=ANY(${[...affected.keys()]}::uuid[]) AS bad_ack,
 c.id=ANY(${[...replies.keys()]}::uuid[]) AS bad_reply,
 ${JSON.stringify(findings)}::jsonb -> c.id::text AS reply_finding,
 CASE WHEN c.review IS NOT NULL AND p.valid IS NOT TRUE THEN 'REFERENCE_MISMATCH' END AS problem,
 (c.review IS NOT NULL AND p.valid IS TRUE AND (p.schedule IS NULL OR p.schedule IS DISTINCT FROM c.review->>'schedule')) AS bad_schedule,
 (c.review IS NOT NULL AND p.valid IS TRUE AND (p.roster IS NULL OR p.roster IS DISTINCT FROM c.review->>'roster')) AS bad_roster
 ) issue
`;
  return { checks, patientFindings };
}
const policy = { maxAttempts: 3, backoffMs: 1000, maxDelayMs: 30000, staleMs: 60000 };
function serviceEvidence(c: {
  id: string; parsed: CanonicalClaim | null | undefined; review: unknown;
  documents: { id: string; kind: string; payload: unknown; sha256: string | null }[];
}) {
  if (!c.parsed) return {};
  const doc = c.documents.find(d => d.kind === '835');
  const findings = serviceFindings(c.id, c.parsed, c.review, c.documents);
  if (!doc || !findings.length) return { serviceFindings: findings };
  // A correction can change the underlying payload without changing the claim revision.
  const key = createHash('sha256').update(JSON.stringify([
    c.id, c.parsed, c.review, doc.id, doc.sha256, doc.payload,
  ])).digest('hex');
  return { serviceFindings: findings, serviceReviewKey: key };
}

function serviceReviewView(c: Parameters<typeof serviceEvidence>[0] & {
  responseProblem?: string; patientIssue: boolean; acknowledgmentIssue: boolean;
  approvalAuditIssue: boolean; referenceIssues?: string[];
  serviceReviews: Prisma.local_service_reviewsGetPayload<{ include: { event: true } }>[];
}) {
  if (c.responseProblem === 'SERVICE_AUDIT') return { serviceReviewIssue: true as const };
  const evidence = c.responseProblem === 'CONTENTS' && !c.patientIssue && !c.acknowledgmentIssue &&
    !c.approvalAuditIssue && !c.referenceIssues?.length ? serviceEvidence(c) : {};
  if (!c.serviceReviews.length) return evidence;
  const reviews = [];
  for (const r of c.serviceReviews) {
    const findings = ServiceFinding.array().min(1).safeParse(r.findings).data;
    if (!findings || !validServiceAudit(c.id, r.event) ||
        !c.documents.some(d => d.kind === '835' && d.id === r.document_id) ||
        (r.evidence_key === evidence.serviceReviewKey &&
         JSON.stringify(findings) !== JSON.stringify(evidence.serviceFindings)))
      return { ...evidence, serviceReviewIssue: true as const };
    reviews.push({
      at: r.event.at.toISOString(), revision: r.revision, documentId: r.document_id,
      eventId: r.event_id, findings, current: r.evidence_key === evidence.serviceReviewKey,
    });
  }
  return { ...evidence, serviceReviews: reviews };
}

// Read service evidence only for unresolved content failures, inside the queue snapshot.
// Return a bounded workflow state, never service details or the evidence key.
async function serviceQueue(
  tx: Tx,
  replies: ReadonlyMap<string, { responseProblem: string }>,
  patients: ReadonlySet<string>,
  acks: ReadonlyMap<string, unknown>,
  duplicates: ReadonlySet<string>,
  approvalAudit: ReadonlySet<string>,
) {
  const states = new Map<string, ServiceWork>();
  for (const [id, reason] of replies)
    if (reason.responseProblem === 'SERVICE_AUDIT') states.set(id, 'SERVICE_AUDIT_REQUIRED');
  const ids = [...replies].filter(([id, reason]) => reason.responseProblem === 'CONTENTS' &&
    !patients.has(id) && !acks.has(id) && !duplicates.has(id) && !approvalAudit.has(id)).map(([id]) => id);
  if (!ids.length) return states;
  const affected = await tx.local_claims.findMany({
    where: { id: { in: ids } },
    select: {
      id: true, canonical: true, review: true, batch: { select: { reference_version: true } },
      documents: { where: { kind: '835' }, select: { id: true, kind: true, payload: true, sha256: true } },
      service_reviews: { include: { event: true } },
    },
  });
  const check = await issueLookup(tx, affected.map(c => c.batch.reference_version));
  for (const c of affected) {
    if (check(c.batch.reference_version, c.review, false, false).referenceIssues?.length) continue;
    const state = serviceWork(serviceReviewView({
      ...c, parsed: CanonicalClaim.safeParse(c.canonical).data,
      serviceReviews: c.service_reviews, responseProblem: 'CONTENTS',
      patientIssue: false, acknowledgmentIssue: false, approvalAuditIssue: false,
    }));
    if (state) states.set(c.id, state);
  }
  return states;
}

function attribution(employee?: EmployeeAudit) {
  return employee ? { employee_id: employee.employeeId, employee_role: employee.role } : {};
}
// Called under the same batch lock as consumption of the approval and the posting.
// Keep legacy role-only simulations separate from individually signed commands.
async function requireIndependentFinance(
  tx: Tx,
  id: string,
  action: 'reserve' | 'initiate',
  employee?: EmployeeAudit,
  solo = false,
) {
  const records = await tx.audit_events.findMany({
    where: { entity: 'local_claim', entity_id: id, action: { in: ['APPROVE', 'RESERVE'] } },
    select: { action: true, employee_id: true, employee_role: true },
  });
  if (!employee && records.every((row) => row.employee_id === null)) return;
  const approvals = records.filter((row) => row.action === 'APPROVE');
  const reservations = records.filter((row) => row.action === 'RESERVE');
  const reviewer = approvals[0]?.employee_id;
  if (
    !employee ||
    employee.role !== 'finance' ||
    approvals.length !== 1 ||
    !reviewer ||
    approvals[0]?.employee_role !== 'reviewer' ||
    (action === 'reserve'
      ? reservations.length !== 0
      : reservations.length !== 1 ||
        !reservations[0]?.employee_id ||
        reservations[0].employee_role !== 'finance' ||
        (solo ? reservations[0].employee_id !== employee.employeeId : reservations[0].employee_id.toLowerCase() === reviewer.toLowerCase()))
  )
    throw Error('EMPLOYEE_EVIDENCE_REQUIRED');
  if (solo ? employee.employeeId !== reviewer : employee.employeeId.toLowerCase() === reviewer.toLowerCase()) throw Error('INDEPENDENT_FINANCE_REQUIRED');
}
async function event(
  tx: Tx,
  id: string,
  revision: number,
  action: string,
  actor = 'worker',
  amount?: number,
  bank_reference?: string,
  identity?: { actor_id?: string; evidence_ref?: string; resolution?: string },
  employee?: EmployeeAudit,
) {
  await tx.local_events.create({
    data: {
      ...identity,
      claim_id: id,
      revision,
      action,
      actor,
      bank_reference: bank_reference ?? null,
      amount: amount ?? null,
    },
  });
  await tx.audit_events.create({
    data: { ...attribution(employee), entity: 'local_claim', entity_id: id, actor, action },
  });
}
function coverageProjection(records: { change: unknown }[] | null) {
  if (records === null) return () => 'Coverage needs verification' as const;
  const lookup = coverageLookup(records.map((r) => EmployerChange.parse(r.change)));
  return (
    batch: { s3_demo: boolean; replay_of: string | null },
    personId: string | null,
    lines?: { serviceDate: string }[],
  ) => {
    if (batch.s3_demo || batch.replay_of) return 'Outside local comparison';
    const match = lookup({ personId, dates: lines?.map((l) => l.serviceDate) ?? [] });
    return 'group' in match ? match.group : match.reason;
  };
}
async function history(tx: Tx, batch: string, exclude?: string) {
  const rows = await tx.local_claims.findMany({
    where: { batch_id: batch, job_id: { not: null }, ...(exclude ? { id: { not: exclude } } : {}) },
  });
  return rows.map((r) => parseCanonicalClaim(r.canonical));
}
async function lock(tx: Tx, batch: string) {
  await tx.$queryRaw`SELECT id FROM local_batches WHERE id=${batch}::uuid FOR UPDATE`;
}
// Fixed synthetic actors. This adapter never verifies production credentials.
function simulation(tx: Tx, id: string) {
  return {
    async verifyBearer(token: string) {
      return token === 'synthetic' ? id : null;
    },
    async grant(actorId: string, employerId: string, role: string) {
      const grants = await tx.$queryRaw<
        { role: string }[]
      >`SELECT role FROM local_roles WHERE batch_id=${employerId}::uuid AND actor_id=${actorId}::uuid AND role=${role} AND NOT revoked FOR SHARE`;
      return grants.length === 1 ? { actorId, employerId, role } : null;
    },
  };
}
async function paymentSnapshot(tx: Tx, batch: string, period?: ServicePeriod, benchmark?: TestBenchmark) {
  const run = await tx.local_batches.findFirst({
    where: { id: batch, s3_demo: false, ready: true, replay_of: null },
    select: { id: true, reference_version: true },
  });
  if (!run) return null;
  const rows = await tx.local_claims.findMany({
    where: { batch_id: batch, claim_state: 'APPROVED' },
    include: {
      events: { select: { action: true, revision: true, amount: true, actor_id: true, consumed_at: true } },
    },
    orderBy: { id: 'asc' },
  });
  // An incorrect patient could attribute a payment to the wrong employer.
  // Reject the snapshot before grouping or filtering by service period.
  const brokenLinks = await patientLinkIssues(tx, [batch]);
  if (rows.some((row) => brokenLinks.has(row.id))) throw Error('PATIENT_LINK_MISMATCH');
  const changed = await changedSources(tx, batch);
  if (rows.some(row => changed.has(row.id))) throw Error('SUBMISSION_MISMATCH');
  const intake = await acknowledgmentIssues(tx, [batch]);
  if (rows.some((row) => intake.has(row.id))) throw Error('INVALID_ACKNOWLEDGMENT');
  if (rows.some((row) => row.scenario === 'possible-duplicate')) {
    const duplicates = await duplicateChecks(
      tx,
      brokenLinks,
      intake,
      [batch],
    );
    if (rows.some((row) => row.scenario === 'possible-duplicate' && !duplicates.links.has(row.id)))
      throw Error('DUPLICATE_EVIDENCE_MISMATCH');
  }
  // Check the original pricing inputs before any service-period or employer filter.
  // Identity and duplicate links have already been checked above.
  const check = await issueLookup(tx, [run.reference_version]);
  for (const row of rows) {
    const { referenceIssues } = check(run.reference_version, row.review, false, false);
    if (referenceIssues?.includes('REFERENCE_MISMATCH')) throw Error('REFERENCE_CHANGED');
    if (referenceIssues?.includes('SCHEDULE_MISMATCH')) throw Error('SCHEDULE_CHANGED');
    if (referenceIssues?.includes('ROSTER_MISMATCH')) throw Error('ROSTER_CHANGED');
  }
  const directory = (await verifiedEmployerHistory(tx)).map((e) => e.change);
  const journal = async (ids?: string[]) => {
    const sums = await tx.local_events.groupBy({
      by: ['action'],
      where: {
        ...(ids ? { claim_id: { in: ids } } : {}),
        claim: { batch_id: batch },
        action: { in: ['SETTLE', 'PAYMENT_RETURNED'] },
      },
      _sum: { amount: true },
    });
    const total = (action: string) => sums.find((e) => e.action === action)?._sum.amount ?? 0;
    return { settled: total('SETTLE'), returned: total('PAYMENT_RETURNED') };
  };
  const claims = rows.map((row) => {
    const claim = parseCanonicalClaim(row.canonical);
    if (
      !reservationEvidence(
        row.payment_state,
        LocalReview.parse(row.review).total,
        row.events.map((e) => ({ ...e, consumedAt: e.consumed_at })),
      ).valid
    )
      throw Error('INVALID_RESULT');
    return {
      id: row.id,
      personId: row.person_id,
      site: fixtureSite(row.scenario),
      source: { digest: claim.source.sha256, lines: claim.lines.map(line => line.lineNo) },
      dates: claim.lines.map((line) => line.serviceDate),
      billed: claim.billedCents,
      approved: LocalReview.parse(row.review).total ?? 0,
      payment: row.payment_state,
      events: row.events,
    };
  });
  const report = registeredReport(batch, claims, directory, await journal(), benchmark);
  await verifyGroup(tx, batch);
  if ((await bankIssues(tx, { batches: [batch] })).size) throw Error('BANK_EVIDENCE_MISMATCH');
  // A queued, pending or rejected 835 can be valid. Verify its evidence
  // before filtering, even if Finance has not yet reconciled the payment.
  const disputed = await responseIssues(tx, { batches: [batch] });
  if (rows.some((row) => disputed.has(row.id))) throw Error('RESPONSE_EVIDENCE_MISMATCH');
  // Compare the entire account before restricting rows to a service period.
  const balances = await requireRunLedger(tx, batch);
  if (balances.netPaid !== report.ledgerNet || balances.returned !== report.totals.returned)
    throw Error('LEDGER_CONFLICT');
  if (!period) return report;
  const selected = claims.filter((c) => firstServiceInPeriod(c.dates, period));
  const scoped = registeredReport(
    batch,
    selected,
    directory,
    await journal(selected.map((c) => c.id)),
    benchmark,
  );
  return { ...scoped, period };
}

export function createLocalClaims(
  url: string,
  exchangeId?: string,
  extended = false,
  bank?: SyntheticClaimBank | PaymentRoutes | StoredPaymentRoutes,
  reference?: TestBenchmark,
) {
  const selectionConnector = !bank ? 'local' : bank.kind === 'loopback-claims-bank' ? bank.kind : undefined;
  const benchmark = reference === undefined ? undefined : TestBenchmark.parse(reference);
  // Local multi-write operations share a bounded transaction window, including
  // claim intake, payment group updates and individual review decisions.
  const db = new PrismaClient({
    adapter: claimsAdapter(url),
    transactionOptions: { timeout: 15000 },
  });
  const jobs = createJobStore(url, policy);
  function paymentClient(
    claim: { batch_id: string; payment_connection: string | null },
    operation: 'lookup' | 'payout' | 'settlement' | 'returns',
  ): ClaimRoute {
    if (bank?.kind === 'sandbox-payment-routes' || bank?.kind === 'stored-payment-routes')
      return bank.resolve(claim.batch_id, claim.payment_connection, operation);
    if (claim.payment_connection || bank?.kind !== 'loopback-claims-bank') throw Error('BANK_MISMATCH');
    return bank;
  }
  async function lookupDispatch(
    id: string,
    employee: EmployeeAudit | undefined,
    reference?: string,
    operation: 'settlement' | 'returns' = 'settlement',
  ) {
    if (!bank) return;
    if (employee?.role !== 'finance')
      throw Error('FORBIDDEN');
    const saved = await db.local_bank_dispatch.findUnique({
      where: { claim_id: id },
      include: { claim: { select: { batch_id: true, payment_connection: true } } },
    });
    if (!saved || saved.outcome !== 'ACCEPTED') throw Error('BANK_MISMATCH');
    await requireGrant(
      simulation(db, approver),
      'Bearer synthetic',
      saved.claim.batch_id,
      'payment_approver',
    );
    // An exact repeat is resolved against the recorded posting inside the lock.
    if (reference && (await postedEvent(db, reference))) return;
    const request = Object.freeze({ clientReference: id, amountCents: saved.amount });
    const client = paymentClient(saved.claim, operation);
    const result = await client.lookup(request).catch(() => null);
    if (!result) throw Error('BANK_OUTCOME_UNKNOWN');
    return verifiedBankRecord(request, result);
  }
  async function checkOutbound(
    tx: Tx,
    doc: {
      id: string;
      claim_id: string;
      kind: string;
      payload: unknown;
      sha256: string | null;
    },
    confirming = false,
  ) {
    // A publication and its audit event commit together. Conflicting evidence
    // must never cause a second transport call or a second success record.
    if (
      (await tx.audit_events.findFirst({
        where: { entity_id: doc.id, action: { in: ['LOCAL_PUBLICATION', 'S3_DEMO_PICKUP'] } },
        select: { id: true },
      }))
    )
      throw Error('PUBLICATION_AUDIT_MISMATCH');
    if (doc.kind !== '835') {
      if (doc.sha256 !== null) throw Error('INVALID_ACKNOWLEDGMENT');
      return verifyAcknowledgments(tx, doc.claim_id, exchangeId, doc, confirming ? 'confirming' : 'pending');
    }
    const claim = await tx.local_claims.findFirstOrThrow({
      where: {
        id: doc.claim_id,
        remit_state: 'READY',
        batch: { s3_demo: !!exchangeId, ...(exchangeId ? { id: exchangeId } : {}) },
      },
      include: { ...identityEvidence, batch: { select: { trigger_at: true, s3_demo: true, replay_of: true } } },
    });
    const events = await tx.local_events.findMany({ where: { claim_id: claim.id } });
    await requireOriginalSubmission(tx, claim);
    if (claim.escalated || claim.reasons.length) throw Error('REVIEW_BLOCKED');
    await requireClosedReview(tx, claim, events);
    verifyRemittance(doc, { ...claim, events }, false);
    if (claim.scenario === 'possible-duplicate')
      await verifyDuplicate(tx, { ...claim, events }, preparer, false);
    await verifyBank(tx, claim.id);
    await verifyAcknowledgments(tx, claim.id, exchangeId);
    const review = LocalReview.parse(claim.review);
    const { schedule, reference } = await verifiedSchedule(tx, claim.batch_id, review.schedule);
    const roster = await verifiedRoster(tx, reference, review.roster);
    const canonical = parseCanonicalClaim(claim.canonical);
    const fresh = priceLocal(canonical, [], roster, schedule);
    if (
      fresh.holds.length ||
      !review.eligible ||
      JSON.stringify(LocalReview.parse(fresh.review)) !== JSON.stringify(review)
    )
      throw Error('REPRICE_REQUIRED');
    await verifyGroup(tx, claim.batch_id, claim.id);
    await requireRemittanceLedger(tx, claim.batch_id, claim.id);
  }
  async function verifiedZeroPrice(
    tx: Tx,
    batch: string,
    canonical: ReturnType<typeof parseCanonicalClaim>,
    review: ReturnType<typeof LocalReview.parse>,
  ) {
    const { schedule, reference } = await verifiedSchedule(tx, batch, review.schedule);
    const roster = await verifiedRoster(tx, reference, review.roster);
    const fresh = priceLocal(canonical, [], roster, schedule);
    const line = review.lines[0];
    if (!review.eligible || review.total !== 0 ||
        JSON.stringify(LocalReview.parse(fresh.review)) !== JSON.stringify(review) ||
        fresh.holds.length !== 1 || fresh.holds[0] !== 'ZERO_PAY_REVIEW' ||
        review.lines.length !== 1 || !line?.entryId || line.paid !== 0)
      throw Error('REPRICE_REQUIRED');
    return { schedule: review.schedule, entry: line.entryId, code: line.code, priced: line.paid };
  }

  async function applyClaim(
    tx: Tx,
    command: Exclude<LocalCommand, { action: 'retry' | 'start' }>,
    trace?: string,
    role: Operator = 'sandbox',
    employee?: EmployeeAudit,
    bankStep?: BankStep,
    proof?: BankRecord,
    connection: string | null = null,
  ) {
    const id = command.id;
    // Match Plan Manager lock order before taking the claim write lock.
    if (command.action === 'review_update' && command.planCheck?.submitRule)
      await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(70412026)`;
    const { batch_id } = await tx.local_claims.findUniqueOrThrow({ where: { id } });
    await lock(tx, batch_id);
    const c = {
      ...(await tx.local_claims.findUniqueOrThrow({ where: { id }, include: identityEvidence })),
      batch: await tx.local_batches.findUniqueOrThrow({ where: { id: batch_id } }),
      events: await tx.local_events.findMany({ where: { claim_id: id } }),
      documents: await tx.local_documents.findMany({ where: { claim_id: id } }),
    };
    if (['reserve', 'replenish', 'initiate', 'settle', 'reconcile', 'review_payout', 'flag_audit'].includes(command.action))
      await requireGrant(
        simulation(tx, approver),
        'Bearer synthetic',
        batch_id,
        'payment_approver',
      );
    if (command.action === 'reconcile' && c.events.some((e) => e.action === 'PAYMENT_RETURNED'))
      throw Error('RETURNED');
    if (command.action === 'refer_exchange') {
      if (role !== 'admin' && role !== 'sandbox') throw Error('ROLE_DENIED');
      if (!command.confirmed || !c.batch.ready || c.batch.s3_demo || c.receipt_id !== command.receipt ||
          c.version !== command.version) throw Error('STALE');
      await recordReferral(tx,command,batch_id,attribution(employee));
      return;
    }
    if (command.action === 'flag_audit') {
      if (role !== 'finance') throw Error('ROLE_DENIED');
      if (!command.confirmed || !c.batch.ready || c.version !== command.version || c.claim_state !== 'APPROVED')
        throw Error('STALE');
      if (command.reservationReceipt) {
        if (c.batch.s3_demo || c.receipt_id!==command.reservationReceipt) throw Error('STALE');
        await recordReferral(tx, {action:'refer_exchange', issue:'RESERVATION', stage:'OPERATIONS',
          id, version:c.version, receipt:command.reservationReceipt, document:null, previous:null,
          confirmed:true},batch_id,attribution(employee),true);
        return;
      }
      // The batch lock serializes referrals. Preserve the signed claim revision and financial events.
      const findings = await bankFindings(tx, { claim: id });
      if (!findings.approvalAudit.has(id)) throw Error('STALE');
      if (!findings.auditReferrals.has(id)) {
        await tx.audit_events.create({ data: {
          ...attribution(employee), entity: 'local_claim', entity_id: id,
          actor: 'simulated finance', action: 'APPROVAL_AUDIT_REFERRED',
        } });
      }
      return;
    }
    // Reuse the same evidence checks without changing ownership or claim state.
    const step = command.action === 'investigation_step' ? command : undefined;
    if (command.action === 'investigation_step') {
      const plan = investigationDraft(c.reasons, c.escalated, c.owner, LocalReview.parse(c.review).evidence);
      if (!plan || (step?.purpose && (step.step !== 'REVIEWED' || plan.operation !== 'NOTE')))
        throw Error('INVALID_REVIEW_UPDATE');
      command = { id, version: command.version, action: 'review_update', ...plan, investigation: command.evidence };
    }
    if (command.action === 'review_update') {
      const transfer = command.operation === 'ASSIGN' && c.escalated;
      const specialist =
        transfer || command.operation === 'RETURN' || (command.operation === 'NOTE' && c.escalated);
      if (
        specialist
          ? !c.escalated || !ownsEscalation(role, c.owner)
          : role !== 'reviewer' && role !== 'sandbox'
      )
        throw Error('ROLE_DENIED');
      if (
        !c.batch.ready ||
        command.version !== c.version ||
        !['HELD', 'REVIEW'].includes(c.claim_state)
      )
        throw Error('STALE');
      const actor = await requireGrant(
        simulation(tx, preparer),
        'Bearer synthetic',
        batch_id,
        'reviewer',
      );
      await requireReviewRouting(tx, c);
      const { operation, owner, note, confirmedReview } = command;
      if (operation === 'RETURN' ? !ReviewConfirmation.safeParse(confirmedReview).success :
          confirmedReview !== undefined) throw Error('INVALID_REVIEW_UPDATE');
      if (confirmedReview === 'SERVICE_RATE' && c.owner !== 'PRICING')
        throw Error('INVALID_REVIEW_UPDATE');
      if (
        (operation === 'ESCALATE' && (c.escalated || owner === 'REVIEWER')) ||
        (operation === 'RETURN' && (!c.escalated || owner !== 'REVIEWER')) ||
        (operation === 'NOTE' && owner !== c.owner) ||
        (operation === 'ASSIGN' && (owner === c.owner || (transfer && owner === 'REVIEWER')))
      )
        throw Error('INVALID_REVIEW_UPDATE');
      // A recorded plan response is evidence for this specific zero-priced
      // service. Rebuild it before any plan or supporting evidence write.
      if (c.reasons.includes('ZERO_PAY_REVIEW') &&
          (command.planCheck || command.supportCheck || operation === 'RETURN' || owner === 'PRICING'))
        await requirePlanCorrespondence(tx, [id]);
      const zeroEvidence = async () => {
        await requireOriginalSubmission(tx, c);
        await verifyAcknowledgments(tx, id, c.batch.s3_demo ? batch_id : undefined);
        await verifyBank(tx, id);
        const canonical = parseCanonicalClaim(c.canonical);
        const review = LocalReview.parse(c.review);
        if (!singleZeroService(review) || canonical.lines.length !== 1) throw Error('REPRICE_REQUIRED');
        const pricing = await verifiedZeroPrice(tx, batch_id, canonical, review);
        return { canonical, pricing };
      };
      let planRecord: PlanRecord | undefined;
      let supportRecord: SupportRecord | undefined;
      if (!command.supportCheck && c.reasons.includes('ZERO_PAY_REVIEW') &&
          (c.escalated || operation !== 'NOTE' || command.planCheck || command.investigation || command.rosterStep)) {
        const active = await tx.local_review_actions.findFirst({
          where: { claim_id: id, support_record: { not: Prisma.DbNull } },
          select: { revision: true },
        });
        if (active) throw Error('INVALID_REVIEW_UPDATE');
      }
      if (command.supportCheck) {
        const stage = command.supportCheck.step;
        const referral = stage === 'PRICE_REVIEW';
        const correction = stage === 'RATE_DISPUTE';
        const clarify = stage === 'SOURCE_DISPUTE';
        const pricingCase = referral || correction || clarify;
        if (command.planCheck || command.prior || command.rosterStep || command.investigation ||
            command.supportCheck.confirmed !== true || operation !== (referral ? 'ESCALATE' : clarify ? 'RETURN' : 'NOTE') ||
            c.escalated !== (correction || clarify) || c.owner !== (correction || clarify ? 'PRICING' : 'REVIEWER') ||
            owner !== (referral || correction ? 'PRICING' : 'REVIEWER') ||
            (clarify && confirmedReview !== 'SERVICE_RATE') ||
            c.claim_state !== 'HELD' || c.reasons.length !== 1 || c.reasons[0] !== 'ZERO_PAY_REVIEW' ||
            c.payment_state !== 'NONE' || c.remit_state !== 'NONE' ||
            c.documents.some(d=>d.kind === '835' || !d.sent_at)) throw Error('INVALID_REVIEW_UPDATE');
        const { canonical, pricing } = await zeroEvidence();
        supportRecord=await recordPlanSupport(tx,id,c.version,canonical.lines,
          command.supportCheck,note,employee?.employeeId ?? null,pricingCase ? pricing : undefined);
      } else if (Object.values(supportNotes).some(text=>text===note)) {
        throw Error('INVALID_REVIEW_UPDATE');
      } else if (command.planCheck) {
        const { step: planStep, confirmed } = command.planCheck;
        if (confirmed !== true || command.prior || command.investigation ||
            operation !== (c.owner ? 'NOTE' : 'ASSIGN') ||
            owner !== (c.escalated ? 'BENEFITS' : 'REVIEWER') ||
            (c.owner && owner !== c.owner) || c.claim_state !== 'HELD' ||
            c.reasons.length !== 1 || c.reasons[0] !== 'ZERO_PAY_REVIEW' ||
            c.payment_state !== 'NONE' || c.remit_state !== 'NONE' || c.documents.some(d => d.kind === '835' || !d.sent_at) ||
            note !== planNote(planStep)) throw Error('INVALID_REVIEW_UPDATE');
        const history = await tx.local_review_actions.findMany({where:{claim_id:id}});
        if (!planActions(history).includes(planStep)) throw Error('STALE');
        const { canonical } = await zeroEvidence();
        const proposing = ['DRAFT','CORRECT','MATCH'].includes(planStep);
        if (proposing !== !!command.planCheck.reference) throw Error('INVALID_REVIEW_UPDATE');
        const latest = latestPlan(history);
        const reference = proposing ? command.planCheck.reference :
          planStep === 'VERIFY' ? PlanRecord.safeParse(latest?.plan_record).data?.reference : undefined;
        if ((planStep === 'VERIFY' && !reference) ||
            (reference && !planReferenceApplies(reference,canonical.lines))) throw Error('REPRICE_REQUIRED');
        if (planStep === 'CORRECT' || planStep === 'DRAFT' ||
            (planStep === 'VERIFY' && !PlanRecord.safeParse(latest?.plan_record).data?.ruleId)) {
          const published = (await currentPlanFinding(tx, id, role)).reference;
          if (published && isDeepStrictEqual(published, reference)) throw Error('STALE');
          const prior = previousPlanReference(history);
          if (planStep === 'CORRECT' && prior && isDeepStrictEqual(prior, reference))
            throw Error('INVALID_REVIEW_UPDATE');
        }
        const { reason, ruleId, submitRule, absence } = command.planCheck;
        if (proposing !== !!command.planCheck.written) throw Error('INVALID_REVIEW_UPDATE');
        const written = planStep === 'VERIFY' ? PlanRecord.safeParse(latest?.plan_record).data?.written
          : command.planCheck.written;
        if ((planStep === 'VERIFY' && !written) || (written && written.received > new Date().toISOString().slice(0,10)))
          throw Error('INVALID_REVIEW_UPDATE');
        if ((planStep === 'NO_RULE') !== !!absence) throw Error('INVALID_REVIEW_UPDATE');
        if (absence) {
          const current = await currentPlanFinding(tx,id,role);
          if (!PolicyAbsence.required().safeParse(absence).success || absence.service !== current.service || absence.serviceDate !== current.date ||
              absence.received > current.asOf.slice(0,10) || current.revision !== c.version ||
              !canRecordPolicyAbsence(current.status) ||
              history.some(u=>PlanRecord.safeParse(u.plan_record).data?.absence?.source === absence.source))
            throw Error('STALE');
        }
        if (submitRule && (planStep !== 'VERIFY' || !['DRAFT', 'CORRECT'].includes(planProgress(history) ?? '')))
          throw Error('INVALID_REVIEW_UPDATE');
        const reasons = planStep === 'CLARIFY' ? clarificationReasons :
          planStep === 'CANCEL' ? withdrawalReasons : undefined;
        if (reasons ? !reason || !Object.hasOwn(reasons, reason) : reason !== undefined)
          throw Error('INVALID_REVIEW_UPDATE');
        if ((planStep === 'MATCH') !== !!ruleId) throw Error('INVALID_REVIEW_UPDATE');
        const link = ruleId ?? (planStep === 'VERIFY' ? PlanRecord.safeParse(latest?.plan_record).data?.ruleId : undefined);
        if (link) {
          const match = await currentPlanFinding(tx, id, role);
          if (match.status !== 'Matched' || match.request !== link || match.revision !== c.version ||
              !isDeepStrictEqual(match.reference, reference)) throw Error('STALE');
        }
        planRecord = {
          ...(planStep === 'CLARIFY' && reason && {clarification:clarificationRequest(canonical.lines[0]!,reason)}),
          ...(written && { written }), ...(absence && {absence}), ...(reason && { reason }), ...(link && { ruleId:link }), step:planStep, confirmed:true, event:randomUUID(), employee:employee?.employeeId ?? null,
          ...(reference && {reference})};
      } else {
        if (note.startsWith(planPrefix)) throw Error('INVALID_REVIEW_UPDATE');
        if (c.reasons.includes('ZERO_PAY_REVIEW') && (operation === 'RETURN' || owner === 'PRICING')) {
          const history = await tx.local_review_actions.findMany({where:{claim_id:id}});
          if (planPending(planProgress(history))) throw Error('INVALID_REVIEW_UPDATE');
        }
      }
      let comparison;
      if (command.prior) {
        const { id: priorId, version, finding, reassesses } = command.prior;
        if (specialist || command.investigation || owner !== 'REVIEWER' ||
            operation !== (c.owner ? 'NOTE' : 'ASSIGN') || note !== priorNotes[finding])
          throw Error('INVALID_REVIEW_UPDATE');
        const { current, candidates } = await priorClaims(tx, { id, search: '' }, priorId, reassesses);
        const prior = candidates[0];
        if (!prior || prior.version !== version) throw Error('STALE');
        comparison = { current, prior, finding, ...(reassesses ? { reassesses } : {}) };
      } else if (Object.values(priorNotes).includes(note)) throw Error('INVALID_REVIEW_UPDATE');
      if (c.reasons.includes('PROVIDER_NOT_ON_LIST') && c.escalated && c.owner === 'BENEFITS' && !command.rosterStep) {
        const history = await tx.local_review_actions.findMany({where:{claim_id:id},orderBy:{revision:'desc'}});
        const latest = activeRosterUpdate(history);
        if (!latest && history.some(u => u.roster_record) &&
            (operation === 'RETURN' || command.investigation)) throw Error('INVALID_REVIEW_UPDATE');
        const record = latest?.roster_record as RosterRecord | undefined;
        if (record && (record.step === 'RECEIVED' || transfer || command.investigation ||
            (operation === 'RETURN' && record.result !== 'RECHECK_PROVIDER')))
          throw Error('INVALID_REVIEW_UPDATE');
      }
      let rosterRecord: RosterRecord | undefined;
      let rosterHistory: { revision: number; action: string; roster_record: unknown }[] = [];
      if (command.rosterStep || command.investigation) {
        if (command.rosterStep && (command.investigation || command.planCheck || command.prior ||
            operation !== 'NOTE' || owner !== 'BENEFITS' || !c.escalated || c.owner !== owner ||
            c.claim_state !== 'HELD' ||
            c.reasons.length !== 1 || c.reasons[0] !== 'PROVIDER_NOT_ON_LIST' ||
            c.remit_state !== 'NONE')) throw Error('INVALID_REVIEW_UPDATE');
        const historyChecks = await checkedUpdates(tx, [id]);
        if (comparisonBlocked(historyChecks))
          throw Error('INVALID_REVIEW_UPDATE');
        if (command.rosterStep)
          rosterHistory = historyChecks;
        const plan = investigationDraft(c.reasons, c.escalated, c.owner, LocalReview.parse(c.review).evidence);
        if (!plan || plan.operation !== operation || plan.owner !== owner || (!command.rosterStep && plan.note !== note))
          throw Error('INVALID_REVIEW_UPDATE');
        if (command.investigation && operation === 'ESCALATE' &&
            returnedReferral(c.reasons, historyChecks)) throw Error('INVALID_REVIEW_UPDATE');
        if (command.investigation && operation === 'NOTE') {
          // A transfer or manual note may advance the revision without changing
          // evidence. Only the latest zero-pay finding has a separate return check.
          const saved = savedSpecialistFinding(historyChecks, owner, command.investigation);
          if (step?.purpose === 'PRICING_RETURN'
            ? !saved || saved !== historyChecks.at(-1) ||
              !canReviewPricingReturn(owner, c.reasons, LocalReview.parse(c.review))
            : !!saved)
            throw Error('INVALID_REVIEW_UPDATE');
        }
      } else if (Object.values(rosterNotes).includes(note) || note.startsWith(investigationPrefix)) {
        throw Error('INVALID_REVIEW_UPDATE');
      }
      // A signed handoff attests to the current evidence, even on the manual path.
      if (operation === 'RETURN' || command.rosterStep || command.investigation) {
        await requireOriginalSubmission(tx, c);
        await verifyAcknowledgments(tx, id, c.batch.s3_demo ? batch_id : undefined);
        await verifyBank(tx, id);
        const review = LocalReview.parse(c.review);
        const canonical = parseCanonicalClaim(c.canonical);
        const { source, roster: rosterId, schedule: scheduleId } = command.investigation ??
          {source:canonical.source.sha256, roster:review.roster, schedule:review.schedule};
        if (
          source !== canonical.source.sha256 ||
          canonical.source.receiptId !== c.receipt_id ||
          review.roster !== rosterId ||
          review.schedule !== scheduleId ||
          c.documents.some((d) => !d.sent_at || d.kind === '835') ||
          c.payment_state !== 'NONE' ||
          c.remit_state !== 'NONE' ||
          (c.scenario === 'possible-duplicate' && operation !== 'RETURN')
        )
          throw Error('REPRICE_REQUIRED');
        const { schedule, reference } = await verifiedSchedule(tx, batch_id, scheduleId);
        const roster = await verifiedRoster(tx, reference, rosterId);
        const fresh = priceLocal(canonical, [], roster, schedule);
        // Pricing does not reproduce intake duplicate holds. Verify the pair
        // and any separate resolution without resolving it during a handoff.
        const holds = [...fresh.holds];
        if (c.scenario === 'possible-duplicate') {
          const unresolved = !c.events.some((e) => e.action === 'RESOLVE');
          await verifyDuplicate(tx, c, preparer, unresolved);
          if (unresolved) holds.push('POTENTIAL_DUPLICATE');
        }
        if (
          JSON.stringify(LocalReview.parse(fresh.review)) !== JSON.stringify(review) ||
          JSON.stringify(holds.sort()) !== JSON.stringify([...c.reasons].sort()) ||
          holds.length > 0 !== (c.claim_state === 'HELD')
        )
          throw Error('REPRICE_REQUIRED');
        if (command.rosterStep) {
          rosterRecord = checkRosterReply(command.rosterStep,
            rosterHistory,
            review, canonical, id, c.version, employee?.employeeId ?? actor.actorId, randomUUID(), employee?.employeeId ?? null);
          if (note !== rosterNotes[rosterRecord.result]) throw Error('INVALID_REVIEW_UPDATE');
        }
      }
      const revision = c.version + 1;
      const actingRole = specialist ? c.owner! : 'REVIEWER';
      const reviewId = step?.reviewId ?? command.reviewId;
      if (!step && !!command.investigation !== !!reviewId) throw Error('INVALID_REVIEW_UPDATE');
      if (reviewId) {
        const prior = await tx.local_investigation_steps.findMany({
          where: { review_id: reviewId }, include: { event: true },
        });
        const signed = prior[0];
        if (step?.step === 'REVIEWED' ? prior.length !== 0 :
          prior.length !== 1 || !signed || signed.step !== 'REVIEWED' ||
          signed.claim_id !== id || signed.revision !== c.version || signed.team !== actingRole ||
          signed.event.employee_id !== (employee?.employeeId ?? null) ||
          signed.event.employee_role !== (employee?.role ?? null) ||
          signed.event.entity !== 'local_claim' || signed.event.entity_id !== id ||
          signed.event.action !== 'INVESTIGATION_REVIEWED' ||
          signed.event.actor !== 'simulated ' + actingRole.toLowerCase() ||
          !command.investigation || !isDeepStrictEqual(signed.evidence, command.investigation))
          throw Error('INVALID_REVIEW_UPDATE');
      }
      if (step) {
        const event = await tx.audit_events.create({ data: {
          ...attribution(employee), entity: 'local_claim', entity_id: id,
          actor: 'simulated ' + actingRole.toLowerCase(), action: 'INVESTIGATION_' + step.step,
        } });
        await tx.local_investigation_steps.create({ data: {
          event_id: event.id, claim_id: id, revision: c.version, review_id: step.reviewId,
          team: actingRole, step: step.step, evidence: step.evidence,
          summary: step.purpose === 'PRICING_RETURN' ? pricingReturnEvidenceText :
            step.step === 'REVIEWED' ? reviewEvidenceText : note.slice(investigationPrefix.length),
        } });
        return;
      }
      await tx.local_claims.update({
        where: { id, version: c.version },
        data: {
          version: revision,
          owner,
          escalated: transfer || (operation === 'NOTE' ? c.escalated : operation === 'ESCALATE'),
        },
      });
      const reviewAction = await tx.local_review_actions.create({
        data: {
          audit_expected: true,
          claim_id: id,
          revision,
          actor_id: actor.actorId,
          acting_role: actingRole,
          ...(planRecord && { plan_record: planRecord }),
          ...(supportRecord && { support_record: supportRecord }),
          ...(rosterRecord && { roster_record: rosterRecord }),
          ...(command.investigation && { investigation: command.investigation, review_id: reviewId! }),
          ...(comparison && { comparison }),
          owner,
          action: operation,
          note,
        },
      });
      const event = await tx.audit_events.create({
        data: {
          at: reviewAction.at, review_revision: revision,
          ...(planRecord && {id:planRecord.event}),
          ...(supportRecord && {id:supportRecord.event}),
          ...(rosterRecord && {id:rosterRecord.event}),
          ...attribution(employee),
          entity: 'local_claim',
          entity_id: id,
          actor: 'simulated ' + actingRole.toLowerCase(),
          action: confirmedReview ? 'REVIEW_RETURN' : supportRecord ? 'PLAN_SUPPORT_' + supportRecord.step : planRecord ? 'PLAN_EVIDENCE_' + planRecord.step : rosterRecord ? 'ROSTER_' + rosterRecord.step : transfer ? 'ESCALATION_TRANSFERRED' : 'REVIEW_' + operation,
        },
      });
      if (command.planCheck?.submitRule) {
        const { group, base, target } = command.planCheck.submitRule;
        await savePlanChange(tx, { action: 'link', claim: id, revision, group, base,
          confirmed: command.planCheck.confirmed, ...(target && { target }) }, role, employee);
      }
      if (confirmedReview) {
        await tx.local_review_confirmations.create({ data: {
          event_id: event.id, claim_id: id, revision, statement: reviewStatements[confirmedReview],
        } });
      }
      if (comparison) {
        await tx.local_comparison_audit.create({
          data: {
            event_id: event.id, claim_id: id, revision, prior_id: comparison.prior.id,
            employee_id: event.employee_id, confirmed_at: event.at, action: operation, evidence: comparison,
          },
        });
      }
      return;
    }
    if (c.escalated) throw Error('ESCALATED');
    if (command.action === 'retry_exchange') {
      if (!c.batch.s3_demo || !c.batch.ready || command.version !== c.version) throw Error('STALE');
      const failure = new Date(command.failedAt);
      const result = await tx.local_documents.updateMany({
        where: {
          id: command.documentId,
          claim_id: id,
          OR: [{ failed_at: failure }, { response_failed_at: failure }],
        },
        data: { failed_at: null, response_failed_at: null },
      });
      if (!result.count) throw Error('NOT_FAILED');
      await tx.audit_events.create({
        data: {
          ...attribution(employee),
          entity: 'local_document',
          entity_id: command.documentId,
          actor: 'local operator',
          action: 'EXCHANGE_RETRY_REQUESTED',
        },
      });
      return;
    }
    // Manual notes and failed-exchange retry requests remain available above.
    // Every decision below, including each bank dispatch step, requires fresh evidence.
    await requireOriginalSubmission(tx, c);
    if (command.action === 'settle') {
      await verifyBank(tx, c.id);
      const dispatch = await tx.local_bank_dispatch.findUnique({ where: { claim_id: id } });
      if (
        dispatch &&
        (dispatch.outcome !== 'ACCEPTED' ||
          dispatch.bank_reference !== command.bankReference ||
          dispatch.amount !== command.confirmedCents ||
          employee?.role !== 'finance')
      )
        throw Error('BANK_MISMATCH');
      const prior = await bankPosting(tx, command.bankReference, c.id);
      if (prior) {
        if (
          ['SETTLE', 'BANK_MISMATCH'].includes(prior.action) &&
          prior.claim_id === c.id &&
          prior.amount === command.confirmedCents
        ) {
          await verifyGroup(tx, batch_id, id);
          await requireRunLedger(tx, batch_id);
          return;
        }
        throw new Error('REFERENCE_CONFLICT');
      }
      await confirmDispatch(tx, id, employee, proof);
    }
    let responseReceipt: string | undefined;
    if (command.action === 'acknowledge') {
      const d = c.documents.find(
        (d) => d.id === command.documentId && d.kind === '835' && d.sent_at,
      );
      if (!d || d.sha256 !== createHash('sha256').update(JSON.stringify(d.payload)).digest('hex'))
        throw new Error('UNMATCHED_RESPONSE');
      verifyRemittance(d, c, true);
      if (!c.batch.s3_demo) {
        const receiptFor = await labReplyReceipts(tx, [d.id]);
        const receipt = receiptFor(d.id, c.id, d.sha256, command.response);
        if (receipt === null) throw Error('RESPONSE_EVIDENCE_MISMATCH');
        if (receipt && employee?.role !== 'admin') throw Error('EMPLOYEE_EVIDENCE_REQUIRED');
        responseReceipt = receipt?.receipt_id;
      }
      if (command.receiptId !== responseReceipt) throw Error('RESPONSE_EVIDENCE_MISMATCH');
      if ((await responseIssues(tx, { claim: id })).size) throw Error('RESPONSE_EVIDENCE_MISMATCH');
      await verifyGroup(tx, batch_id, id);
      if (d.response_kind) {
        if (d.response_kind + '_' + d.response_result === command.response) return;
        throw new Error('CONFLICTING_RESPONSE');
      }
      if (d.requested_response) {
        if (d.requested_response !== command.response) throw Error('CONFLICTING_RESPONSE');
        if (!exchangeId) return;
      }
      if (exchangeId) {
        if (!c.batch.s3_demo || batch_id !== exchangeId || !d.requested_response)
          throw Error('WRONG_EXCHANGE');
        const { sha256, keys, size } = expectedReply(exchangeId, d.id, d.sha256!, command.response);
        if (
          (await tx.demo_objects.count({
            where: {
              batch_id,
              sha256,
              verified_at: { not: null },
              size,
              object_key: { in: keys },
            },
          })) !== 3
        )
          throw Error('UNVERIFIED_RESPONSE');
      }
    }
    if (!c.batch.ready || command.version !== c.version || !c.review) throw new Error('STALE');
    const review = LocalReview.parse(c.review);
    const amount = review.total;
    if (!amount || c.documents.some((d) => d.kind !== '835' && !d.sent_at))
      throw new Error('BLOCKED');
    const canonical = parseCanonicalClaim(c.canonical);
    if (
      command.action === 'resolve' ||
      (c.scenario === 'possible-duplicate' &&
        ['approve', 'reserve', 'initiate', 'settle', 'reconcile', 'review_payout'].includes(command.action))
    ) {
      await verifyDuplicate(tx, c, preparer, command.action === 'resolve');
      // The other claim can change without incrementing this claim's version.
      // Recheck before clearing the hold. Resolution itself changes the snapshot.
      if (command.action === 'resolve' && comparisonBlocked(await checkedUpdates(tx, [id])))
        throw Error('DUPLICATE_EVIDENCE_MISMATCH');
    }
    // Rebuild the decision from the pinned synthetic inputs, including on payout.
    const { schedule, reference } = await verifiedSchedule(tx, batch_id, review.schedule);
    const roster = await verifiedRoster(tx, reference, review.roster);
    const fresh = priceLocal(canonical, [], roster, schedule);
    // Require the same dated evidence as outbound verification, even on older reviews.
    if (
      canonical.source.receiptId !== c.receipt_id ||
      fresh.holds.length ||
      !review.eligible ||
      JSON.stringify(review) !== JSON.stringify(LocalReview.parse(fresh.review))
    )
      throw new Error('REPRICE_REQUIRED');
    if (command.action !== 'resolve' && c.reasons.length) throw Error('REVIEW_BLOCKED');
    await verifyAcknowledgments(tx, id, c.batch.s3_demo ? batch_id : undefined);
    assertBalanced({
      amount,
      claims: [
        {
          id,
          paid: amount,
          billed: canonical.billedCents,
          lines: review.lines.map((l) => ({
            billed: l.billed,
            paid: l.paid!,
            adjustments: [l.adjustment!],
          })),
        },
      ],
    });
    const solo = bank?.kind === 'stored-payment-routes' && employee?.role === 'finance' &&
      (command.action === 'reserve' || command.action === 'initiate') &&
      await bank.solo(tx, batch_id, id, employee.employeeId, c.payment_connection);
    if (['approve', 'reserve', 'review_payout', 'propose_line'].includes(command.action))
      await requireClosedReview(tx, c, c.events);
    if (command.action === 'propose_line') {
      if (
        c.batch.s3_demo ||
        c.claim_state !== 'REVIEW' ||
        c.payment_state !== 'NONE' ||
        c.reasons.length
      )
        throw Error('REVIEW_BLOCKED');
      const request = LocalCommand.parse(command);
      if (request.action !== 'propose_line') throw Error('INVALID_REQUEST');
      const actor = await requireGrant(
        simulation(tx, preparer),
        'Bearer synthetic',
        batch_id,
        'reviewer',
      );
      const proposal = previewLineProposal(canonical, review, request.lineNo, request.amountCents);
      const revision = c.version + 1;
      await tx.local_claims.update({
        where: { id, version: c.version },
        data: { version: revision, owner: 'PRICING', escalated: true },
      });
      const proposalAction = await tx.local_review_actions.create({
        data: {
          audit_expected: true,
          claim_id: id,
          revision,
          actor_id: actor.actorId,
          acting_role: 'REVIEWER',
          owner: 'PRICING',
          action: 'ESCALATE',
          note: request.reason,
          proposal,
        },
      });
      await tx.audit_events.create({
        data: {
          ...attribution(employee), at: proposalAction.at, review_revision: revision,
          entity: 'local_claim',
          entity_id: id,
          actor: 'simulated reviewer',
          action: 'LINE_CHANGE_PROPOSED',
        },
      });
      return;
    }
    let { payment_state: payment, claim_state: state, remit_state: remit, reasons } = c;
    if (['reserve', 'initiate', 'settle', 'reconcile', 'replenish', 'review_payout'].includes(command.action)) {
      if (state !== 'APPROVED') throw Error('INVALID_RESULT');
      const evidence = reservationEvidence(
        payment,
        amount,
        c.events.map((e) => ({ ...e, consumedAt: e.consumed_at })),
      );
      if (!evidence.valid) throw Error('INVALID_RESULT');
      if (!trace) await verifyGroup(tx, batch_id, id);
    }
    if (['replenish', 'settle'].includes(command.action))
      await requireRunLedger(tx, batch_id);
    if (command.action === 'review_payout') {
      if (employee?.role !== 'finance') throw Error('EMPLOYEE_EVIDENCE_REQUIRED');
      await verifyBank(tx, id);
      const instruction = await tx.local_bank_dispatch.findUnique({ where: { claim_id: id } });
      if (
        c.batch.s3_demo || payment !== 'RESERVED' || remit !== 'NONE' ||
        c.documents.some(d => d.kind === '835') ||
        instruction?.outcome !== 'REJECTED' || instruction.version !== c.version ||
        instruction.bank_reference !== command.bankReference ||
        command.amount !== amount || instruction.amount !== amount
      ) throw Error('BANK_EVIDENCE_MISMATCH');
      await tx.local_claims.update({
        where: { id, version: c.version },
        data: { version: { increment: 1 } },
      });
      await event(tx, id, c.version + 1, 'PAYOUT_REVIEWED', 'simulated finance', amount,
        undefined, {actor_id: approver, evidence_ref: command.bankReference}, employee);
      return;
    }
    let actor = 'simulated reviewer',
      posting: number | undefined;
    const action = command.action;
    let label = command.action === 'acknowledge' ? command.response : action.toUpperCase();
    if (
      (action === 'resolve' &&
        state === 'HELD' &&
        reasons.length === 1 &&
        reasons[0] === 'POTENTIAL_DUPLICATE') ||
      (action === 'approve' && state === 'REVIEW')
    ) {
      const request =
        action === 'resolve'
          ? {
              action: 'resolve_duplicate',
              reason: 'Synthetic distinct encounter',
              evidenceRef: c.receipt_id,
            }
          : { action: 'approve_as_priced' };
      await reviewPreflight(
        simulation(tx, preparer),
        'Bearer synthetic',
        {
          id,
          revision: c.version,
          employerId: batch_id,
          open: true,
          holds: reasons,
          priced: true,
          balanced: true,
        },
        { taskId: id, revision: c.version, ...request },
      );
      if (action === 'approve') posting = amount;
      state = action === 'resolve' ? 'REVIEW' : 'APPROVED';
      reasons = [];
    } else if (
      action === 'replenish' &&
      payment === 'AWAITING_FUNDS' &&
      !c.batch.opening_cents &&
      !c.batch.replenished_at
    ) {
      await tx.local_batches.update({
        where: { id: batch_id },
        data: { replenished_at: new Date() },
      });
      actor = 'local bank';
      posting = 500000;
    } else if (
      action === 'reserve' &&
      state === 'APPROVED' &&
      ['NONE', 'AWAITING_FUNDS'].includes(payment)
    ) {
      await requireIndependentFinance(tx, id, 'reserve', employee, solo);
      await verifyBank(tx, id);
      const group = {
        employerId: batch_id,
        accountId: batch_id,
        batchId: batch_id,
        payeeId: localFundingExample.payee,
      };
      const spent = await tx.local_events.aggregate({
        where: { claim: { batch_id }, action: 'RESERVE' },
        _sum: { amount: true },
      });
      const ledger = await requireRunLedger(tx, batch_id);
      const funded = c.batch.replenished_at ? 500000 : c.batch.opening_cents;
      if (ledger.funded !== funded || ledger.available !== funded - (spent._sum.amount ?? 0))
        throw Error('LEDGER_CONFLICT');
      const funds = await checkFunding(
        simulation(tx, approver),
        'Bearer synthetic',
        {
          ...group,
          preparedBy: c.events.find((e) => e.action === 'APPROVE')!.actor_id!,
          totalCents: amount,
          claims: [{ ...group, id, held: false, dueCents: amount }],
        },
        {
          employerId: batch_id,
          id: batch_id,
          availableCents: ledger.available,
        },
      );
      actor = 'simulated approver';
      if (funds.result !== 'FUNDS_AVAILABLE') {
        if (payment === 'AWAITING_FUNDS') throw new Error('SHORTFALL');
        payment = 'AWAITING_FUNDS';
        label = 'FUNDING_SHORTFALL';
      } else {
        // Never consume a prior approval that did not record its authorized amount.
        const result = c.events.find((e) => e.action === 'APPROVE');
        if (!result || result.consumed_at || result.amount !== amount)
          throw new Error('INVALID_RESULT');
        await tx.local_events.update({
          where: { id: result.id, consumed_at: null },
          data: { consumed_at: new Date() },
        });
        payment = 'RESERVED';
        posting = amount;
      }
    } else if (action === 'initiate' && payment === 'RESERVED') {
      if (c.payment_connection !== connection) throw Error('BANK_MISMATCH');
      await requireIndependentFinance(tx, id, 'initiate', employee, solo);
      await verifyBank(tx, id);
      // Restored bank conflicts can also leave a gap in the claim timeline.
      // Surface the Finance hold first, then require complete review before dispatch.
      await requireClosedReview(tx, c, c.events);
      await requireRunLedger(tx, batch_id);
      const groupTrace=c.events.find(e=>e.action==='RESERVE')?.evidence_ref;
      const registry = bank?.kind === 'stored-payment-routes' ? bank : undefined;
      const pinned = registry ? c.payment_connection : selectionConnector;
      if (groupTrace) await checkSelectedRelease(tx, groupTrace, pinned ?? '', id, c.version, !!trace, registry);
      if (trace) {
        if (trace !== groupTrace || !pinned ||
          await tx.local_bank_dispatch.count({where:{claim_id:id}})) throw Error('INVALID_GROUP_TRACE');
        return;
      }
      if (typeof bankStep === 'object' && 'unmatched' in bankStep) {
        const record = bankStep.unmatched;
        if (employee?.role !== 'finance' || command.lookupOnly ||
            record.clientReference !== id || record.amountCents !== amount)
          throw Error('BANK_MISMATCH');
        // Another reviewer may have authorized this payment during lookup.
        if (await tx.local_bank_dispatch.findUnique({ where: { claim_id: id } }))
          throw Error('BANK_OUTCOME_UNKNOWN');
        await lockBankReference(tx, record.bankReference);
        await tx.local_claims.update({
          where: { id, version: c.version },
          data: { version: { increment: 1 } },
        });
        await event(tx, id, c.version + 1, 'BANK_AUTHORIZATION_MISSING', 'simulated finance',
          amount, undefined, { actor_id: approver, evidence_ref: record.bankReference }, employee);
        return;
      }
      const prepared = await dispatchStep(tx, id, command.version, amount, employee, bankStep);
      if (
        command.action === 'initiate' &&
        command.lookupOnly &&
        (!bankStep || bankStep === 'authorize' || (bankStep === 'inspect' && !prepared?.pending))
      )
        throw Error('BANK_OUTCOME_UNKNOWN');
      if (bankStep === 'inspect' || bankStep === 'authorize') return prepared;
      if (bankStep?.state === 'REJECTED') return;
      actor = 'local bank';
      payment = 'INITIATED';
      posting = amount;
    } else if (command.action === 'settle' && payment === 'INITIATED') {
      actor = 'local bank';
      posting = command.confirmedCents;
      if (posting !== amount) {
        if (c.events.some((e) => e.action === 'BANK_MISMATCH'))
          throw new Error('CORRECTION_REQUIRED');
        label = 'BANK_MISMATCH';
      } else payment = 'SETTLED';
    } else if (command.action === 'acknowledge' && remit === 'SENT') {
      if (c.batch.s3_demo && !exchangeId) {
        await tx.local_documents.update({
          where: { id: command.documentId, requested_response: null },
          data: { requested_response: command.response },
        });
        await tx.local_claims.update({
          where: { id, version: c.version },
          data: { version: { increment: 1 } },
        });
        await event(
          tx,
          id,
          c.version + 1,
          'REQUEST_' + command.response,
          'simulated gateway',
          undefined,
          undefined,
          undefined,
          employee,
        );
        return;
      }
      const [kind, result] = command.response.split('_');
      await tx.local_documents.update({
        where: { id: command.documentId, response_kind: null },
        data: {
          requested_response: null,
          response_failed_at: null,
          response_kind: kind!,
          response_result: result!,
          responded_at: new Date(),
        },
      });
      actor = responseReceipt ? 'synthetic exchange' : 'synthetic gateway';
      remit = command.response === '999_ACCEPTED' ? 'ACKNOWLEDGED' : 'REJECTED';
    } else if (action === 'reconcile' && payment === 'SETTLED' && remit === 'ACKNOWLEDGED') {
      const doc = c.documents.find((d) => d.kind === '835' && d.sent_at);
      if (
        !doc ||
        doc.response_kind !== '999' ||
        doc.response_result !== 'ACCEPTED' ||
        c.events.find((e) => e.action === 'SETTLE')?.amount !== amount
      )
        throw new Error('MISMATCH');
      verifyRemittance(doc, c, true);
      if ((await responseIssues(tx, { claim: id })).size) throw Error('RESPONSE_EVIDENCE_MISMATCH');
      await verifyBank(tx, c.id);
      await requireRunLedger(tx, batch_id);
      await confirmDispatch(tx, id, employee, proof);
      actor = 'simulated finance';
      payment = 'RECONCILED';
    } else throw new Error('INVALID_TRANSITION');
    if (
      (action === 'initiate' && c.batch.trigger_at === 'INITIATION') ||
      (label === 'SETTLE' && c.batch.trigger_at === 'SETTLEMENT')
    ) {
      remit = 'READY';
      const documentId = randomUUID();
      await tx.local_documents.create({
        data: {
          id: documentId,
          kind: '835',
          claim_id: id,
          payload: {
            synthetic: true,
            kind: '835',
            documentId,
            trace: id,
            claim: canonical.claimReference,
            amount,
            lines: review.lines,
          },
        },
      });
    }
    const updatedClaim = await tx.local_claims.update({
      where: { id, version: c.version },
      data: {
        claim_state: state,
        payment_state: payment,
        ...(action === 'reserve' && payment === 'RESERVED' && bank && bank.kind !== 'loopback-claims-bank'
          ? { payment_connection: bank.kind === 'stored-payment-routes'
              ? await bank.reserve(tx, batch_id, id, solo ? employee?.employeeId : undefined) : bank.reserve(batch_id) } : {}),
        remit_state: remit,
        reasons,
        version: { increment: 1 },
      },
    });
    await event(
      tx,
      id,
      c.version + 1,
      label,
      actor,
      posting,
      command.action === 'settle' ? command.bankReference : undefined,
      responseReceipt ? { evidence_ref: responseReceipt } : action === 'resolve'
        ? {
            actor_id: preparer,
            evidence_ref: c.receipt_id,
            resolution: 'DISTINCT_SYNTHETIC_ENCOUNTER',
          }
        : action === 'approve'
          ? { actor_id: preparer }
          : action === 'reserve'
            ? { actor_id: approver, ...(trace ? { evidence_ref: trace } : {}) }
            : undefined,
      employee,
    );
    if (label === 'RESERVE') {
      const connection = updatedClaim.payment_connection;
      const route = connection && bank?.kind === 'stored-payment-routes'
        ? bank.allocation(batch_id, connection, id) : undefined;
      const directory = await enrollmentEvidence(tx);
      const match = coverageProjection(directory)(c.batch, updatedClaim.person_id, canonical.lines);
      const group = route ? route.group : match.startsWith('SYN-') ? match : undefined;
      const employer = directory?.map(r=>r.change).find(change=>
        change.action==='register_employer' && change.group===group);
      const name = employer?.action==='register_employer' ? employer.groupName : null;
      await tx.$executeRaw`INSERT INTO local_transaction_owners
        (reservation,receipt,schedule,connection,adapter,organization,employer_group,employer_name,payer,attribution)
        VALUES (${'PAYMENT_RESERVED:'+updatedClaim.id},${c.receipt_id}::uuid,${review.schedule}::uuid,${connection}::uuid,
          ${route?.adapter ?? (connection?'test-route':'local')},${route?.organization ?? null},
          ${group ?? null},${name ?? null},${route?.payer ?? null},${route?'route':group?'coverage':'unknown'})`;
    }
  }
  async function startBatch(
    tx: Tx,
    command: Extract<LocalCommand, { action: 'start' }>,
    employee?: EmployeeAudit,
  ) {
    if (command.replayOf && exchangeId) throw Error('LOCAL_ONLY');
    const source = command.replayOf
      ? await tx.local_claims.findFirstOrThrow({
          where: {
            id: command.replayOf,
            claim_state: { in: ['HELD', 'REJECTED'] },
            scenario: { not: 'exact-duplicate' },
            NOT: { reasons: { has: 'EXACT_DUPLICATE' } },
          },
          select: {
            id: true, batch_id: true, receipt_id: true, scenario: true,
            receipt: { select: { sha256: true } },
            batch: { select: { reference_version: true } },
          },
        })
      : null;
    const candidate = command.referenceVersion == null ? null : await verifiedReference(tx, {
      reference_version: command.referenceVersion,
      reference: await tx.local_references.findUnique({ where: { version: command.referenceVersion } }),
    });
    if (source?.scenario === 'zero-pay') {
      await lock(tx, source.batch_id);
      const original = await tx.local_claims.findUniqueOrThrow({
        where:{id:source.id}, include:{...identityEvidence,batch:true},
      });
      const update = await tx.local_review_actions.findUnique({
        where:{claim_id_revision:{claim_id:source.id, revision:original.version}},
      });
      const record = update?.support_record ? SavedSupport.parse(update.support_record) : undefined;
      if (record?.step === 'RATE_DISPUTE' || command.disputeEvent) {
        if (record?.step !== 'RATE_DISPUTE' || record.event !== command.disputeEvent ||
            !command.referenceVersion || command.referenceVersion === source.batch.reference_version ||
            !record.reply?.balances || original.claim_state !== 'HELD' || !original.escalated ||
            original.owner !== 'PRICING' || original.payment_state !== 'NONE' || original.remit_state !== 'NONE')
          throw Error('STALE');
        await requireOriginalSubmission(tx,original);
        await verifyAcknowledgments(tx, original.id, original.batch.s3_demo ? original.batch_id : undefined);
        await verifyBank(tx, original.id);
        const claim = parseCanonicalClaim(original.canonical);
        const verified = await verifiedZeroPrice(tx, original.batch_id, claim, LocalReview.parse(original.review));
        if (original.reasons.length !== 1 || original.reasons[0] !== 'ZERO_PAY_REVIEW' ||
            record.pricing?.schedule !== verified.schedule || record.pricing.entry !== verified.entry ||
            record.pricing.code !== verified.code || record.pricing.priced !== verified.priced)
          throw Error('REPRICE_REQUIRED');
        const line = claim.lines[0];
        if (!candidate || !line?.code || claim.lines.length !== 1 || claim.type !== '837P' ||
            line.units !== '1' || line.modifiers.length || line.code !== record.pricing?.code ||
            line.serviceDate !== record.serviceDate || record.reply.balances.allowed > line.billedCents ||
            compareWrittenRate(candidate,line.serviceDate,line.code,record.reply.balances.allowed))
          throw Error('STALE');
      }
    } else if (command.disputeEvent) throw Error('STALE');
    const [created] = await tx.local_batches.createManyAndReturn({
      data: [
        {
          id: command.id,
          replay_of: command.replayOf ?? null,
          s3_demo: !!exchangeId,
          extended_demo: extended,
          reference_version: command.referenceVersion ?? null,
          opening_cents: command.empty ? 0 : 500000,
          trigger_at: command.trigger,
        },
      ],
      skipDuplicates: true,
    });
    if (!created) {
      const check = (await replayChecks(tx, [command.id])).get(command.id);
      if (replayIssue(check) || (!!command.replayOf !== !!check)) throw Error('BATCH_CONFLICT');
      return tx.local_batches.findUniqueOrThrow({ where: { id: command.id } });
    }
    // Keep existing runs readable and idempotent. Reject new uses before writing audit or replay links.
    if (candidate && !ReferenceDraft.safeParse(candidate).success) throw Error('REFERENCE_CHANGED');
    if (source || employee) {
      const event = await tx.audit_events.create({
        data: {
          ...attribution(employee),
          actor: 'local operator',
          entity: 'local_batch',
          entity_id: created.id,
          action: command.replayOf ? 'REPLAY_STARTED' : 'BATCH_STARTED',
        },
      });
      if (source) {
        await tx.local_replay_starts.create({
          data: {
            batch_id: created.id,
            event_id: event.id,
            employee_id: event.employee_id,
            started_at: event.at,
            original_id: source.id,
            original_batch: source.batch_id,
            receipt_id: source.receipt_id,
            sha256: source.receipt.sha256,
            scenario: source.scenario,
            original_version: source.batch.reference_version,
            replay_version: created.reference_version,
          },
        });
      }
    }
    await tx.local_roles.createMany({
      data: [
        { batch_id: created.id, actor_id: preparer, role: 'reviewer' },
        { batch_id: created.id, actor_id: approver, role: 'payment_approver' },
      ],
    });
    return created;
  }
  async function alertPages(input: AlertSettings, teams: AlertSettings['team'][]) {
    const settings = AlertSettings.parse(input);
    const requested = teams.map((team) => AlertSettings.parse({ team }).team ?? '');
    return db.$transaction(
      async (tx) => {
        const { checks } = await queueChecks(tx, settings.batch);
        const results = await tx.$queryRaw<{ requested: string; total: number; rows: unknown }[]>`
 WITH blocked AS MATERIALIZED (${blockedReservations}), cutoff AS (
 SELECT now()-${Number(settings.review)}::int*interval '1 minute' AS review_due,
 now()-${Number(settings.response)}::int*interval '1 minute' AS response_due,
 now()-${Number(settings.worker)}::int*interval '1 minute' AS worker_due
 ), base AS (
 SELECT c.*,issue.reply_received,issue.bad_source,issue.bad_patient,issue.bad_duplicate,issue.bad_comparison,issue.bad_bank,issue.bad_approval_audit,issue.bad_reply,issue.reply_finding,issue.bad_ack,issue.problem,issue.bad_schedule,issue.bad_roster,blocked.claim_id IS NOT NULL AS trace_issue,COALESCE(e.at,b.created_at) AS received,d.sent_at,d.responded_at,d.response_failed_at,
 j.status job_state,COALESCE(j.locked_at,j.next_attempt_at) AS job_time,dl.created_at dead_at,
 (SELECT min(failed_at) FROM local_documents WHERE claim_id=c.id) AS failed,
 b.trigger_at,
 (SELECT at FROM local_events WHERE claim_id=c.id AND action='INITIATE') AS initiated_at,
 (SELECT at FROM local_events WHERE claim_id=c.id AND action='SETTLE') AS settled_at,
 (SELECT max(at) FROM local_events WHERE claim_id=c.id AND action='BANK_MISMATCH') AS mismatch,
 (SELECT max(at) FROM local_events WHERE claim_id=c.id AND action='PAYMENT_RETURNED') AS returned_at,
 (SELECT max(at) FROM local_events WHERE claim_id=c.id AND action='FUNDING_SHORTFALL') AS shortfall
 FROM local_claims c LEFT JOIN local_events e ON e.claim_id=c.id AND e.revision=0
 JOIN local_batches b ON b.id=c.batch_id
 ${checks}
 LEFT JOIN blocked ON blocked.batch_id=c.batch_id AND blocked.claim_id=c.id
 LEFT JOIN local_documents d ON d.claim_id=c.id AND d.kind='835'
 LEFT JOIN claim_jobs j ON j.id=c.job_id
 LEFT JOIN dead_letters dl ON dl.job_id=j.id
 ), overdue_documents AS (
 SELECT id AS claim, batch_id AS batch, min(started) AS since,
      array_agg(document ORDER BY document DESC) AS delivery
 FROM (
   SELECT c.id,c.batch_id,c.received AS started,d.kind AS document
   FROM base c JOIN local_documents d ON d.claim_id=c.id CROSS JOIN cutoff
   WHERE d.kind<>'835' AND d.sent_at IS NULL AND c.received<response_due
   UNION ALL
   SELECT c.id,c.batch_id,clock.started,'835'
   FROM base c CROSS JOIN cutoff CROSS JOIN LATERAL (
   SELECT CASE WHEN c.trigger_at='INITIATION' THEN c.initiated_at ELSE c.settled_at END AS started
   ) clock WHERE c.remit_state='READY' AND clock.started<response_due
 ) late GROUP BY id,batch_id
 ), all_issues AS (
 SELECT b.id batch,NULL::uuid claim,CASE WHEN b.problem IS NOT NULL THEN 'Run stopped' ELSE 'Exchange offline' END kind,
 COALESCE(b.exchange_tick,b.created_at) since FROM local_batches b CROSS JOIN cutoff
 WHERE b.problem IS NOT NULL OR (b.s3_demo AND COALESCE(b.exchange_tick,b.created_at)<worker_due AND (NOT b.ready OR EXISTS(
 SELECT FROM local_claims c JOIN local_documents d ON c.id=d.claim_id WHERE c.batch_id=b.id AND (d.sent_at IS NULL OR d.requested_response IS NOT NULL))))
 UNION ALL
 SELECT b.id,NULL::uuid,'Replay evidence conflict',p.started_at
 FROM local_replay_checks r JOIN local_batches b ON b.id=r.id
 JOIN local_replay_starts p ON p.batch_id=r.id
 WHERE r.state='CONFLICT' AND b.ready
 UNION ALL
 SELECT c.batch_id,c.id,CASE WHEN p.outcome IS NULL THEN 'Bank confirmation pending'
 WHEN EXISTS (SELECT FROM local_events pr WHERE pr.claim_id=c.id AND pr.action='PAYOUT_REVIEWED')
 THEN 'Rejected payout on hold' ELSE 'Bank payout rejected' END,p.authorized_at
 FROM local_bank_dispatch p JOIN base c ON c.id=p.claim_id WHERE NOT c.bad_bank AND p.outcome IS DISTINCT FROM 'ACCEPTED'
 UNION ALL
 SELECT c.batch_id,c.id,v.kind,v.since FROM base c CROSS JOIN cutoff CROSS JOIN LATERAL (VALUES
 ('Review overdue',CASE WHEN c.claim_state IN ('REVIEW','HELD') AND received<review_due THEN received END),
 ('Job stalled',CASE WHEN job_state IN ('READY','RUNNING') AND job_time<worker_due THEN job_time END),
 ('Dead letter',CASE WHEN job_state='DEAD' THEN COALESCE(dead_at,received) END),
 ('Response overdue',CASE WHEN NOT bad_source AND NOT bad_reply AND c.remit_state='SENT' AND reply_received IS NULL AND sent_at<response_due THEN sent_at END),
 ('835 confirmation overdue',CASE WHEN NOT bad_source AND NOT bad_reply AND c.remit_state='SENT' AND reply_received<response_due THEN reply_received END),
 ('Pickup failed',failed),('Response failed',response_failed_at),
 ('Remittance mismatch',CASE WHEN bad_reply THEN COALESCE(sent_at,received) END),
 ('Acknowledgment mismatch',CASE WHEN bad_ack THEN received END),
 ('Comparison unverified',CASE WHEN bad_comparison THEN received END),
 ('Duplicate evidence mismatch',CASE WHEN bad_duplicate THEN received END),
 ('837 source unverified',CASE WHEN bad_source THEN received END),
 ('Patient link mismatch',CASE WHEN bad_patient THEN received END),
 ('Reference mismatch',CASE WHEN problem IS NOT NULL THEN received END),
 ('Schedule mismatch',CASE WHEN bad_schedule THEN received END),
 ('Roster mismatch',CASE WHEN bad_roster THEN received END),
 ('Reservation mismatch',CASE WHEN trace_issue THEN received END),
 ('Funding wait',CASE WHEN payment_state='AWAITING_FUNDS' THEN shortfall END),
 ('Approval audit referral',CASE WHEN bad_approval_audit THEN
   (SELECT max(ref.at) FROM audit_events ref WHERE ref.entity='local_claim'
    AND ref.entity_id=c.id AND ref.action='APPROVAL_AUDIT_REFERRED') END),
 ('Approval audit conflict',CASE WHEN bad_approval_audit THEN received END),
 ('Bank history conflict',CASE WHEN bad_bank AND NOT bad_approval_audit THEN received END),
 ('Bank return',returned_at),
 ('Bank mismatch',CASE WHEN NOT bad_bank AND payment_state='INITIATED' THEN mismatch END),
 ('Response rejected',CASE WHEN remit_state='REJECTED' THEN responded_at END),
 ('Reconciliation overdue',CASE WHEN NOT bad_source AND NOT bad_duplicate AND NOT bad_patient AND NOT bad_bank AND NOT bad_reply AND NOT bad_ack AND problem IS NULL AND NOT bad_schedule AND NOT bad_roster AND NOT trace_issue AND returned_at IS NULL AND payment_state='SETTLED' AND remit_state='ACKNOWLEDGED' AND greatest(settled_at,responded_at)<response_due THEN greatest(settled_at,responded_at) END)
 ) v(kind,since) WHERE v.since IS NOT NULL
 UNION ALL
 SELECT batch,claim,'Delivery overdue',since FROM overdue_documents
 ), routed AS MATERIALIZED (
 SELECT a.*, CASE WHEN a.kind='Remittance mismatch' THEN c.reply_finding END AS finding, CASE
   WHEN a.kind='Remittance mismatch' THEN c.reply_finding->>'team'
   WHEN c.escalated AND c.owner='BENEFITS' THEN 'Benefits'
   WHEN c.escalated AND c.owner='PRICING' THEN 'Pricing'
   WHEN NOT c.escalated AND c.claim_state='HELD' AND 'JOB_EXHAUSTED'=ANY(c.reasons) THEN 'Operations'
   ELSE ${JSON.stringify(alertTeams)}::jsonb ->> a.kind END AS team
 FROM all_issues a LEFT JOIN base c ON a.kind IN ('Review overdue','Remittance mismatch') AND c.id=a.claim
 WHERE (${settings.batch ?? null}::uuid IS NULL OR a.batch=${settings.batch ?? null}::uuid)
 )
 SELECT requested, result.* FROM unnest(${requested}::text[]) AS filters(requested)
 CROSS JOIN LATERAL (
 WITH issues AS (
 SELECT * FROM routed WHERE (filters.requested='' OR team=filters.requested)
 AND (${settings.view ?? null}::text IS NULL OR CASE
   WHEN team IN ('Pricing','Finance') THEN 'Finance'
   WHEN team='Benefits' THEN 'Benefits'
   WHEN team='Reviewer' THEN 'Claims Review'
   WHEN kind=ANY(${integrationAlerts}::text[]) THEN 'Integration'
   ELSE 'Operations' END = ${settings.view ?? null}::text)
 ), page AS (SELECT * FROM issues ORDER BY since,batch,claim,kind LIMIT 10 OFFSET ${Number(settings.page) * 10})
 SELECT (SELECT count(*)::int FROM issues) total,COALESCE(jsonb_agg(
 jsonb_build_object('batch',batch,'claim',claim,'kind',kind,'since',to_char(since AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
 || jsonb_build_object('team',team) || COALESCE(finding - 'team','{}'::jsonb)
 || CASE WHEN kind IN ('Bank confirmation pending','Bank payout rejected','Rejected payout on hold')
  AND EXISTS (SELECT FROM base c WHERE c.id=page.claim AND c.bad_source)
  THEN '{"sourceHold":true}'::jsonb ELSE '{}'::jsonb END
 || CASE WHEN kind='Delivery overdue' THEN jsonb_build_object('delivery',
  (SELECT d.delivery FROM overdue_documents d WHERE d.claim=page.claim))
  ELSE '{}'::jsonb END
 || CASE WHEN kind IN ('Dead letter','Job stalled') THEN jsonb_build_object('job',(
   SELECT jsonb_build_object('status',j.status,'attempts',j.attempts,'limit',j.max_attempts,
   'lastFailure',j.last_error,'deadLetterRecorded',dl.job_id IS NOT NULL)
   FROM local_claims c JOIN claim_jobs j ON j.id=c.job_id
   LEFT JOIN dead_letters dl ON dl.job_id=j.id
   WHERE c.id=page.claim AND c.batch_id=page.batch
 )) ELSE '{}'::jsonb END
 || CASE WHEN kind='Reservation mismatch' AND EXISTS (
 SELECT FROM blocked b WHERE b.batch_id=page.batch AND b.claim_id=page.claim AND b.missing_approval
 ) THEN '{"missingApproval":true}'::jsonb ELSE '{}'::jsonb END
 || CASE WHEN kind='Approval audit conflict' THEN jsonb_strip_nulls(jsonb_build_object(
 'missingActors', (SELECT jsonb_agg(e.action ORDER BY e.action)
   FROM local_events e JOIN local_claims c ON c.id=e.claim_id
   WHERE c.id=page.claim AND c.batch_id=page.batch AND c.claim_state='APPROVED'
   AND e.action IN ('APPROVE','RESERVE') AND e.actor_id IS NULL)
 )) ELSE '{}'::jsonb END
 ORDER BY since,batch,claim,kind),'[]'::jsonb) AS rows FROM page
 ) result`;
        return new Map(results.map((row) => [row.requested, Alerts.parse(row)]));
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }
  return {
    ...(bank?.kind === 'stored-payment-routes' ? { paymentSetup: bank.access, ...(bank.diagnose ? { paymentDiagnostic: bank.diagnose } : {}) } : {}),
    ...ediDrafts(db),
    amountAlerts: amountAlerts(db),
    async settingsRevision() {
      const row = await db.local_settings.findUnique({ where: { id: 1 }, select: { version: true } });
      return row?.version ?? 0;
    },
    ...planManager(db),
    async scheduledTick() {
      if (exchangeId) return;
      return db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM local_intake WHERE id=1 FOR UPDATE`;
        const row = await tx.local_intake.findUniqueOrThrow({ where: { id: 1 } });
        const now = new Date();
        const due = row.next_at && row.next_at <= now;
        if (!due && row.heartbeat && +now - +row.heartbeat < 15000) return;
        await tx.local_intake.update({ where: { id: 1 }, data: { heartbeat: now } });
        if (!due || (await tx.local_batches.count({ where: { s3_demo: false, ready: false } })))
          return;
        const settings = Settings.parse(
          (await tx.local_settings.findUnique({ where: { id: 1 } }))?.settings ?? defaults,
        );
        const id = randomUUID();
        await startBatch(tx, {
          id,
          action: 'start',
          trigger: settings.trigger,
          empty: settings.empty,
        });
        await tx.local_intake.update({
          where: { id: 1 },
          data: {
            last_batch: id,
            revision: { increment: 1 },
            remaining: { decrement: 1 },
            next_at: row.remaining === 1 ? null : new Date(+now + row.minutes * 60000),
          },
        });
        await tx.audit_events.create({
          data: {
            actor: 'worker',
            entity: 'local_batch',
            entity_id: id,
            action: 'SCHEDULED_BATCH_STARTED',
          },
        });
        return id;
      });
    },
    async incidentRecovery(scope: RecoveryCase) {
      if (exchangeId) throw Error('LOCAL_ONLY');
      const pinned = structuredClone(scope);
      return db.$transaction((tx) => incidentRecovery(tx, pinned), { isolationLevel: 'RepeatableRead' });
    },
    async deliveryRecovery(scope: DeliveryCase) {
      if(exchangeId)throw Error('LOCAL_ONLY');
      const pinned=structuredClone(scope);
      return db.$transaction((tx)=>deliveryRecovery(tx,pinned),{isolationLevel:'RepeatableRead'});
    },
    async reviewTimeline(request: TimelineRequest, role: Operator, employee?: EmployeeAudit) {
      return db.$transaction((tx) => reviewTimeline(tx, request, role, employee), { isolationLevel: 'RepeatableRead' });
    },
    async recordExport(receipt: ReportReceipt, actor: Operator, employee?: EmployeeAudit) {
      const proof = ReportReceipt.parse(receipt);
      if (employee && actor !== employee.role) throw Error('REPORT_ROLE_CHANGED');
      await db.audit_events.create({data:{
        entity:'report_export', entity_id:randomUUID(), actor,
        employee_id:employee?.employeeId ?? null, employee_role:employee?.role ?? null,
        action: proof.report.endsWith('.pdf') ? 'PREPARE_REPORT_PDF' : 'PREPARE_REPORT_CSV',
        report_receipt:proof,
      }});
    },
    async audit(filter: AuditFilter) {
      return db.$transaction((tx) => readAudit(tx, filter), { isolationLevel: 'RepeatableRead' });
    },
    async overview(withCoverage = false, financeGroups = false, includeTransactions = false) {
      const pending = new Map<string, PendingReply>();
      // Keep independent collections as sequential reads in the same snapshot.
      // Parallel nested includes can queue overlapping queries on a single pg client.
      const [
        config,
        batches,
        events,
        updates,
        processing,
        revoked,
        escalations,
        evidenceSteps,
        postings,
        documents,
        enrollment,
        patients,
        changed,
        duplicates,
        { disputes, pending: reassessments },
        issues,
        ackIssues,
        replyIssues,
        services,
        { issues: bankProblems, approvalAudit, auditReferrals },
        blockedMembers,
        replayHistory,
        replayProblems,
        ledgers,
        reviewStarts,
        referrals,
        transactions,
      ] = await db.$transaction(
        async (tx) => {
          const result = [
            await tx.local_settings.findUnique({ where: { id: 1 } }),
            await tx.local_batches.findMany({
              orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
              include: {
                claims: {
                  orderBy: [{ scenario: 'asc' }, { id: 'asc' }],
                  select: {
                    id: true,
                    receipt_id: true,
                    batch_id: true,
                    version: true,
                    person_id: true,
                    scenario: true,
                    owner: true,
                    escalated: true,
                    claim_state: true,
                    payment_state: true,
                    remit_state: true,
                    reasons: true,
                    canonical: true,
                    review: true,
                    receipt: { select: { received_at: true, size: true } },
                    bank_dispatch: { select: { bank_reference: true, outcome: true } },
                    ledger: {
                      where: { bank_ref: { not: null } },
                      select: { bank_ref: true, source_event: true, kind: true },
                    },
                  },
                },
              },
            }),
            await tx.local_events.findMany({
              orderBy: [{ at: 'desc' }, { revision: 'desc' }, { id: 'desc' }],
              take: 100,
              select: { claim_id: true, at: true, actor: true, action: true },
            }),
            await tx.audit_events.findMany({
              where: {
                entity: 'local_claim',
                action: {
                  in: [
                    'REVIEW_ASSIGN',
                    'REVIEW_ESCALATE',
                    'LINE_CHANGE_PROPOSED',
                    'REVIEW_NOTE',
                    'REVIEW_RETURN',
                    'ESCALATION_TRANSFERRED',
                  ],
                },
              },
              orderBy: [{ at: 'desc' }, { id: 'desc' }],
              take: 100,
              select: { entity_id: true, actor: true, at: true, action: true },
            }),
            await tx.local_intake.findUniqueOrThrow({ where: { id: 1 } }),
            await tx.local_roles.findMany({
              where: { revoked: true },
              select: { batch_id: true, role: true },
            }),
            // Only the outcome is needed for routing. Never copy the roster,
            // provider identifiers or notes into the queue snapshot.
            await tx.$queryRaw<Array<{
              claim_id: string; revision: number; action: string; owner: string; at: Date;
              roster_record: Pick<RosterRecord, 'result'> | null;
            }>>`
              SELECT claim_id, revision, action, owner, at,
                CASE WHEN roster_record IS NOT NULL THEN
                  jsonb_build_object('result',roster_record->>'result') END AS roster_record
              FROM local_review_actions
              WHERE action IN ('ESCALATE','ASSIGN','RETURN') OR roster_record IS NOT NULL
            `,
            // Project only the current task. Notes and source references stay in claim review.
            await tx.$queryRaw<{ id: string; step: string | null; plan: string | null; pricing: boolean }[]>`
              SELECT c.id, a.support_record->>'step' AS step, COALESCE(a.plan_record->>'step', prior.plan_record->>'step') AS plan,
                COALESCE(a.support_record->>'step' = 'CONFIRM' AND
                  a.support_record#>>'{reply,balances,allowed}' <> c.review->>'total',false) AS pricing
              FROM local_claims c
              JOIN LATERAL (
                SELECT r.* FROM local_review_actions r
                WHERE r.claim_id=c.id AND r.revision<=c.version
                  AND (r.support_record IS NOT NULL OR r.plan_record IS NOT NULL OR r.action='RETURN')
                ORDER BY r.revision DESC LIMIT 1
              ) a ON a.revision=c.version OR (
                c.owner='REVIEWER' AND NOT c.escalated AND
                (SELECT count(*) FROM local_review_actions n WHERE n.claim_id=c.id
                 AND n.revision>a.revision AND n.revision<=c.version
                 AND n.action='NOTE' AND n.owner='REVIEWER' AND n.acting_role='REVIEWER'
                 AND n.investigation IS NULL AND n.roster_record IS NULL AND n.proposal IS NULL
                )=c.version-a.revision
              )
              LEFT JOIN local_review_actions prior ON a.action = 'RETURN' AND prior.claim_id = c.id
                AND prior.revision = a.revision - 1 AND prior.plan_record->>'step' = 'NO_RULE'
              WHERE (a.support_record IS NOT NULL OR a.plan_record IS NOT NULL OR prior.plan_record IS NOT NULL) AND c.claim_state = 'HELD'
                AND (c.owner = 'REVIEWER' OR (c.owner IN ('BENEFITS','PRICING') AND c.escalated))
                AND c.payment_state = 'NONE' AND c.remit_state = 'NONE'
            `,
            await tx.local_events.findMany({
              where: {
                OR: [
                  {
                    action: {
                      in: [
                        'APPROVE',
                        'RESERVE',
                        'INITIATE',
                        'SETTLE',
                        'PAYMENT_RETURNED',
                        'PAYOUT_REVIEWED',
                        'BANK_AUTHORIZATION_MISSING',
                        'TA1_REJECTION_REVIEWED',
                        '999_REJECTION_REVIEWED',
                      ],
                    },
                  },
                  { bank_reference: { not: null } },
                ],
              },
              select: {
                id: true,
                claim_id: true,
                amount: true,
                actor_id: true,
                revision: true,
                consumed_at: true,
                bank_reference: true,
                evidence_ref: true,
                action: true,
                at: true,
              },
            }),
            await tx.local_documents.findMany({
              select: {
                claim_id: true,
                id: true,
                kind: true,
                failed_at: true,
                response_failed_at: true,
                requested_response: true,
                responded_at: true,
                sent_at: true,
              },
            }),
            withCoverage || financeGroups ? await enrollmentEvidence(tx) : [],
          ] as const;
          const issues = await issueLookup(
            tx,
            result[1].map((b) => b.reference_version),
          );
          const findings = await patientLinkFindings(tx);
          const patients = new Set(findings.keys());
          const acks = await acknowledgmentIssues(tx);
          const checks = await replayChecks(tx);
          const changed = new Set<string>();
          for (const batch of result[1]) {
            if (!batch.ready) continue;
            for (const c of batch.claims)
              if (changedSource(c, batch, checks.get(batch.id))) changed.add(c.id);
          }
          const duplicateResults = await duplicateChecks(tx, patients, acks);
          const replies = await responseIssues(tx, undefined, pending);
          const bank = await bankFindings(tx);
          return [
            ...result,
            findings,
            changed,
            duplicateResults,
            await comparisonQueue(tx),
            issues,
            acks,
            replies,
            await serviceQueue(tx, replies, new Set([...patients, ...changed]), acks, duplicateResults.issues, bank.approvalAudit),
            bank,
            new Map(
              (await tx.$queryRaw<{ claim_id: string; missing_approval: boolean }[]>
                `SELECT claim_id, missing_approval FROM (${blockedReservations}) affected`)
                .map((r) => [r.claim_id, r.missing_approval] as const),
            ),
            checks,
            await replayFindings(tx, checks),
            await localLedgers(tx, result[1].map((batch) => batch.id)),
            // Mirror the review alert clock, independent of the paginated activity feed.
            new Map((await tx.local_events.findMany({
              where: { revision: 0 },
              select: { claim_id: true, at: true },
            })).map(e => [e.claim_id, e.at])),
            await exchangeHistory(tx),
            includeTransactions ? await transactionHistory(tx) : undefined,
          ] as const;
        },
        // The queue verifies all runs, including historical bank and receipt
        // evidence. Allow a cold read more time without changing write timeouts.
        { isolationLevel: 'RepeatableRead', maxWait: 4000, timeout: 30000 },
      );

      function groupRows<T>(rows: T[], key: (row: T) => string) {
        const groups = new Map<string, T[]>();
        for (const row of rows) {
          const id = key(row);
          const group = groups.get(id);
          if (group) group.push(row);
          else groups.set(id, [row]);
        }
        return groups;
      }
      const label = coverageProjection(enrollment);
      const names = new Map((enrollment ?? []).flatMap(({ change }) =>
        change.action === 'register_employer' && change.groupName
          ? [[change.group, change.groupName] as const] : []));
      const revokedByBatch = groupRows(revoked, (r) => r.batch_id);
      const supportByClaim = new Map(evidenceSteps.map(({ id, step, plan, pricing }) => [id, { allowanceMismatch: pricing || undefined, supportStep: step ?? undefined, planStep: plan ?? undefined }]));
      const routingByClaim = groupRows(escalations, (e) => e.claim_id);
      const eventsByClaim = groupRows(postings, (e) => e.claim_id);
      const docsByClaim = groupRows(documents, (d) => d.claim_id);
      return Overview.parse({
        ...(financeGroups && enrollment && {financeEmployers: enrollment.flatMap(({change}) =>
          change.action==='register_employer' ? [{id:change.group,name:change.groupName}] : [])}),
        transactions: transactions?.map(t => {
          const ledger = ledgers.get(t.batch);
          return !ledger?.balances || ledger.issues.length ? {...t, discrepancy:true, gaps: ledgerGaps(ledger, t.claim)} : t;
        }),
        processing: {
          ...processing,
          next: processing.next_at?.toISOString() ?? null,
          heartbeat: processing.heartbeat?.toISOString() ?? null,
          last: processing.last_batch,
        },
        role: 'sandbox',
        activity: [
          ...events,
          ...updates.map((u) => ({
            ...u,
            claim_id: u.entity_id,
            action: u.action.replace(/^REVIEW_/, ''),
          })),
        ]
          .sort((a, b) => b.at.getTime() - a.at.getTime())
          .slice(0, 100)
          .map((e) => ({
            claim: e.claim_id,
            at: e.at.toISOString(),
            actor: e.actor,
            action: e.action,
          })),
        version: config?.version ?? 0,
        settings: config?.settings ?? defaults,
        runs: batches.map((b) => ({
          id: b.id,
          at: b.created_at.toISOString(),
          s3: b.s3_demo,
          ready: b.ready,
          problem: b.problem,
          replay: replayIssue(replayHistory.get(b.id)) ? null : b.replay_of,
          replayIssue: replayIssue(replayHistory.get(b.id)),
          replayFindings: replayProblems.get(b.id),
          revoked: (revokedByBatch.get(b.id) ?? []).map((r) => r.role),
        })),
        rows: batches.flatMap((b) =>
          b.claims.map((c) => {
            const ledger = ledgers.get(b.id);
            const ledgerIssue = claimLedgerIssue(ledger, c.id);
            const ledgerWait = !ledgerIssue && !ledger?.balances && c.claim_state === 'APPROVED' &&
              c.payment_state !== 'RECONCILED';
            const history = eventsByClaim.get(c.id) ?? [];
            const amount = c.review ? LocalReview.parse(c.review).total : null;
            const invalidReservation = blockedMembers.has(c.id) ||
              (c.claim_state === 'APPROVED' && !reservationEvidence(
                c.payment_state, amount, history.map((e) => ({ ...e, consumedAt: e.consumed_at })),
              ).valid);
            const detachedReferences = c.ledger.flatMap(posting => {
              const source = history.find(event => event.id === posting.source_event);
              const ref = posting.kind === 'PAYMENT_SETTLED' && source?.action === 'SETTLE'
                ? source.bank_reference
                : posting.kind === 'PAYMENT_RETURNED' && source?.action === 'PAYMENT_RETURNED'
                  ? source.evidence_ref : null;
              return posting.bank_ref && posting.bank_ref !== ref ? [posting.bank_ref] : [];
            });
            const remittances = (docsByClaim.get(c.id) ?? []).filter(d => d.kind === '835');
            const notice = remittances.length === 1 ? remittances[0] : undefined;
            const unmatchedReference = history.find(
              (e) => e.action === 'BANK_AUTHORIZATION_MISSING',
            )?.evidence_ref;
            const claim = c.canonical === null ? null : CanonicalClaim.safeParse(c.canonical).data;
            const invalid = claim === undefined;
            const coverageLabel = (withCoverage || (financeGroups && c.claim_state === 'APPROVED')) && !invalid && !patients.has(c.id) && !changed.has(c.id)
              ? label(b, c.person_id, claim?.lines) : undefined;
            const groupName = coverageLabel && names.get(coverageLabel);
            return {
              id: c.id,
              batch: b.id,
              receipt: c.receipt_id,
              version: c.version,
              scenario: c.scenario,
              at: c.receipt.received_at.toISOString(),
              billed: claim?.billedCents ?? null,
              type: claim?.type ?? null,
              reference: claim?.claimReference ?? '',
              ...(invalid ? { submissionIssue: true } : {}),
              ...(claim && !changed.has(c.id) && (withCoverage || (financeGroups && c.claim_state === 'APPROVED'))
                ? { reportFacts: {
                    provider: claim.billingNpi,
                    services: [...new Set(claim.lines.flatMap(l => [l.code, l.revenueCode].filter((v): v is string => !!v)))],
                    firstService: claim.lines.map(l => l.serviceDate).sort()[0]!,
                  } } : {}),
              ...(withCoverage && coverageLabel ? { coverageLabel } : {}),
              ...(withCoverage && groupName ? { groupName } : {}),
              ...(financeGroups && c.claim_state === 'APPROVED' && coverageLabel?.startsWith('SYN-')
                ? {financeGroup: {id: coverageLabel, ...(groupName ? {name: groupName} : {})}} : {}),
              member: patients.has(c.id) ? '' : claim?.memberId ?? '',
              ...(patients.has(c.id) ? { patientLinkProblems: patients.get(c.id) } : {}),
              owner: c.owner,
              escalated: c.escalated,
              ...(c.claim_state === 'APPROVED' && { milestones: {
                initiated: history.find(e => e.action === 'INITIATE')?.at.toISOString(),
                settled: history.find(e => e.action === 'SETTLE')?.at.toISOString(),
                published: notice?.sent_at?.toISOString(),
                responded: notice?.responded_at?.toISOString(),
              } }),
              approvedAt: history.find((e) => e.action === 'APPROVE')?.at.toISOString() ?? null,
              ...(['REVIEW','HELD'].includes(c.claim_state)
                ? {
                    reviewStartedAt: (reviewStarts.get(c.id) ?? b.created_at).toISOString(),
                    ...(!reviewStarts.has(c.id) && { estimatedReviewStart: true as const }),
                    reviewerReturnedAt: c.escalated ? undefined : reviewerReturn(
                      c.owner, routingByClaim.get(c.id) ?? [], reviewStarts.get(c.id),
                    ),
                  }
                : {}),
              ...escalationTiming(c.escalated, c.owner, routingByClaim.get(c.id) ?? []),
              ...supportByClaim.get(c.id),
              ...(c.claim_state === 'HELD' && c.reasons.length === 1 &&
                c.reasons[0] === 'PROVIDER_NOT_ON_LIST' ? {
                  rosterWork: rosterWork(routingByClaim.get(c.id) ?? [], c.owner, c.escalated),
                } : {}),
              claim: c.claim_state,
              payment: c.payment_state,
              remit: c.remit_state,
              ...issues(
                b.reference_version,
                c.review,
                patients.has(c.id),
                duplicates.issues.has(c.id),
                changed.has(c.id),
              ),
              ...(reassessments.has(c.id) && eligibleForComparison(c) && !patients.has(c.id) &&
                !duplicates.issues.has(c.id) && !revokedByBatch.get(b.id)?.some((r) => r.role === 'reviewer')
                ? { reassessmentPending: true } : {}),
              ...(disputes.has(c.id) ? { comparisonIssue: true } : {}),
              ...(duplicates.links.has(c.id) ? { duplicateOf: duplicates.links.get(c.id)! } : {}),
              ...(referrals.has(c.id) ? { exchangeReferrals: referrals.get(c.id)! } : {}),
              ...(auditReferrals.has(c.id) ? { auditReferredAt: auditReferrals.get(c.id)! } : {}),
              ...(approvalAudit.has(c.id) ? { approvalAuditIssue: true } : {}),
              ...(ledgerIssue ? { ledgerIssue: true } : {}),
              ...(ledgerWait && !history.some((e) => e.action === 'PAYMENT_RETURNED') ? { ledgerWait: true } : {}),
              ...(bankProblems.has(c.id) ? { bankIssue: true } : {}),
              ...(services.has(c.id) ? { serviceWork: services.get(c.id) } : {}),
              ...(replyIssues.has(c.id) ? { responseIssue: true, ...replyIssues.get(c.id) } :
                pending.has(c.id) ? { pendingReply: pending.get(c.id) } : {}),
              ...(ackIssues.has(c.id) ? { acknowledgmentIssue: true } : {}),
              reasons: c.reasons,
              amount,
              ...(invalidReservation ? { reservationIssue: true } : {}),
              ...(blockedMembers.get(c.id) ? { missingBatchApproval: true } : {}),
              ...(invalidReservation && history.some((e) =>
                (e.action === 'APPROVE' || e.action === 'RESERVE') && !e.actor_id
              ) ? { missingPaymentActor: true } : {}),
              ...(history.some(e => e.action === 'PAYOUT_REVIEWED') && !bankProblems.has(c.id) ? { payoutReviewed: true } : {}),
              ...(c.bank_dispatch
                ? {
                    ...(c.bank_dispatch.bank_reference
                      ? { dispatchReference: c.bank_dispatch.bank_reference }
                      : {}),
                    dispatchOutcome: c.bank_dispatch.outcome ?? 'PENDING',
                  }
                : {}),
              ...(unmatchedReference ? { unmatchedReference } : {}),
              ...(detachedReferences.length ? { detachedReferences } : {}),
              bank: history.flatMap((e) => (e.bank_reference ? [e.bank_reference] : [])),
              returnReference:
                history.find((e) => e.action === 'PAYMENT_RETURNED')?.evidence_ref ?? null,
              ...(!replyIssues.has(c.id) &&
              history.some((e) => e.action.endsWith('_REJECTION_REVIEWED'))
                ? { rejectionReviewed: true }
                : {}),
              returned: history.some((e) => e.action === 'PAYMENT_RETURNED'),
              docs: (docsByClaim.get(c.id) ?? []).map((d) => ({
                id: d.id,
                kind: d.kind,
                ...(d.requested_response ? { requested: true } : {}),
                state:
                  d.failed_at || d.response_failed_at ? 'Failed' : d.sent_at ? 'Sent' : 'Queued',
              })),
            };
          }),
        ),
      });
    },
    async scheduleLines(batch: string) {
      return db.$transaction(
        async (tx) => {
          const run = await tx.local_batches.findFirst({
            where: { id: batch, ready: true, s3_demo: false },
            select: {
              reference_version: true,
              reference: { select: { id: true, version: true, digest: true, content: true } },
              claims: {
                where: { claim_state: { not: 'REJECTED' } },
                select: { id: true, scenario: true, canonical: true, review: true },
                orderBy: { scenario: 'asc' },
              },
            },
          });
          if (!run) return null;
          const saved = await verifiedReference(tx, run);
          const reference = saved ?? Reference.parse(referenceTemplate);
          const expected = localProposal(saved);
          const version = expected.version;
          const stored = await tx.fee_schedules.findUnique({
            where: { version },
            include: { entries: true },
          });
          const pinned = matchesProposal(stored, expected) ? stored : null;
          return ScheduleLines.parse({
            version,
            batch,
            claims: run.claims.map(({ id, scenario, canonical, review }) => {
              const claim = parseCanonicalClaim(canonical);
              const { type, billType, lines } = claim;
              return {
                id,
                evidence: recordedPricing(reference, pinned?.id ?? null, claim, review),
                scenario,
                type,
                billType,
                lines: lines.map(
                  ({ lineNo, codeSystem, code, modifiers, units, serviceDate, billedCents }) => ({
                    lineNo,
                    codeSystem,
                    code,
                    modifiers,
                    units,
                    serviceDate,
                    billedCents,
                  }),
                ),
              };
            }),
          });
        },
        { isolationLevel: 'RepeatableRead' },
      );
    },
    async scheduleCoverage(batch: string) {
      return db.$transaction(
        async (tx) => {
          const run = await tx.local_batches.findFirst({
            where: { id: batch, ready: true, s3_demo: false },
            select: { id: true },
          });
          if (!run) return null;
          const rows = await tx.local_claims.findMany({
            where: { batch_id: batch },
            select: { id: true, scenario: true, claim_state: true, canonical: true },
            orderBy: { scenario: 'asc' },
          });
          const claims = rows
            .filter((c) => c.claim_state !== 'REJECTED')
            .map((c) => ({
              id: c.id,
              scenario: c.scenario,
              dates: parseCanonicalClaim(c.canonical).lines.map((l) => l.serviceDate),
            }));
          const dates = claims.flatMap((c) => c.dates).sort();
          const versions = dates.length
            ? await tx.fee_schedules.findMany({
                where: {
                  status: { in: ['PROPOSED', 'SIGNED'] },
                  effective_from: { lte: new Date(dates.at(-1)!) },
                  effective_through: { gte: new Date(dates[0]!) },
                },
                select: {
                  id: true,
                  status: true,
                  signed_by: true,
                  effective_from: true,
                  effective_through: true,
                },
              })
            : [];
          return scheduleCoverage(
            batch,
            rows.length - claims.length,
            claims,
            versions.map((v) => ({
              id: v.id,
              status: v.status === 'SIGNED' ? 'SIGNED' : 'PROPOSED',
              signedBy: v.signed_by,
              effectiveFrom: v.effective_from.toISOString().slice(0, 10),
              effectiveThrough: v.effective_through.toISOString().slice(0, 10),
            })),
          );
        },
        { isolationLevel: 'RepeatableRead' },
      );
    },
    async registeredReport(batch: string, period?: ServicePeriod) {
      return db.$transaction((tx) => paymentSnapshot(tx, batch, period, benchmark), {
        isolationLevel: 'RepeatableRead',
      });
    },
    async registeredComparison(batch: string, baseline: string, period?: ServicePeriod) {
      // Changes to coverage or payment postings must affect both runs together.
      return db.$transaction(
        async (tx) => {
          const current = await paymentSnapshot(tx, batch, period, benchmark);
          if (!current) return null;
          const previous = await paymentSnapshot(tx, baseline, period, benchmark);
          return previous ? { current, baseline: previous } : null;
        },
        { isolationLevel: 'RepeatableRead' },
      );
    },
    async priorClaims(query: PriorSearch) {
      return db.$transaction((tx) => priorClaims(tx, query), { isolationLevel: 'RepeatableRead' });
    },
    async registryPage(query: RegistryQuery) {
      return db.$transaction((tx) => registryPage(tx, query), { isolationLevel: 'RepeatableRead' });
    },
    async patients(claimId?: string) {
      return db.$transaction((tx) => claimsPatients(tx, claimId), {
        isolationLevel: 'RepeatableRead',
      });
    },
    async employers() {
      return db.$transaction(
        async (tx) => {
          const people = await tx.local_claim_people.findMany({ orderBy: { person_token: 'asc' } });
          return EmployerDirectory.parse({
            people: people.map((p) => ({ id: p.id, token: p.person_token })),
            history: await verifiedEmployerHistory(tx),
          });
        },
        { isolationLevel: 'RepeatableRead' },
      );
    },
    async operate(selected: OpsCommand, operator?: EmployeeAudit, authorized?: () => Promise<boolean>) {
      // A return lookup must stay bound to the original claim and signer.
      const input = structuredClone(selected);
      const employee = operator && { ...operator };
      const confirmSession = async () => {
        if (authorized && !(await authorized())) throw Error('SERVICE_DENIED');
      };
      const proof =
        input.action === 'return_payment'
          ? await lookupDispatch(input.id, employee, input.reference, 'returns')
          : undefined;
      await db.$transaction(
        async (tx) => {
          const audit = async (id: string, action: string, actor = 'simulated admin') =>
            tx.audit_events.create({
              data: {
                ...attribution(employee),
                entity: 'local_operations',
                entity_id: id,
                actor,
                action,
              },
            });
          if (
            input.action === 'register_employer' ||
            input.action === 'add_route' ||
            input.action === 'add_coverage'
          ) {
            // Internal callers may supply typed commands without HTTP parsing.
            const change = EmployerChange.parse(input);
            const previous = (await verifiedEmployerHistory(tx)).filter(
              (e) => e.change.group === change.group,
            );
            checkEmployerChange(
              previous.map((e) => e.change),
              change,
            );
            const record = await tx.local_employer_history.create({
              data: {
                group_code: change.group,
                revision: change.revision,
                change,
                person_id: change.action === 'add_coverage' ? change.personId : null,
              },
            });
            await audit(record.id, change.action.toUpperCase());
            return;
          }
          if (input.action === 'schedule') {
            await tx.local_intake.update({
              where: { id: 1, revision: input.revision },
              data: {
                minutes: input.minutes,
                remaining: input.remaining,
                revision: { increment: 1 },
                next_at: input.remaining ? new Date(Date.now() + input.minutes * 60000) : null,
              },
            });
            await audit(randomUUID(), input.remaining ? 'SCHEDULE_SET' : 'SCHEDULE_STOPPED');
            return;
          }
          if (input.action === 'configure') {
            if (input.version === 0)
              await tx.local_settings.create({
                data: { id: 1, version: 1, settings: input.settings },
              });
            else
              await tx.local_settings.update({
                where: { id: 1, version: input.version },
                data: { version: { increment: 1 }, settings: input.settings },
              });
            await audit(randomUUID(), 'SETTINGS_UPDATED');
            return;
          }
          if (input.action === 'review_services') {
            if (employee && employee.role !== 'admin') throw Error('FORBIDDEN');
            const { batch_id } = await tx.local_claims.findUniqueOrThrow({ where: { id: input.id } });
            await lock(tx, batch_id);
            await tx.$queryRaw`SELECT id FROM local_claims WHERE id=${input.id}::uuid FOR UPDATE`;
            await tx.$queryRaw`SELECT id FROM local_documents WHERE claim_id=${input.id}::uuid FOR SHARE`;
            const claim = await tx.local_claims.findUniqueOrThrow({
              where: { id: input.id }, include: { batch: true, documents: { where: { kind: '835' } } },
            });
            const doc = claim.documents[0];
            const evidence = serviceEvidence({ ...claim, parsed: CanonicalClaim.safeParse(claim.canonical).data });
            if (!doc || claim.version !== input.version || !evidence.serviceFindings?.length ||
                evidence.serviceReviewKey !== input.evidenceKey ||
                (await responseIssues(tx, { claim: claim.id })).get(claim.id)?.responseProblem !== 'CONTENTS')
              throw Error('STALE_SERVICE_REVIEW');
            const patients = await patientLinkIssues(tx, [batch_id]);
            const acks = await acknowledgmentIssues(tx, [batch_id]);
            const duplicates = await duplicateChecks(tx, patients, acks, [batch_id]);
            const check = await issueLookup(tx, [claim.batch.reference_version]);
            const bank = await bankFindings(tx, { claim: claim.id });
            if ((await changedSources(tx, batch_id)).has(claim.id) || acks.has(claim.id) || bank.approvalAudit.has(claim.id) || bank.issues.has(claim.id) ||
                check(claim.batch.reference_version, claim.review, patients.has(claim.id),
                  duplicates.issues.has(claim.id)).referenceIssues?.length) throw Error('STALE_SERVICE_REVIEW');
            const prior = await tx.local_service_reviews.findMany({
              where: { claim_id: claim.id }, include: { event: true },
            });
            if (prior.some(r => r.document_id !== doc.id || !validServiceAudit(claim.id, r.event) ||
                !ServiceFinding.array().min(1).safeParse(r.findings).success ||
                r.evidence_key === input.evidenceKey)) throw Error('STALE_SERVICE_REVIEW');
            // Record an observation only. No claim, bank, document or worker transition.
            const entry = await tx.audit_events.create({ data: {
              ...attribution(employee), entity: 'local_claim', entity_id: claim.id,
              actor: 'simulated operations', action: serviceAction,
            } });
            await tx.local_service_reviews.create({ data: {
              event_id: entry.id, claim_id: claim.id, document_id: doc.id, revision: claim.version,
              evidence_key: input.evidenceKey, findings: evidence.serviceFindings,
            } });
            return;
          }
          if (input.action === 'review_rejection') {
            if (employee && employee.role !== 'admin') throw Error('FORBIDDEN');
            const { batch_id } = await tx.local_claims.findUniqueOrThrow({
              where: { id: input.id },
            });
            await lock(tx, batch_id);
            const claim = await tx.local_claims.findUniqueOrThrow({
              where: { id: input.id },
              include: {
                documents: { where: { kind: '835' } },
                events: {
                  where: { action: { in: ['TA1_REJECTION_REVIEWED', '999_REJECTION_REVIEWED'] } },
                },
              },
            });
            const doc = claim.documents[0];
            if (claim.version !== input.version || claim.events.length)
              throw Error('REJECTION_REVIEW_CONFLICT');
            await verifyBank(tx, claim.id);
            if (
              claim.remit_state !== 'REJECTED' ||
              !doc ||
              doc.id !== input.documentId ||
              doc.sha256 !== input.digest ||
              doc.response_kind + '_' + doc.response_result !== input.response ||
              (await responseIssues(tx, { claim: input.id })).size
            )
              throw Error('RESPONSE_EVIDENCE_MISMATCH');
            await tx.local_claims.update({
              where: { id: claim.id, version: claim.version },
              data: { version: { increment: 1 } },
            });
            // Record the investigation only. Keep the original reply, delivery and bank ledger intact.
            await event(
              tx,
              claim.id,
              claim.version + 1,
              doc.response_kind + '_REJECTION_REVIEWED',
              'simulated operations',
              undefined,
              undefined,
              { evidence_ref: doc.id },
              employee,
            );
            return;
          }
          if (input.action === 'return_payment' || input.action === 'review_return') {
            const { batch_id } = await tx.local_claims.findUniqueOrThrow({
              where: { id: input.id },
            });
            await lock(tx, batch_id);
            await requireGrant(
              simulation(tx, approver),
              'Bearer synthetic',
              batch_id,
              'payment_approver',
            );
            const c = await tx.local_claims.findFirstOrThrow({
              where: {
                id: input.id,
                batch: { s3_demo: false },
                payment_state: { in: ['SETTLED', 'RECONCILED'] },
              },
              include: {
                ...identityEvidence,
                batch: { select: { s3_demo: true, replay_of: true } },
                events: true,
              },
            });
            const previous = c.events.find((e) => e.action === 'PAYMENT_RETURNED');
            await verifyBank(tx, c.id);
            if (input.action === 'review_return') {
              if (employee && employee.role !== 'finance') throw Error('FORBIDDEN');
              await requireOriginalSubmission(tx, c);
              const settlement = c.events.find((e) => e.action === 'SETTLE');
              if (
                !previous ||
                !settlement ||
                input.returnReference !== previous.evidence_ref ||
                input.settlementReference !== settlement.bank_reference ||
                input.amount !== previous.amount ||
                input.amount !== settlement.amount ||
                input.amount !== LocalReview.parse(c.review).total ||
                !reservationEvidence(
                  c.payment_state,
                  input.amount,
                  c.events.map((e) => ({ ...e, consumedAt: e.consumed_at })),
                ).valid
              )
                throw Error('BANK_EVIDENCE_MISMATCH');
              // Match the Operations hold even if a caller bypasses the disabled control.
              await requireRunLedger(tx, batch_id);
              await verifyGroup(tx, batch_id, c.id);
              if (
                input.version !== c.version ||
                c.events.some((e) => e.action === 'RETURN_REVIEWED')
              )
                throw Error('RETURN_REVIEW_CONFLICT');
              await tx.local_claims.update({
                where: { id: c.id, version: c.version },
                data: { version: { increment: 1 } },
              });
              // Evidence only. Never issue another bank instruction or change the 835.
              await event(
                tx,
                c.id,
                c.version + 1,
                'RETURN_REVIEWED',
                'simulated finance',
                input.amount,
                undefined,
                { actor_id: approver, evidence_ref: input.returnReference },
                employee,
              );
              return confirmSession();
            }
            const prior = await bankPosting(tx, input.reference);
            if (prior) {
              if (prior.action !== 'PAYMENT_RETURNED' || prior.claim_id !== c.id)
                throw Error('REFERENCE_CONFLICT');
              // Recheck local evidence without sending or posting another instruction.
              await requireOriginalSubmission(tx, c);
              await verifyGroup(tx, batch_id, c.id);
              await requireRunLedger(tx, batch_id);
              return;
            }
            await requireOriginalSubmission(tx, c);
            await confirmDispatch(tx, c.id, employee, proof, input.reference);
            const amount = c.events.find((e) => e.action === 'SETTLE')?.amount;
            if (
              previous ||
              !amount ||
              input.version !== c.version ||
              amount !== LocalReview.parse(c.review).total ||
              !reservationEvidence(
                c.payment_state,
                amount,
                c.events.map((e) => ({ ...e, consumedAt: e.consumed_at })),
              ).valid
            )
              throw Error('INVALID_RETURN');
            await verifyGroup(tx, batch_id, c.id);
            await requireRunLedger(tx, batch_id);
            await tx.local_claims.update({
              where: { id: c.id, version: c.version },
              data: { version: { increment: 1 } },
            });
            await event(
              tx,
              c.id,
              c.version + 1,
              'PAYMENT_RETURNED',
              'simulated finance',
              amount,
              undefined,
              { actor_id: approver, evidence_ref: input.reference },
              employee,
            );
            return confirmSession();
          }
          await lock(tx, input.batch);
          if (input.action === 'access') {
            const updated = await tx.local_roles.updateMany({
              where: { batch_id: input.batch, role: input.role, revoked: !input.revoked },
              data: { revoked: input.revoked },
            });
            if (updated.count !== 1) throw Error('STALE');
            await audit(
              input.batch,
              (input.revoked ? 'REVOKED_' : 'GRANTED_') + input.role.toUpperCase(),
            );
            return;
          }
          const batch = await tx.local_batches.findFirstOrThrow({
            where: { id: input.batch, s3_demo: false, ready: true },
          });
          if(input.action==='select_payments'||input.action==='release_payments') {
            const registry = bank?.kind === 'stored-payment-routes' ? bank : undefined;
            if (!input.confirmed || (employee && employee.role !== 'finance') ||
                (!selectionConnector && (!registry || employee?.role !== 'finance'))) throw Error('FORBIDDEN');
            if(input.action==='release_payments') {
              const group=(await reservationGroups(tx,batch.id)).find(g=>g.trace===input.trace);
              if(!group?.verified || !('release' in group) || group.release!=='REQUIRED' || group.total!==input.total)
                throw Error('INVALID_GROUP_TRACE');
              const expected = group.items[0]?.terms?.connector;
              if (!expected || group.items.some(member => member.terms?.connector !== expected))
                throw Error('INVALID_GROUP_TRACE');
              for (const member of group.items) {
                await applyClaim(tx, {action:'initiate', id:member.id, version:member.version+1},
                  group.trace, employee?.role, employee, undefined, undefined, registry ? expected : null);
              }
              await audit(group.trace,'GROUP_RELEASE_AUTHORIZED','simulated finance');
              return confirmSession();
            }
            if (registry) {
              if (!input.routeRevision) throw Error('BANK_MISMATCH');
              const destination = await registry.runDestination(tx, batch.id, input.connector, input.routeRevision);
              await selectedTerms(tx, input, input.connector, destination);
            } else {
              if (!selectionConnector || input.routeRevision !== undefined) throw Error('BANK_MISMATCH');
              await selectedTerms(tx, input, selectionConnector, localFundingExample.destination);
            }
          }
          const items = await tx.local_claims.findMany({
            where: {
              ...(input.action==='select_payments'?{id:{in:input.items.map(i=>i.id)}}:{}),
              batch_id: batch.id,
              claim_state: 'APPROVED',
              payment_state: { in: ['NONE', 'AWAITING_FUNDS'] },
            },
          });
          if (
            items.length !== input.items.length ||
            items.some((c) => !input.items.some((i) => i.id === c.id && i.version === c.version))
          )
            throw Error('STALE');
          const total = items.reduce((n, c) => n + (LocalReview.parse(c.review).total ?? 0), 0);
          if (input.total !== total) throw Error('AMOUNT_CHANGED');
          const shortfall=input.action==='group' && input.reportShortfall;
          // A shortfall confirmation must never turn into a reservation after a concurrent deposit.
          if (shortfall) {
            if (batch.opening_cents || batch.replenished_at ||
                items.some((c) => c.payment_state !== 'NONE')) throw Error('STALE');
            const ledger = await requireRunLedger(tx, batch.id);
            if (ledger.available !== 0 || ledger.funded !== 0) throw Error('LEDGER_CONFLICT');
          }
          const trace = randomUUID();
          // Each subsequent member reads the ledger inside this transaction.
          // Roll the decision back with the entire group on any failed hold.
          if (shortfall) await audit(trace, 'GROUP_SHORTFALL', 'simulated approver');
          let groupConnection: string | null | undefined;
          for (const item of input.items) {
            await applyClaim(tx, { action: 'reserve', id:item.id, version:item.version }, trace, employee?.role, employee);
            const reserved = await tx.local_claims.findFirstOrThrow({
              where: { id: item.id, payment_state: shortfall ? 'AWAITING_FUNDS' : 'RESERVED' },
              select: { payment_connection: true },
            });
            if (groupConnection !== undefined && groupConnection !== reserved.payment_connection)
              throw Error('BANK_MISMATCH');
            if (input.action === 'select_payments' && (reserved.payment_connection ?? selectionConnector) !== input.connector)
              throw Error('BANK_MISMATCH');
            groupConnection = reserved.payment_connection;
          }
          if (shortfall) {
            await requireRunLedger(tx, batch.id);
            return confirmSession();
          }
          await recordGroup(
            tx,
            batch.id,
            trace,
            total,
            input.action==='select_payments' ? input.items.map(({id,version,amount,payee,destination,approvalRevision})=>({
              id,version,amount,terms:{connector:input.connector,limitCents:input.limitCents,employer:input.employer,
                payer:input.payer,currency:input.currency,payee,destination,approvalRevision}
            })) : items.map((c) => ({
              id: c.id,
              version: c.version,
              amount: LocalReview.parse(c.review).total!,
            })),
          );
          await audit(trace, 'GROUP_RESERVED', 'simulated approver');
          const evidence = await reservationGroups(tx, batch.id);
          if (!evidence.find((g) => g.trace === trace)?.verified)
            throw Error('INVALID_GROUP_TRACE');
          await confirmSession();
        },
        { timeout: 15000 },
      );
    },
    async references() {
      const refs = await db.local_references.findMany({ orderBy: { created_at: 'desc' }, take: 50 });
      return [...(await verifiedImports(db, refs)).values()];
    },
    async importReference(value: unknown, employee?: EmployeeAudit, authorized?: () => Promise<boolean>) {
      if (employee && !allowed(employee.role, 'reference')) throw Error('ROLE_DENIED');
      const content = ReferenceDraft.parse(value);
      const digest = createHash('sha256').update(JSON.stringify(content)).digest('hex');
      return db.$transaction(async (tx) => {
        const [row] = await tx.local_references.createManyAndReturn({
          data: [{ version: content.version, digest, content }],
          skipDuplicates: true,
        });
        if (row)
          await tx.audit_events.create({
            data: {
              ...attribution(employee),
              entity: 'local_reference',
              entity_id: row.id,
              actor: 'simulated reviewer',
              action: 'DRAFT_IMPORTED',
            },
          });
        else {
          const reference = await tx.local_references.findUniqueOrThrow({ where: { version: content.version } });
          if (reference.digest !== digest) throw Error('VERSION_CONFLICT');
          await verifiedReference(tx, { reference_version: content.version, reference });
        }
        if ((employee || authorized) && !(await authorized?.())) throw Error('SERVICE_DENIED');
      });
    },
    async reference(id: string) {
      const batch = await db.local_batches.findUniqueOrThrow({
        where: { id },
        include: { reference: true },
      });
      return verifiedReference(db, batch);
    },
    async requested() {
      if (!exchangeId) throw Error('EXCHANGE_DISABLED');
      return db.local_documents.findMany({
        where: {
          response_failed_at: null,
          requested_response: { not: null },
          claim: { batch_id: exchangeId },
        },
        include: { claim: { select: { version: true } } },
      });
    },
    async responseFailed(id: string) {
      if (!exchangeId) throw Error('EXCHANGE_DISABLED');
      await db.$transaction(async (tx) => {
        const result = await tx.local_documents.updateMany({
          where: {
            id,
            claim: { batch_id: exchangeId },
            requested_response: { not: null },
            response_failed_at: null,
          },
          data: { response_failed_at: new Date() },
        });
        if (result.count)
          await tx.audit_events.create({
            data: {
              actor: 'synthetic gateway',
              entity: 'local_document',
              entity_id: id,
              action: 'RESPONSE_FAILED',
            },
          });
      });
    },
    async source(key: string) {
      if (!exchangeId || !key.startsWith('rez-claims-demo/exchange/inbound/' + exchangeId + '/'))
        throw Error('EXCHANGE_DISABLED');
      return db.demo_objects.findFirst({ where: { batch_id: exchangeId, object_key: key } });
    },
    async exchangeTick() {
      if (!exchangeId) throw Error('EXCHANGE_DISABLED');
      await db.local_batches.update({
        where: { id: exchangeId, s3_demo: true },
        data: { exchange_tick: new Date() },
      });
    },
    async object(
      key: string,
      sha256: string,
      size: number,
      put: () => Promise<{ version_id: string; etag: string }>,
    ) {
      if (!exchangeId || !key.startsWith('rez-claims-demo/') || key.includes('..'))
        throw Error('EXCHANGE_DISABLED');
      const batch_id = exchangeId;
      const existing = await db.demo_objects.findUnique({ where: { object_key: key } });
      if (existing) {
        if (existing.batch_id !== batch_id || existing.sha256 !== sha256 || existing.size !== size)
          throw Error('OBJECT_CONFLICT');
        return existing;
      }
      // Concurrent workers cannot overwrite a key. An unjournaled collision fails closed.
      const version = await put();
      return db.demo_objects.create({
        data: { object_key: key, batch_id, sha256, size, ...version },
      });
    },
    async verified(key: string) {
      if (!exchangeId) throw Error('EXCHANGE_DISABLED');
      await db.demo_objects.updateMany({
        where: { object_key: key, batch_id: exchangeId, verified_at: null },
        data: { verified_at: new Date() },
      });
    },
    alertPages,
    async alerts(input: AlertSettings) {
      const pages = await alertPages(input, [input.team]);
      return pages.get(input.team ?? '')!;
    },
    async worklist(input: WorkFilter) {
      const { kind, hours, page } = WorkFilter.parse(input);
      // Keep submissions, document payloads and individual audit records out of the result.
      return db.$transaction(
        async (tx) => {
          const { checks, patientFindings } = await queueChecks(tx);
          const [result] = await tx.$queryRaw<{ total: number; items: unknown }[]>`
 WITH blocked AS MATERIALIZED (${blockedReservations}), work AS (
 SELECT id AS batch, NULL::uuid AS claim,NULL::text AS scenario,created_at AS since,ARRAY['RUN_STOPPED'] AS flags FROM local_batches WHERE problem IS NOT NULL
 UNION ALL
 SELECT c.batch_id,c.id,c.scenario,COALESCE(first_event.at,b.created_at),
 array_remove(ARRAY[
 CASE WHEN issue.bad_approval_audit THEN 'APPROVAL_AUDIT_CONFLICT' WHEN issue.bad_bank THEN 'BANK_HISTORY_CONFLICT' END,
 CASE WHEN issue.bad_comparison THEN 'COMPARISON_UNVERIFIED' END,
 CASE WHEN issue.bad_duplicate THEN 'DUPLICATE_EVIDENCE_MISMATCH' END,
 CASE WHEN issue.bad_patient THEN 'PATIENT_LINK_MISMATCH' END,
 CASE WHEN issue.bad_source THEN 'SUBMISSION_MISMATCH' END,
 CASE WHEN issue.bad_reply THEN 'REMITTANCE_MISMATCH' END,
 issue.reply_finding->>'serviceWork',
 CASE WHEN issue.bad_ack THEN 'ACKNOWLEDGMENT_MISMATCH' END,
 issue.problem,
 CASE WHEN issue.bad_schedule THEN 'SCHEDULE_MISMATCH' END,
 CASE WHEN issue.bad_roster THEN 'ROSTER_MISMATCH' END,
 CASE WHEN blocked.claim_id IS NOT NULL THEN 'RESERVATION_MISMATCH' END,
 CASE WHEN c.escalated THEN 'ESCALATED' END,
 CASE WHEN c.owner IS NULL AND c.claim_state IN ('HELD','REVIEW') THEN 'UNASSIGNED' END,
 CASE WHEN EXISTS (SELECT FROM local_documents d WHERE d.claim_id=c.id AND d.response_failed_at IS NOT NULL) THEN 'RESPONSE_FAILED' END,
 CASE WHEN EXISTS (SELECT FROM local_documents d WHERE d.claim_id=c.id AND d.failed_at IS NOT NULL) THEN 'PUBLICATION_FAILED' END,
 CASE WHEN 'JOB_EXHAUSTED'=ANY(c.reasons) THEN 'PRICING_EXHAUSTED' END,
 CASE WHEN c.remit_state='REJECTED' THEN 'RESPONSE_REJECTED' END,
 CASE WHEN NOT issue.bad_bank AND c.payment_state='INITIATED' AND EXISTS (SELECT FROM local_events e WHERE e.claim_id=c.id AND e.action='BANK_MISMATCH') THEN 'BANK_MISMATCH' END,
 CASE WHEN c.payment_state='AWAITING_FUNDS' THEN 'AWAITING_FUNDS' END,
 CASE WHEN NOT issue.bad_source AND NOT issue.bad_reply AND c.remit_state='SENT' THEN
   CASE WHEN issue.reply_received IS NULL THEN 'RESPONSE_PENDING' ELSE 'CONFIRM_835_REPLY' END END,
 CASE WHEN EXISTS (SELECT FROM local_events re WHERE re.claim_id=c.id AND re.action='PAYMENT_RETURNED') THEN 'BANK_RETURN'
 WHEN NOT issue.bad_source AND NOT issue.bad_duplicate AND NOT issue.bad_patient AND NOT issue.bad_bank AND NOT issue.bad_reply AND NOT issue.bad_ack AND issue.problem IS NULL AND NOT issue.bad_schedule AND NOT issue.bad_roster AND blocked.claim_id IS NULL AND c.payment_state='SETTLED' AND c.remit_state='ACKNOWLEDGED' THEN 'RECONCILE' END,
 CASE WHEN NOT issue.bad_source AND c.claim_state IN ('HELD','REVIEW') THEN c.claim_state END,
 CASE WHEN NOT issue.bad_source AND NOT issue.bad_duplicate AND NOT issue.bad_patient AND NOT issue.bad_bank AND NOT issue.bad_reply AND NOT issue.bad_ack AND issue.problem IS NULL AND NOT issue.bad_schedule AND NOT issue.bad_roster AND blocked.claim_id IS NULL AND c.claim_state='APPROVED' THEN CASE c.payment_state WHEN 'NONE' THEN 'RESERVE' WHEN 'RESERVED' THEN
   CASE WHEN payout.claim_id IS NULL THEN 'INITIATE' WHEN payout.outcome IS NULL THEN 'BANK_CONFIRMATION_PENDING'
     WHEN payout.outcome='REJECTED' AND EXISTS (SELECT FROM local_events pr WHERE pr.claim_id=c.id AND pr.action='PAYOUT_REVIEWED')
       THEN 'BANK_PAYOUT_REVIEWED'
     WHEN payout.outcome='REJECTED' THEN 'BANK_PAYOUT_REJECTED' END
   WHEN 'INITIATED' THEN 'CONFIRM_SETTLEMENT' END END
 ],NULL)
 FROM local_claims c JOIN local_batches b ON b.id=c.batch_id AND b.ready
 LEFT JOIN local_events first_event ON first_event.claim_id=c.id AND first_event.revision=0
 LEFT JOIN local_bank_dispatch payout ON payout.claim_id=c.id
 ${checks}
 LEFT JOIN blocked ON blocked.batch_id=c.batch_id AND blocked.claim_id=c.id
 ), filtered AS (
 SELECT * FROM work WHERE cardinality(flags)>0 AND (${kind}='ALL' OR ${kind}=ANY(flags))
 AND (${hours === '0'} OR since <= CURRENT_TIMESTAMP - ${Number(hours)}::int * interval '1 hour')
 ), slice AS (
 SELECT * FROM filtered ORDER BY since,batch,claim LIMIT 10 OFFSET ${Number(page) * 10}
 )
 SELECT (SELECT count(*)::int FROM filtered) AS total,
 COALESCE(json_agg(json_build_object('batch',batch,'claim',claim,'scenario',scenario,'flags',flags,
 'since',to_char(since AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')) ORDER BY since,batch,claim),'[]'::json) AS items FROM slice`;
          const work = WorkPage.parse(result);
          for (const item of work.items) {
            if (item.claim && item.flags.includes('PATIENT_LINK_MISMATCH'))
              item.patientLinkProblems = patientFindings.get(item.claim);
          }
          return work;
        },
        { isolationLevel: 'RepeatableRead' },
      );
    },
    async list(before?: string, batchId?: string, withCoverage = false, reviewExport?: string) {
      const { batches, label } = await db.$transaction(
        async (tx) => {
          const runs = await tx.local_batches.findMany({
            orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
            ...(before ? { cursor: { id: before }, skip: 1 } : {}),
            ...(batchId ? { where: { id: batchId } } : {}),
            take: 10,
          });
          // Read related collections serially on this single PostgreSQL connection.
          // One repeatable snapshot keeps trace checks and displayed history in sync.
          const batch_id = { in: runs.map((r) => r.id) };
          const ledgers = await localLedgers(tx, batch_id.in);
          const replayHistory = await replayChecks(tx, batch_id.in);
          const objects = await tx.demo_objects.findMany({
            where: { batch_id },
            orderBy: { object_key: 'asc' },
          });
          const manifests = await tx.local_reservation_groups.findMany({
            where: { batch_id },
            select: { batch_id: true },
          });
          const claims = await tx.local_claims.findMany({ where: { batch_id }, include: { receipt: { select: { size: true, sha256: true, duplicate_of: true } } } });
          if (reviewExport !== undefined) {
            const ids = claims.filter(c => reviewExport === 'run' || c.id === reviewExport).map(c => c.id);
            await checkedInvestigationSteps(tx, ids);
          }
          // Keep the same fixture order as the reviewer UI across database query plans.
          const order: readonly string[] = scenarios;
          claims.sort(
            (a, b) =>
              order.indexOf(a.scenario) - order.indexOf(b.scenario) || a.id.localeCompare(b.id),
          );
          const where = { claim_id: { in: claims.map((c) => c.id) } };
          const rejectedAt = new Map(
            (await tx.audit_events.findMany({
              where: { entity: 'local_claim', entity_id: where.claim_id, action: 'BANK_DISPATCH_REJECTED' },
              select: { entity_id: true, at: true },
            })).map((e) => [e.entity_id, e.at.toISOString()]),
          );
          const dispatches = new Map(
            (
              await tx.local_bank_dispatch.findMany({
                where,
                select: {
                  claim_id: true,
                  authorized_at: true,
                  outcome: true,
                  bank_reference: true,
                },
              })
            ).map((row) => [
              row.claim_id,
              {
                state: row.outcome ?? 'PENDING',
                reference: row.bank_reference,
                authorizedAt: row.authorized_at.toISOString(),
                ...(row.outcome === 'REJECTED' ? { rejectedAt: rejectedAt.get(row.claim_id) } : {}),
              },
            ]),
          );
          const updates = await checkedUpdates(tx, where.claim_id.in);
          const investigations = await tx.local_investigation_steps.findMany({
            where, include: { event: true }, orderBy: { event: { at: 'asc' } },
          });
          const reassessments = new Set(updates.filter((u) =>
            u.comparisonStatus === 'HISTORICAL' && !u.reassessedBy).map((u) => u.claim_id));
          for (const u of updates)
            if (u.comparisonStatus === 'UNVERIFIED') reassessments.delete(u.claim_id);
          const reviewers = new Set(reassessments.size ? (await tx.local_roles.findMany({
            where: { batch_id, actor_id: preparer, role: 'reviewer', revoked: false },
            select: { batch_id: true },
          })).map((r) => r.batch_id) : []);
          const serviceReviews = await tx.local_service_reviews.findMany({
            where, include: { event: true }, orderBy: { event: { at: 'asc' } },
          });
          const events = await tx.local_events.findMany({ where, orderBy: { revision: 'asc' } });
          const documents = await tx.local_documents.findMany({ where, orderBy: { kind: 'asc' } });
          const issues = await issueLookup(
            tx,
            runs.map((r) => r.reference_version),
          );
          const patientFindings = await patientLinkFindings(tx, batch_id.in);
          const patients = new Set(patientFindings.keys());
          const { issues: bankProblems, approvalAudit, approvalChecks } = await bankFindings(tx, { batches: batch_id.in });
          const referrals = await exchangeHistory(tx,where.claim_id.in);
          // Retain the handoff in claim history after the active alert clears.
          const auditReferrals = new Map((await tx.audit_events.findMany({
            where: { entity: 'local_claim', action: 'APPROVAL_AUDIT_REFERRED',
              entity_id: where.claim_id },
            select: { entity_id: true, at: true },
            orderBy: { at: 'asc' },
          })).map(event => [event.entity_id, event.at.toISOString()]));
          const pending = new Map<string, PendingReply>();
          const replyIssues = await responseIssues(tx, { batches: batch_id.in }, pending);
          const ackIssues = await acknowledgmentIssues(
            tx,
            runs.map((r) => r.id),
          );
          const duplicates = await duplicateChecks(tx, patients, ackIssues, batch_id.in);
          const archives = await receiptAuditEvents(tx, claims.map(c => c.receipt_id));
          const result = [];
          for (const run of runs) {
            const needsOwner = !run.s3_demo && claims.some(c => c.batch_id === run.id &&
              c.claim_state === 'APPROVED' && c.payment_state === 'NONE' && !c.payment_connection);
            const owner = needsOwner && bank?.kind === 'stored-payment-routes'
              ? await bank.pendingOwner(tx, run.id) : undefined;
            const rows = claims
              .filter((c) => c.batch_id === run.id)
              .map((c) => ({
                ...c,
                ...(reassessments.has(c.id) && eligibleForComparison(c) && reviewers.has(c.batch_id) &&
                  !patients.has(c.id) && !duplicates.issues.has(c.id) ? { reassessmentPending: true } : {}),
                setupOwner: c.claim_state === 'APPROVED' && c.payment_state === 'NONE' && !c.payment_connection
                  ? owner?.(c.id) : undefined,
                archiveEvent: archives.get(c.receipt_id),
                parsed: c.canonical === null ? null : CanonicalClaim.safeParse(c.canonical).data,
              }))
              .map((c) => ({
                ...c,
                ...issues(
                  run.reference_version,
                  c.review,
                  patients.has(c.id),
                  duplicates.issues.has(c.id),
                  run.ready && changedSource(c, run, replayHistory.get(run.id)),
                ),
                duplicateOf: duplicates.links.get(c.id),
                serviceReviews: serviceReviews.filter(r => r.claim_id === c.id),
                patientIssue: patients.has(c.id),
                patientLinkProblems: patientFindings.get(c.id),
                bankDispatch: dispatches.get(c.id),
                bankIssue: bankProblems.has(c.id),
                exchangeReferrals: referrals.get(c.id),
                auditReferredAt: auditReferrals.get(c.id),
                approvalAuditIssue: approvalAudit.has(c.id),
                approvalChecks: approvalChecks.get(c.id),
                responseIssue: replyIssues.has(c.id),
                ...replyIssues.get(c.id),
                pendingReply: pending.get(c.id),
                acknowledgmentIssue: ackIssues.has(c.id),
                acknowledgmentProblems: ackIssues.get(c.id),
                updates: updates.filter((u) => u.claim_id === c.id),
                investigationSteps: investigations.filter(s => s.claim_id === c.id),
                events: events.filter((e) => e.claim_id === c.id),
                documents: documents.filter((d) => d.claim_id === c.id),
              }));
            const grouped =
              manifests.some((g) => g.batch_id === run.id) ||
              rows.some((c) => c.events.some((e) => e.action === 'RESERVE' && e.evidence_ref));
            result.push({
              ...run,
              ledger: ledgers.get(run.id) ?? null,
              replayIssue: replayIssue(replayHistory.get(run.id)),
              objects: objects.filter((o) => o.batch_id === run.id),
              claims: rows,
              groups: grouped ? await reservationGroups(tx, run.id) : [],
            });
          }
          return {
            batches: result,
            label: withCoverage ? coverageProjection(await enrollmentEvidence(tx)) : null,
          };
        },
        // Leave headroom within the 30s download deadline for pool acquisition,
        // validation and the independent access check. Write timeouts stay unchanged.
        { isolationLevel: 'RepeatableRead', maxWait: 4000, timeout: 22000 },
      );
      const stopped = batches.filter((b) => b.problem).map((b) => b.id);
      const failures = stopped.length
        ? await db.audit_events.findMany({
            where: {
              entity: 'local_batch',
              entity_id: { in: stopped },
              action: { startsWith: 'STOPPED_AT_' },
            },
            select: { entity_id: true, action: true },
            orderBy: { at: 'desc' },
            distinct: ['entity_id'],
          })
        : [];
      const stages = new Map(
        failures.map((f) => [f.entity_id, IntakeStage.parse(f.action.slice('STOPPED_AT_'.length))]),
      );
      return LocalRuns.parse(
        batches.map((b) => ({
          id: b.id,
          ledger: b.ledger,
          ...(selectionConnector && !b.s3_demo ? {selectionConnector} : {}),
          reservationGroups: b.groups,
          replayOf: b.replayIssue ? null : b.replay_of,
          replayIssue: b.replayIssue,
          createdAt: b.created_at.toISOString(),
          s3Demo: b.s3_demo,
          referenceVersion: b.reference_version,
          failureStage: stages.get(b.id) ?? null,
          expectedClaims:
            b.s3_demo && !b.extended_demo ? exchangeScenarios.length : scenarios.length,
          exchangeTick: b.exchange_tick?.toISOString() ?? null,
          objects: b.objects.map((o) => ({
            key: o.object_key,
            verified: !!o.verified_at,
            sha256: o.sha256,
          })),
          trigger: b.trigger_at,
          ready: b.ready,
          funded: !!(b.opening_cents || b.replenished_at),
          problem: b.problem,
          claims: b.claims.map((c) => ({
            id: c.id,
            scenario: c.scenario,
            receipt: c.receipt_id,
            receiptEvidence: {
              digest: c.receipt.sha256,
              ...(c.archiveEvent && { record: {
                id: c.archiveEvent.id, at: c.archiveEvent.at.toISOString(),
              } }),
              action: c.receipt.duplicate_of ? 'DUPLICATE_RECEIVED' : 'FILE_ARCHIVED',
            },
            owner: c.owner,
            escalated: c.escalated,
            ...(c.reassessmentPending ? { reassessmentPending: true } : {}),
            ...(c.updates.some((u) => 'comparisonStatus' in u && u.comparisonStatus === 'UNVERIFIED')
              ? { comparisonIssue: true } : {}),
            updates: c.updates.map((u) => ({ ...u, at: u.at.toISOString() })),
            ...(c.investigationSteps.length && { investigationSteps: c.investigationSteps.map(s => ({
              event_id: s.event_id, review_id: s.review_id, at: s.event.at.toISOString(),
              employee_id: s.event.employee_id, employee_role: s.event.employee_role, team: s.team, step: s.step, revision: s.revision,
              summary: s.summary, evidence: s.evidence,
            })) }),
            ...(c.parsed === undefined ? { submissionIssue: true } : {}),
            ...(c.patientIssue ? { patientLinkProblems: c.patientLinkProblems } : {}),
            personId: c.patientIssue || c.parsed === undefined ? null : c.person_id,
            ...(label && c.parsed !== undefined && !c.patientIssue && !c.referenceIssues?.includes('SUBMISSION_MISMATCH')
              ? {
                  coverageLabel: label(
                    b,
                    c.person_id,
                    c.parsed?.lines,
                  ),
                }
              : {}),
            ...(c.duplicateOf ? { duplicateOf: c.duplicateOf } : {}),
            submission: c.parsed ?? null,
            version: c.version,
            claim: c.claim_state,
            payment: c.payment_state,
            ...(c.setupOwner ? { setupOwner: c.setupOwner } : {}),
            remit: c.remit_state,
            ...(c.bankDispatch ? { bankDispatch: c.bankDispatch } : {}),
            // A present empty history advertises handoff support to newer clients.
            ...(c.exchangeReferrals || c.claim_state==='REJECTED' || b.groups.some(g=>!g.verified &&
                (g.observed.includes(c.id)||g.items.some(item=>item.id===c.id))) || c.approvalAuditIssue || c.acknowledgmentIssue || c.missingAcceptance ||
                c.referenceIssues?.includes('SUBMISSION_MISMATCH')
              ? { exchangeReferrals: c.exchangeReferrals ?? [] } : {}),
            ...(c.auditReferredAt ? { auditReferredAt: c.auditReferredAt } : {}),
            ...(c.approvalAuditIssue ? { approvalAuditIssue: true, approvalChecks: c.approvalChecks } : {}),
            ...(c.bankIssue ? { bankIssue: true } : {}),
            ...serviceReviewView(c),
            ...(c.responseIssue ? { responseIssue: true, responseProblem: c.responseProblem, missingAcceptance: c.missingAcceptance } :
              c.pendingReply ? { pendingReply: c.pendingReply } : {}),
            ...(c.acknowledgmentIssue
              ? { acknowledgmentIssue: true, acknowledgmentProblems: c.acknowledgmentProblems }
              : {}),
            ...(c.referenceIssues ? { referenceIssues: c.referenceIssues } : {}),
            reasons: c.reasons,
            review: c.review,
            events: c.events.map((e) => ({
              ...e,
              consumedAt: e.consumed_at?.toISOString() ?? null,
              at: e.at.toISOString(),
            })),
            documents: c.documents.map((d) => ({
              ...d,
              acknowledgment: c.acknowledgmentIssue || d.kind === '835' ? null : d.payload,
              summary:
                !c.patientIssue && !c.responseIssue && !c.acknowledgmentIssue && d.kind === '835'
                  ? d.payload
                  : null,
              sent: !!d.sent_at,
              sentAt: d.sent_at?.toISOString() ?? null,
              respondedAt: d.responded_at?.toISOString() ?? null,
              requested: d.requested_response,
              responseFailed: !!d.response_failed_at,
              failedAt: (d.response_failed_at ?? d.failed_at)?.toISOString() ?? null,
              response: d.response_kind ? d.response_kind + '_' + d.response_result : null,
              failed: !!d.failed_at,
            })),
          })),
        })),
      );
    },
    async replayScenario(batch: string, source: string | null) {
      // A missing source link must not turn a restored replay into an ordinary run.
      const check = (await replayChecks(db, [batch])).get(batch);
      if (!source && !check) return undefined;
      if (!source || check?.state !== 'VERIFIED' || check.original_id !== source || !check.scenario)
        throw Error('INVALID_REPLAY');
      const original = await db.local_claims.findUniqueOrThrow({
        where: { id: source },
        select: { claim_state: true, reasons: true },
      });
      if (
        !['HELD', 'REJECTED'].includes(original.claim_state) ||
        check.scenario === 'exact-duplicate' ||
        original.reasons.includes('EXACT_DUPLICATE')
      ) throw Error('INVALID_REPLAY');
      return check.scenario;
    },
    // Keep pending() inclusive for status, restore checks and partner-specific polling.
    // A fully received run with only delayed or leased pricing work must not
    // prevent a later local run from reaching intake. Recheck leases in JobStore.
    async runnableLocalBatch() {
      if (exchangeId) throw Error('LOCAL_ONLY');
      return db.$queryRaw<{ id: string; replay_of: string | null }[]>`
        SELECT b.id, b.replay_of FROM local_batches b
        WHERE NOT b.s3_demo AND NOT b.ready AND b.problem IS NULL
          AND NOT EXISTS (
            SELECT 1 FROM local_claims c
            LEFT JOIN claim_jobs j ON j.id = c.job_id
            WHERE c.batch_id = b.id
            HAVING count(*) = ${scenarios.length}
              AND count(*) FILTER (WHERE c.claim_state = 'QUEUED') > 0
              AND bool_and(coalesce(
                (j.status = 'READY' AND j.next_attempt_at > now()) OR
                (j.status = 'RUNNING' AND j.locked_at > now() - ${policy.staleMs} * interval '1 millisecond'),
                false
              )) FILTER (WHERE c.claim_state = 'QUEUED')
          )
        ORDER BY b.created_at, b.id LIMIT 1`;
    },
    pending: () =>
      db.local_batches.findMany({
        where: {
          ready: false,
          problem: null,
          s3_demo: !!exchangeId,
          ...(exchangeId ? { id: exchangeId } : {}),
        },
        orderBy: { created_at: 'asc' },
        take: 1,
      }),
    async block(id: string, problem: 'ARCHIVE_FAILED' | 'WORKER_FAILED', stage: IntakeStage) {
      await db.$transaction(async (tx) => {
        const result = await tx.local_batches.updateMany({
          where: { id, ready: false, problem: null },
          data: { problem },
        });
        if (result.count)
          await tx.audit_events.createMany({
            data: [problem, 'STOPPED_AT_' + IntakeStage.parse(stage)].map((action) => ({
              entity: 'local_batch',
              entity_id: id,
              actor: 'worker',
              action,
            })),
          });
      });
    },
    async publicationFailed(id: string) {
      await db.$transaction(async (tx) => {
        const first =
          await tx.$executeRaw`UPDATE local_documents SET failed_at=clock_timestamp(), delivery_order=clock_timestamp()
          WHERE id=${id}::uuid AND sent_at IS NULL AND failed_at IS NULL`;
        if (!first && !exchangeId) {
          await tx.$executeRaw`UPDATE local_documents SET delivery_order=clock_timestamp()
            WHERE id=${id}::uuid AND sent_at IS NULL AND failed_at IS NOT NULL`;
        }
        if (first)
          await tx.audit_events.create({
            data: {
              entity: 'local_document',
              entity_id: id,
              actor: 'worker',
              action: 'PUBLICATION_FAILED',
            },
          });
      });
    },
    async receive(
      batch: string,
      scenario: Scenario,
      sha256: string,
      decode: (id: string) => CanonicalClaim | null,
    ) {
      return db.$transaction(async (tx) => {
        await lock(tx, batch);
        const receipt = await tx.inbound_files.findFirstOrThrow({
          where: { sha256, duplicate_of: null },
        });
        if (await tx.local_claims.findUnique({ where: { receipt_id: receipt.receipt_id } })) return;
        const claim = decode(receipt.receipt_id);
        const prior = await history(tx, batch);
        const envelopeError = !claim
          ? 'INVALID_ISA'
          : prior.some((p) => p.source.interchange === claim.source.interchange)
            ? 'REUSED_CONTROL'
            : null;
        const checks =
          claim && !envelopeError
            ? intakeChecks(claim, 'SYN-P', prior)
            : { errors: [envelopeError!], holds: [] };
        const accepted = claim && checks.errors.length === 0;
        const job = accepted
          ? await enqueueInTransaction(
              tx,
              jobKey(receipt.receipt_id, claim.source.transaction, claim.claimReference),
              policy.maxAttempts,
            )
          : null;
        // Only the generated fixtures guarantee individual (not family) identifiers.
        let personId: string | null = null;
        if (claim?.payerId === 'SYN-P' && /^SYN-M[0-9]+$/.test(claim.memberId)) {
          const [person] = await tx.$queryRaw<{ id: string }[]>`
            INSERT INTO local_claim_people(namespace, person_token)
            VALUES ('synthetic-v1', ${claim.memberId})
            ON CONFLICT (namespace, person_token) DO UPDATE SET person_token = EXCLUDED.person_token
            RETURNING id`;
          personId = person!.id;
        }
        const row = await tx.local_claims.create({
          data: {
            batch_id: batch,
            scenario,
            receipt_id: receipt.receipt_id,
            person_id: personId,
            job_id: job,
            ...(claim ? { canonical: claim } : {}),
            reasons: accepted ? checks.holds : checks.errors,
            claim_state: accepted ? 'QUEUED' : 'REJECTED',
          },
        });
        await event(tx, row.id, 0, accepted ? 'ACCEPTED_AND_QUEUED' : 'INTAKE_REJECTED');
        const docs = envelopeError ? ['TA1'] : ['999', '277CA'];
        for (const kind of docs)
          await tx.local_documents.create({
            data: {
              claim_id: row.id,
              kind,
              payload: {
                kind,
                synthetic: true,
                receipt: receipt.receipt_id,
                accepted: kind === '999' || !!accepted,
                errors: kind === '999' ? [] : checks.errors,
              },
            },
          });
      });
    },
    async process(batch: string, worker: string, rosterId: string, scheduleId: string) {
      const { schedule, reference } = await verifiedSchedule(db, batch, scheduleId);
      const snapshot = await verifiedRoster(db, reference, rosterId);
      const rows = await db.local_claims.findMany({
        where: { batch_id: batch, claim_state: 'QUEUED' },
      });
      for (const row of rows) {
        await jobs.recoverOne(row.job_id!);
        const lease = await jobs.take(worker, row.job_id!);
        if (!lease) continue;
        try {
          await jobs.complete(lease, async (tx) => {
            const claim = parseCanonicalClaim(row.canonical);
            if (jobKey(row.receipt_id, claim.source.transaction, claim.claimReference) !== lease.idempotency_key)
              throw Error('PRICING_JOB_MISMATCH');
            // The intake decision precedes later submissions. Never re-flag the original.
            const result = priceLocal(claim, [], snapshot, schedule);
            const reasons = [...new Set([...row.reasons, ...result.holds])];
            await tx.local_claims.update({
              where: { id: row.id, job_id: lease.id, claim_state: 'QUEUED', version: 0 },
              data: {
                version: 1,
                review: result.review,
                reasons,
                claim_state: reasons.length ? 'HELD' : 'REVIEW',
              },
            });
            await event(tx, row.id, 1, reasons.length ? 'REVIEW_HELD' : 'REVIEW_REQUIRED');
          });
        } catch {
          // Only the current lease can record a failure. Recovery or another
          // worker may have taken ownership during the failed transaction.
          try {
            await jobs.fail(lease);
          } catch (error) {
            if (!(error instanceof Error && error.message === 'STALE_LEASE')) throw error;
          }
        }
      }
      // A failed last attempt can commit before a process crash. Repair from the durable queue state on every pass.
      await db.$transaction(async (tx) => {
        const dead = await tx.local_claims.findMany({
          where: { batch_id: batch, claim_state: 'QUEUED', job: { status: 'DEAD' } },
        });
        for (const c of dead) {
          const updated = await tx.local_claims.updateMany({
            where: { id: c.id, claim_state: 'QUEUED' },
            data: {
              claim_state: 'HELD',
              version: { increment: 1 },
              reasons: [...new Set(['JOB_EXHAUSTED', ...c.reasons])],
            },
          });
          if (updated.count) await event(tx, c.id, c.version + 1, 'PRICING_EXHAUSTED');
        }
      });
      const completed = await db.local_claims.count({
        where: { batch_id: batch, claim_state: { not: 'QUEUED' } },
      });
      const plan = await db.local_batches.findUniqueOrThrow({ where: { id: batch } });
      if (
        completed ===
        (plan.s3_demo && !plan.extended_demo ? exchangeScenarios.length : scenarios.length)
      )
        await db.local_batches.update({
          where: { id: batch },
          data: { ready: true, problem: null },
        });
    },
    async verifyOutbound(doc: {
      id: string;
      claim_id: string;
      kind: string;
      payload: unknown;
      sha256: string | null;
    }) {
      await checkOutbound(db, doc);
      if (doc.kind === '835') {
        // The delivery page can predate a correction or a competing publication.
        // Compare the exact bytes the worker will serialize, not just the total.
        const queued = await db.local_documents.findFirst({
          where: {
            id: doc.id, claim_id: doc.claim_id, kind: '835', sent_at: null, sha256: null,
            ...(exchangeId ? { failed_at: null } : {}),
          },
          select: { payload: true },
        });
        if (!queued || doc.sha256 !== null || JSON.stringify(queued.payload) !== JSON.stringify(doc.payload))
          throw Error('INVALID_REMITTANCE');
      }
    },
    // Separate capacity keeps both fresh work and older retries moving.
    // Host S3 exchanges use unsent() and explicit operator retries instead.
    async localDeliveryPage() {
      if (exchangeId) throw Error('LOCAL_ONLY');
      const page = (retry: boolean, take: number) =>
        db.local_documents.findMany({
          where: {
            sent_at: null,
            failed_at: retry ? { not: null } : null,
            claim: { batch: { s3_demo: false } },
          },
          orderBy: [{ delivery_order: 'asc' }, { kind: 'desc' }, { id: 'asc' }],
          take,
        });
      const [fresh, retries] = await db.$transaction([page(false, 100), page(true, 8)], {
        isolationLevel: 'RepeatableRead',
      });
      return [...fresh, ...retries];
    },
    unsent: () =>
      db.local_documents.findMany({
        where: {
          sent_at: null,
          ...(exchangeId ? { failed_at: null } : {}),
          claim: { batch: { s3_demo: !!exchangeId, ...(exchangeId ? { id: exchangeId } : {}) } },
        },
        orderBy: { kind: 'desc' },
      }),
    async sent(id: string, sha256: string) {
      return db.$transaction(async (tx) => {
        const doc = await tx.local_documents.findFirstOrThrow({
          where: {
            id,
            claim: { batch: { s3_demo: !!exchangeId, ...(exchangeId ? { id: exchangeId } : {}) } },
          },
        });
        if (doc.kind === '835') {
          const claim = await tx.local_claims.findUniqueOrThrow({
            where: { id: doc.claim_id }, select: { batch_id: true },
          });
          await lock(tx, claim.batch_id);
          // Recheck after waiting for the batch. Keep the original row stable
          // through confirmation, including an idempotent concurrent retry.
          const [current] = await tx.$queryRaw<{ sha256: string | null; failed_at: Date | null }[]>`
            SELECT sha256, failed_at FROM local_documents
            WHERE id=${id}::uuid AND claim_id=${doc.claim_id}::uuid AND kind='835'
              AND payload=${JSON.stringify(doc.payload)}::jsonb
            FOR UPDATE`;
          if (exchangeId && current?.failed_at) throw Error('EXCHANGE_RETRY_REQUIRED');
          if (!current || (current.sha256 !== null && current.sha256 !== sha256))
            throw Error('PUBLICATION_DIGEST_MISMATCH');
        }
        if (createHash('sha256').update(JSON.stringify(doc.payload)).digest('hex') !== sha256)
          throw Error('PUBLICATION_DIGEST_MISMATCH');
        if (exchangeId) {
          const object_key =
            'rez-claims-demo/exchange/outbound/' + exchangeId + '/' + doc.kind + '-' + id + '.json';
          await tx.demo_objects.findFirstOrThrow({
            where: { object_key, batch_id: exchangeId, sha256, verified_at: { not: null } },
          });
        }
        const changed = await tx.local_documents.updateMany({
          where: { id, sent_at: null },
          data: { sent_at: new Date(), sha256, failed_at: null },
        });
        if (!changed.count) {
          if (doc.kind !== '835') {
            await verifyAcknowledgments(tx, doc.claim_id, exchangeId, doc, 'replay');
          } else {
            const records = await tx.audit_events.findMany({
              where: { entity_id: id, action: { in: ['LOCAL_PUBLICATION', 'S3_DEMO_PICKUP'] } },
              select: publicationFields,
            });
            if (!workerPublication(records, !!exchangeId)) throw Error('PUBLICATION_AUDIT_MISMATCH');
          }
          return;
        }
        // Revalidate on the committing transaction. If evidence changed after
        // preflight, roll back the sent flag and retain the original document ID.
        await checkOutbound(tx, doc, true);
        await tx.audit_events.create({
          data: {
            entity: 'local_document',
            entity_id: id,
            actor: 'worker',
            action: exchangeId ? 'S3_DEMO_PICKUP' : 'LOCAL_PUBLICATION',
          },
        });
        if (doc.kind === '835') {
          const row = await tx.local_claims.update({
            where: { id: doc.claim_id, remit_state: 'READY' },
            data: { remit_state: 'SENT', version: { increment: 1 } },
          });
          await event(tx, row.id, row.version, 'REMITTANCE_SENT');
        }
      });
    },
    async command(selected: LocalCommand, role: Operator = 'sandbox', operator?: EmployeeAudit,
      authorized?: () => Promise<boolean>) {
      // Snapshot the selection before bank I/O. The originating session and
      // persisted claim are still checked independently at each gate.
      const command = { ...selected };
      const employee = operator && { ...operator };
      if (employee && employee.role !== role) throw Error('ROLE_DENIED');
      if (!allowed(role, command.action)) throw Error('ROLE_DENIED');
      if (command.action === 'retry') {
        await db.$transaction(async (tx) => {
          const result = await tx.local_batches.updateMany({
            where: { id: command.id, ready: false, problem: { not: null } },
            data: { problem: null },
          });
          if (!result.count) throw new Error('NOT_BLOCKED');
          await tx.audit_events.create({
            data: {
              ...attribution(employee),
              entity: 'local_batch',
              entity_id: command.id,
              actor: 'local operator',
              action: 'RETRY_REQUESTED',
            },
          });
        });
        return;
      }
      if (command.action === 'start') {
        if (exchangeId && command.id !== exchangeId) throw Error('WRONG_RUN');
        const row = await db.$transaction((tx) => startBatch(tx, command, employee));
        if (
          row.replay_of !== (command.replayOf ?? null) ||
          row.reference_version !== (command.referenceVersion ?? null) ||
          row.extended_demo !== extended ||
          row.s3_demo !== !!exchangeId ||
          row.trigger_at !== command.trigger ||
          row.opening_cents !== (command.empty ? 0 : 500000)
        )
          throw new Error('BATCH_CONFLICT');
        return;
      }
      if (bank && command.action === 'initiate') {
        const claim = await db.local_claims.findUniqueOrThrow({
          where: { id: command.id },
          select: { batch_id: true, payment_connection: true, bank_dispatch: { select: { claim_id: true } } },
        });
        const approval = command.stripeAuthorization;
        if (approval && (bank.kind !== 'stored-payment-routes' || employee?.role !== 'finance')) throw Error('BANK_MISMATCH');
        const client = paymentClient(claim, (claim.bank_dispatch && !approval) || command.lookupOnly ? 'lookup' : 'payout');
        if (approval && (client.kind !== 'stripe-connect-test' || approval.connection !== claim.payment_connection ||
            approval.confirmed !== true || command.lookupOnly)) throw Error('BANK_MISMATCH');
        if (client.kind === 'stripe-connect-test' && !approval && !command.lookupOnly)
          throw Error('BANK_AUTHORIZATION_MISSING');
        await dispatchReserved(client, (step) =>
          db.$transaction(async (tx) => {
            const result = await applyClaim(tx, command, undefined, role, employee, step, undefined, claim.payment_connection);
            // Access may change during lookup or balance retrieval. Roll back an
            // unsigned authorization before any POST. Once authorized, retain
            // the bank response even if the initiating session has ended.
            if ((step === 'inspect' || step === 'authorize') && authorized && !(await authorized()))
              throw Error('SERVICE_DENIED');
            return result;
          }), approval && employee ? {leg:approval.leg, employeeId:employee.employeeId,
            active:authorized ?? (async()=>true)} : undefined);
        return;
      }
      const proof =
        command.action === 'settle' || command.action === 'reconcile'
          ? await lookupDispatch(
              command.id,
              employee,
              command.action === 'settle' ? command.bankReference : undefined,
            )
          : undefined;
      await db.$transaction(async (tx) => {
        await applyClaim(tx, command, undefined, role, employee, undefined, proof);
        // Recheck the originating HTTP session after all claim and audit writes.
        // Offline fixture and recovery callers have no browser session.
        if (authorized && !(await authorized())) throw Error('SERVICE_DENIED');
      });
    },
    async close() {
      await Promise.all([jobs.close(), db.$disconnect()]);
    },
  };
}

function comparisonBlocked(history: Awaited<ReturnType<typeof checkedUpdates>>) {
  return history.some(u => u.comparisonStatus === 'UNVERIFIED' ||
    (u.comparisonStatus === 'HISTORICAL' && !u.reassessedBy));
}
