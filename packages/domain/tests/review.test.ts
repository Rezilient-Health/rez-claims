import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { reviewPreflight } from '@rez-claims/domain';
const actorId = randomUUID(),
  employerId = randomUUID(),
  taskId = randomUUID();
const task = {
  id: taskId,
  employerId,
  revision: 3,
  holds: [],
  open: true,
  balanced: true,
  priced: true,
};
const approval = { taskId, revision: 3, action: 'approve_as_priced' };
const port = {
  async verifyBearer(t: string) {
    return t === 'fixture' ? actorId : null;
  },
  async grant() {
    return { actorId, employerId, role: 'reviewer' };
  },
};
const bearer = 'Bearer fixture';
test('review privileges require a verified identity and exact employer and role grant', async () => {
  assert.equal((await reviewPreflight(port, bearer, task, approval)).actorId, actorId);
  for (const auth of [undefined, 'fixture', 'Bearer invalid'])
    await assert.rejects(reviewPreflight(port, auth, task, approval), /UNAUTHENTICATED/);
  for (const wrong of [
    { actorId: randomUUID() },
    { employerId: randomUUID() },
    { role: 'admin' },
    { role: 'payment_approver' },
  ])
    await assert.rejects(
      reviewPreflight(
        {
          ...port,
          async grant() {
            return { ...(await port.grant()), ...wrong };
          },
        },
        bearer,
        task,
        approval,
      ),
      /FORBIDDEN/,
    );
});
test('reject role injection, stale requests, pending policies and unresolved holds', async () => {
  const attempt = (extra: object) => reviewPreflight(port, bearer, task, { ...approval, ...extra });
  await assert.rejects(attempt({ role: 'reviewer' }), /INVALID_REVIEW/);
  await assert.rejects(attempt({ revision: 2 }), /STALE/);
  await assert.rejects(
    attempt({ action: 'deny', reasonCode: 'SAMPLE', evidenceRef: randomUUID() }),
    /DENIAL_POLICY/,
  );
  await assert.rejects(
    attempt({ action: 'override', lineNo: 1, amountCents: 1, reason: ' ' }),
    /INVALID_REVIEW/,
  );
  await assert.rejects(
    attempt({ action: 'override', lineNo: 1, amountCents: 1, reason: 'sample' }),
    /OVERRIDE_RULES/,
  );
  const held = { ...task, holds: ['POTENTIAL_DUPLICATE'] };
  await assert.rejects(reviewPreflight(port, bearer, held, approval), /REVIEW_BLOCKED/);
  await reviewPreflight(port, bearer, held, {
    ...approval,
    action: 'resolve_duplicate',
    reason: 'sample',
    evidenceRef: randomUUID(),
  });
});
