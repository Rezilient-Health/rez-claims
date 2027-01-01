import type { ScheduleInbox } from '@rez-claims/contracts';
type Row = ScheduleInbox['rows'][number];
type Request = NonNullable<Row['codingHistory']>[number];

export function openCodingRequest(row: Row) {
  return row.codingHistory?.find(request => request.events.at(-1)?.result !== 'CLOSED');
}

export function pendingSourceCorrection(request: Request) {
  if (request.route !== 'SOURCE_CODING') return false;
  // Partial replies add context without reversing the last substantive finding.
  return [...request.events].reverse().find(event => event.result !== 'INCOMPLETE')?.result === 'CORRECTION_REQUIRED';
}

export function codingAge(request: Request) {
  const days = Math.max(0, Math.floor((Date.now() - Date.parse(request.requestedAt)) / 86400000));
  return days === 0 ? 'Under one day open' : days === 1 ? 'One day open' : days + ' days open';
}

export function responseReady(row: Row, request: Request) {
  const last = request.events.at(-1);
  return request.route === 'SOURCE_CODING'
    ? last?.result === 'CODE_CONFIRMED'
    : !request.mappingBlocked &&
        last?.result === 'MAPPING_CONFIRMED' &&
        last.revision === row.revision &&
        row.comparable &&
        row.revision > request.revision &&
        row.matches.filter((m) => m.line === request.line).length === 1;
}

export function needsIndependentReviewer(dispute: NonNullable<Row['disputes']>[number]) {
  const latest = dispute.events.at(-1);
  return dispute.events.some((event) => ['ESCALATE', 'APPEAL'].includes(event.decision) && event.mine) ||
    (latest?.decision === 'PROPOSE' && latest.mine);
}

export const reviewStates = ['Review', 'Waiting', 'Recorded'] as const;
export function scheduleQueueItem(row: Row): {
  state: (typeof reviewStates)[number];
  next: string;
} {
  if (row.reason === 'VERIFY_AMENDMENT')
    return { state: 'Waiting', next: 'Operations must recheck the original 837 · Payment held' };
  if (row.reason === 'VERIFY_PROVIDER_HISTORY' || row.reason === 'VERIFY_CODING_HISTORY' || row.reason === 'VERIFY_VOID_HISTORY' || row.reason === 'VERIFY_DISPUTE_HISTORY')
    return { state: 'Waiting', next: 'Operations review needed · Payment held' };
  const contact = row.rosterContact ?? row.termsContact;
  if (row.outcome === 'REQUEST_EVIDENCE' && contact) {
    const subject = row.rosterContact ? 'roster' : 'signed terms';
    if (contact.state === 'NEW') return {state:'Review', next:'Prepare the '+subject+' request'};
    if (contact.state === 'DRAFT') return {state:'Review', next:'Continue the '+subject+' draft'};
    if (contact.delivery === 'REPLY') return {state:'Review', next:'Verify the '+subject+' reply'};
    if (!contact.secureFollowup && (contact.delivery === 'BOUNCED' || contact.delivery === 'UNKNOWN'))
      return {state:'Waiting', next:'Integration is checking delivery'};
    if (contact.state === 'SUBMITTED' && !contact.delivery)
      return {state:'Waiting', next:'Await delivery confirmation'};
  }
  if (row.participation) {
    if (row.outcome) return { state: 'Waiting', next: 'Await a revised roster from the source' };
    return {
      state: 'Review',
      next: row.participation.matched
        ? 'Confirm the dated matches before Pricing'
        : 'Check the flagged provider roles with the roster owner',
    };
  }
  const dispute = row.disputes?.at(-1);
  const latest = dispute?.events.at(-1);
  if (latest?.decision === 'AUTHORIZE' && latest.adjustment?.kind === 'CORRECT_POSTING' && dispute) {
    const proof = dispute.postingConfirmation;
    if (proof?.current)
      return latest.adjustment.expected === latest.adjustment.paid
        ? { state:'Recorded', next:'Posting confirmed · Payment held' }
        : { state:'Review', next:'Posting confirmed · Finance review of remaining difference' };
    if (proof) return { state:'Review', next:'Posting evidence changed · Refer to Finance' };
    return row.exposure?.postingCandidate === dispute.requestId
      ? { state:'Review', next:'Verify corrected posting' }
      : { state:'Waiting', next:'Await verified posting · Payment held' };
  }
  if (latest?.decision === 'AUTHORIZE')
    return dispute?.staged
      ? { state: 'Recorded', next: 'Linked 835s staged · Payment held' }
      : latest.current && row.exposure?.chain
        ? { state: 'Review', next: 'Verify linked 835s' }
        : { state: 'Waiting', next: 'Adjustment authorized · Payment held' };
  if (dispute && latest?.decision !== 'NO_CHANGE' && needsIndependentReviewer(dispute))
    return {
      state: 'Waiting',
      next: latest?.decision === 'PROPOSE'
        ? 'Await independent Finance review'
        : 'Independent review due ' + dispute.deadline,
    };
  if (latest?.decision === 'PROPOSE')
    return { state: 'Review', next: 'Review the proposed adjustment' };
  if (latest?.decision === 'DECLINE')
    return { state: 'Review', next: 'Adjustment declined · Review the dispute' };
  if (dispute && dispute.events.at(-1)?.decision !== 'NO_CHANGE')
    return {
      state:
        latest?.decision === 'ESCALATE' || latest?.decision === 'APPEAL'
          ? 'Review'
          : dispute.deadline < new Date().toISOString().slice(0, 10)
            ? 'Review'
            : 'Waiting',
      next:
        (latest?.decision === 'APPEAL' ? 'Appeal review' : dispute.events.length > 1 ? 'Independent review' : 'Dispute response') +
        ' due ' +
        dispute.deadline,
    };
  if (dispute?.requestId === row.taskId)
    return { state: 'Recorded', next: 'Dispute closed · Payment held' };
  const request = openCodingRequest(row);
  if (request) {
    if (responseReady(row, request))
      return { state: 'Review', next: 'Verify the response before closing the request' };
    if (request.route === 'SOURCE_CODING')
      return {
        state: 'Waiting',
        next:
          pendingSourceCorrection(request)
            ? 'Await a corrected 837'
            : 'Await Revenue Integrity confirmation',
      };
    if (request.mappingBlocked)
      return { state: 'Waiting', next: 'Await a corrected mapping for line ' + request.line };
    if (row.comparable && row.matches.filter((m) => m.line === request.line).length === 1)
      return { state: 'Review', next: 'Check the revised mapping and record the response' };
    return { state: 'Waiting', next: 'Await a verified mapping revision' };
  }
  if (row.outcome === 'REQUEST_EVIDENCE')
    return {
      state: 'Waiting',
      next: row.rateEvidence ? 'Await signed schedule terms' : 'Await requested evidence',
    };
  if (row.outcome === 'DISPUTE')
    return { state: 'Waiting', next: 'Await a response to the dispute' };
  if (row.outcome)
    return {
      state: 'Recorded',
      next:
        row.outcome === 'CONFIRM_COMPARISON'
          ? 'Comparison saved · Payment held'
          : 'Request closed · Payment held',
    };
  if (row.steps.includes('VOID_UNPAID'))
    return { state: 'Recorded', next: 'Unpaid void recorded · No ledger change' };
  if (row.steps.includes('STAGE_835'))
    return { state: 'Recorded', next: 'Corrected 835 in quarantine' };
  if (row.steps.includes('REVERSE'))
    return { state: 'Review', next: 'Verify the reversal and stage the corrected 835' };
  if (row.steps.includes('MATCH_SETTLEMENT'))
    return row.settlement?.authorized
      ? { state: 'Review', next: 'Verify the approved correction before reversal' }
      : { state: 'Waiting', next: 'Await an authorized correction' };
  if (row.reason === 'RECONCILE_RETURN')
    return { state: 'Review', next: 'Match the return to the original bank trace and 835' };
  if (row.reason === 'MATCH_BANK_TRACE')
    return { state: 'Review', next: 'Match the bank amount and trace to the 835' };
  if (row.reason === 'REVIEW_835')
    return { state: 'Review', next: 'Verify the 835 totals against the original payment' };
  if (row.reason === 'VERIFY_PRIOR_FINANCES')
    return { state: 'Review', next: 'Obtain the original bank and remittance records' };
  if (row.reason === 'CHECK_UNEXPECTED_PAYMENT')
    return { state: 'Review', next: 'Investigate the bank entry against the zero payment' };
  if (row.reason === 'VERIFY_ZERO_POLICY')
    return { state: 'Review', next: 'Verify the zero-payment decision and 835' };
  if (row.reason === 'CHECK_PENDING_PAYMENT')
    return { state: 'Waiting', next: 'Await the bank outcome before adjusting the claim' };
  if (row.reason === 'REVIEW_PAID_REPLACEMENT')
    return {
      state: 'Review',
      next: 'Obtain independent adjustment approval or dispute the amount',
    };
  if (row.reason === 'AWAIT_ACKNOWLEDGMENT')
    return { state: 'Waiting', next: 'Await acknowledgment of the 835' };
  if (row.reason === 'AWAIT_SETTLEMENT') return { state: 'Waiting', next: 'Await bank settlement' };
  if (row.settlement)
    return { state: 'Review', next: 'Verify settlement and the acknowledged 835' };
  if (row.inspected) return { state: 'Review', next: 'Inspection confirmed · Record a finding' };
  if (row.codingHistory?.length)
    return { state: 'Review', next: 'Follow-up closed · Check the current comparison' };
  if (row.rateEvidence)
    return { state: 'Review', next: 'Inspect the submitted line and dated terms' };
  if (row.comparable && row.pricingHistory?.[0]?.outcome === 'REQUEST_EVIDENCE')
    return { state: 'Review', next: 'Compare the revised terms with the earlier request' };
  if (row.comparable && row.pricingHistory?.length)
    return { state: 'Review', next: 'Review this revision before confirming again' };
  return { state: 'Review', next: '' };
}
