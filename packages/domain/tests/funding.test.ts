import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { checkFunding, checkEnrolledFunding, compareFundingBatch } from '@rez-claims/domain';

const actorId = randomUUID(),
  employerId = randomUUID(),
  accountId = randomUUID();
const port = {
  async verifyBearer() {
    return actorId;
  },
  async grant() {
    return { actorId, employerId, role: 'payment_approver' };
  },
};
const group = { employerId, accountId, payeeId: randomUUID(), batchId: randomUUID() };
const claim = { ...group, id: randomUUID(), held: false, dueCents: 1100 };
const run = {
  ...group,
  preparedBy: randomUUID(),
  totalCents: 2200,
  claims: [claim, { ...claim, id: randomUUID() }],
};
const account = { employerId, id: accountId, availableCents: 2200 };
const scope: Parameters<typeof checkEnrolledFunding>[2]['scope'] = {
  organization: 'SYN-ORG',
  group: 'SYN-G',
  plan: 'SYN-P',
  contract: 'SYN-C',
  location: 'SYN-SITE',
  revision: 'SYN-V1',
  enabled: true,
} as const;
const asOf: string = '2026-06-02';
const auth = 'Bearer fixture';

function losingAuthority(change: 'revoked' | 'reassigned') {
  let checks = 0;
  return {
    async verifyBearer() {
      return ++checks === 1 || change === 'revoked' ? actorId : run.preparedBy;
    },
    async grant(id: string) {
      if (checks > 1 && change === 'revoked') return null;
      return { actorId: id, employerId, role: 'payment_approver' };
    },
  };
}

test('funding requires the same authorized approver through the final comparison', async () => {
  for (const availableCents of [2200, 2199]) {
    const balance = { ...account, availableCents };
    await assert.rejects(checkFunding(losingAuthority('revoked'), auth, run, balance), /FORBIDDEN/);
    await assert.rejects(checkFunding(losingAuthority('reassigned'), auth, run, balance), /APPROVER_CHANGED/);
  }
});

test('padded grouping keys cannot create a second identity for the same funding group', async () => {
  for (const key of ['accountId', 'payeeId', 'batchId'] as const) {
    const patch = { [key]: run[key] + ' ' };
    const proposal = { ...run, ...patch, claims: run.claims.map(c => ({ ...c, ...patch })) };
    await assert.rejects(checkFunding(port, auth, proposal, { ...account, id: proposal.accountId }), /SCOPE_MISMATCH/);
  }
});

test('exact funding or full wait, without partial payment', async () => {
  assert.deepEqual(await checkFunding(port, auth, run, account), {
    result: 'FUNDS_AVAILABLE',
    shortfallCents: 0,
  });
  assert.deepEqual(await checkFunding(port, auth, run, { ...account, availableCents: 2199 }), {
    result: 'AWAITING_FUNDS',
    shortfallCents: 1,
  });
});
test('a funding comparison requires a valid preparer identity even when funds are short', async () => {
  for (const preparedBy of ['unknown', ' ' + run.preparedBy, actorId.toUpperCase()]) {
    await assert.rejects(checkFunding(port, auth, {...run, preparedBy}, {...account, availableCents:0}),
      /SEPARATE_APPROVER_REQUIRED/);
  }
});

test('prohibit self-approval, mixed runs, held claims, repeated claims and tampered totals', async () => {
  await assert.rejects(
    checkFunding(port, auth, { ...run, preparedBy: actorId.toUpperCase() }, account),
    /SEPARATE_APPROVER/,
  );
  await assert.rejects(
    checkFunding(port, auth, { ...run, totalCents: 1100 }, account),
    /RUN_BALANCE/,
  );
  await assert.rejects(
    checkFunding(port, auth, run, { ...account, id: randomUUID() }),
    /SCOPE_MISMATCH/,
  );
  await assert.rejects(checkFunding(port, undefined, run, account), /UNAUTHENTICATED/);
  for (const wrong of [
    { id: claim.id },
    { held: true },
    { accountId: randomUUID() },
    { batchId: randomUUID() },
    { payeeId: randomUUID() },
    { employerId: randomUUID() },
    { dueCents: 0 },
  ]) {
    await assert.rejects(
      checkFunding(
        port,
        auth,
        { ...run, claims: [claim, { ...run.claims[1]!, ...wrong }] },
        account,
      ),
      /MIXED_PAYMENT_GROUP|INELIGIBLE_PAYMENT/,
    );
  }
});

test('each run member needs its own current enrollment and approved amount even at shortfall', async () => {
  const proposal = {
    ...run,
    scope,
    asOf,
    enrollmentRevision: 'SYN-E2',
    mapping: 'SYN-M1',
    directoryRevision: 'SYN-V1',
  };
  const enrollment = {
    owner: 'Finance',
    reason: 'Review funding group',
    paymentAllowed: false,
    scope,
    asOf,
    enrollmentRevision: 'SYN-E2',
    mapping: 'SYN-M1',
    revision: 'SYN-V1',
    payee: run.payeeId,
  } as const;
  const snapshot = {
    ...group,
    scope,
    claimId: run.claims[1]!.id,
    held: false,
    consumed: false,
    approvedCents: 1100,
    preparedBy: run.preparedBy,
    enrollment,
  };
  const rows = new Map(run.claims.map((c) => [c.id, { ...snapshot, claimId: c.id }]));
  for (const change of ['revoked', 'reassigned'] as const) {
    await assert.rejects(
      checkEnrolledFunding(losingAuthority(change), auth, proposal, account, rows),
      change === 'revoked' ? /FORBIDDEN/ : /APPROVER_CHANGED/,
    );
  }
  for (const patch of [{ mapping: ' ' }, { enrollmentRevision: 'unversioned' }, { owner: 'Reviewer' }]) {
    const invalid = structuredClone(rows);
    for (const row of invalid.values()) Object.assign(row.enrollment, patch);
    await assert.rejects(
      checkEnrolledFunding(port, auth, { ...proposal, ...patch }, account, invalid),
      /ENROLLMENT_RECHECK_REQUIRED/,
    );
  }
  const check = (balance = 2200) =>
    checkEnrolledFunding(port, auth, proposal, { ...account, availableCents: balance }, rows);
  assert.deepEqual(await check(), {
    result: 'FUNDS_AVAILABLE',
    shortfallCents: 0,
    paymentAllowed: false,
  });
  assert.deepEqual(await check(2199), {
    result: 'AWAITING_FUNDS',
    shortfallCents: 1,
    paymentAllowed: false,
  });
  const id = run.claims[1]!.id;
  for (const patch of [
    { scope: { ...scope, location: 'SYN-OTHER' } },
    { approvedCents: 1099 },
    { claimId: run.claims[0]!.id },
    { held: true },
    { consumed: true },
    { accountId: randomUUID() },
    { preparedBy: actorId },
    { batchId: randomUUID() },
  ]) {
    rows.set(id, { ...snapshot, ...patch });
    await assert.rejects(check(), /FUNDING_EVIDENCE_MISMATCH/);
  }
  for (const field of ['revision', 'mapping', 'payee', 'enrollmentRevision']) {
    rows.set(id, { ...snapshot, enrollment: { ...enrollment, [field]: 'SYN-STALE' } });
    await assert.rejects(check(0), /ENROLLMENT_RECHECK_REQUIRED/);
  }
  for (const field of ['organization', 'group', 'plan', 'contract', 'location', 'revision']) {
    const foreign = { ...scope, [field]: 'SYN-OTHER' };
    rows.set(id, { ...snapshot, enrollment: { ...enrollment, scope: foreign } });
    await assert.rejects(check(), /ENROLLMENT_RECHECK_REQUIRED/);
  }
  rows.set(id, { ...snapshot, enrollment: { ...enrollment, asOf: '2026-06-01' } });
  await assert.rejects(check(0), /ENROLLMENT_RECHECK_REQUIRED/);
  rows.delete(id);
  await assert.rejects(check(), /FUNDING_EVIDENCE_MISMATCH/);
});

test('compare an entire batch without reusing a balance, claim or approval', async () => {
  const approvals = new Map<
    string,
    Parameters<typeof checkEnrolledFunding>[4] extends ReadonlyMap<string, infer T> ? T : never
  >();
  function proposal(
    payeeId: string,
    accountId: string,
    totalCents: number,
  ): Parameters<typeof checkEnrolledFunding>[2] {
    const id = randomUUID();
    const common = { ...group, payeeId, accountId, scope, asOf };
    const mapping = 'SYN-M-' + payeeId;
    const enrollment = {
      owner: 'Finance',
      reason: 'Review funding group',
      paymentAllowed: false,
      scope,
      asOf,
      revision: scope.revision,
      mapping,
      payee: payeeId,
      enrollmentRevision: 'SYN-E1',
    } as const;
    approvals.set(id, {
      ...common,
      claimId: id,
      held: false,
      consumed: false,
      approvedCents: totalCents,
      preparedBy: run.preparedBy,
      enrollment,
    });
    return {
      ...common,
      totalCents,
      claims: [{ ...common, id, held: false, dueCents: totalCents }],
      preparedBy: run.preparedBy,
      mapping,
      directoryRevision: enrollment.revision,
      enrollmentRevision: enrollment.enrollmentRevision,
    };
  }
  const other = randomUUID();
  const a = proposal('A', accountId, 1250),
    b = proposal('B', accountId, 1100),
    c = proposal('A', other, 300);
  const batch = {
    employerId,
    batchId: group.batchId,
    groups: [a, b, c],
    balances: [account, { ...account, id: other, availableCents: 900 }],
    approvals,
  };
  const compare = (patch: Partial<typeof batch> = {}) =>
    compareFundingBatch(port, auth, { ...batch, ...patch });
  assert.deepEqual(await compare(), {
    result: 'AWAITING_FUNDS',
    paymentAllowed: false,
    positions: [
      { accountId, availableCents: 2200, requiredCents: 2350, shortfallCents: 150 },
      { accountId: other, availableCents: 900, requiredCents: 300, shortfallCents: 0 },
    ],
  });
  assert.equal(
    (await compare({ balances: [{ ...account, availableCents: 2350 }, batch.balances[1]!] }))
      .result,
    'FUNDS_AVAILABLE',
  );
  for (const field of ['organization', 'group'] as const) {
    const foreign = structuredClone(batch);
    const member = foreign.groups[1]!;
    member.scope = { ...member.scope, [field]: 'SYN-OTHER' };
    const approval = foreign.approvals.get(member.claims[0]!.id)!;
    approval.scope = member.scope;
    Object.assign(approval.enrollment, { scope: member.scope });
    await assert.rejects(compare(foreign), /MIXED_PAYMENT_GROUP/);
  }
  // Two payees can each look current in isolation but cite incompatible directories.
  const divergent = structuredClone(batch);
  const second = divergent.groups[1]!;
  const evidence = divergent.approvals.get(second.claims[0]!.id)!;
  second.directoryRevision = 'SYN-OTHER';
  second.scope = { ...second.scope, revision: second.directoryRevision };
  evidence.scope = second.scope;
  Object.assign(evidence.enrollment, { scope: second.scope, revision: second.directoryRevision });
  await assert.rejects(compare(divergent), /ENROLLMENT_RECHECK_REQUIRED/);
  // A different site has its own independent directory.
  second.scope.location = 'SYN-OTHER-SITE';
  assert.equal((await compare(divergent)).result, 'AWAITING_FUNDS');
  const mixed = structuredClone(batch);
  const otherRun = mixed.groups[2]!;
  const otherApproval = mixed.approvals.get(otherRun.claims[0]!.id)!;
  otherRun.enrollmentRevision = 'SYN-E2';
  Object.assign(otherApproval.enrollment, { enrollmentRevision: 'SYN-E2' });
  await assert.rejects(compare(mixed), /ENROLLMENT_RECHECK_REQUIRED/);
  const stale = structuredClone(batch);
  const yesterday = stale.groups[1]!;
  yesterday.asOf = '2026-06-01';
  Object.assign(stale.approvals.get(yesterday.claims[0]!.id)!.enrollment, { asOf: yesterday.asOf });
  await assert.rejects(compare(stale), /MIXED_PAYMENT_GROUP/);
  await assert.rejects(compare({ groups: [b, c] }), /INCOMPLETE_BATCH/);
  // Two independently enrolled billing mappings can name the same payee.
  // Do not count them as separate runs or combine them without authority.
  const split = structuredClone(batch);
  const sameRecipient = split.groups[1]!;
  sameRecipient.payeeId = a.payeeId;
  const claim = sameRecipient.claims[0]!;
  const approval = split.approvals.get(claim.id)!;
  Object.assign(claim, { payeeId: a.payeeId });
  Object.assign(approval.enrollment, { payee: a.payeeId });
  assert.notEqual(sameRecipient.mapping, a.mapping);
  for (const availableCents of [0, 2350]) {
    split.balances[0]!.availableCents = availableCents;
    await assert.rejects(compare(split), /SPLIT_PAYMENT_GROUP/);
    await assert.rejects(compare({ ...split, groups: [...split.groups].reverse() }), /SPLIT_PAYMENT_GROUP/);
  }
  await assert.rejects(compare({ groups: [a, a, c] }), /SPLIT_PAYMENT_GROUP/);
  await assert.rejects(
    compare({ balances: [...batch.balances, account] }),
    /INVALID_BATCH_ACCOUNT/,
  );
  await assert.rejects(
    compare({ groups: [a, { ...b, batchId: randomUUID() }, c] }),
    /MIXED_PAYMENT_GROUP/,
  );
  await assert.rejects(
    compare({ groups: [a, { ...b, preparedBy: actorId }, c] }),
    /SEPARATE_APPROVER/,
  );
  await assert.rejects(
    compare({ groups: [a, { ...b, claims: [{ ...b.claims[0]!, id: a.claims[0]!.id }] }, c] }),
    /FUNDING_EVIDENCE_MISMATCH/,
  );
  const caller = structuredClone(batch);
  const pending = compareFundingBatch(port, auth, caller);
  caller.balances[0]!.availableCents = 5000;
  assert.equal((await pending).result, 'AWAITING_FUNDS');
  let count = 0;
  await assert.rejects(
    compareFundingBatch(
      {
        verifyBearer: async () => (count++ ? randomUUID() : actorId),
        grant: async (id) => ({ actorId: id, employerId, role: 'payment_approver' }),
      },
      auth,
      batch,
    ),
    /APPROVER_CHANGED/,
  );
});
