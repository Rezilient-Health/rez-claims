import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createApiServer, paymentRehearsal } from '@rez-claims/api';
import type { BankRecord } from '@rez-claims/domain';

test('sandbox finance uses expiring single-use confirmation and rechecks uncertain outcomes', async () => {
  let time = 0,
    posts = 0,
    record: BankRecord | null = null;
  const reference = crypto.randomUUID();
  const lab = paymentRehearsal(
    {
      reference,
      recipient: 'Rezilient demo',
      bank: {
        async availableCents() {
          return 100;
        },
        async lookup() {
          return record;
        },
        async submit() {
          posts++;
          throw Error('interrupted');
        },
      },
    },
    () => time,
  );
  for (const role of ['reviewer', 'admin', 'observer', 'sandbox'] as const)
    assert.equal(await lab.run(role, 'check'), null);
  const check = async () => (await lab.run('finance', 'check'))!.confirmation!;
  const confirm = (proof: string) => lab.run('finance', 'confirm', proof);
  const expired = await check();
  time = 120000;
  assert.equal((await confirm(expired))?.state, 'expired');
  const canceled = await check();
  await lab.run('finance', 'cancel', canceled);
  assert.equal(await confirm(canceled), null);
  assert.equal(posts, 0);
  const proof = await check();
  assert.equal((await lab.run('finance', 'status'))?.confirmation, null);
  const [first, second] = await Promise.all([confirm(proof), confirm(proof)]);
  assert.equal(second, null);
  assert.equal(first?.state, 'unknown');
  assert.equal(await confirm(proof), null);
  assert.equal((await lab.run('finance', 'check'))?.state, 'unknown');
  record = {
    state: 'ACCEPTED',
    clientReference: reference,
    amountCents: 100,
    bankReference: 'tr_example',
  };
  assert.equal((await lab.run('finance', 'check'))?.receipt, 'tr_example');
  assert.equal(await lab.run('finance', 'reset'), null);
  assert.equal(posts, 1);
});
test('local test API rejects missing confirmation and preserves the receipt across repeated checks', async (t) => {
  const server = createApiServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const url = 'http://127.0.0.1:' + address.port + '/api/payment-rehearsal';
  const post = (action: string, proof = '') =>
    fetch(url, {
      method: 'POST',
      headers: {
        'x-synthetic-run': '1',
        'x-rehearsal-action': action,
        'x-rehearsal-confirmation': proof,
      },
    });
  assert.equal((await fetch(url, { method: 'POST' })).status, 403);
  assert.equal((await post('confirm')).status, 409);
  const ready = await (await post('check')).json();
  assert.equal(ready.state, 'ready');
  const result = await (await post('confirm', ready.confirmation)).json();
  assert.equal(result.state, 'accepted');
  assert.equal(result.mode, 'local');
  assert.equal((await post('confirm', ready.confirmation)).status, 409);
  assert.deepEqual(await (await post('check')).json(), result);
});
