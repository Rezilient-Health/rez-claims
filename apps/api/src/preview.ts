import { assertBalanced } from '@rez-claims/domain';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  demoResolution,
  demoPayout,
  demoReferenceInput,
  DemoReferenceSnapshot,
  matchesDemoReference,
  demoCompanionVisit,
  demoDelivery,
  rejectionKind,
  rejectionStages,
  disputedDelivery,
  PreviewQueue,
  ReviewEvent,
  type Claim,
  type Command,
} from '@rez-claims/contracts';

const scenarios = [
  [
    'Potential duplicate',
    'A second submission has the same service date, member and provider. Compare the original submission before clearing the hold.',
  ],
  [
    'Eligibility gap',
    'The roster snapshot ends before the service date. Request updated coverage evidence.',
  ],
  [
    'Provider unmatched',
    'The billing provider has no effective match in the sample provider list. Verify the provider record.',
  ],
  [
    'Rate missing',
    'The sample schedule has no match for this service. Request a verified schedule entry.',
  ],
  [
    'Manual review',
    'The sample roster and provider records match the service date. Confirm the service lines before completing review.',
  ],
] as const;

function samples(): Claim[] {
  // Each synthetic person has two encounters, three days apart. Keep this
  // fixture namespace separate from the Operations registry and file intake.
  const names = [
    'Robin',
    'Sam',
    'Casey',
    'Jo',
    'Jordan',
    'Drew',
    'Kai',
    'Alex',
    'Taylor',
    'Morgan',
    'Lee',
    'Jamie',
  ];
  return Array.from({ length: 24 }, (_, i) => {
    const person = i % names.length;
    const [reason, evidence] = scenarios[[0, 4, 1, 2, 4, 3, 4, 0, 1, 4][i % 10]!]!;
    const facility = i % 3 === 1;
    const day = 16 - Math.floor(i / 4);
    const lines = [
      {
        label: facility ? 'Facility visit' : 'Office visit',
        billed: (facility ? 112000 : 18500) + i * 750,
      },
      {
        label: i % 2 ? 'Diagnostic imaging' : 'Laboratory services',
        billed: i % 2 ? 38500 : 8250,
      },
    ];
    return {
      id: 'WM-' + (10482 - i),
      patient: { id: 'DEMO-PT-' + (1001 + person), name: names[person] + ' Example' },
      submittedPayerId: 'SYN-P',
      member: 'MB-' + (8730 - person * 13),
      employer: 'WakeMed',
      facility: [
        'Raleigh Campus',
        'Cary Hospital',
        'North Hospital',
        'Raleigh Campus',
        'Cary Hospital',
      ][i % 5]!,
      type: facility ? 'Institutional' : 'Professional',
      serviceDate: '2026-12-0' + (day - 8),
      received: '2026-12-' + day,
      lines,
      stage: 'receipt',
      run: 1,
      resolved: false,
      flowActions: [],
      // Illustrative fixture values only. No fee schedule or production pricing is used.
      pricedLines: lines.map((line, index) => {
        const allowed = index === 0 ? (facility ? 84000 : 13500) : i % 2 ? 22000 : 5750;
        return { ...line, allowed, adjustment: line.billed - allowed };
      }),
      reason,
      evidence,
      history: [],
      actions: [],
      status:
        i % 7 === 3
          ? 'Escalated'
          : i % 4 === 1
            ? 'In review'
            : i % 7 === 6 && reason === 'Manual review'
              ? 'Reviewed'
              : 'Pending',
    };
  });
}

// A single local preview process owns this file. No production claim or payment transitions.
function available(claim: Claim): Claim['actions'] {
  if (claim.stage !== 'receipt') return [];
  switch (claim.status) {
    case 'Pending':
      return ['Start review', 'Escalate'];
    case 'Escalated':
    case 'Reviewed':
      return ['Reopen'];
    case 'In review':
      return claim.reason === 'Manual review' ? ['Mark reviewed', 'Escalate'] : ['Escalate'];
  }
}

// Each entry describes an illustrative demo transition, with no external side effects.
type Transitions = Partial<Record<Command['action'], Claim['stage']>>;
const transitions: Record<Claim['stage'], Transitions> = {
  receipt: { 'Archive file': 'gateway' },
  gateway: { 'Accept interchange': 'intake', 'Reject interchange': 'quarantine' },
  intake: { 'Accept claim': 'eligibility', 'Reject exact duplicate': 'rejected' },
  eligibility: { 'Check eligibility': 'pricing' },
  pricing: { 'Price claim': 'review' },
  review: { 'Approve claim': 'approved', 'Escalate review': 'held' },
  held: { 'Resolve hold': 'review' },
  approved: { 'Prepare payment run': 'funding' },
  funding: { 'Confirm funding': 'approval', 'Report shortfall': 'shortfall' },
  shortfall: { 'Restore funding': 'funding' },
  approval: { 'Approve payment': 'initiation' },
  initiation: { 'Record initiation': 'remittance' },
  remittance: { 'Send remittance': 'acknowledgment' },
  acknowledgment: {
    'Match 999': 'settlement',
    'Simulate unmatched 999': 'replyMismatch',
    'Simulate TA1 rejection': 'rejected835',
    'Simulate 999 rejection': 'rejected835',
  },
  // Bank settlement and review of a negative response are independent.
  rejected835: {
    'Record 835 rejection review': 'reviewed835',
    'Confirm settlement': 'settledRejected835',
  },
  reviewed835: { 'Confirm settlement': 'awaitingCorrection' },
  settledRejected835: { 'Record 835 rejection review': 'awaitingCorrection' },
  awaitingCorrection: {},
  replyMismatch: { 'Verify replacement 999': 'settlement' },
  settlement: { 'Confirm settlement': 'reconciliation', 'Simulate bank mismatch': 'bankMismatch' },
  bankMismatch: { 'Request corrected confirmation': 'bankCorrection' },
  bankCorrection: { 'Confirm corrected settlement': 'reconciliation' },
  reconciliation: { 'Reconcile payment': 'complete', 'Simulate bank return': 'returned' },
  complete: { 'Simulate bank return': 'returned' },
  returned: { 'Record return review': 'returnReviewed' },
  returnReviewed: { 'Resolve bank return': 'returnResolved' },
  returnResolved: {},
  quarantine: { 'Resubmit correction': 'receipt' },
  rejected: { 'Close confirmed duplicate': 'duplicateClosed', 'Resubmit correction': 'receipt' },
  duplicateClosed: {},
};

function patientHold(c: Claim) {
  const action = c.history.at(-1)?.action;
  return (
    c.stage === 'held' &&
    (action === 'Simulate patient mismatch' || action === 'Compare 837 and registry')
  );
}

function flow(claim: Claim, claims: Claim[]): Transitions {
  if (claim.stage === 'receipt') return transitions.receipt;
  const issue = demoResolution(claim);
  if (issue) {
    if (!issue.received) return { [issue.request]: 'held' };
    if (!issue.snapshot || !matchesDemoReference(claim, issue.snapshot))
      return { [issue.reject]: 'held' };
    return { [issue.confirm]: 'pricing', [issue.reject]: 'held' };
  }
  if (patientHold(claim)) {
    if (!demoCompanionVisit(claim, claims)) return {};
    return claim.history.at(-1)?.action === 'Simulate patient mismatch'
      ? { 'Compare 837 and registry': 'held' }
      : { 'Confirm original patient link': 'review' };
  }
  if (claim.stage === 'held' && claim.reason === 'Potential duplicate' && !claim.resolved) {
    return claim.history.at(-1)?.action === 'Simulate missing 837'
      ? { 'Restore earlier 837': 'held' }
      : { 'Resolve hold': 'review', 'Simulate missing 837': 'held', 'Restart demo': 'receipt' };
  }
  let next = transitions[claim.stage];
  if (claim.stage === 'held' && claim.history.at(-1)?.action !== 'Escalate review') {
    next = { 'Resolve hold': 'pricing' };
  } else if (!claim.resolved) {
    if (
      claim.stage === 'eligibility' &&
      ['Eligibility gap', 'Provider unmatched'].includes(claim.reason)
    ) {
      next = { 'Check eligibility': 'held' };
    } else if (claim.stage === 'pricing' && claim.reason === 'Rate missing') {
      next = { 'Price claim': 'held' };
    } else if (claim.stage === 'review' && claim.reason !== 'Manual review') {
      next = { 'Resolve hold': 'review', 'Escalate review': 'held' };
    }
  }
  if (next['Approve claim'] && demoCompanionVisit(claim, claims))
    next = { ...next, 'Simulate patient mismatch': 'held' };
  // Keep an approved reservation visible until the simulated payment reconciles.
  if (
    [
      'initiation',
      'remittance',
      'acknowledgment',
      'replyMismatch',
      'rejected835',
      'reviewed835',
      'settledRejected835',
      'settlement',
      'bankMismatch',
      'bankCorrection',
      'reconciliation',
      'returned',
      'returnReviewed',
    ].includes(claim.stage)
  )
    return next;
  return { ...next, 'Restart demo': 'receipt' };
}

function advance(claim: Claim, action: Command['action'], destination: Claim['stage'] | undefined) {
  if (!destination) {
    claim.status =
      action === 'Mark reviewed' ? 'Reviewed' : action === 'Escalate' ? 'Escalated' : 'In review';
    return;
  }
  const verified = action === demoResolution(claim)?.confirm;
  claim.stage = destination;
  if (destination === 'receipt') {
    claim.run++;
    claim.resolved = false;
    claim.status = 'Pending';
  } else if (action === 'Archive file') {
    claim.status = 'Pending';
  } else if (verified || action === 'Resolve hold' || action === 'Confirm original patient link') {
    claim.resolved = true;
    claim.status = destination === 'pricing' ? 'Pending' : 'In review';
  } else if (destination === 'returnResolved' || destination === 'duplicateClosed') {
    claim.status = 'Reviewed';
    claim.resolved = true;
  } else if (destination === 'review') {
    claim.status = 'In review';
  } else if (
    destination === 'shortfall' ||
    destination === 'returned' ||
    destination === 'returnReviewed' ||
    rejectionStages.includes(destination) ||
    destination === 'replyMismatch' ||
    destination === 'bankMismatch' ||
    destination === 'bankCorrection' ||
    destination === 'held' ||
    destination === 'quarantine' ||
    destination === 'rejected'
  ) {
    claim.status = 'Escalated';
  } else if (
    action === 'Restore funding' ||
    destination === 'approved' ||
    destination === 'settlement' ||
    destination === 'reconciliation'
  ) {
    claim.status = 'Reviewed';
  }
}

export function createPreview(directory: string) {
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const file = join(directory, 'review-history.json');
  const claims = samples();
  const events: Claim['history'][number][] = [];
  function apply(event: Claim['history'][number], persist: boolean) {
    const claim = claims.find((row) => row.id === event.id);
    if (!claim || event.revision !== claim.history.length) return false;
    if (event.assisted && (event.action !== 'Escalate review' || claim.resolved)) return false;
    const expectedReply =
      event.action === 'Simulate unmatched 999'
        ? disputedDelivery(claim)
        : rejectionKind(event.action) ||
            event.action === 'Record 835 rejection review' ||
            event.action === 'Verify replacement 999'
          ? demoDelivery(claim)
          : undefined;
    if (event.replyDelivery !== expectedReply) return false;
    const issue = demoResolution(claim);
    const request = issue && event.action === issue.request;
    const decision = issue && (event.action === issue.confirm || event.action === issue.reject);
    if (persist && request) {
      const input = demoReferenceInput(claim);
      event.snapshot = DemoReferenceSnapshot.parse({
        version: 1,
        claim: claim.id,
        run: claim.run,
        requestRevision: event.revision,
        ...input,
        response: {
          ...input.submitted,
          from: '2026-12-01',
          through: '2026-12-31',
          allowedCents: input.record === 'fee schedule' ? claim.pricedLines[0]?.allowed : null,
        },
      });
    } else if (persist && decision) {
      if (!issue.snapshot) return false;
      event.snapshot = issue.snapshot;
    }
    if (
      event.snapshot &&
      ((!request && !decision) ||
        event.snapshot.claim !== claim.id ||
        event.snapshot.run !== claim.run ||
        (request && event.snapshot.requestRevision !== event.revision))
    )
      return false;
    if (decision && JSON.stringify(event.snapshot) !== JSON.stringify(issue.snapshot)) return false;

    // Old persisted actions can replay without inventing missing evidence.
    // Current submissions always use the live transition checks above.
    let destination = flow(claim, claims)[event.action];
    // Earlier walkthroughs allowed restarting immediately after the return review.
    if (!persist && claim.stage === 'returnReviewed' && event.action === 'Restart demo')
      destination = 'receipt';
    if (!persist && issue) {
      if (event.action === 'Resolve hold') destination = 'pricing';
      if (event.action === 'Restart demo') destination = 'receipt';
      if ((issue.received || issue.missing) && decision)
        destination = event.action === issue.confirm ? 'pricing' : 'held';
    }
    if (!destination && !available(claim).includes(event.action)) return false;
    if (event.action === 'Prepare payment run') {
      const payout = demoPayout(claim);
      if (!payout) return false;
      if (persist) event.payout = payout;
      // Existing walkthroughs predate the payee snapshot. Never backfill their audit entries.
      if (event.payout && JSON.stringify(event.payout) !== JSON.stringify(payout)) return false;
    } else if (event.payout) return false;
    if (event.action === 'Approve claim' || event.action === 'Send remittance') {
      const paid = claim.pricedLines.reduce((sum, l) => sum + l.allowed, 0);
      assertBalanced({
        amount: paid,
        claims: [
          {
            id: claim.id,
            paid,
            billed: claim.lines.reduce((sum, l) => sum + l.billed, 0),
            lines: claim.pricedLines.map((l) => ({
              billed: l.billed,
              paid: l.allowed,
              adjustments: [l.adjustment],
            })),
          },
        ],
      });
    }
    if (persist) {
      writeFileSync(file + '.tmp', JSON.stringify([...events, event]), {
        mode: 0o600,
        flush: true,
      });
      renameSync(file + '.tmp', file);
    }
    events.push(event);
    const before = claim.stage;
    const previousStatus =
      event.generated && event.revision === 0 ? ('Pending' as const) : claim.status;
    const reason = ['Simulate bank return', 'Record return review', 'Resolve bank return'].includes(
      event.action,
    )
      ? 'Payment returned'
      : patientHold(claim) || event.action === 'Simulate patient mismatch'
        ? 'Check patient link'
        : event.action === 'Simulate missing 837' || event.action === 'Restore earlier 837'
          ? 'Check duplicate evidence'
          : claim.reason;
    advance(claim, event.action, destination);
    claim.history.push({
      ...event,
      transition: {
        run: claim.run,
        before,
        previousStatus,
        after: claim.stage,
        status: claim.status,
        reason,
      },
    });
    return true;
  }
  let saved: string;
  try {
    saved = readFileSync(file, 'utf8');
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error;
    saved = '[]';
  }
  for (const event of ReviewEvent.array().parse(JSON.parse(saved))) {
    if (!apply(event, false)) throw new Error('INVALID_PREVIEW_HISTORY');
  }
  // Start untouched escalated fixtures at their actual failed check. Existing
  // histories (including legacy receipt actions) always take precedence.
  for (const c of claims) {
    if (c.history.length || c.status !== 'Escalated') continue;
    const steps: Command['action'][] = [
      'Archive file',
      'Accept interchange',
      'Accept claim',
      'Check eligibility',
    ];
    if (c.reason === 'Potential duplicate') steps.push('Price claim', 'Escalate review');
    for (const action of steps) {
      const revision = c.history.length;
      const at = new Date(Date.parse(c.received + 'T12:00:00Z') + revision * 60000).toISOString();
      if (!apply({ id: c.id, revision, action, at, generated: true }, false))
        throw Error('INVALID_DEMO_FIXTURE');
    }
  }
  return {
    list: () =>
      PreviewQueue.parse(
        claims.map((c) => ({
          ...c,
          ...(c.stage === 'shortfall'
            ? {
                reason: 'Funding shortfall',
                evidence:
                  'The account cannot cover the full payment. Replenish the simulated account and verify funds before approval.',
              }
            : {}),
          ...(['rejected', 'duplicateClosed'].includes(c.stage)
            ? {
                reason: 'Exact duplicate',
                evidence:
                  'The 277CA rejected this duplicate. No payment or 835 is due on this submission.',
              }
            : {}),
          ...(c.stage === 'quarantine'
            ? {
                reason: 'Interchange rejected',
                evidence: 'The TA1 reports an envelope error. Request a corrected interchange.',
              }
            : {}),
          ...(c.stage === 'held' && c.resolved && c.history.at(-1)?.action === 'Escalate review'
            ? {
                reason: 'Manual review',
                evidence:
                  'The previous exception was cleared. A second reviewer must verify the service lines and allowed amounts.',
              }
            : {}),
          ...(c.stage === 'returnResolved'
            ? {
                reason: 'Payment returned',
                evidence:
                  'Finance matched the full return. Net paid is zero. No replacement payment was issued.',
              }
            : {}),
          ...(['returned', 'returnReviewed'].includes(c.stage)
            ? {
                reason: 'Payment returned',
                resolved: false,
                evidence:
                  'Demo Bank returned the full settled amount. Finance must review the original payment and 835 before deciding what happens next.',
              }
            : {}),
          ...(rejectionStages.includes(c.stage)
            ? {
                reason: '835 rejected',
                resolved: false,
                evidence:
                  'FinThrive rejected the original 835. Reconciliation is blocked. The bank transfer is tracked separately.',
              }
            : {}),
          ...(c.stage === 'replyMismatch'
            ? {
                reason: 'Unmatched 999',
                resolved: false,
                evidence:
                  'The inbound 999 references a different delivery. Operations must match a replacement reply to the original 835. Keep the payout reserved.',
              }
            : {}),
          ...(['bankMismatch', 'bankCorrection'].includes(c.stage)
            ? {
                reason: 'Bank amount mismatch',
                resolved: false,
                evidence:
                  'The original bank notice is $10 below the approved amount. Finance must verify a corrected confirmation against the original trace and 835.',
              }
            : {}),
          ...(c.history.at(-1)?.action === 'Simulate missing 837'
            ? {
                reason: 'Check duplicate evidence',
                evidence:
                  'The earlier 837 is unavailable. Approval and payment are paused until Operations verifies both submissions.',
              }
            : {}),
          ...(patientHold(c)
            ? {
                reason: 'Check patient link',
                resolved: false,
                evidence:
                  'The proposed registry link uses shared subscriber coverage. It could belong to another person. Operations must verify the individual before approval or payment.',
              }
            : {}),
          actions: available(c),
          flowActions: Object.keys(flow(c, claims)),
        })),
      ),
    update: (command: Command) => apply({ ...command, at: new Date().toISOString() }, true),
  };
}
