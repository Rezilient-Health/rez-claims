import type { Claim } from '@rez-claims/contracts';

export const holdAreas = ['Funding', '835 response', 'Bank settlement', 'Bank return'] as const;
type Hold = {
  area: (typeof holdAreas)[number];
  team: string;
  task: string;
  impact: string;
  parallel?: string;
};
const rejected = {
  area: '835 response',
  team: 'Operations',
  task: 'Review 835 rejection',
} as const;
const holds: Partial<Record<Claim['stage'], Hold>> = {
  shortfall: {
    area: 'Funding',
    team: 'WakeMed funding team',
    task: 'Replenish account',
    impact:
      'No funds reserved. Repeat the funding check before approval. No payment or 835 has been sent.',
  },
  replyMismatch: {
    area: '835 response',
    team: 'Operations',
    task: 'Match 835 delivery',
    impact:
      'The payment was initiated. Verify the replacement reply against the original delivery before confirming settlement.',
  },
  rejected835: {
    ...rejected,
    impact: 'The original transfer is in progress. Reconciliation is blocked.',
    parallel: 'Demo Bank can confirm settlement independently.',
  },
  settledRejected835: {
    ...rejected,
    impact:
      'The provider payment settled. Reconciliation remains blocked. Do not repeat the payment.',
  },
  reviewed835: {
    area: '835 response',
    team: 'Demo Bank',
    task: 'Confirm settlement',
    impact: 'Operations reviewed the rejection. Confirm only the original transfer.',
    parallel: 'Operations still needs correction instructions from FinThrive.',
  },
  awaitingCorrection: {
    area: '835 response',
    team: 'Operations',
    task: 'Await correction instructions',
    impact:
      'The original payment settled. Reconciliation remains blocked until FinThrive confirms how to correct the 835.',
  },
  bankMismatch: {
    area: 'Bank settlement',
    team: 'Finance',
    task: 'Verify settlement',
    impact:
      'The 835 was acknowledged. Keep funds reserved and request a corrected bank confirmation.',
  },
  bankCorrection: {
    area: 'Bank settlement',
    team: 'Finance',
    task: 'Verify corrected settlement',
    impact:
      'Compare the corrected notice against the approved amount and original trace. Keep the acknowledged 835.',
  },
  returned: {
    area: 'Bank return',
    team: 'Finance',
    task: 'Check returned funds',
    impact:
      'The bank returned the settled amount. Net paid is zero. The original 835 remains acknowledged.',
  },
  returnReviewed: {
    area: 'Bank return',
    team: 'Finance',
    task: 'Resolve bank return',
    impact:
      'Match the return against the original payment and close the case unpaid. No replacement transfer is authorized.',
  },
};
export function paymentHold(c: Pick<Claim, 'status' | 'stage'>) {
  return c.status === 'Escalated' ? holds[c.stage] : undefined;
}
