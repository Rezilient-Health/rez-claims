import { demoPayout, rejectionKind } from '@rez-claims/contracts';
import type { Claim, DemoStage } from '@rez-claims/contracts';

export const money = (cents: number) =>
  '$' +
  Math.trunc(cents / 100).toLocaleString('en-US') +
  '.' +
  String(cents % 100).padStart(2, '0');
export const trace = (c: Claim, run = c.run) => 'DEMO-' + c.id + '-' + run;
export const settlementReference = (c: Claim, run = c.run) => 'SIM-' + c.id + '-' + run;
export const returnReference = (c: Claim, run = c.run) => 'RETURN-' + c.id + '-' + run;
export function totals(c: Claim) {
  return c.pricedLines.reduce(
    (sum, l) => ({
      billed: sum.billed + l.billed,
      allowed: sum.allowed + l.allowed,
      adjustment: sum.adjustment + l.adjustment,
    }),
    { billed: 0, allowed: 0, adjustment: 0 },
  );
}

const labels: Record<DemoStage, string> = {
  receipt: '837 received',
  gateway: 'Technical validation',
  intake: 'Claim intake',
  eligibility: 'Eligibility & provider',
  pricing: 'Line pricing',
  review: 'Manual review',
  held: 'Escalated',
  quarantine: 'Quarantined',
  rejected: 'Intake rejected',
  duplicateClosed: 'Duplicate closed',
  approved: 'Claim approved',
  funding: 'Funding check',
  shortfall: 'Awaiting funds',
  approval: 'Payment approval',
  initiation: 'Ready to pay',
  remittance: '835 ready',
  acknowledgment: 'Awaiting 999',
  replyMismatch: '999 mismatch',
  rejected835: '835 rejected',
  reviewed835: 'Rejection reviewed',
  settledRejected835: 'Settled · 835 rejected',
  awaitingCorrection: 'Awaiting 835 correction',
  settlement: 'Awaiting settlement',
  bankMismatch: 'Bank discrepancy',
  bankCorrection: 'Correction received',
  reconciliation: 'Settled',
  returned: 'Bank return',
  returnReviewed: 'Return reviewed',
  returnResolved: 'Bank return resolved',
  complete: 'Reconciled',
};
export const stageLabel = (stage: DemoStage) => labels[stage];
const paymentLabels: Partial<Record<DemoStage, string>> = {
  funding: 'Funding check',
  shortfall: 'Awaiting funds',
  approval: 'Awaiting approval',
  initiation: 'Reserved',
  remittance: 'Initiated',
  acknowledgment: 'Initiated',
  replyMismatch: 'Operations hold',
  rejected835: 'Initiated',
  reviewed835: 'Initiated',
  settledRejected835: 'Settled',
  awaitingCorrection: 'Settled',
  settlement: 'Initiated',
  bankMismatch: 'Finance hold',
  bankCorrection: 'Finance hold',
  reconciliation: 'Settled',
  returned: 'Returned',
  returnReviewed: 'Returned',
  returnResolved: 'Returned',
  complete: 'Reconciled',
};
export const paymentStatus = (c: Claim) => paymentLabels[c.stage] ?? null;
type Document = {
  kind: 'TA1' | '999' | '277CA' | '835';
  status: string;
  run: number;
  at: string;
  rejection?: { kind: 'TA1' | '999'; delivery: string; at: string; reviewedAt?: string };
  disputed?: string;
  verified?: string;
  settledAt?: string;
  reconciledAt?: string;
  returnedAt?: string;
  reviewedAt?: string;
  resolvedAt?: string;
};
export function documents(c: Claim) {
  let run = 1;
  const result: Document[] = [];
  for (const { action, at, replyDelivery } of c.history) {
    if (action === 'Restart demo' || action === 'Resubmit correction') run++;
    if (action === 'Reject interchange') result.push({ kind: 'TA1', status: 'Rejected', run, at });
    if (action === 'Accept interchange') result.push({ kind: '999', status: 'Accepted', run, at });
    if (action === 'Accept claim' || action === 'Reject exact duplicate')
      result.push({
        kind: '277CA',
        status: action === 'Accept claim' ? 'Accepted' : 'Rejected',
        run,
        at,
      });
    if (action === 'Send remittance') result.push({ kind: '835', status: 'Sent', run, at });
    const remit = result.at(-1);
    if (remit?.kind !== '835' || remit.run !== run) continue;
    if (action === 'Confirm settlement' || action === 'Confirm corrected settlement')
      remit.settledAt = at;
    if (action === 'Reconcile payment') remit.reconciledAt = at;
    if (action === 'Simulate bank return') remit.returnedAt = at;
    if (action === 'Record return review') remit.reviewedAt = at;
    if (action === 'Resolve bank return') remit.resolvedAt = at;
    const kind = rejectionKind(action);
    if (kind && replyDelivery) {
      remit.status = kind + ' rejected';
      remit.rejection = { kind, delivery: replyDelivery, at };
    }
    if (action === 'Record 835 rejection review' && remit.rejection) {
      remit.rejection.reviewedAt = at;
      remit.status = remit.rejection.kind + ' rejected · Reviewed';
    }
    if (action === 'Simulate unmatched 999' && replyDelivery) {
      remit.status = 'Unmatched 999';
      remit.disputed = replyDelivery;
    }
    if (action === 'Match 999' || action === 'Verify replacement 999') {
      remit.status = 'Acknowledged';
      if (replyDelivery) remit.verified = replyDelivery;
    }
  }
  return result;
}

export function reviewKey(claim: Claim, kind = '837', run = claim.run) {
  return [claim.id, run, kind].join('-');
}
export function reviewUrl(claim: Claim, kind = '837') {
  const view = kind === '837' ? 'received' : 'outbound';
  return (
    '/demo/pipeline?' +
    new URLSearchParams({ view, claim: claim.id, review: reviewKey(claim, kind) })
  );
}

export function paymentRoute(claim: Claim, run = claim.run) {
  return claim.history.find((e) => e.payout?.run === run)?.payout ?? demoPayout(claim, run);
}

// Review records the investigation. Only an approved correction process can clear a rejection.
export function outstanding835s(claims: Claim[]) {
  const holds = new Map<string, ReturnType<typeof documents>[number]>();
  for (const claim of claims) {
    for (const doc of documents(claim)) {
      if (doc.kind === '835' && doc.rejection) holds.set(reviewKey(claim, '835', doc.run), doc);
    }
  }
  return holds;
}
