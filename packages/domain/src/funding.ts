import { PayeeEnrollment, PayeeScope, RoleGrant } from '@rez-claims/contracts';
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

async function confirmApprover(
  port: Parameters<typeof requireGrant>[0],
  bearer: string | undefined,
  employerId: string,
  actorId: string,
) {
  const current = await requireGrant(port, bearer, employerId, 'payment_approver');
  if (current.actorId !== actorId) throw Error('APPROVER_CHANGED');
}

// Read-only preflight. Finance must approve grouping and posting rules.
// The future reservation transaction must re-read all balances and recheck these conditions.
export async function checkFunding(
  port: Parameters<typeof requireGrant>[0],
  bearer: string | undefined,
  input: Run,
  balance: { employerId: string; id: string; availableCents: number },
) {
  const run = structuredClone(input);
  const account = structuredClone(balance);
  const actor = await requireGrant(port, bearer, run.employerId, 'payment_approver');
  const result = assess(run, account, actor.actorId);
  await confirmApprover(port, bearer, run.employerId, actor.actorId);
  return result;
}

function assess(run: Run, account: Balance, actorId: string) {
  if (!RoleGrant.shape.actorId.safeParse(run.preparedBy).success || run.preparedBy.toLowerCase() === actorId.toLowerCase())
    throw new Error('SEPARATE_APPROVER_REQUIRED');
  if (
    account.employerId !== run.employerId ||
    account.id !== run.accountId ||
    [run.accountId, run.payeeId, run.batchId].some((id) => !id || id.trim() !== id)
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
      c.id.trim() !== c.id ||
      ids.has(c.id.toLowerCase()) ||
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
    ids.add(c.id.toLowerCase());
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

type EnrollmentReview = ReturnType<typeof import('./payee.js').compareEnrollment>;
type Scope = PayeeEnrollment['scope'];
type FundingSnapshot = {
  // Pinned by the claim approval, independently of the latest directory lookup.
  scope: Scope;
  claimId: string;
  held: boolean;
  consumed: boolean;
  employerId: string;
  accountId: string;
  batchId: string;
  approvedCents: number;
  preparedBy: string;
  enrollment: EnrollmentReview;
};

// Read-only preflight for a single proposed group. The host supplies fresh
// claim evidence independently from the submitted run and the account balance.
export async function checkEnrolledFunding(
  port: Parameters<typeof requireGrant>[0],
  bearer: string | undefined,
  run: Run & {
    scope: Scope;
    asOf: string;
    enrollmentRevision: string;
    mapping: string;
    directoryRevision: string;
  },
  account: Parameters<typeof checkFunding>[3],
  snapshots: ReadonlyMap<string, FundingSnapshot>,
) {
  const proposal = structuredClone(run);
  const evidence = structuredClone(snapshots);
  const balance = structuredClone(account);
  const actor = await requireGrant(port, bearer, proposal.employerId, 'payment_approver');
  const result = enrolled(proposal, balance, evidence, actor.actorId);
  await confirmApprover(port, bearer, proposal.employerId, actor.actorId);
  return result;
}

function enrolled(
  proposal: EnrolledRun,
  balance: Balance,
  evidence: ReadonlyMap<string, FundingSnapshot>,
  actorId: string,
) {
  const result = assess(proposal, balance, actorId);
  const scope = PayeeScope.safeParse(proposal.scope);
  if (
    !scope.success ||
    !PayeeEnrollment.shape.mapping.safeParse(proposal.mapping).success ||
    !PayeeEnrollment.shape.revision.safeParse(proposal.enrollmentRevision).success ||
    scope.data.revision !== proposal.directoryRevision ||
    !PayeeEnrollment.shape.start.safeParse(proposal.asOf).success
  )
    throw Error('ENROLLMENT_RECHECK_REQUIRED');
  const sameScope = (value: Scope) =>
    JSON.stringify(PayeeScope.safeParse(value).data) === JSON.stringify(scope.data);
  if (evidence.size !== proposal.claims.length) throw Error('FUNDING_EVIDENCE_MISMATCH');
  for (const claim of proposal.claims) {
    const current = evidence.get(claim.id);
    if (
      !current ||
      !sameScope(current.scope) ||
      current.claimId !== claim.id ||
      current.held !== false ||
      current.consumed !== false ||
      current.employerId !== claim.employerId ||
      current.batchId !== claim.batchId ||
      current.accountId !== claim.accountId ||
      current.approvedCents !== claim.dueCents ||
      current.preparedBy !== proposal.preparedBy
    )
      throw Error('FUNDING_EVIDENCE_MISMATCH');
    const match = current.enrollment;
    if (
      !match ||
      match.owner !== 'Finance' ||
      match.reason !== 'Review funding group' ||
      !('enrollmentRevision' in match) ||
      !sameScope(match.scope) ||
      match.asOf !== proposal.asOf ||
      match.paymentAllowed !== false ||
      match.enrollmentRevision !== proposal.enrollmentRevision ||
      match.mapping !== proposal.mapping ||
      match.revision !== proposal.directoryRevision ||
      match.payee !== claim.payeeId
    )
      throw Error('ENROLLMENT_RECHECK_REQUIRED');
  }
  return { ...result, paymentAllowed: false as const };
}

// A single employer batch can draw on more than one account. Only compare
// authoritative, complete snapshots. No partial reservation or payee priority.
type EnrolledRun = Parameters<typeof checkEnrolledFunding>[2];
type Balance = Parameters<typeof checkFunding>[3];
export async function compareFundingBatch(
  port: Parameters<typeof requireGrant>[0],
  bearer: string | undefined,
  input: {
    employerId: string;
    batchId: string;
    groups: readonly EnrolledRun[];
    balances: readonly Balance[];
    approvals: ReadonlyMap<string, FundingSnapshot>;
  },
) {
  const { employerId, batchId, groups, balances, approvals } = structuredClone(input);
  const actor = await requireGrant(port, bearer, employerId, 'payment_approver');
  if (!groups.length || !batchId.trim()) throw Error('EMPTY_BATCH');
  const accounts = new Map<string, Balance>();
  for (const account of balances) {
    if (
      account.employerId !== employerId ||
      !account.id.trim() ||
      account.id.trim() !== account.id ||
      accounts.has(account.id.toLowerCase())
    )
      throw Error('INVALID_BATCH_ACCOUNT');
    accounts.set(account.id.toLowerCase(), account);
  }
  const totals = new Map<string, number>();
  const seen = new Set<string>();
  const runs = new Set<string>();
  const directories = new Map<string, string>();
  const versions = new Map<string, string>();
  for (const run of groups) {
    const balance = accounts.get(run.accountId.toLowerCase());
    if (
      !balance ||
      balance.id !== run.accountId ||
      run.employerId !== employerId ||
      run.batchId !== batchId
    )
      throw Error('MIXED_PAYMENT_GROUP');
    // The employer and approval batch are fixed above. A different
    // directory mapping cannot authorize another run to the same recipient.
    const key = JSON.stringify([run.accountId, run.payeeId]);
    if (runs.has(key)) throw Error('SPLIT_PAYMENT_GROUP');
    runs.add(key);
    const rows = new Map<string, FundingSnapshot>();
    for (const claim of run.claims) {
      const id = claim.id.toLowerCase();
      const approved = approvals.get(claim.id);
      if (seen.has(id) || !approved) throw Error('FUNDING_EVIDENCE_MISMATCH');
      seen.add(id);
      rows.set(claim.id, approved);
    }
    enrolled(run, balance, rows, actor.actorId);
    // The same enrollment stream can draw from separate accounts, but all
    // groups must see one current recipient and revision on the comparison day.
    const { organization, group, contract, plan, location } = run.scope;
    const first = groups[0]!;
    if (
      organization !== first.scope.organization ||
      group !== first.scope.group ||
      run.asOf !== first.asOf
    )
      throw Error('MIXED_PAYMENT_GROUP');
    // A directory revision covers all mappings in the same scoped directory.
    const directory = JSON.stringify([organization, group, contract, plan, location]);
    if (directories.has(directory) && directories.get(directory) !== run.directoryRevision)
      throw Error('ENROLLMENT_RECHECK_REQUIRED');
    directories.set(directory, run.directoryRevision);
    const stream = JSON.stringify([directory, run.mapping]);
    const version = JSON.stringify([run.payeeId, run.directoryRevision, run.enrollmentRevision]);
    if (versions.has(stream) && versions.get(stream) !== version)
      throw Error('ENROLLMENT_RECHECK_REQUIRED');
    versions.set(stream, version);
    const total = (totals.get(run.accountId) ?? 0) + run.totalCents;
    if (!Number.isSafeInteger(total)) throw Error('INVALID_FUNDING_AMOUNT');
    totals.set(run.accountId, total);
  }
  if (approvals.size !== seen.size || accounts.size !== totals.size)
    throw Error('INCOMPLETE_BATCH');
  await confirmApprover(port, bearer, employerId, actor.actorId);
  const positions = balances.map(({ id, availableCents }) => {
    const requiredCents = totals.get(id)!;
    return {
      accountId: id,
      availableCents,
      requiredCents,
      shortfallCents: Math.max(0, requiredCents - availableCents),
    };
  });
  return {
    result: positions.some((p) => p.shortfallCents > 0) ? 'AWAITING_FUNDS' : 'FUNDS_AVAILABLE',
    positions,
    paymentAllowed: false,
  } as const;
}
