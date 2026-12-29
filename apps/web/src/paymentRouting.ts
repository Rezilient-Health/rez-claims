import { paymentReadiness, type PaymentSetupBoard } from '@rez-claims/contracts';
import type { claimTasks } from './claimTasks.js';

type Tasks = ReturnType<typeof claimTasks>;

// A queue item is derived from the current binding, never a second payment instruction.
// Account scope comes from the authorized board. A Stripe grant covers one claim only.
export function setupHold(board: PaymentSetupBoard, account: string, claim: string) {
  const routes = board.filter((r) => r.account === account);
  if (!routes.length) return;
  const stripe = routes.find((r) => r.stripe?.claim === claim);
  if (stripe?.stripe?.bound) return;
  const active = routes.find((r) => r.current);
  const row =
    stripe ??
    active ??
    routes.find((r) => !r.stripe && r.status !== 'new') ??
    routes.find((r) => !r.stripe);
  if (!row) return;
  const ready = paymentReadiness(row, 'admin');
  const blocked = !ready.available || ready.missing.length > 0;
  const unauthorized = row.stripe && (!row.stripe.enabled || row.stripe.claim !== claim);
  if (row.current && !blocked && !unauthorized) return;
  const finance = !unauthorized && ready.owner === 'finance';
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
export function routeTasks(tasks: Tasks, hold: SetupHold): Tasks {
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
