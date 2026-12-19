import type { LocalRuns } from './localRun.js';
import type { CaseRow } from './operations.js';

type Claim = LocalRuns[number]['claims'][number];

// The overview and selected run poll independently. Recheck references as well
// as revision because an evidence correction may leave the claim version intact.
export function paymentRecordsAgree(batch: string, c: Claim, row?: CaseRow) {
  if (
    !row ||
    row.id !== c.id ||
    row.batch !== batch ||
    row.receipt !== c.receipt ||
    row.version !== c.version ||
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
