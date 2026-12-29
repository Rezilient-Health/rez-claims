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

test('shared sandbox attempt survives restart and prevents concurrent test transfers', async (t) => {
  const { mkdtempSync, readdirSync, rmSync, statSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = mkdtempSync(join(tmpdir(), 'payment-restart-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const reference = crypto.randomUUID();
  let posts = 0,
    record: BankRecord | null = null;
  const restart = () =>
    paymentRehearsal(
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
      Date.now,
      dir,
    );
  const a = restart(),
    b = restart();
  const confirm = async (lab: typeof a) => {
    const proof = await lab.run('finance', 'check');
    assert.equal(proof?.state, 'ready');
    return () => lab.run('finance', 'confirm', proof!.confirmation!);
  };
  const first = await confirm(a),
    second = await confirm(b);
  assert.deepEqual(readdirSync(dir), []);
  const results = await Promise.all([first(), second()]);
  assert.deepEqual(
    results.map((r) => r?.state),
    ['unknown', 'unknown'],
  );
  assert.equal(posts, 1);
  assert.deepEqual(readdirSync(dir), [reference + '.attempt']);
  assert.equal(statSync(join(dir, reference + '.attempt')).size, 0);
  const restored = restart();
  assert.equal((await restored.run('finance', 'status'))?.state, 'unknown');
  assert.equal((await restored.run('finance', 'check'))?.state, 'unknown');
  assert.equal(await restored.run('finance', 'confirm', crypto.randomUUID()), null);
  record = {
    state: 'ACCEPTED',
    clientReference: reference,
    amountCents: 100,
    bankReference: 'tr_delayed',
  };
  assert.equal((await restored.run('finance', 'check'))?.receipt, 'tr_delayed');
  assert.equal(posts, 1);
});

test('replaced sandbox storage cannot enable or submit a test transfer', async (t) => {
  const { mkdtempSync, mkdirSync, renameSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const root = mkdtempSync(join(tmpdir(), 'payment-storage-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const dir = join(root, 'attempts');
  let posts = 0;
  const provider = {
    reference: crypto.randomUUID(),
    recipient: 'Rezilient demo',
    bank: {
      async availableCents() {
        return 100;
      },
      async lookup() {
        return null;
      },
      async submit() {
        posts++;
        throw Error('unexpected');
      },
    },
  };
  const a = paymentRehearsal(provider, Date.now, dir);
  const b = paymentRehearsal(provider, Date.now, dir);
  const proof = await a.run('finance', 'check');
  assert.equal(proof?.state, 'ready');
  renameSync(dir, join(root, 'original'));
  assert.equal((await b.run('finance', 'check'))?.state, 'unavailable');
  mkdirSync(dir);
  assert.equal((await b.run('finance', 'check'))?.state, 'unavailable');
  assert.equal((await a.run('finance', 'confirm', proof?.confirmation ?? ''))?.state, 'unknown');
  assert.equal(posts, 0);
});

test('a rehearsal verifies each lookup and retains the first matched receipt across outages', async () => {
  const reference = crypto.randomUUID();
  const accepted = {
    state: 'ACCEPTED' as const,
    clientReference: reference,
    amountCents: 100,
    bankReference: 'tr_first',
  };
  let reply: BankRecord | null = null;
  let posts = 0;
  const lab = paymentRehearsal({
    reference,
    recipient: 'Rezilient demo',
    bank: {
      availableCents: async () => 100,
      lookup: async () => reply,
      submit: async () => {
        posts++;
        reply = { ...accepted, amountCents: 101 };
        return accepted;
      },
    },
  });
  const check = () => lab.run('finance', 'check');
  const ready = await check();
  assert.equal((await lab.run('finance', 'confirm', ready!.confirmation!))?.state, 'unknown');
  for (reply of [
    null,
    { ...accepted, clientReference: crypto.randomUUID() },
    { ...accepted, bankReference: 'tr_other' },
    { ...accepted, amountCents: 99 },
  ]) {
    const result = await check();
    assert.equal(result?.state, 'unknown');
    assert.equal(result?.receipt, null);
    assert.equal(result?.confirmation, null);
  }
  reply = accepted;
  assert.equal((await check())?.receipt, 'tr_first');
  reply = null;
  assert.equal((await check())?.state, 'unknown');
  reply = { ...accepted, bankReference: 'tr_later' };
  assert.equal((await check())?.state, 'unknown');
  reply = accepted;
  assert.equal((await check())?.state, 'accepted');
  assert.equal(posts, 1);
});

test('test bank payout needs separate Finance confirmation and keeps the original payout through restart', async (t) => {
  const { mkdtempSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = mkdtempSync(join(tmpdir(), 'payment-payout-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const reference = crypto.randomUUID();
  let available = 0,
    posts = 0,
    time = 0;
  let receipt: { id: string; status: 'pending' } | null = null;
  const provider = {
    reference,
    recipient: 'Rezilient test',
    bank: {
      async availableCents() {
        return 100;
      },
      async lookup() {
        return {
          clientReference: reference,
          amountCents: 100,
          bankReference: 'tr_one',
          state: 'ACCEPTED' as const,
        };
      },
      async submit(): Promise<never> {
        throw Error('no new transfer');
      },
    },
    payout: {
      destination: 'Test bank …Only',
      async funds() {
        return available;
      },
      async lookup() {
        return receipt;
      },
      async submit() {
        posts++;
        receipt = { id: 'po_one', status: 'pending' };
        return receipt;
      },
    },
  };
  const start = () => paymentRehearsal(provider, () => time, dir);
  assert.throws(() => paymentRehearsal(provider));
  const a = start();
  assert.equal(await a.run('finance', 'check-payout'), null);
  assert.equal((await a.run('finance', 'check'))?.state, 'accepted');
  assert.equal(await a.run('sandbox', 'check-payout'), null);
  assert.equal((await a.run('finance', 'check-payout'))?.payout?.status, 'shortfall');
  available = 100;
  const confirm = async () => (await a.run('finance', 'check-payout'))!.confirmation!;
  const first = await confirm();
  assert.equal(await a.run('finance', 'confirm', first), null);
  assert.equal(await a.run('sandbox', 'confirm-payout', first), null);
  time = 120000;
  assert.equal((await a.run('finance', 'confirm-payout', first))?.payout?.status, 'expired');
  assert.equal(posts, 0);
  const proof = await confirm();
  const replies = await Promise.all([
    a.run('finance', 'confirm-payout', proof),
    a.run('finance', 'confirm-payout', proof),
  ]);
  assert.equal(replies[0]?.payout?.id, 'po_one');
  assert.equal(replies[1], null);
  const b = start();
  await b.run('finance', 'check');
  receipt = null;
  assert.equal((await b.run('finance', 'check-payout'))?.payout?.status, 'unknown');
  receipt = { id: 'po_other', status: 'pending' };
  assert.equal((await b.run('finance', 'check-payout'))?.payout?.status, 'unknown');
  assert.equal(posts, 1);
});
