import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { submitReserved } from '@rez-claims/domain';
import { SyntheticBank } from '@rez-claims/integrations';
const payment = { clientReference: randomUUID(), amountCents: 12500 };
const bank = (send: typeof fetch) => new SyntheticBank(9999, 'a'.repeat(64), send);

test('no payout on shortfall or invalid balance and no automatic resubmission after timeout', async () => {
  let availableCents = 12499,
    posts = 0;
  const client = bank(async (url, init) => {
    if (init?.method === 'POST') {
      posts++;
      throw Error('timeout');
    }
    if (String(url).endsWith('funding/')) return Response.json({ currency: 'USD', availableCents });
    return new Response(null, { status: 404 });
  });
  await assert.rejects(submitReserved(client, payment), /AWAITING_FUNDS/);
  availableCents = -1;
  await assert.rejects(submitReserved(client, payment), /INVALID_BALANCE/);
  assert.equal(posts, 0);
  availableCents = 12500;
  await assert.rejects(submitReserved(client, payment), /BANK_OUTCOME_UNKNOWN/);
  assert.equal(posts, 1);
});
test('reject malformed, mismatched or unrecognized bank status and preserve rejection', async () => {
  const valid = { ...payment, state: 'REJECTED', bankReference: randomUUID(), currency: 'USD' };
  const from = (patch: object) => bank(async () => Response.json({ ...valid, ...patch }));
  for (const patch of [
    { clientReference: randomUUID() },
    { amountCents: 12501 },
    { currency: 'CAD' },
    { state: 'RETURNED' },
    { state: 'unknown' },
    { bankReference: '' },
  ])
    await assert.rejects(submitReserved(from(patch), payment), /BANK_MISMATCH|INVALID_BANK_STATE/);
  assert.equal((await submitReserved(from({}), payment)).state, 'REJECTED');
});
