import { paymentBlocker, type PaymentSetupBoard } from '@rez-claims/contracts';
import type { claimTasks } from './claimTasks.js';

type Tasks = ReturnType<typeof claimTasks>;

// A queue item is derived from the current binding, never a second payment instruction.
// Account scope comes from the authorized board. A Stripe grant covers one claim only.
export function setupHold(board: PaymentSetupBoard, account: string, claim: string) {
  const hold = paymentBlocker(board, account, claim);
  if (!hold) return;
  const { row, blocked, unauthorized, finance } = hold;
  if (!row) return {
    title: 'Check payer mapping', owner: 'Integration', connection: null, claim,
    payer: 'Payer mapping required', provider: 'No matching connection',
    reason: 'Verify the organization and funding route before setup. Do not use another payer’s account.',
    url: '/operations?tab=Settings&section=onboarding&view=Integration',
  };
  const title = unauthorized
    ? 'Review payment routing'
    : blocked || row.status === 'failed'
      ? 'Restore payment connection'
      : finance
        ? 'Verify payment setup'
        : row.status === 'verified'
          ? 'Activate verified connection'
          : row.status === 'connected'
            ? 'Test payment connection'
            : 'Configure payment connection';
  const reason = unauthorized
    ? 'The selected account is not authorized for this claim.'
    : blocked || row.status === 'failed'
      ? 'The connection is unavailable or a required check failed.'
      : finance
        ? 'The connection passed testing and needs Finance verification.'
        : row.status === 'verified'
          ? 'The connection is verified but has not been selected for payments.'
          : row.status === 'connected'
            ? 'The connection needs a successful test before Finance review.'
            : 'The payment account needs to be connected before funds can be reserved.';
  return {
    title, reason, connection: row.id, claim,
    payer: row.stripe?.payer ?? row.organization,
    provider: row.stripe ? 'Stripe Connect' : 'Test bank',
    owner: finance ? 'Finance' : 'Integration',
    url:
      '/operations?tab=Settings&section=payments&view=' +
      (finance ? 'Finance' : 'Integration') +
      ('&connection=' + row.id + '&holdClaim=' + claim),
  };
}

export type SetupHold = ReturnType<typeof setupHold>;
export function projectedHold(owner?: 'Integration' | 'Finance') {
  if (!owner) return;
  return { owner, title: owner === 'Integration' ? 'Complete payment connection setup' : 'Verify payment setup' };
}
export function routeTasks(tasks: Tasks, hold: SetupHold | ReturnType<typeof projectedHold>): Tasks {
  if (!hold) return tasks;
  return tasks.map((t) =>
    t.stage === 'Payment' &&
    t.team === 'finance' &&
    ['Reserve funds', 'Check funding'].includes(t.title)
      ? {
          ...t,
          team: hold.owner === 'Integration' ? 'admin' : 'finance',
          title: hold.title,
          setup: true,
        }
      : t,
  );
}
