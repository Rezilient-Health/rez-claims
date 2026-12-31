import { percentageCents } from './percentage.js';
import { reviewEvidenceIssues, paymentRegister, pendingRemittanceReply } from '@rez-claims/contracts';
import { pilotEvidence, pilotFollowUp } from './pilotEvidence.js';
import { syntheticPreparer } from './reservationEvidence.js';
import {
  exchangeScenarios,
  scenarios,
  type ReferenceIssue,
  type LocalRuns,
} from '@rez-claims/contracts';
import { assertBalanced } from './balance.js';

type Claim = LocalRuns[number]['claims'][number];
const evidenceLabels: Record<ReferenceIssue, string> = {
  SUBMISSION_MISMATCH: 'Check original 837',
  PATIENT_LINK_MISMATCH: 'Check patient link',
  DUPLICATE_EVIDENCE_MISMATCH: 'Check duplicate evidence',
  ROSTER_MISMATCH: 'Check eligibility roster',
  REFERENCE_MISMATCH: 'Check reference version',
  SCHEDULE_MISMATCH: 'Check fee schedule',
};

function check(c: Claim) {
  const gaps = new Set(reviewEvidenceIssues(c));
  const has = (action: string) => c.events.some((e) => e.action === action);
  const approvals = c.events.filter((e) => e.action === 'APPROVE');
  const [approval] = approvals;
  for (const issue of c.referenceIssues ?? []) gaps.add(evidenceLabels[issue]);
  if (c.acknowledgmentIssue || c.acknowledgmentProblems?.length) gaps.add('Check intake responses');
  const evidenceConflict = gaps.size > 0;
  const accepted = has('ACCEPTED_AND_QUEUED') && c.claim !== 'REJECTED';
  if (!accepted) gaps.add('Intake rejected or incomplete');
  if (accepted) {
    if (
      c.events[0]?.action !== 'ACCEPTED_AND_QUEUED' ||
      c.events[0].actor !== 'worker' ||
      c.events.filter((e) => e.action === 'ACCEPTED_AND_QUEUED').length !== 1 ||
      has('INTAKE_REJECTED')
    )
      gaps.add('Check intake history');
    if (!c.personId) gaps.add('Missing claims identity');
    const reviews = c.events.filter((e) => e.action === 'REVIEW_REQUIRED');
    if (
      !['REVIEW', 'APPROVED'].includes(c.claim) ||
      reviews.length !== 1 ||
      reviews[0]?.actor !== 'worker'
    )
      gaps.add('Review hold or incomplete pricing');
    if (c.reasons.length || has('REVIEW_HELD') || has('RESOLVE')) gaps.add('Exception history');
    if (c.escalated || c.updates.some((u) => u.action === 'ESCALATE'))
      gaps.add('Escalation history');
    const intake = c.documents.filter((d) => d.kind !== '835');
    if (
      intake.length !== 2 ||
      new Set(intake.map((d) => d.id)).size !== 2 ||
      !['999', '277CA'].every((kind) =>
        intake.some(
          (d) =>
            d.kind === kind &&
            d.sent &&
            !d.failed &&
            !!d.sentAt &&
            !!d.sha256 &&
            /^[a-f0-9]{64}$/.test(d.sha256) &&
            d.acknowledgment?.accepted &&
            d.acknowledgment.kind === kind &&
            d.acknowledgment.receipt === c.receipt &&
            d.acknowledgment.errors.length === 0,
        ),
      )
    )
      gaps.add('Missing or inconsistent intake acknowledgment');
    const { submission: s, review: r } = c;
    if (!s || !r || !r.total) gaps.add('No positive priced total');
    else {
      if (
        !r.eligible ||
        r.evidence?.length !== s.lines.length ||
        !r.evidence.every(
          (e, index) =>
            e.date === s.lines[index]?.serviceDate &&
            e.covered &&
            e.engaged &&
            e.raleigh &&
            e.employerActive &&
            e.providerListed,
        )
      )
        gaps.add('Eligibility or provider evidence');
      if (
        s.lines.length !== r.lines.length ||
        !r.lines.every((line, index) => {
          const source = s.lines[index];
          if (
            !source ||
            !line.entryId ||
            line.hold ||
            line.paid === 0 ||
            line.rate == null ||
            line.rate < 0 ||
            line.billed !== source.billedCents ||
            line.serviceDate !== source.serviceDate ||
            line.code !== (source.code ?? '') ||
            line.units !== source.units ||
            !/^[1-9]\d{0,15}$/.test(line.units) ||
            !Number.isSafeInteger(Number(line.units)) ||
            JSON.stringify(line.modifiers) !== JSON.stringify(source.modifiers)
          )
            return false;
          const value =
            line.basis === 'PER_UNIT'
              ? BigInt(line.rate) * BigInt(line.units)
              : line.basis === 'PERCENT_OF_CHARGES'
                ? percentageCents(line.billed, line.rate)
                : null;
          return value !== null && line.paid !== null && BigInt(line.paid) === value;
        })
      )
        gaps.add('Rate or line evidence');
      try {
        assertBalanced({
          amount: r.total,
          claims: [
            {
              id: c.id,
              billed: s.billedCents,
              paid: r.total,
              lines: r.lines.map((l) => ({
                billed: l.billed,
                paid: l.paid ?? -1,
                adjustments: [l.adjustment ?? -1],
              })),
            },
          ],
        });
      } catch {
        gaps.add('Balance check');
      }
    }
  }
  const reviewIndex = c.events.findIndex(
    (e) => e.action === 'REVIEW_REQUIRED' || e.action === 'RESOLVE',
  );
  const observed =
    c.claim === 'APPROVED' || approval || c.approvalAuditIssue
      ? !c.approvalAuditIssue &&
        accepted &&
        c.claim === 'APPROVED' &&
        approvals.length === 1 &&
        approval?.actor_id === syntheticPreparer &&
        approval.amount != null &&
        approval.amount > 0 &&
        approval.amount === c.review?.total &&
        reviewIndex > 0 &&
        c.events.indexOf(approval) > reviewIndex
        ? 'Approved as priced'
        : 'Decision mismatch'
      : !accepted
        ? 'Excluded'
        : c.claim === 'REVIEW'
          ? 'Awaiting review'
          : 'Manual review needed';
  return {
    claim: c,
    accepted,
    evidenceConflict,
    issues: [...gaps],
    candidate: accepted && !gaps.size,
    observed,
  };
}

// The decision is read only after deriving rule readiness. No live AI or action endpoint.
export function reviewReadiness(batch: LocalRuns[number]) {
  const expected =
    batch.s3Demo && batch.expectedClaims === exchangeScenarios.length
      ? exchangeScenarios
      : scenarios;
  const complete =
    batch.ready &&
    !batch.problem &&
    batch.expectedClaims === expected.length &&
    batch.claims.length === expected.length &&
    expected.every((name) => batch.claims.some((c) => c.scenario === name)) &&
    new Set(batch.claims.map((c) => c.id)).size === expected.length &&
    new Set(batch.claims.map((c) => c.receipt)).size === expected.length;
  const rows = complete ? batch.claims.map(check) : [];
  const candidates = rows.filter((r) => r.candidate);
  const accepted = rows.filter((r) => r.accepted).length;
  return {
    rows,
    accepted,
    candidates: candidates.length,
    matched: candidates.filter((r) => r.observed === 'Approved as priced').length,
    conflicts: rows.filter((r) => r.observed === 'Decision mismatch').length,
    evidenceConflicts: rows.filter((r) => r.evidenceConflict).length,
    pending: candidates.filter((r) => r.observed === 'Awaiting review').length,
    complete,
  };
}
// A bounded projection for the synthetic pilot export. Never include the claim,
// raw identifiers, submitted services or reviewer notes.
export function readinessSummary(batch: LocalRuns[number]) {
  const report = reviewReadiness(batch);
  if (!report.complete) return { complete: false as const };
  return {
    complete: true as const,
    automaticFinalization: false as const,
    accepted: report.accepted,
    candidates: report.candidates,
    matched: report.matched,
    pending: report.pending,
    decisionMismatches: report.conflicts,
    evidenceConflicts: report.evidenceConflicts,
    outcomes: report.rows.map(({ claim, candidate, observed, issues }) => ({
      scenario: claim.scenario,
      candidate,
      observed,
      issues,
    })),
  };
}
export { pilotEvidence, pilotFollowUp } from './pilotEvidence.js';

export const partnerChecks = [
  'FinThrive · Confirm test 837P and 837I samples, identifiers, companion guides and control rules.',
  'WakeMed · Approve pricing and independently confirm billed, adjusted and payable amounts for both cases.',
  'Finance · Confirm the 835 release point and review both payment traces and balances.',
  'Operations · Verify dedicated S3 paths, outbound delivery and FinThrive pickup for each file.',
  'WakeMed · Record test acceptance for both cases and resolve any partner feedback.',
] as const;

// Fixed expectations for the generated baseline only. Never used to price a claim.
const examples = [
  {
    scenario: 'professional',
    type: '837P',
    code: 'VISIT',
    billed: 30000,
    adjusted: 17500,
    paid: 12500,
  },
  { scenario: 'facility', type: '837I', code: 'SITE', billed: 60000, adjusted: 20000, paid: 40000 },
] as const;

// Show independent source amounts even when validation flags a mismatch.
// A duplicate transfer or document cannot supply a single observed amount.
function compareSample(expected: (typeof examples)[number], claim?: Claim) {
  const settlements = claim?.events.filter((event) => event.action === 'SETTLE') ?? [];
  const remits = claim?.documents.filter((doc) => doc.kind === '835') ?? [];
  const lines = claim?.review?.lines ?? [];
  function amount(label: string, target: number, observed?: number | null, multiple = false) {
    const actual = multiple ? null : observed ?? null;
    return {
      label,
      expectedCents: target,
      observedCents: actual,
      result: multiple ? 'Multiple records' : actual === null ? 'Pending'
        : actual === target ? 'Match' : 'Mismatch',
    };
  }
  return [
    amount('837 billed', expected.billed, claim?.submission?.billedCents),
    amount('Adjustment', expected.adjusted, lines[0]?.adjustment, lines.length > 1),
    amount('Payable', expected.paid, claim?.review?.total),
    amount('Original settlement', expected.paid, settlements[0]?.amount, settlements.length > 1),
    amount('835 amount', expected.paid, remits[0]?.summary?.amount, remits.length > 1),
  ];
}

function sampleReply(claim?: Claim) {
  const files = claim?.documents.filter((file) => file.kind === '835') ?? [];
  if (claim?.responseIssue || files.length > 1) return 'Verify 835 history';
  const response = files[0]?.response;
  if (claim?.pendingReply) {
    const pending = pendingRemittanceReply(claim);
    if (!pending) return 'Verify 835 history';
    const result = pending.response === '999_ACCEPTED' ? '999 acceptance'
      : pending.response === '999_REJECTED' ? '999 rejection' : 'TA1 rejection';
    return 'Archived ' + result + ' · Confirmation pending';
  }
  if (!response) return 'Pending';
  if (response === '999_ACCEPTED')
    return claim?.remit === 'ACKNOWLEDGED' ? '999 accepted' : 'Verify 835 history';
  if (claim?.remit !== 'REJECTED') return 'Verify 835 history';
  return response === '999_REJECTED' ? '999 rejected' : 'TA1 rejected';
}

export function manualRemittance(batch: LocalRuns[number]) {
  const readiness = reviewReadiness(batch);
  const baseline =
    readiness.complete &&
    !batch.s3Demo &&
    !batch.referenceVersion &&
    !batch.replayOf &&
    ['INITIATION', 'SETTLEMENT'].includes(batch.trigger);
  const pilot = baseline ? pilotEvidence(batch) : [];
  const register = baseline ? paymentRegister(batch).rows : [];
  const cases = examples.map((expected) => {
    const row = pilot.find((r) => r.scenario === expected.scenario);
    const c = row?.c;
    const result = (status: 'Pending' | 'Check evidence' | 'Verified locally', next: string) => ({
      ...expected,
      comparison: compareSample(expected, c),
      reply: sampleReply(c),
      returned: !!c?.events.some((event) => event.action === 'PAYMENT_RETURNED'),
      status,
      next,
    });
    if (!row || !c) return result('Pending', 'Select a complete built-in local run');
    const review = readiness.rows.find((r) => r.claim.id === c.id);
    const input = c.submission;
    const line = c.review?.lines[0];
    if (row.issues.length) return result('Check evidence', row.next);
    if (row.status === 'Pending') return result('Pending', row.next);
    if (!review?.candidate || review.observed === 'Decision mismatch' || c.approvalAuditIssue)
      return result('Check evidence', review?.issues.join(' · ') || 'Verify the review decision');
    if (
      input?.type !== expected.type ||
      !input.claimReference ||
      input.billedCents !== expected.billed ||
      input.lines.length !== 1 ||
      line?.code !== expected.code ||
      line.units !== '1' ||
      line.billed !== expected.billed ||
      line.adjustment !== expected.adjusted ||
      line.paid !== expected.paid ||
      c.review?.total !== expected.paid
    )
      return result('Check evidence', 'Compare the 837 and priced service with the sample amounts');
    const entry = register.find((r) => r.trace === c.id);
    if (entry?.verification === 'Needs verification')
      return result('Check evidence', 'Verify the payment register');
    if (row.next !== 'Reconciled') return result('Pending', row.next);
    const doc = c.documents.find((d) => d.kind === '835');
    const released = c.events.find(
      (e) => e.action === (batch.trigger === 'INITIATION' ? 'INITIATE' : 'SETTLE'),
    );
    if (
      entry?.verification !== 'Verified' ||
      review.observed !== 'Approved as priced' ||
      !released ||
      !doc?.sentAt ||
      !doc.respondedAt ||
      !(
        Date.parse(released.at) <= Date.parse(doc.sentAt) &&
        Date.parse(doc.sentAt) <= Date.parse(doc.respondedAt)
      )
    )
      return result('Check evidence', 'Verify release timing and acknowledgment');
    return result('Verified locally', 'Compare the sample files and record independent review');
  });
  return { cases, partnerAcceptance: 'Pending' as const, partnerChecks };
}

// Explain the existing record without granting permission to write or resend a response.
export function responseDecision(batch: LocalRuns[number], id: string) {
  const row = reviewReadiness(batch).rows.find((r) => r.claim.id === id);
  const result = (status: string, owner: string, next: string) =>
    ({ status, owner, next, sendAllowed: false, paymentAllowed: false }) as const;
  const verify = result(
    '835 withheld',
    'Operations',
    'Verify the original submission and intake history.',
  );
  if (!row || batch.claims.filter((c) => c.id === id).length !== 1) return verify;
  const c = row.claim;
  const documents = c.documents.filter((d) => d.kind === '835');
  if (
    c.submissionIssue ||
    c.patientLinkProblems?.length ||
    c.acknowledgmentIssue ||
    c.acknowledgmentProblems?.length ||
    c.referenceIssues?.length ||
    (!c.submission && !(c.scenario === 'bad-isa' && c.claim === 'REJECTED'))
  )
    return verify;
  if (
    c.approvalAuditIssue ||
    c.bankIssue ||
    (c.bankDispatch && c.bankDispatch.state !== 'ACCEPTED') ||
    c.events.some((e) => e.action === 'PAYMENT_RETURNED')
  )
    return result(
      'Payment review',
      'Finance',
      'Check approval, reservation and bank evidence. Preserve prior responses.',
    );
  if (
    c.responseIssue ||
    c.serviceReviewIssue ||
    c.responseProblem ||
    c.missingAcceptance ||
    documents.length > 1 ||
    (c.remit === 'NONE') !== (documents.length === 0)
  )
    return result(
      'Check 835 history',
      'Integration',
      'Compare the original file and response journal before any retry.',
    );
  if (!row.accepted) {
    if (
      c.claim !== 'REJECTED' ||
      !c.documents.some(d => ['TA1', '277CA', '999'].includes(d.kind) &&
        d.acknowledgment?.accepted === false && d.acknowledgment.receipt === c.receipt &&
        d.acknowledgment.kind === d.kind && d.sent && !d.failed && d.sha256) ||
      c.payment !== 'NONE' ||
      documents.length ||
      c.events.some((e) => e.action === 'ACCEPTED_AND_QUEUED') ||
      !c.events.some((e) => e.action === 'INTAKE_REJECTED')
    )
      return verify;
    return result(
      'No 835 due',
      'Integration',
      'Preserve the intake rejection and link any corrected submission.',
    );
  }
  const follow = pilotFollowUp(c, batch.trigger);
  if (follow.problems.length)
    return result(
      'Check previous activity',
      c.remit === 'NONE' ? 'Finance' : 'Integration',
      follow.problems.join(' · '),
    );
  if (documents.length)
    return result(
      'Existing 835 · ' + c.remit.toLowerCase(),
      'Integration',
      c.remit === 'ACKNOWLEDGED'
        ? 'Preserve the acknowledgment. Verify posting separately.'
        : 'Track this document in Files and history. Do not generate a second response.',
    );
  if (c.escalated)
    return result(
      '835 on hold',
      c.owner === 'PRICING' ? 'Pricing' : c.owner === 'BENEFITS' ? 'Benefits' : 'Claims Review',
      'Record the outstanding specialist finding and recheck the original hold.',
    );
  if (row.evidenceConflict || c.comparisonIssue || c.reassessmentPending) return verify;
  if (!c.review?.eligible)
    return result(
      '835 on hold',
      'Benefits',
      'Verify dated coverage and routing. Preserve acceptance while investigating any correction.',
    );
  if (c.review.lines.some((line) => line.rate == null) || c.review.total == null)
    return result(
      '835 on hold',
      'Pricing',
      'Verify the dated schedule entry. A missing rate cannot establish zero payment or denial.',
    );
  if (!c.review.total)
    return result(
      '835 on hold',
      'Benefits & Claims',
      'Confirm the plan provision and reason for zero before disposition. No automatic denial.',
    );
  if (c.claim === 'HELD') {
    if (c.reasons.includes('POTENTIAL_DUPLICATE'))
      return result('835 on hold', 'Claims Review', 'Compare both submissions and record whether these are separate encounters.');
    if (c.scenario === 'below-rate')
      return result('835 on hold', 'Pricing', 'Compare the charge with the allowance and confirm the applicable billing policy.');
    return result('835 on hold', 'Claims Review', 'Review the flagged services and resolve the hold before disposition.');
  }
  if (c.claim !== 'APPROVED')
    return result(
      'Awaiting claim decision',
      'Claims Review',
      'Resolve open findings and verify the calculated amount before approval.',
    );
  if (row.observed !== 'Approved as priced') return verify;
  return result(
    '835 pending',
    'Finance',
    follow.next +
      '. Recheck the approved amount at payment ' +
      (batch.trigger === 'INITIATION' ? 'initiation.' : 'settlement.'),
  );
}
