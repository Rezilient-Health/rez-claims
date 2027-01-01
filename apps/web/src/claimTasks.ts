import type { ExchangeReferral } from '@rez-claims/contracts';
import { rosterWork, activeEvidenceUpdate, claimLedgerIssue, ledgerMatches, payoutReview, remittanceTeam } from '@rez-claims/contracts';
import { rejectionReview, serviceWork, type ServiceWork } from '@rez-claims/contracts';
import type { CaseRow, LocalRuns, Operator } from '@rez-claims/contracts';

export const serviceLabels: Record<ServiceWork, string> = {
  SERVICE_REVIEW_REQUIRED: 'Review 835 services',
  SERVICE_CORRECTION_PENDING: '835 correction pending',
  SERVICE_AUDIT_REQUIRED: 'Verify 835 review history',
};

export const teamNames = {
  reviewer: 'Claims reviewer',
  benefits: 'Benefits',
  pricing: 'Pricing',
  finance: 'Finance',
  admin: 'Operations',
  automation: 'Automation',
};
export const phases = [
  'Intake',
  'Review',
  'Escalation',
  'Payment',
  'Remittance',
  'Reconciliation',
  'Complete',
] as const;
type Team = keyof typeof teamNames;
type Task = { operationsReferral?:boolean; setup?: boolean; stage: (typeof phases)[number]; team: Team | null; title: string };
type LocalClaim = LocalRuns[number]['claims'][number];
type State = Pick<
  CaseRow,
  | 'claim'
  | 'payment'
  | 'remit'
  | 'owner'
  | 'escalated'
  | 'referenceIssues'
  | 'bankIssue'
  | 'acknowledgmentIssue'
  | 'responseIssue'
>;
const task = (stage: Task['stage'], team: Task['team'], title: string): Task => ({
  stage,
  team,
  title,
});

export function needsPricingRecovery(c: Pick<CaseRow, 'claim' | 'reasons' | 'escalated'>) {
  return c.claim === 'HELD' && !c.escalated && c.reasons.includes('JOB_EXHAUSTED');
}

// Mirror the review alert owner even if a separate integrity task
// temporarily prevents the specialist from acting on the claim.
export function reviewAssignment(row: CaseRow) {
  if (!['HELD', 'REVIEW'].includes(row.claim)) return;
  const stage = row.escalated ? 'Escalation' : 'Review';
  const team = needsPricingRecovery(row) ? 'admin'
    : row.escalated && row.owner === 'PRICING' ? 'pricing'
    : row.escalated && row.owner === 'BENEFITS' ? 'benefits' : 'reviewer';
  return task(stage, team, 'Review paused for verification');
}

export function reservationHold(row: CaseRow) {
  return !!(row.reservationIssue || row.missingBatchApproval || row.missingPaymentActor);
}

// One claim can have independent bank and clearinghouse tasks. Routing is for
// navigation only. Command permissions and evidence checks remain authoritative.
export function ledgerHold(row: CaseRow) {
  return row.claim === 'APPROVED' && !!(row.ledgerIssue || row.ledgerWait);
}

export function localLedgerHold(claim: LocalClaim, batch: LocalRuns[number]) {
  if (claim.claim !== 'APPROVED') return;
  if (claimLedgerIssue(batch.ledger, claim.id)) return 'posting';
  if (claim.payment !== 'RECONCILED' && !claim.events.some((e) => e.action === 'PAYMENT_RETURNED') &&
      !ledgerMatches(batch)) return 'run';
}

export function claimTasks(
  c: State & (CaseRow | LocalClaim),
  blocked = false,
  localHold?: ReturnType<typeof localLedgerHold>,
): Task[] {
  let tasks = workflowTasks(c, blocked, localHold);
  if (c.reassessmentPending) {
    const reviewer = task('Review', 'reviewer', 'Reassess prior claim');
    // Reassessment replaces ordinary reviewer work only. Operations still owns integrity checks.
    tasks = [reviewer, ...tasks.filter((t) => t.team !== 'reviewer' && t.stage !== 'Complete')];
  }
  if (c.submissionIssue && !c.referenceIssues?.includes('SUBMISSION_MISMATCH'))
    tasks.unshift(task('Intake', 'admin', 'Check original 837'));
  for (const t of tasks) {
    const step = exchangeReview(c,t.title)?.current?.stage;
    if (step && t.title==='Verify reservation evidence') t.team='admin';
    if (step==='OPERATIONS' || step==='LEAD') t.operationsReferral=true;
  }
  if (!c.comparisonIssue && !c.submissionIssue) return tasks;
  return [
    ...(c.comparisonIssue ? [task('Review', 'admin', 'Verify prior comparison')] : []),
    ...tasks.filter((t) => t.stage !== 'Complete'),
  ];
}

function workflowTasks(
  c: State & (CaseRow | LocalClaim),
  blocked: boolean,
  localHold?: ReturnType<typeof localLedgerHold>,
): Task[] {
  const local = 'documents' in c;
  const service = local ? serviceWork(c) : c.serviceWork;
  const responseTask = c.missingAcceptance ? 'Verify 999 acceptance' : service ? serviceLabels[service] : 'Verify 835 history';
  const docs = local
    ? c.documents.map((d) => ({
        kind: d.kind,
        state: d.failed || d.responseFailed ? 'Failed' : d.sent ? 'Sent' : 'Queued',
        requested: !!d.requested,
      }))
    : c.docs;
  const returned = local ? c.events.some((e) => e.action === 'PAYMENT_RETURNED') : c.returned;
  const checks: Task[] = [];
  if (c.acknowledgmentIssue) checks.push(task('Intake', 'admin', 'Verify acknowledgment'));
  if (c.referenceIssues?.includes('SUBMISSION_MISMATCH')) checks.push(task('Intake', 'admin', 'Verify original 837'));
  else if (c.referenceIssues?.length) checks.push(task('Review', 'admin', 'Verify claim evidence'));
  const reservation = blocked || (!local && reservationHold(c));
  const financeCheck = c.responseIssue && remittanceTeam(c.responseProblem, c.missingAcceptance) === 'Finance';
  if (c.approvalAuditIssue || reservation || c.bankIssue || financeCheck) {
    const title = c.approvalAuditIssue
      ? 'Verify approval audit'
      : reservation ? 'Verify reservation evidence' : 'Verify payment history';
    checks.push(task('Payment', c.approvalAuditIssue && c.auditReferredAt ? 'admin' : 'finance', title));
  }
  if (checks.length) {
    if (c.responseIssue && !financeCheck)
      checks.push(task('Remittance', 'admin', c.missingAcceptance ? 'Verify 999 acceptance' : responseTask));
    return checks;
  }
  if (docs.some((d) => d.kind !== '835' && d.state === 'Failed'))
    return [task('Intake', 'admin', 'Review failed delivery')];
  if (duplicateClosed(c)) return [task('Complete', null, 'Duplicate review complete')];
  if (c.claim==='REJECTED' && exchangeReview(c,'Review rejection')?.current?.stage==='DUPLICATE_CONFIRMED')
    return [task('Review','admin','Verify claim evidence')];
  if (c.claim === 'REJECTED') return [task('Intake', 'admin', 'Review rejection')];
  if (docs.some((d) => d.kind !== '835' && d.state === 'Queued'))
    return [task('Intake', 'automation', 'Publish acknowledgments')];
  if (c.claim === 'HELD' && c.reasons?.length === 1 && c.reasons[0] === 'PROVIDER_NOT_ON_LIST') {
    const work = local ? rosterWork(c.updates, c.owner, c.escalated) : c.rosterWork;
    if (work === 'RETURNED' && !c.escalated && c.owner === 'REVIEWER')
      return [task('Review', 'reviewer', 'Recheck provider after Benefits review')];
    if (work && work !== 'RETURNED' && c.escalated && c.owner === 'BENEFITS')
      return [task('Escalation', 'benefits', {
        PENDING: 'Compare the dated roster',
        CONFLICT: 'Clarify overlapping provider entries',
        REQUEST_ROSTER: 'Await corrected provider dates',
        RECHECK_PROVIDER: 'Return verified match to Claims',
        NEW_RESPONSE: 'Obtain a new dated roster',
      }[work])];
  }
  const last = local ? c.updates.at(-1) : undefined;
  const current = local ? activeEvidenceUpdate(c.updates, c.version) ??
    (last?.revision === c.version ? last : undefined) : undefined;
  const plan = local ? current?.plan_record?.step ??
    (current?.action==='RETURN' && c.updates.at(-2)?.plan_record?.step==='NO_RULE' ? 'NO_RULE' : undefined) : c.planStep;
  const planTask = plan && {
    NO_RULE: c.escalated ? 'Return policy finding' : 'Manual policy review',
    REQUEST: 'Awaiting plan response', CLARIFY: 'Awaiting clarification',
    CANCEL: 'Request withdrawn · Choose next step', MATCH: 'Verify linked rule',
    CORRECT: 'Verify correction', DRAFT: 'Verify written provision',
    REJECT: 'Correct plan reference', VERIFY: c.escalated ? 'Return verified finding' : 'Check supporting evidence',
  }[plan];
  const step = local ? current?.support_record?.step : c.supportStep;
  const pricingTask = step === 'PRICE_REVIEW' ? 'Compare written allowance' :
    step === 'RATE_DISPUTE' ? 'Schedule correction pending' : undefined;
  if (c.escalated)
    return [
      task(
        'Escalation',
        c.owner === 'PRICING' ? 'pricing' : c.owner === 'BENEFITS' ? 'benefits' : 'reviewer',
        pricingTask ?? planTask ?? 'Review escalation',
      ),
      ...(step === 'RATE_DISPUTE' ? [task('Escalation','admin','Compare corrected schedule')] : []),
    ];
  if (needsPricingRecovery(c)) return [task('Review', 'admin', 'Review failed pricing job')];
  if (c.claim === 'HELD') {
    const actions = {
      PRICE_REVIEW:'Review allowance', RATE_DISPUTE:'Schedule correction pending',
      SOURCE_DISPUTE:'Obtain corrected allowance',
      REQUEST: 'Awaiting written evidence',
      RECEIVE: 'Compare evidence response',
      DISPUTE: 'Awaiting corrected evidence',
      CONFIRM: (local ? current?.support_record?.reply?.balances &&
        current.support_record.reply.balances.allowed !== c.review?.total : c.allowanceMismatch)
        ? 'Pricing review needed' : 'Policy disposition pending',
    };
    return [task('Review', 'reviewer', step ? actions[step] : planTask ?? 'Investigate hold')];
  }
  if (c.claim === 'REVIEW') return [task('Review', 'reviewer', 'Review pricing')];
  if (c.claim !== 'APPROVED') return [task('Intake', 'automation', 'Process submission')];
  const tasks: Task[] = [];
  const postingDisputed = local ? localHold === 'posting' : !!c.ledgerIssue;
  const waiting = local ? !!localHold : ledgerHold(c);
  const reviewed = local ? !!rejectionReview(c) : c.rejectionReviewed;
  const remit = docs.find((d) => d.kind === '835');
  if (c.responseIssue || c.remit === 'REJECTED' || remit?.state === 'Failed')
    tasks.push(
      task(
        'Remittance',
        'admin',
        c.responseIssue
          ? responseTask
          : c.remit === 'REJECTED'
            ? reviewed
              ? 'Await corrected 835 instructions'
              : 'Investigate rejected 835'
            : 'Verify 835 delivery',
      ),
    );
  else if (c.remit === 'SENT')
    tasks.push(
      remit?.requested
        ? task('Remittance', 'automation', 'Verify response')
        : task('Remittance', 'admin', c.pendingReply ? 'Confirm archived 835 reply' : 'Match 835 response'),
    );
  else if (!postingDisputed &&
    c.remit !== 'ACKNOWLEDGED' && (remit || c.payment === 'SETTLED'))
    tasks.push(task('Remittance', 'automation', 'Publish 835'));
  // A ledger hold interrupts payment, but Operations can still follow up
  // on a sent or rejected 835. Do not advertise publication of a held file.
  if (waiting) {
    const finance = task('Payment', 'finance', 'Verify run ledger');
    return [finance, ...tasks];
  }
  // Returning a bank transfer does not close the clearinghouse investigation.
  if (returned) return [...tasks, task('Reconciliation', 'finance', 'Follow up on return')];
  switch (c.payment) {
    case 'NONE':
      tasks.push(task('Payment', 'finance', 'Reserve funds'));
      break;
    case 'AWAITING_FUNDS':
      tasks.push(task('Payment', 'finance', 'Check funding'));
      break;
    case 'RESERVED':
      const instruction = local ? c.bankDispatch?.state : c.dispatchOutcome;
      tasks.push(
        task(
          'Payment',
          'finance',
          instruction === 'PENDING'
            ? 'Check bank confirmation'
            : instruction === 'REJECTED'
              ? (local ? payoutReview(c) : c.payoutReviewed)
                ? 'Keep rejected payout on hold'
                : 'Review rejected payout'
              : 'Review payment',
        ),
      );
      break;
    case 'INITIATED':
      tasks.push(task('Payment', 'finance', 'Verify settlement'));
      break;
    case 'SETTLED':
      if (c.remit === 'ACKNOWLEDGED' && !tasks.length)
        tasks.push(task('Reconciliation', 'finance', 'Reconcile payment'));
      break;
    case 'RECONCILED':
      if (!tasks.length) tasks.push(task('Complete', null, 'Reconciled'));
      break;
  }
  return tasks.length ? tasks : [task('Payment', 'finance', 'Check payment status')];
}
export function taskLabel(t: Task) {
  return t.team ? teamNames[t.team] + ' · ' + t.title : t.title;
}
export function roleLabel(role: Operator) {
  return role === 'observer' ? 'Observer' : role === 'sandbox' ? 'Sandbox' : teamNames[role];
}

// Keep existing Reviewer links usable while sharing queue ownership and task order.
export function exceptionTeam(t: Task) {
  return t.team === 'reviewer' ? 'Reviewer' : t.team ? teamNames[t.team] : null;
}

export function exceptionTeams(row: CaseRow) {
  return [...new Set(claimTasks(row).map(exceptionTeam).filter((team) => team !== null))];
}

export function exceptionAction(row: CaseRow, selected: string | null) {
  const tasks = claimTasks(row);
  const preferred = selected ?? (row.returned && !row.pendingReply ? 'Finance' : null);
  return tasks.find((t) => exceptionTeam(t) === preferred) ?? tasks[0];
}

// A hold in one lane does not turn parallel work into another blocker.
export function blocksProgress(t: Task, c: LocalClaim, paymentEvidenceBlocked: boolean) {
  if (!t.team || t.team === 'automation') return false;
  if (t.setup || t.team === 'admin' && t.stage !== 'Remittance') return true;
  switch (t.stage) {
    case 'Escalation': return true;
    case 'Review': return c.claim === 'HELD' || !!c.reassessmentPending;
    case 'Remittance':
      return !!c.responseIssue || c.remit === 'REJECTED' ||
        c.documents.some(d => d.kind === '835' && (d.failed || d.responseFailed));
    case 'Payment':
      return !!(c.approvalAuditIssue || c.bankIssue || c.payment === 'AWAITING_FUNDS' ||
        c.bankDispatch?.state === 'REJECTED' || c.bankDispatch?.state === 'PENDING' ||
        (c.responseIssue && remittanceTeam(c.responseProblem, c.missingAcceptance) === 'Finance') ||
        paymentEvidenceBlocked);
    case 'Reconciliation': return c.events.some(e => e.action === 'PAYMENT_RETURNED');
    default: return false;
  }
}

// Only the current task owner gets a checklist. Never inherit a payout
// instruction when setup or an integrity hold replaces the payment task.
export function taskDecision(t: Task) {
  if (t.setup || !t.team) return;
  if (t.team === 'reviewer' && t.title === 'Review pricing') return 'local/approve';
  if (t.team === 'admin' && t.stage === 'Remittance') {
    if (['Match 835 response', 'Confirm archived 835 reply'].includes(t.title)) return 'local/acknowledge';
    if (t.title === 'Investigate rejected 835') return 'response/REJECTION_REVIEW';
  }
  if (t.team !== 'finance') return;
  switch (t.title) {
    case 'Reserve funds': return 'local/reserve';
    case 'Check funding': return 'local/replenish';
    case 'Review payment': return 'local/review_payout';
    case 'Check bank confirmation': return 'local/initiate';
    case 'Verify settlement': return 'local/settle';
    case 'Verify run ledger': return 'response/RECONCILIATION';
    case 'Reconcile payment': return 'local/reconcile';
    case 'Follow up on return': return 'ops/review_return';
  }
}

// A completed bank leg cannot erase an unresolved evidence check.
export function investigationStep(title: string, reasons: readonly string[]) {
  switch (title) {
    case 'Verify approval audit':
      return 'Check each specialist handoff against the signed audit trail, then verify approval and reservation. A note alone cannot authorize payment.';
    case 'Verify reservation evidence':
      return 'Compare the original batch approval with the reserved amount and payment history. Never repeat a payout to replace missing evidence.';
    case 'Verify original 837':
    case 'Check original 837':
      return 'Compare the archived 837 with the claim and its receipt before any correction or payment.';
    case 'Verify payment history':
    case 'Verify run ledger':
      return 'Match the authorized amount and bank reference to the ledger. Resolve discrepancies before another payment action.';
    case 'Verify acknowledgment':
    case 'Verify 999 acceptance':
      return 'Check the original transaction controls and archived reply. Do not infer acceptance from delivery.';
    case 'Review rejection':
      return 'Check the rejection against the original file and any earlier receipt. A correction must preserve the original submission.';
    case 'Investigate hold':
    case 'Review escalation':
      if (reasons.includes('CODE_NOT_ON_SCHEDULE'))
        return 'Finance · Pricing needs a matching service code, modifiers and effective date on an approved fee schedule. Keep the claim unpaid until the corrected rate is verified and repriced.';
  }
}

type Row = CaseRow | LocalRuns[number]['claims'][number];
export const issueName = {
  REJECTION:'837 rejection', RESERVATION:'Reservation evidence', APPROVAL:'Approval audit', SOURCE:'Original 837', INTAKE:'Intake acknowledgment', ACCEPTANCE:'835 acceptance',
};
export const referralStatus = {
  DUPLICATE_CONFIRMED:'Duplicate review complete', AUDIT_ADMIN:'Audit administrator review', OPERATIONS:'Operations review', LEAD:'Operations lead review',
  INTEGRATION:'Integration follow-up', REQUESTED:'Awaiting FinThrive', RECEIVED:'Response to verify',
};

export function referralLabel(row:ExchangeReferral) {
  if (row.finding==='MATCHED') return 'Reply matched · Operations verification';
  if (row.finding==='UNVERIFIED') return 'Unverified reply · Operations lead review';
  return referralStatus[row.stage];
}

export function duplicateClosed(row:Row) {
  if (row.claim!=='REJECTED' || row.payment!=='NONE' || row.remit!=='NONE' || !row.duplicateOf ||
    ('documents' in row ? row.documents : row.docs).some(d=>d.kind==='835') ||
    row.reasons.length!==1 || row.reasons[0]!=='EXACT_DUPLICATE' || row.submissionIssue ||
    row.referenceIssues?.length || row.acknowledgmentIssue || row.comparisonIssue) return false;
  const last=exchangeReview(row,'Review rejection')?.current;
  return last?.stage==='DUPLICATE_CONFIRMED' && last.priorClaim===row.duplicateOf;
}

export function approvalRoute(row:Row) {
  return row.exchangeReferrals?.find(r=>r.issue==='APPROVAL' && r.receipt===row.receipt && r.version===row.version);
}

export function exchangeReview(row:Row, title:string) {
  const issue:ExchangeReferral['issue'] | undefined =
    title === 'Review rejection' ? 'REJECTION' :
    title === 'Verify reservation evidence' ? 'RESERVATION' :
    title === 'Verify original 837' ? 'SOURCE' :
    title === 'Verify acknowledgment' ? 'INTAKE' :
    title === 'Verify 999 acceptance' ? 'ACCEPTANCE' : undefined;
  if (!issue) return;
  const files = issue==='ACCEPTANCE'
    ? ('documents' in row ? row.documents : row.docs).filter(d=>d.kind==='835') : [];
  const document = files.length===1 ? files[0]!.id : null;
  const current = row.exchangeReferrals?.find(r=>r.issue===issue && r.receipt===row.receipt &&
    r.version===row.version && r.document===document);
  return {issue,document,current};
}
