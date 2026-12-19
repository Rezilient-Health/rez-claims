import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { randomUUID } from 'node:crypto';
import { createLocalClaims } from '@rez-claims/db';
import { bankReferences, paymentRegister } from '@rez-claims/contracts';
import { browserSandbox } from './lab-db.mjs';
import { stage } from './contention.mjs';

await browserSandbox((lab) =>
  stage(lab, 7, async ({ store, rows, ids }) => {
    const reviewer = { employeeId: randomUUID(), role: 'reviewer' };
    const finance = { employeeId: randomUUID(), role: 'finance' };
    const references = rows.map(() => randomUUID());
    const submitted = new Set();
    const [accepted, manual, pending, rejected, race, other, missing] = rows;
    const bank = createLocalClaims(lab.url, undefined, false, {
      kind: 'loopback-claims-bank',
      availableCents: async () => 500000,
      async submit(payment) {
        assert.ok(!submitted.has(payment.clientReference));
        submitted.add(payment.clientReference);
        return this.lookup(payment);
      },
      async lookup(payment) {
        if (payment.clientReference !== missing.id && !submitted.has(payment.clientReference))
          return null;
        const index = rows.findIndex((c) => c.id === payment.clientReference);
        return {
          ...payment,
          bankReference: references[index],
          state: index === 3 ? 'REJECTED' : 'SETTLED',
        };
      },
    });
    const current = async (c) =>
      (await store.list(undefined, ids[rows.indexOf(c)]))[0].claims.find((r) => r.id === c.id);
    const command = async (client, c, action, extra = {}) => {
      const actor = action === 'approve' ? reviewer : finance;
      return client.command(
        { id: c.id, version: (await current(c)).version, action, ...extra },
        actor.role,
        actor,
      );
    };
    const settle = (c, ref, client = store, confirmedCents = 12500) =>
      command(client, c, 'settle', { bankReference: ref, confirmedCents });
    const reverse = async (c, reference) =>
      store.operate(
        { action: 'return_payment', id: c.id, version: (await current(c)).version, reference },
        finance,
      );
    const conflict = (promise) => assert.rejects(promise, /REFERENCE_CONFLICT/);
    try {
      for (const c of rows) {
        await command(store, c, 'approve');
        await command(store, c, 'reserve');
      }
      await assert.rejects(command(bank, missing, 'initiate'), /BANK_AUTHORIZATION_MISSING/);
      assert.equal(submitted.size, 0);
      const held = (await store.overview()).rows.find((r) => r.id === missing.id);
      assert.deepEqual(bankReferences(held), [references[6]]);
      assert.deepEqual(held.bank, []);
      assert.equal(held.bankIssue, true);
      await command(bank, accepted, 'initiate');
      await assert.rejects(command(bank, rejected, 'initiate'), /BANK_REJECTED/);
      for (const c of [manual, other]) await command(store, c, 'initiate');
      for (const ref of [references[0], references[3], references[6]]) {
        await conflict(settle(manual, ref.toUpperCase()));
        await conflict(settle(manual, ref, store, 12499));
      }
      await settle(manual, references[1]);
      for (const ref of [references[0], references[3], references[6]])
        await conflict(reverse(manual, ref));
      const returned = randomUUID();
      await reverse(manual, returned);
      // A conflicting connector reply must leave authorization pending. Only
      // lookup is safe until the original bank resolves the reference.
      references[2] = references[6];
      await conflict(command(bank, pending, 'initiate'));
      references[2] = returned;
      await conflict(command(bank, pending, 'initiate'));
      references[2] = references[1];
      await conflict(command(bank, pending, 'initiate', { lookupOnly: true }));
      references[2] = references[0];
      await conflict(command(bank, pending, 'initiate', { lookupOnly: true }));
      const waiting = await current(pending);
      assert.equal(waiting.bankDispatch.state, 'PENDING');
      assert.equal(waiting.payment, 'RESERVED');
      assert.equal(waiting.remit, 'NONE');
      assert.ok(!waiting.events.some((e) => e.action === 'INITIATE'));
      assert.equal(submitted.size, 3);
      await settle(accepted, references[0], bank);
      await settle(accepted, references[0], bank);
      const owner = (await store.overview()).rows.find((r) => r.id === accepted.id);
      assert.deepEqual(bankReferences(owner), [references[0]]);
      assert.equal(owner.bankIssue, undefined);
      // Inject an inconsistent restored ledger on a different run and check
      // that both sides are held even in a single-batch query.
      const change = (ref) =>
        lab.db.query(
          "UPDATE local_events SET bank_reference=$1 WHERE claim_id=$2 AND action='SETTLE'",
          [ref, manual.id],
        );
      await change(references[3]);
      for (const c of [manual, rejected]) {
        assert.equal((await current(c)).bankIssue, true);
        const [batch] = await store.list(undefined, ids[rows.indexOf(c)]);
        assert.match(paymentRegister(batch).rows[0].issues, /Check bank history/);
      }
      await change(references[1]);
      assert.ok(!(await current(rejected)).bankIssue);
      // Hold the reference until both independent transactions are waiting.
      // This makes the race exercise the shared lock even on fast databases.
      const key = "hashtextextended('local-bank:' || $1::uuid::text, 0)";
      await lab.db.query('SELECT pg_advisory_lock(' + key + ')', [references[4]]);
      const competing = Promise.allSettled([
        command(bank, race, 'initiate'),
        settle(other, references[4]),
      ]);
      let waitingCount = 0;
      try {
        const until = Date.now() + 5000;
        while (Date.now() < until && waitingCount < 2) {
          const {
            rows: [locks],
          } = await lab.db.query(
            `
            SELECT count(*)::int AS waiting FROM pg_locks
            WHERE locktype='advisory' AND NOT granted
              AND database=(SELECT oid FROM pg_database WHERE datname=current_database())
              AND classid=(${key} >> 32)::int::oid AND objid=(${key} & 4294967295)::oid`,
            [references[4]],
          );
          waitingCount = locks.waiting;
          if (waitingCount < 2) await delay(20);
        }
      } finally {
        await lab.db.query('SELECT pg_advisory_unlock(' + key + ')', [references[4]]);
      }
      const results = await competing;
      assert.equal(waitingCount, 2);
      assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
      assert.match(
        results.find((r) => r.status === 'rejected').reason.message,
        /REFERENCE_CONFLICT/,
      );
      const owners = (await store.overview()).rows.filter((r) =>
        bankReferences(r).includes(references[4]),
      );
      assert.equal(owners.length, 1);
      const hold = await current(rejected);
      const review = {
        action: 'review_payout',
        id: hold.id,
        version: hold.version,
        amount: hold.review.total,
        bankReference: hold.bankDispatch.reference,
      };
      const decisions = await Promise.allSettled(
        [store, bank].map((client) => client.command(review, 'finance', finance)),
      );
      assert.equal(decisions.filter((r) => r.status === 'fulfilled').length, 1);
      assert.match(decisions.find((r) => r.status === 'rejected').reason.message, /STALE/);
      const after = await current(rejected);
      assert.equal(after.version, hold.version + 1);
      assert.equal(after.payment, 'RESERVED');
      assert.equal(after.events.filter((e) => e.action === 'PAYOUT_REVIEWED').length, 1);
      assert.ok(!after.bankIssue);
      for (const ref of [randomUUID(), review.bankReference]) {
        await lab.db.query(
          "UPDATE local_events SET evidence_ref=$1 WHERE claim_id=$2 AND action='PAYOUT_REVIEWED'",
          [ref, hold.id],
        );
        assert.equal(!!(await current(rejected)).bankIssue, ref !== review.bankReference);
      }
      assert.equal(submitted.size, 4);
      console.log(
        'Seven synthetic runs passed dispatch ownership, conflict, replay, recovery and competing posting checks.',
      );
    } finally {
      await bank.close();
    }
  }),
);
