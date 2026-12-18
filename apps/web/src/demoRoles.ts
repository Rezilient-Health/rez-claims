import { demoRemainingChecks, type Action, type Claim } from '@rez-claims/contracts';

// Presentation roles only. The walkthrough does not authenticate an employee.
const automation = 'Automation';
const reviewer = 'Claims reviewer';
const preparer = 'Finance · Preparer';
const approver = 'Finance · Approver';
const finance = 'Finance · Reviewer';
const bank = 'Demo Bank';
const operations = 'Operations';
const roles: Record<Action, string> = {
  'Start review': reviewer,
  Escalate: reviewer,
  'Mark reviewed': reviewer,
  Reopen: reviewer,
  'Archive file': automation,
  'Accept interchange': automation,
  'Reject interchange': automation,
  'Accept claim': automation,
  'Reject exact duplicate': automation,
  'Close confirmed duplicate': operations,
  'Resubmit correction': operations,
  'Check eligibility': automation,
  'Price claim': automation,
  'Resolve hold': 'Claims specialist',
  'Request updated provider roster': 'Benefits',
  'Confirm provider match': 'Benefits',
  'Reject provider match': 'Benefits',
  'Request coverage history': 'Benefits',
  'Confirm active coverage': 'Benefits',
  'Reject coverage match': 'Benefits',
  'Request fee schedule entry': 'Pricing',
  'Confirm schedule entry': 'Pricing',
  'Reject schedule entry': 'Pricing',
  'Escalate review': reviewer,
  'Simulate missing 837': 'Demo scenario',
  'Restore earlier 837': operations,
  'Simulate patient mismatch': 'Demo scenario',
  'Compare 837 and registry': operations,
  'Confirm original patient link': operations,
  'Approve claim': reviewer,
  'Prepare payment run': preparer,
  'Confirm funding': preparer,
  'Report shortfall': preparer,
  'Restore funding': 'WakeMed funding team',
  'Approve payment': approver,
  'Record initiation': approver,
  'Send remittance': automation,
  'Match 999': automation,
  'Simulate TA1 rejection': 'FinThrive',
  'Simulate 999 rejection': 'FinThrive',
  'Record 835 rejection review': operations,
  'Simulate unmatched 999': 'Demo scenario',
  'Verify replacement 999': operations,
  'Confirm settlement': bank,
  'Simulate bank mismatch': bank,
  'Request corrected confirmation': finance,
  'Confirm corrected settlement': finance,
  'Reconcile payment': finance,
  'Simulate bank return': bank,
  'Record return review': finance,
  'Resolve bank return': finance,
  'Restart demo': 'Demo presenter',
};

type Event = Claim['history'][number];
export function demoRole(action: Action, before?: Claim['stage']) {
  if (action === 'Resolve hold' && before === 'review') return reviewer;
  return roles[action];
}

export function eventRole(event: Event) {
  const role = demoRole(event.action, event.transition?.before);
  return (
    role +
    (event.generated ? ' · Generated Demo step' : '') +
    (event.assisted ? ' · AI-assisted referral' : '')
  );
}

export function responsibility(c: Claim) {
  if (c.stage === 'awaitingCorrection')
    return { role: 'Operations', closed: false, automated: false };
  const closed = ['complete', 'duplicateClosed', 'returnResolved'].includes(c.stage);
  const last = c.history.at(-1);
  const next =
    demoRemainingChecks(c)[0] ??
    (c.stage === 'receipt' && c.status === 'Escalated'
      ? 'Reopen'
      : c.flowActions.find((a) => a !== 'Restart demo'));
  const role =
    closed && last
      ? demoRole(last.action, last.transition?.before)
      : next
        ? demoRole(next, c.stage)
        : null;
  return { role, closed, automated: role === automation };
}
