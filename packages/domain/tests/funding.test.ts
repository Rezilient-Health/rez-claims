import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { checkFunding } from '@rez-claims/domain';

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
const auth = 'Bearer fixture';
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
