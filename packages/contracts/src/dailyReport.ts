import { z } from 'zod';
import {
  bankReferenceConflicts,
  bankHoldSummary,
  claimTotals,
  type CaseRow,
  type Overview,
} from './operations.js';

export const DailyQuery = z
  .strictObject({
    from: z.iso.date().optional(),
    to: z.iso.date().optional(),
    employer: z.string().regex(/^SYN-[A-Z0-9][A-Z0-9-]{0,30}$/).optional(),
    provider: z.string().regex(/^\d{10}$/).optional(),
    service: z.string().regex(/^[A-Za-z0-9._-]{1,32}$/).optional(),
    status: z.string().regex(/^[A-Z_]{1,40}$/).optional(),
    form: z.enum(['837P','837I']).optional(),
    basis: z.enum(['approved','service']).optional(),
    source: z.enum(['local', 's3']).optional(),
  })
  .refine((q) => !q.from || !q.to || q.from <= q.to);

const referenceLabels: Record<NonNullable<CaseRow['referenceIssues']>[number], string> = {
  SUBMISSION_MISMATCH: 'Original 837',
  PATIENT_LINK_MISMATCH: 'Patient identity',
  DUPLICATE_EVIDENCE_MISMATCH: 'Duplicate review',
  REFERENCE_MISMATCH: 'Reference version',
  SCHEDULE_MISMATCH: 'Fee schedule',
  ROSTER_MISMATCH: 'Eligibility roster',
};

export function paymentEvidenceIssues(row: CaseRow, shared?: ReadonlyMap<string, string>) {
  const issues: string[] = [];
  if (row.ledgerIssue && !row.bankIssue) issues.push('Run ledger');
  if (row.approvalAuditIssue) issues.push('Approval audit');
  else if (row.reservationIssue) issues.push('Approval and reservation');
  if (row.missingBatchApproval) issues.push('Batch approval list missing');
  if (row.missingPaymentActor) issues.push('Approval or reservation actor ID missing');
  if (row.claim !== 'APPROVED' && row.referenceIssues?.includes('SUBMISSION_MISMATCH'))
    issues.push(referenceLabels.SUBMISSION_MISMATCH);
  if (row.claim === 'APPROVED') {
    if (row.amount === null || row.amount < 0 || row.billed === null || row.billed < 0)
      issues.push('Billed or approved amount');
    else if (row.amount > row.billed) issues.push('Approved amount exceeds billed charges');
    for (const issue of row.referenceIssues ?? []) issues.push(referenceLabels[issue]);
    if (row.acknowledgmentIssue) issues.push('837 acknowledgments');
    if (row.responseIssue) issues.push('835 history');
  }
  if (shared?.has(row.id)) issues.push('Shared bank reference');
  return issues;
}

export function dailyReport(
  data: Pick<Overview, 'runs' | 'rows'>,
  { from, to, source, basis, employer, provider, service, status, form }: z.infer<typeof DailyQuery>,
) {
  const ids = new Set(
    data.runs.filter((r) => !source || (source === 's3') === r.s3).map((r) => r.id),
  );
  const dayOf = (row: CaseRow) => basis === 'approved' ? row.approvedAt?.slice(0,10)
    : basis === 'service' ? row.reportFacts?.firstService : row.at.slice(0,10);
  const rows = data.rows.filter(r => {
    const day = dayOf(r);
    return day && ids.has(r.batch) && (!from || day >= from) && (!to || day <= to)
      && (!employer || (r.financeGroup?.id ?? r.coverageLabel) === employer)
      && (!provider || r.reportFacts?.provider === provider)
      && (!service || r.reportFacts?.services.includes(service))
      && (!form || r.type === form) && (!status || r.claim === status);
  });
  // A filter can hide the other owner of a reference, but cannot clear the dispute.
  const shared = bankReferenceConflicts(data.rows);
  const { holds, reserved } = bankHoldSummary(
    rows.map((row) => (shared.has(row.id) ? { ...row, bankIssue: true } : row)),
  );
  const evidence = rows.flatMap((row) => {
    const reasons = paymentEvidenceIssues(row, shared);
    return reasons.length ? [{ row, reasons }] : [];
  });
  const disputedIds = new Set([
    ...holds.filter((h) => h.disputed).map((h) => h.row.id),
    ...evidence.map((e) => e.row.id),
  ]);
  const conflicts = disputedIds.size;

  const days = new Map<string, typeof rows>();
  for (const r of rows) {
    const d = z.iso.date().parse(dayOf(r));
    if (!days.has(d)) days.set(d, []);
    days.get(d)!.push(r);
  }
  const daily = [...days]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([day, items]) => ({
      day,
      ...claimTotals(items),
      disputed: items.some((r) => disputedIds.has(r.id)),
    }));
  const csv = [
    (basis === 'service' ? 'firstServiceDate,claims' : basis === 'approved' ? 'approvalDateUTC,claims' : 'dateUTC,received') + ',approved,held,escalated,billedCents,approvedCents,netPaidCents,outstandingCents,returnedCents,adjustmentCents,meanApprovalMinutes,acknowledged,repliesToConfirm',
    ...daily.map((d) =>
      [
        d.day,
        d.received,
        d.approved,
        d.held,
        d.escalated,
        d.billed,
        d.approvedCents,
        d.paid,
        d.outstanding,
        d.returned,
        d.adjustment,
        d.averageMinutes,
        d.acknowledged,
        d.repliesToConfirm,
      ].join(','),
    ),
  ].join('\r\n');
  return {
    holds,
    evidence,
    conflicts,
    reserved,
    rows,
    totals: claimTotals(rows),
    daily,
    csv: conflicts || !daily.length ? null : csv,
  };
}

// Review alerts use the initial event. Transfers change the team clock only.
export function queueTiming(row: CaseRow, now: number, reviewMinutes: number) {
  const elapsed = (iso?: string | null) => {
    const start = Date.parse(iso ?? '');
    return Number.isFinite(start) && start <= now ? now - start : null;
  };
  const age = elapsed(row.at);
  const observed = ['REVIEW', 'HELD'].includes(row.claim) ? elapsed(row.reviewStartedAt) : null;
  // Preserve the source alert for investigation. A disputed review start
  // cannot establish a review duration, transfer or return wait.
  const disputed = observed !== null && !row.estimatedReviewStart && (age === null || observed > age);
  const review = disputed ? null : observed;
  const team = row.escalated ? elapsed(row.teamSince)
    : row.owner === 'REVIEWER' ? elapsed(row.reviewerReturnedAt) : null;
  const escalation = row.escalated && row.escalatedAt !== undefined ? elapsed(row.escalatedAt) : team;
  return {
    age,
    ...(disputed && { disputed: true as const }),
    review,
    team: !row.estimatedReviewStart && review !== null && escalation !== null &&
      team !== null && team <= escalation && escalation <= review ? team : null,
    overdue: observed === null ? null : observed > reviewMinutes * 60000,
  };
}

// The daily feed carries settlement and 835 status only. Posting comparisons
// require a separate, authorized postingPosition evidence selection.
export function paymentFollowUp(rows: CaseRow[]) {
  const counts = { settlement: 0, remittance: 0, reconciliation: 0, posting: 0, exceptions: 0 };
  type Stage = keyof typeof counts;
  type Item = { row: CaseRow; reasons: string[] };
  const groups: Record<Stage, Item[]> = {
    settlement: [], remittance: [], reconciliation: [], posting: [], exceptions: [],
  };
  const reasons = {
    'Funding shortfall': 0,
    'Ledger verification': 0,
    'Payout rejected': 0,
    'Bank return': 0,
    'Bank evidence': 0,
    '835 delivery or response failed': 0,
    '835 rejected': 0,
    '835 evidence': 0,
    'Service review': 0,
  };
  for (const r of rows) {
    if (r.claim !== 'APPROVED') continue;
    // Count a claim once in the stage summary, but retain simultaneous
    // bank and clearinghouse issues for the follow-up breakdown.
    const issues: string[] = [];
    const flag = (label: keyof typeof reasons) => {
      reasons[label]++;
      issues.push(label);
    };
    if (r.payment === 'AWAITING_FUNDS') flag('Funding shortfall');
    if (r.ledgerIssue || r.ledgerWait) flag('Ledger verification');
    if (r.dispatchOutcome === 'REJECTED') flag('Payout rejected');
    if (r.returned) flag('Bank return');
    if (r.bankIssue) flag('Bank evidence');
    if (r.docs.some(d => d.kind === '835' && d.state === 'Failed')) flag('835 delivery or response failed');
    if (r.remit === 'REJECTED') flag('835 rejected');
    if (r.responseIssue || r.missingAcceptance) flag('835 evidence');
    if (r.serviceWork) flag('Service review');
    const stage: Stage = issues.length ? 'exceptions'
      : !['SETTLED', 'RECONCILED'].includes(r.payment) ? 'settlement'
      : r.remit !== 'ACKNOWLEDGED' ? 'remittance'
      : r.payment !== 'RECONCILED' ? 'reconciliation' : 'posting';
    groups[stage].push({row: r, reasons: issues});
    counts[stage]++;
  }
  const stages = (Object.keys(groups) as Stage[]).map(stage => {
    const items = groups[stage];
    const totals = claimTotals(items.map(item => item.row));
    return { stage, items, totals, unsettled: totals.outstanding - totals.returned };
  });
  return { counts, stages, reasons: Object.entries(reasons).filter(([, count]) => count > 0) };
}

export function paymentTiming(rows: CaseRow[]) {
  return paymentFollowUp(rows).counts;
}
