import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { reviewIdentity } from '@rez-claims/domain';

const request = {
  patientId: randomUUID(),
  authority: 'SYN-TEST',
  revision: '0'.repeat(64),
  serviceDate: '2026-04-11',
};
const candidate = { reference: 'SYN-MPI-A', start: '2026-04-11', end: '2026-04-11' };
const evidence = { ...request, candidates: [candidate] };

test('identity checks default off and never send claim, subscriber or eligibility fields', async () => {
  let calls = 0;
  const reader = {
    read: async () => {
      calls++;
      return evidence;
    },
  };
  assert.equal((await reviewIdentity(request)).status, 'disconnected');
  assert.equal((await reviewIdentity(null, reader)).status, 'authority required');
  for (const extra of [
    { subscriberId: 'SYN-SUB-901' },
    { claimId: randomUUID() },
    { eligibilityId: 'SYN-E' },
  ])
    assert.equal(
      (await reviewIdentity({ ...request, ...extra }, reader)).status,
      'invalid request',
    );
  assert.equal(calls, 0);
  assert.deepEqual(await reviewIdentity(request, reader), {
    status: 'manual review',
    candidate,
    request,
  });
});
test('conflicting, stale or unavailable MPI evidence never yields a reference', async () => {
  for (const change of [
    { patientId: randomUUID() },
    { authority: 'SYN-OTHER' },
    { revision: '1'.repeat(64) },
    { serviceDate: '2026-04-10' },
  ]) {
    assert.deepEqual(
      await reviewIdentity(request, { read: async () => ({ ...evidence, ...change }) }),
      { status: 'scope mismatch' },
    );
  }
  assert.deepEqual(
    await reviewIdentity(request, {
      read: async () => ({ ...evidence, candidates: [candidate, candidate] }),
    }),
    { status: 'ambiguous' },
  );
  assert.deepEqual(
    await reviewIdentity(request, {
      read: async () => ({
        ...evidence,
        candidates: [{ ...candidate, start: '2026-01-01', end: '2026-04-10' }],
      }),
    }),
    { status: 'no dated candidate' },
  );
  assert.deepEqual(
    await reviewIdentity(request, { read: async () => ({ ...evidence, payer: 'SYN-P' }) }),
    { status: 'invalid evidence' },
  );
  assert.deepEqual(
    await reviewIdentity(request, {
      read: async () => {
        throw Error('private');
      },
    }),
    { status: 'unavailable' },
  );
});
