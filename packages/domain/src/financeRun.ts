// A Finance selection is independent of the 837 envelope. These are internal
// references from verified records. No bank details or transfer credentials.
export type FinanceMember = {
  claim: string;
  revision: number;
  approval: string;
  employer: string;
  payer: string;
  account: string;
  currency: string;
  connector: string;
  payee: string;
  destination: string;
  cents: number;
  eligible: boolean;
};

export type FinancePosition = Pick<
  FinanceMember,
  'employer' | 'payer' | 'account' | 'currency' | 'connector'
> & {
  clearedCents: number;
  obligatedCents: number;
  limitCents: number;
};

const scope = ['employer', 'payer', 'account', 'currency', 'connector'] as const;
const identifiers = [...scope, 'claim', 'approval', 'payee', 'destination'] as const;
const amount = (n: number) => Number.isSafeInteger(n) && n >= 0;

// Server supplies the current position and rows after locking the funding
// account. A prior preview is never a grant to reserve or release.
export function previewFinanceRun(rows: readonly FinanceMember[], position: FinancePosition) {
  if (
    !rows.length ||
    position.currency !== 'USD' ||
    ![position.clearedCents, position.obligatedCents, position.limitCents].every(amount) ||
    !position.limitCents
  )
    throw Error('INVALID_RUN_POSITION');
  const claims = new Set<string>();
  const approvals = new Set<string>();
  const destinations = new Map<string, string>();
  let totalCents = 0;
  const members = rows
    .map((row) => {
      if (
        row.eligible !== true ||
        !amount(row.revision) ||
        !amount(row.cents) ||
        !row.cents ||
        identifiers.some(
          (k) => typeof row[k] !== 'string' || !row[k] || row[k].trim() !== row[k],
        ) ||
        scope.some((k) => row[k] !== position[k])
      )
        throw Error('INELIGIBLE_FINANCE_MEMBER');
      const claim = row.claim.toLowerCase(),
        approval = row.approval.toLowerCase();
      if (claims.has(claim) || approvals.has(approval)) throw Error('DUPLICATE_FINANCE_MEMBER');
      claims.add(claim);
      approvals.add(approval);
      if (destinations.has(row.payee) && destinations.get(row.payee) !== row.destination)
        throw Error('PAYEE_DESTINATION_CHANGED');
      destinations.set(row.payee, row.destination);
      totalCents += row.cents;
      if (!amount(totalCents)) throw Error('INVALID_RUN_TOTAL');
      return Object.freeze({
        claim: row.claim,
        revision: row.revision,
        approval: row.approval,
        employer: row.employer,
        payer: row.payer,
        account: row.account,
        currency: row.currency,
        connector: row.connector,
        payee: row.payee,
        destination: row.destination,
        cents: row.cents,
      });
    })
    .sort((a, b) => (a.claim < b.claim ? -1 : 1));
  const availableCents = position.clearedCents - position.obligatedCents;
  const projectedCents = availableCents - totalCents;
  if (!Number.isSafeInteger(projectedCents)) throw Error('INVALID_RUN_TOTAL');
  const manifest = Object.freeze({
    members: Object.freeze(members),
    totalCents,
    limitCents: position.limitCents,
  });
  return {
    manifest,
    availableCents,
    projectedCents,
    shortfallCents: Math.max(0, -projectedCents),
    exceedsLimit: totalCents > position.limitCents,
  };
}

export type FinanceManifest = ReturnType<typeof previewFinanceRun>['manifest'];

export function verifyFinanceReservation(
  reviewed: FinanceManifest,
  rows: readonly FinanceMember[],
  position: FinancePosition,
) {
  const current = previewFinanceRun(rows, position);
  // JSONB does not preserve object key order. Compare only the frozen terms.
  const { manifest } = current;
  if (
    reviewed.totalCents !== manifest.totalCents ||
    reviewed.limitCents !== manifest.limitCents ||
    reviewed.members.length !== manifest.members.length ||
    manifest.members.some((row, i) => {
      const prior = reviewed.members[i];
      return (
        !prior ||
        prior.cents !== row.cents ||
        prior.revision !== row.revision ||
        identifiers.some((key) => prior[key] !== row[key])
      );
    })
  )
    throw Error('FINANCE_REVIEW_CHANGED');
  if (current.exceedsLimit) throw Error('FINANCE_LIMIT_EXCEEDED');
  if (current.shortfallCents) throw Error('SHORTFALL');
  return current.manifest;
}

type Outcome = 'reserved' | 'unknown' | 'rejected' | 'pending' | 'settled' | 'returned';
type Instruction = {
  claim: string;
  cents: number;
  // Each individual instruction uses the original claim ID as client reference.
  reference: string;
  bankReference?: string;
  outcome: Outcome;
};

const followUp = {
  reserved: 'Review payout',
  unknown: 'Look up the original instruction',
  rejected: 'Investigate the rejection',
  pending: 'Verify settlement',
  settled: 'Check remittance and posting',
  returned: 'Review the return',
} as const;

// Read model only. No result from this function is a dispatch instruction.
// Failed and ambiguous instructions remain visible against the initial control total.
export function financeRunOutcomes(manifest: FinanceManifest, results: readonly Instruction[]) {
  const balances = { reserved: 0, unknown: 0, rejected: 0, pending: 0, settled: 0, returned: 0 };
  const refs = new Set<string>();
  const byClaim = new Map(results.map((row) => [row.claim, row]));
  if (
    byClaim.size !== results.length ||
    results.length !== manifest.members.length ||
    !results.length
  )
    throw Error('INCOMPLETE_RUN_RESULTS');
  const items = manifest.members.map((member) => {
    const row = byClaim.get(member.claim);
    if (
      !row ||
      row.cents !== member.cents ||
      row.reference !== member.claim ||
      !amount(row.cents) ||
      !row.cents ||
      !Object.hasOwn(followUp, row.outcome)
    )
      throw Error('RUN_RESULT_MISMATCH');
    byClaim.delete(member.claim);
    if (row.outcome === 'unknown' || row.outcome === 'reserved') {
      if (row.bankReference !== undefined) throw Error('RUN_RESULT_MISMATCH');
    } else {
      const ref = row.bankReference;
      if (!ref || ref.trim() !== ref || refs.has(ref.toLowerCase()))
        throw Error('INVALID_RUN_REFERENCE');
      refs.add(ref.toLowerCase());
    }
    balances[row.outcome] += row.cents;
    return { ...row, next: followUp[row.outcome] };
  });
  if (
    byClaim.size ||
    !amount(manifest.totalCents) ||
    Object.values(balances).reduce((n, v) => n + v, 0) !== manifest.totalCents
  )
    throw Error('RUN_TOTAL_MISMATCH');
  return { items, balances };
}
