import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createLocalClaims } from '@rez-claims/db';
import { PaymentRoutes } from '@rez-claims/domain';
import { mockBank } from '@rez-claims/integrations';
import { stage } from './contention.mjs';
import { browserSandbox } from './lab-db.mjs';
import { operatorLab } from './operator-lab.mjs';

await browserSandbox((lab) =>
  stage(lab, 2, async ({ rows, ids, store }) => {
    const first = await mockBank();
    let active = true, delayed = false, secondCalls = 0;
    const transfers = new Map();
    const original = {
      id: randomUUID(), account: ids[0], enabled: () => active,
      capabilities: ['claimPayouts', 'funding', 'lookup', 'settlement', 'returns'],
      adapter: {
        kind: 'loopback-claims-bank',
        availableCents: () => first.client.availableCents(),
        async submit(payment) {
          delayed = true;
          return first.client.submit(payment);
        },
        async lookup(payment) {
          return delayed ? null : first.client.lookup(payment);
        },
      },
    };
    const second = {
      ...original, id: randomUUID(), enabled: () => true,
      adapter: {
        kind: 'loopback-claims-bank',
        async availableCents() { return 500000; },
        async lookup(payment) {
          secondCalls++;
          return transfers.get(payment.clientReference) ?? null;
        },
        async submit(payment) {
          assert.equal(payment.clientReference, rows[1].id);
          const result = { ...payment, bankReference: randomUUID(), state: 'ACCEPTED' };
          transfers.set(payment.clientReference, result);
          return result;
        },
      },
    };
    const other = { ...second, account: ids[1], id: randomUUID() };
    const merchant = { ...original, id: randomUUID(), capabilities: ['merchantCharges'] };
    let selected = merchant.id;
    const alternate = { ...other, id: randomUUID() };
    const routes = () => new PaymentRoutes([original, second, other, alternate, merchant],
      () => typeof selected === 'function' ? selected() : selected);
    assert.throws(() => routes().reserve(ids[0]), /BANK_MISMATCH/);
    assert.throws(() => routes().resolve(ids[1], original.id, 'lookup'), /BANK_MISMATCH/);
    assert.throws(() => routes().resolve(ids[0], null, 'payout'), /BANK_MISMATCH/);
    assert.throws(() => new PaymentRoutes([original, original], () => selected), /INVALID_TEST_BANK/);
    const open = () => createLocalClaims(lab.url, undefined, false, routes());
    let connected = open();
    let api = await operatorLab(connected);
    const cmd = (i, action, offset) => ({ action, id: rows[i].id, version: rows[i].version + offset });
    const current = async () =>
      (await store.list(undefined, ids[0]))[0].claims.find((c) => c.id === rows[0].id);
    try {
      await api.run('reviewer', cmd(0, 'approve', 0));
      await assert.rejects(api.run('finance', cmd(0, 'reserve', 1)), /command_conflict/);
      selected = original.id;
      await api.run('finance', cmd(0, 'reserve', 1));
      selected = second.id;
      await assert.rejects(
        lab.db.query('UPDATE local_claims SET payment_connection=$1 WHERE id=$2', [selected, rows[0].id]),
        /immutable/,
      );
      const send = cmd(0, 'initiate', 2);
      await assert.rejects(api.run('finance', send), /command_conflict/);
      assert.equal((await current()).bankDispatch.state, 'PENDING');
      assert.equal(first.submissions(), 1);
      api.close();
      await connected.close();
      connected = open();
      api = await operatorLab(connected);
      delayed = false;
      active = false;
      await assert.rejects(api.run('finance', send), /command_conflict/);
      assert.equal((await current()).bankDispatch.state, 'PENDING');
      active = true;
      await api.run('finance', { ...send, lookupOnly: true });
      const initiated = await current();
      first.settle(send.id);
      await api.run('finance', {
        action: 'settle', id: send.id, version: initiated.version,
        confirmedCents: 12500, bankReference: initiated.bankDispatch.reference,
      });
      first.returnFunds(send.id);
      const proof = await first.client.lookup({ clientReference: send.id, amountCents: 12500 });
      const reversal = {
        action: 'return_payment', id: send.id, version: (await current()).version,
        reference: proof.returnReference,
      };
      const finance = { role: 'finance', employeeId: (await api.issue('finance')).employeeId };
      await connected.operate(reversal, finance);
      await connected.operate(reversal, finance);
      assert.equal((await current()).events.filter(e => e.action === 'PAYMENT_RETURNED').length, 1);
      assert.equal(first.submissions(), 1);
      assert.equal(secondCalls, 0);
      selected = other.id;
      await api.run('reviewer', cmd(1, 'approve', 0));
      const facility = (await store.list(undefined, ids[1]))[0].claims.find(c => c.scenario === 'facility');
      await api.run('reviewer', { action: 'approve', id: facility.id, version: facility.version });
      const group = {
        action: 'group', batch: ids[1], total: 52500,
        items: [rows[1], facility].map(({ id, version }) => ({ id, version: version + 1 })),
      };
      let selections = 0;
      selected = () => ++selections === 1 ? other.id : alternate.id;
      await assert.rejects(connected.operate(group, finance), /BANK_MISMATCH/);
      const reservations = () => lab.db.query(
        'SELECT payment_connection FROM local_claims WHERE batch_id=$1 AND payment_state=$2',
        [ids[1], 'RESERVED'],
      );
      assert.equal((await reservations()).rowCount, 0);
      selected = other.id;
      await connected.operate(group, finance);
      assert.deepEqual((await reservations()).rows, Array(2).fill({ payment_connection: other.id }));
      await api.run('finance', cmd(1, 'initiate', 2));
      assert.equal(transfers.size, 1);
      assert.equal(first.submissions(), 1);
      console.log('Reservation, switch, restart, revoked access, late receipt, settlement, return and new provider passed.');
    } finally {
      api.close();
      await connected.close();
      first.close();
    }
  }, 'INITIATION'),
);
