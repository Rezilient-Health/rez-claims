import type { LocalRuns } from './localRun.js';
import type { CaseRow } from './operations.js';

type Claim = LocalRuns[number]['claims'][number];

// A synthetic 835 carries the approved lines in submission order. A matching
// total alone does not establish that those lines belong to this claim.
export function remittanceLinesAgree(c: Claim) {
  const files = c.documents.filter(d => d.kind === '835');
  const summary = files[0]?.summary;
  const input = c.submission;
  const review = c.review;
  if (files.length !== 1 || !summary || !input || !review || !summary.lines.length ||
      summary.trace !== c.id || summary.claim !== input.claimReference ||
      summary.amount !== review.total || summary.amount <= 0 ||
      summary.lines.length !== input.lines.length || summary.lines.length !== review.lines.length)
    return false;
  let billed = 0, paid = 0;
  for (const [i,line] of summary.lines.entries()) {
    const original = input.lines[i]!;
    const approved = review.lines[i]!;
    if (original.lineNo !== i + 1 || line.hold || approved.hold || line.paid === null || line.paid === 0 || line.adjustment === null ||
        line.billed !== line.paid + line.adjustment ||
        line.billed !== original.billedCents || line.billed !== approved.billed ||
        line.paid !== approved.paid || line.adjustment !== approved.adjustment ||
        line.code !== original.code || line.code !== approved.code ||
        line.units !== original.units || line.units !== approved.units ||
        line.serviceDate !== approved.serviceDate ||
        (line.serviceDate !== undefined && line.serviceDate !== original.serviceDate) ||
        JSON.stringify(line.modifiers) !== JSON.stringify(approved.modifiers) ||
        (line.modifiers !== undefined && JSON.stringify(line.modifiers) !== JSON.stringify(original.modifiers)))
      return false;
    billed += line.billed;
    paid += line.paid;
  }
  return billed === input.billedCents && paid === summary.amount;
}

function sameRemittance(c: Claim, row: CaseRow) {
  const files = c.documents.filter(d => d.kind === '835');
  const listed = row.docs.filter(d => d.kind === '835');
  if (files.length !== listed.length || files.length > 1) return false;
  const file = files[0];
  if (!file) return true;
  const entry = listed[0]!;
  const state = file.failed || file.responseFailed ? 'Failed' : file.sent ? 'Sent' : 'Queued';
  if (entry.id !== file.id || entry.state !== state || !!entry.requested !== !!file.requested)
    return false;
  // Explicitly suppressed evidence must stay reviewable for remediation.
  // The register independently marks the missing summary as unverified.
  if (!file.summary)
    return !!(c.responseIssue || c.acknowledgmentIssue ||
      (c.referenceIssues?.includes('PATIENT_LINK_MISMATCH') &&
       row.referenceIssues?.includes('PATIENT_LINK_MISMATCH')));
  return remittanceLinesAgree(c);
}

// The overview and selected run poll independently. Recheck references as well
// as revision because an evidence correction may leave the claim version intact.
export function paymentRecordsAgree(batch: string, c: Claim, row?: CaseRow) {
  if (
    !row ||
    !sameRemittance(c, row) ||
    row.id !== c.id ||
    row.batch !== batch ||
    row.receipt !== c.receipt ||
    row.version !== c.version ||
    !!row.referenceIssues?.includes('SUBMISSION_MISMATCH') !== !!c.referenceIssues?.includes('SUBMISSION_MISMATCH') ||
    row.claim !== c.claim ||
    row.payment !== c.payment ||
    row.remit !== c.remit ||
    row.pendingReply?.documentId !== c.pendingReply?.documentId ||
    row.pendingReply?.receiptId !== c.pendingReply?.receiptId ||
    row.pendingReply?.response !== c.pendingReply?.response ||
    row.amount !== c.review?.total
  )
    return false;
  const returned = c.events.find((e) => e.action === 'PAYMENT_RETURNED');
  const unmatched = c.events.find((e) => e.action === 'BANK_AUTHORIZATION_MISSING');
  const dispatch = c.bankDispatch;
  const bank = c.events.flatMap((e) => (e.bank_reference ? [e.bank_reference] : [])).sort();
  const recorded = [...row.bank].sort();
  return (
    row.unmatchedReference === (unmatched?.evidence_ref ?? undefined) &&
    row.returned === !!returned &&
    (row.returnReference ?? null) === (returned?.evidence_ref ?? null) &&
    row.dispatchOutcome === dispatch?.state &&
    row.dispatchReference ===
      (dispatch && dispatch.state !== 'PENDING' ? dispatch.reference : undefined) &&
    bank.length === recorded.length &&
    bank.every((ref, i) => ref === recorded[i]) &&
    !!row.bankIssue === !!c.bankIssue &&
    !!row.approvalAuditIssue === !!c.approvalAuditIssue &&
    !!row.acknowledgmentIssue === !!c.acknowledgmentIssue &&
    row.missingAcceptance === c.missingAcceptance &&
    row.responseProblem === c.responseProblem &&
    !!row.responseIssue === !!c.responseIssue
  );
}
