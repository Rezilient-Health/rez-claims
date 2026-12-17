import { requireGrant } from './reviewPolicy.js';
type Run = {
  preparedBy: string;
  employerId: string;
  accountId: string;
  payeeId: string;
  batchId: string;
  totalCents: number;
  claims: readonly {
    id: string;
    employerId: string;
    accountId: string;
    payeeId: string;
    batchId: string;
    held: boolean;
    dueCents: number;
  }[];
};

// Read-only preflight. Finance must approve grouping and posting rules.
// The future reservation transaction must re-read all balances and recheck these conditions.
export async function checkFunding(
  port: Parameters<typeof requireGrant>[0],
  bearer: string | undefined,
  run: Run,
  account: { employerId: string; id: string; availableCents: number },
) {
  const actor = await requireGrant(port, bearer, run.employerId, 'payment_approver');
  if (!run.preparedBy.trim() || run.preparedBy.trim().toLowerCase() === actor.actorId.toLowerCase())
    throw new Error('SEPARATE_APPROVER_REQUIRED');
  if (
    account.employerId !== run.employerId ||
    account.id !== run.accountId ||
    !run.accountId.trim() ||
    !run.payeeId.trim() ||
    !run.batchId.trim()
  )
    throw new Error('FUNDING_SCOPE_MISMATCH');
  if (
    !Number.isSafeInteger(account.availableCents) ||
    account.availableCents < 0 ||
    !Number.isSafeInteger(run.totalCents) ||
    run.totalCents <= 0
  )
    throw new Error('INVALID_FUNDING_AMOUNT');
  const ids = new Set<string>();
  let sum = 0n;
  for (const c of run.claims) {
    if (
      !c.id.trim() ||
      ids.has(c.id) ||
      c.held !== false ||
      !Number.isSafeInteger(c.dueCents) ||
      c.dueCents <= 0
    )
      throw new Error('INELIGIBLE_PAYMENT');
    if (
      c.employerId !== run.employerId ||
      c.accountId !== run.accountId ||
      c.payeeId !== run.payeeId ||
      c.batchId !== run.batchId
    )
      throw new Error('MIXED_PAYMENT_GROUP');
    ids.add(c.id);
    sum += BigInt(c.dueCents);
  }
  if (sum !== BigInt(run.totalCents)) throw new Error('RUN_BALANCE_ERROR');
  if (run.totalCents > account.availableCents)
    return {
      result: 'AWAITING_FUNDS',
      shortfallCents: run.totalCents - account.availableCents,
    } as const;
  return { result: 'FUNDS_AVAILABLE', shortfallCents: 0 } as const;
}
