import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { browserSandbox } from './lab-db.mjs';
import { stage } from './contention.mjs';
import { OpsCommand, localFundingExample } from '@rez-claims/contracts';

import { createLocalClaims } from '@rez-claims/db';
import { financeRunOutcomes } from '@rez-claims/domain';

for (const mixed of [false, true])
  await browserSandbox((lab) =>
    stage(lab, 1, async ({ store: offline, ids: [batch] }) => {
      const instructions = new Map();
      let hide = true,
        lost,
        rejected;
      const store = mixed
        ? createLocalClaims(lab.url, undefined, false, {
            kind: 'loopback-claims-bank',
            availableCents: async () => 500000,
            async lookup({ clientReference: id }) {
              return hide && id === lost ? null : (instructions.get(id) ?? null);
            },
            async submit(payment) {
              const id = payment.clientReference;
              assert.ok(!instructions.has(id), 'duplicate submit');
              const record = {
                ...payment,
                state: id === rejected ? 'REJECTED' : 'ACCEPTED',
                bankReference: randomUUID(),
              };
              instructions.set(id, record);
              if (id === lost) throw Error('Response lost');
              return record;
            },
          })
        : offline;
      try {
        const reviewer = { role: 'reviewer', employeeId: randomUUID() };
        const finance = { role: 'finance', employeeId: randomUUID() };
        const read = async () => (await store.list(undefined, batch))[0];
        const ready = (await read()).claims.filter((c) => c.claim === 'REVIEW');
        assert.equal(ready.length, 5);
        for (const { id, version } of ready)
          await store.command({ action: 'approve', id, version }, 'reviewer', reviewer);
        const approved = await read();
        const items = approved.claims
          .filter((c) => c.claim === 'APPROVED')
          .map((c) => ({
            id: c.id,
            version: c.version,
            amount: c.review.total,
            payee: localFundingExample.payee,
            destination: localFundingExample.destination,
            approvalRevision: c.events.find((e) => e.action === 'APPROVE').revision,
          }));
        const select = OpsCommand.parse({
          action: 'select_payments',
          batch,
          items,
          total: items.reduce((n, c) => n + c.amount, 0),
          confirmed: true,
          employer: localFundingExample.employer,
          payer: localFundingExample.employer,
          currency: 'USD',
          connector: approved.selectionConnector,
          limitCents: localFundingExample.runLimitCents,
        });
        await assert.rejects(
          store.operate(
            { ...select, items: items.map((c, i) => (i ? c : { ...c, destination: 'other' })) },
            finance,
          ),
          /FINANCE_REVIEW_CHANGED/,
        );
        await assert.rejects(
          store.operate(select, { ...finance, employeeId: reviewer.employeeId }),
          /INDEPENDENT_FINANCE_REQUIRED/,
        );
        await assert.rejects(
          store.operate(select, finance, async () => false),
          /SERVICE_DENIED/,
        );
        assert.deepEqual(await read(), approved);
        const twice = async (c) =>
          assert.equal(
            (
              await Promise.allSettled([store.operate(c, finance), store.operate(c, finance)])
            ).filter((r) => r.status === 'fulfilled').length,
            1,
          );
        await twice(select);
        const reserved = await read();
        const [group] = reserved.reservationGroups;
        assert.equal(group.release, 'REQUIRED');
        assert.equal(group.items.length, 5);
        assert.equal(reserved.ledger.balances.reserved, select.total);
        const release = OpsCommand.parse({
          action: 'release_payments',
          batch,
          confirmed: true,
          trace: group.trace,
          total: select.total,
        });
        const initiate = (c) =>
          store.command(
            { action: 'initiate', id: c.id, version: c.version + 1 },
            'finance',
            finance,
          );
        await assert.rejects(initiate(items[0]), /GROUP_RELEASE_REQUIRED/);
        await assert.rejects(
          store.operate({ ...release, total: 1 }, finance),
          /INVALID_GROUP_TRACE/,
        );
        await assert.rejects(
          store.operate(release, finance, async () => false),
          /SERVICE_DENIED/,
        );
        assert.deepEqual(await read(), reserved);
        await twice(release);
        const released = await read();
        assert.equal(released.reservationGroups[0].release, 'AUTHORIZED');
        assert.deepEqual(released.ledger, reserved.ledger);
        if (mixed) {
          lost = items[1].id;
          rejected = items[3].id;
          for (const c of items) {
            if (c.id === lost) await assert.rejects(initiate(c), /BANK_OUTCOME_UNKNOWN/);
            else if (c.id === rejected) await assert.rejects(initiate(c), /BANK_REJECTED/);
            else await initiate(c);
          }
          const book = await read();
          const manifest = {
            members: group.items.map(({ id }) => ({
              claim: id,
              cents: items.find((c) => c.id === id).amount,
            })),
            totalCents: select.total,
          };
          const results = items.map(({ id, amount }) => {
            const receipt = book.claims.find((c) => c.id === id).bankDispatch;
            return {
              claim: id,
              cents: amount,
              reference: id,
              bankReference: receipt.reference,
              outcome: { ACCEPTED: 'pending', PENDING: 'unknown', REJECTED: 'rejected' }[
                receipt.state
              ],
            };
          });
          const { balances } = financeRunOutcomes(manifest, results);
          assert.equal(balances.unknown, items[1].amount);
          assert.equal(balances.rejected, items[3].amount);
          assert.equal(balances.pending, select.total - items[1].amount - items[3].amount);
          await assert.rejects(store.operate(release, finance), /INVALID_GROUP_TRACE/);
          await assert.rejects(initiate(items[3]), /BANK_REJECTED/);
          await assert.rejects(initiate(items[1]), /BANK_OUTCOME_UNKNOWN/);
          hide = false;
          await store.command(
            { action: 'initiate', id: lost, version: items[1].version + 1, lookupOnly: true },
            'finance',
            finance,
          );
          assert.equal((await read()).claims.filter((c) => c.payment === 'INITIATED').length, 4);
          assert.equal(instructions.size, 5);
          console.log('Recovered by reference without bulk replay');
          return;
        }
        // Corrupt only the disposable run. A release record with the wrong
        // actor must hold every member, even when the group amount matches.
        const changeActor = (actor) =>
          lab.db.query(
            "UPDATE audit_events SET actor=$1 WHERE entity='local_operations' AND entity_id=$2 AND action='GROUP_RELEASE_AUTHORIZED'",
            [actor, group.trace],
          );
        assert.equal((await changeActor('unexpected actor')).rowCount, 1);
        assert.equal((await read()).reservationGroups[0].verified, false);
        await assert.rejects(initiate(items[0]), /INVALID_GROUP_TRACE|GROUP_RELEASE_REQUIRED/);
        assert.deepEqual((await read()).ledger.balances, released.ledger.balances);
        await changeActor('simulated finance');
        for (const c of items) await initiate(c);
        await assert.rejects(initiate(items[0]));
        assert.equal((await read()).claims.filter((c) => c.payment === 'INITIATED').length, 5);
        console.log('Five offline claims, cents', select.total);
      } finally {
        if (mixed) await store.close();
      }
    }),
  );
