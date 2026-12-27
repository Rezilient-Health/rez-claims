import { remittanceLinesAgree } from './paymentRecords.js';
import type { LocalRuns } from './localRun.js';
// Bank and reply status are independent. Only the unique sent 835 can
// supply an archived reply for an operator to confirm.
export function pendingRemittanceReply(c: LocalRuns[number]['claims'][number]) {
  if (!c.pendingReply || c.responseIssue || c.claim !== 'APPROVED' || c.remit !== 'SENT') return;
  const files = c.documents.filter((file) => file.kind === '835');
  const file = files[0];
  if (files.length === 1 && file?.sent && file.id === c.pendingReply.documentId &&
      !file.failed && !file.responseFailed && !file.requested && !file.response && !file.respondedAt)
    return c.pendingReply;
}

export function payoutReview(c: LocalRuns[number]['claims'][number]) {
  const dispatch = c.bankDispatch;
  if (
    c.bankIssue ||
    dispatch?.state !== 'REJECTED' ||
    !dispatch.rejectedAt ||
    c.payment !== 'RESERVED' ||
    c.remit !== 'NONE' ||
    !c.review?.total ||
    c.documents.some((d) => d.kind === '835')
  )
    return;
  const reviews = c.events.filter((e) => e.action === 'PAYOUT_REVIEWED');
  const review = reviews[0];
  if (
    reviews.length === 1 &&
    review?.actor === 'simulated finance' &&
    review.evidence_ref === dispatch.reference &&
    review.amount === c.review.total &&
    review.revision === c.version
  )
    return review;
}

// Response verification on the server checks the corresponding audit event.
// Only project a review that belongs to this exact rejected delivery.
export function rejectionReview(c: LocalRuns[number]['claims'][number]) {
  if (c.remit !== 'REJECTED' || c.responseIssue) return;
  const files = c.documents.filter((d) => d.kind === '835');
  const file = files[0];
  if (
    files.length !== 1 ||
    !file?.sent ||
    !file.respondedAt ||
    !file.sha256 ||
    !file.summary ||
    file.summary.trace !== c.id ||
    !['TA1_REJECTED', '999_REJECTED'].includes(file.response ?? '')
  )
    return;
  const reviews = c.events.filter((e) => e.action.endsWith('_REJECTION_REVIEWED'));
  const review = reviews[0];
  const reply = c.events.find((e) => e.action === file.response);
  if (
    reviews.length === 1 &&
    review &&
    review.actor === 'simulated operations' &&
    review.evidence_ref === file.id &&
    review.action === file.response?.split('_')[0] + '_REJECTION_REVIEWED' &&
    reply?.revision != null &&
    review.revision != null &&
    review.revision > reply.revision &&
    review.revision <= c.version
  )
    return review;
}

// Independently compare the simulated account with approved claim history.
// Initiated transfers remain reserved. A return is not available for reuse.
export function ledgerMatches(batch: LocalRuns[number]) {
  const ledger = batch.ledger;
  const totals = ledger?.balances;
  if (!totals || ledger.issues.length || ledger.reconstructed > ledger.entries) return false;
  const report = paymentRegister(batch);
  const inFlight = batch.claims.reduce((sum, c) =>
    sum + (c.payment === 'INITIATED' ? c.review?.total ?? 0 : 0), 0);
  const entries = batch.claims.reduce((sum, c) => sum + c.events.filter((e) =>
    ['RESERVE', 'INITIATE', 'SETTLE', 'PAYMENT_RETURNED'].includes(e.action)).length,
    Number(batch.funded));
  return ledger.entries === entries && totals.funded === (batch.funded ? 500000 : 0) &&
    totals.reserved === report.reserved && totals.inFlight === inFlight &&
    totals.netPaid === report.paid && totals.returned === report.returned &&
    totals.available + report.reserved + report.paid + report.returned === totals.funded;
}

// Check the full run before applying register filters. Keep ledger rows visible for review.
export function registerHoldReason(batch: LocalRuns[number]) {
  const approval =
    batch.claims.some((c) => c.approvalAuditIssue) ||
    batch.reservationGroups?.some((group) => !group.verified);
  // The claim UUID doubles as the remittance trace. A balanced ledger can
  // still contain ambiguous references after a partial restore.
  const traces = new Set(batch.claims.map(c => c.id.toLowerCase()));
  const bank = traces.size !== batch.claims.length || batch.claims.some(c =>
    (c.bankIssue && !c.approvalAuditIssue) ||
    (c.bankDispatch && c.bankDispatch.state !== 'PENDING' && traces.has(c.bankDispatch.reference.toLowerCase())) ||
    c.events.some(e =>
      (e.bank_reference && traces.has(e.bank_reference.toLowerCase())) ||
      (e.action === 'PAYMENT_RETURNED' && e.evidence_ref && traces.has(e.evidence_ref.toLowerCase()))));
  if (bank && approval) return 'approval, reservation and bank records';
  if (bank) return 'bank history and payment references';
  if (approval) return 'approval and reservation records';
  if (!batch.ledger) return 'ledger availability';
  if (!ledgerMatches(batch)) return 'ledger postings and claim history';
  return null;
}

export function registerOnHold(batch: LocalRuns[number]) {
  return registerHoldReason(batch) !== null;
}

export function paymentRegister(batch: LocalRuns[number]) {
  const disputed = new Set(
    batch.reservationGroups
      ?.filter((g) => !g.verified)
      .flatMap((g) => [...g.observed, ...g.items.map((item) => item.id)]),
  );
  const rows = batch.claims
    .filter((c) => c.claim === 'APPROVED')
    .map((c) => {
      const event = (name: string) => c.events.find((e) => e.action === name);
      const amt = event('APPROVE')?.amount ?? c.review?.total ?? 0;
      const settlement = event('SETTLE');
      const returned = event('PAYMENT_RETURNED');
      const reserve = event('RESERVE');
      const initiated = event('INITIATE');
      const doc = c.documents.find((d) => d.kind === '835');
      const issues: string[] = [];
      if (batch.ledger?.issues.some((issue) => issue.claim === c.id))
        issues.push('Check ledger posting');
      if (c.bankDispatch?.state === 'PENDING') issues.push('Bank confirmation pending');
      if (c.bankDispatch?.state === 'REJECTED')
        issues.push(payoutReview(c) ? 'Payout reviewed · Funds on hold' : 'Bank payout rejected');
      if (c.bankIssue)
        issues.push(c.approvalAuditIssue ? 'Check approval audit' : 'Check bank history');
      if (c.responseIssue) issues.push('Check 835 response');
      if (c.acknowledgmentIssue) issues.push('Check intake response');
      if (c.referenceIssues?.includes('SUBMISSION_MISMATCH')) issues.push('Check original 837');
      if (c.referenceIssues?.includes('PATIENT_LINK_MISMATCH')) issues.push('Check patient link');
      if (c.referenceIssues?.includes('DUPLICATE_EVIDENCE_MISMATCH'))
        issues.push('Check duplicate evidence');
      if (
        c.referenceIssues?.some(
          (issue) => issue !== 'SUBMISSION_MISMATCH' && issue !== 'PATIENT_LINK_MISMATCH' && issue !== 'DUPLICATE_EVIDENCE_MISMATCH',
        )
      )
        issues.push('Check pricing references');
      if (
        disputed.has(c.id) ||
        (reserve?.evidence_ref &&
          !batch.reservationGroups?.some(
            (g) =>
              g.trace === reserve.evidence_ref &&
              g.verified &&
              g.items.some((item) => item.id === c.id && item.amount === amt) &&
              g.observed.includes(c.id),
          ))
      )
        issues.push('Check reservation group');
      if (!amt || !event('APPROVE') || amt !== c.review?.total) issues.push('Approval');
      if (
        [reserve, initiated, settlement].some((e) => e && e.amount !== amt) ||
        !!reserve !== ['RESERVED', 'INITIATED', 'SETTLED', 'RECONCILED'].includes(c.payment) ||
        !!initiated !== ['INITIATED', 'SETTLED', 'RECONCILED'].includes(c.payment) ||
        !!settlement !== ['SETTLED', 'RECONCILED'].includes(c.payment)
      )
        issues.push('Event mismatch');

      if (!settlement && event('BANK_MISMATCH')) issues.push('Bank discrepancy');
      if (settlement && !settlement.bank_reference) issues.push('Missing reference');
      if (c.remit === 'REJECTED' || doc?.failed || doc?.responseFailed)
        issues.push(
          rejectionReview(c)
            ? 'Rejection reviewed · Await correction instructions'
            : 'Gateway exception',
        );
      if (
        !!doc !== !!(batch.trigger === 'INITIATION' ? initiated : settlement) ||
        (doc && (doc.summary?.amount !== amt || !remittanceLinesAgree(c)))
      )
        issues.push('Remittance mismatch');
      const reconciled =
        event('RECONCILE')?.actor === 'simulated finance' &&
        doc?.sent &&
        !!doc.respondedAt &&
        !!settlement &&
        doc?.response === '999_ACCEPTED' &&
        c.remit === 'ACKNOWLEDGED';
      if (!!reconciled !== (c.payment === 'RECONCILED') || !!event('RECONCILE') !== !!reconciled)
        issues.push('Reconciliation evidence');
      if (
        returned &&
        (!settlement ||
          returned.amount !== settlement.amount ||
          !returned.evidence_ref ||
          returned.evidence_ref === settlement.bank_reference ||
          returned.actor !== 'simulated finance')
      )
        issues.push('Check return evidence');
      const needsVerification = issues.length > 0;
      const matched = reconciled && !needsVerification && !returned;
      const pending = pendingRemittanceReply(c);
      if (returned) {
        issues.push('Returned');
        if (pending) issues.push('835 reply to confirm');
      }
      if (c.payment === 'AWAITING_FUNDS') issues.push('Funding wait');
      const verification = needsVerification
        ? 'Needs verification'
        : returned
          ? event('RETURN_REVIEWED')
            ? 'Return reviewed · Unpaid'
            : 'Returned'
          : matched
            ? 'Verified'
            : pending
              ? '835 reply to confirm'
              : !settlement
                ? 'Awaiting settlement'
                : c.remit === 'ACKNOWLEDGED'
                  ? 'Ready to reconcile'
                  : doc?.sent
                    ? 'Awaiting reply'
                    : 'Awaiting delivery';
      return {
        scenario: c.scenario,
        trace: c.id,
        approvedCents: amt,
        outstandingCents: settlement && !returned ? 0 : amt,
        reservedCents: settlement ? 0 : (reserve?.amount ?? 0),
        paidCents: returned ? 0 : (settlement?.amount ?? 0),
        returnedCents: returned?.amount ?? 0,
        unmatchedCents: matched || returned ? 0 : (settlement?.amount ?? 0),
        payment: returned ? 'RETURNED' : c.payment,
        remittance: c.remit,
        reference: settlement?.bank_reference ?? '',
        settledAt: settlement?.at ?? '',
        issues: issues.join(', '),
        verification,
        returnReference: returned?.evidence_ref ?? '',
        returnedAt: returned?.at ?? '',
      };
    });
  const sum = (
    field:
      | 'approvedCents'
      | 'outstandingCents'
      | 'reservedCents'
      | 'paidCents'
      | 'unmatchedCents'
      | 'returnedCents',
  ) => rows.reduce((n, r) => n + r[field], 0);
  return {
    rows,
    approved: sum('approvedCents'),
    outstanding: sum('outstandingCents'),
    reserved: sum('reservedCents'),
    paid: sum('paidCents'),
    unmatched: sum('unmatchedCents'),
    returned: sum('returnedCents'),
    exceptions: rows.filter((r) => r.issues).length,
  };
}
export function registerCSV(
  report: ReturnType<typeof paymentRegister>,
  format: 'full' | 'recovery-v1' = 'full',
) {
  const cell = (v: unknown) => {
    const s = String(v);
    return '"' + (/^[=+@\-\s]/.test(s) ? "'" : '') + s.replaceAll('"', '""') + '"';
  };
  const [first] = report.rows;
  if (!first) return '';
  // Existing recovery manifests hash the original column set byte for byte.
  const keys = (Object.keys(first) as (keyof typeof first)[]).filter(
    (key) => format === 'full' || (key !== 'returnReference' && key !== 'returnedAt'),
  );
  return (
    [keys, ...report.rows.map((r) => keys.map((key) => r[key]))]
      .map((line) => line.map(cell).join(','))
      .join('\r\n') + '\r\n'
  );
}
