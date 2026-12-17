import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  bankReferences,
  matchSettlements,
  paymentRegister,
  settlementHeader,
} from '@rez-claims/contracts';
import { sandbox } from './lab-db.mjs';
import { stage } from './contention.mjs';

await sandbox((lab) =>
  stage(lab, 3, async ({ store, rows, ids }) => {
    const commands = [];
    for (const c of rows) {
      let version = c.version;
      for (const action of ['approve', 'reserve', 'initiate'])
        await store.command({ action, id: c.id, version: version++ });
      commands.push({
        action: 'settle',
        id: c.id,
        version,
        confirmedCents: 12500,
        bankReference: randomUUID(),
      });
    }
    const [a, b, c] = commands;
    const preview = async (i, ref) => {
      const [batch] = await store.list(undefined, ids[i]);
      const used = (await store.overview()).rows.flatMap(bankReferences);
      return matchSettlements(
        [settlementHeader, [rows[i].id, ref, 12500].join(',')].join('\n'),
        paymentRegister(batch).rows,
        used,
      )[0].status;
    };
    const conflict = (promise) => assert.rejects(promise, /REFERENCE_CONFLICT/);
    const race = async (attempts) => {
      const results = await Promise.allSettled(attempts);
      assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
      assert.match(
        results.find((r) => r.status === 'rejected').reason.message,
        /REFERENCE_CONFLICT/,
      );
      return results[0].status === 'fulfilled';
    };
    assert.equal(await preview(0, a.bankReference), 'Matched');
    await store.command(a);
    await store.command({ ...a, bankReference: a.bankReference.toUpperCase() });
    assert.equal(await preview(0, a.bankReference), 'Already posted');
    assert.equal(await preview(1, a.bankReference), 'Reference in use');
    await conflict(store.command({ ...b, bankReference: a.bankReference }));
    const ret = {
      action: 'return_payment',
      id: a.id,
      version: a.version + 1,
      reference: randomUUID(),
    };
    await conflict(store.operate({ ...ret, reference: a.bankReference }));
    const mismatch = { ...c, confirmedCents: 12499, bankReference: randomUUID() };
    await store.command(mismatch);
    await store.command(mismatch);
    c.version++;
    await conflict(store.operate({ ...ret, reference: mismatch.bankReference }));
    await conflict(store.command({ ...c, bankReference: mismatch.bankReference }));
    assert.equal(await preview(2, mismatch.bankReference), 'Reference in use');
    const shared = randomUUID();
    const returned = await race([
      store.operate({ ...ret, reference: shared }),
      store.command({ ...b, bankReference: shared.toUpperCase() }),
    ]);
    if (returned) ret.reference = shared;
    else b.bankReference = shared;
    await store.operate(ret);
    await store.command(b);
    await store.operate({ ...ret, reference: ret.reference.toUpperCase() });
    await conflict(store.command({ ...a, bankReference: ret.reference }));
    await conflict(store.command({ ...c, bankReference: ret.reference }));
    assert.equal(await preview(2, ret.reference), 'Reference in use');
    assert.equal(await preview(2, c.bankReference), 'Matched');
    await store.command(c);
    const returns = [b, c].map((cmd) => ({
      action: 'return_payment',
      id: cmd.id,
      version: cmd.version + 1,
      reference: randomUUID(),
    }));
    await conflict(store.operate({ ...returns[0], reference: ret.reference }));
    const same = randomUUID();
    await race(returns.map((cmd) => store.operate({ ...cmd, reference: same })));
    const result = await lab.db.query(
      `SELECT action,count(*)::int AS n FROM local_events WHERE action IN ('SETTLE','BANK_MISMATCH','PAYMENT_RETURNED') GROUP BY action`,
    );
    assert.deepEqual(Object.fromEntries(result.rows.map((r) => [r.action, r.n])), {
      SETTLE: 3,
      BANK_MISMATCH: 1,
      PAYMENT_RETURNED: 2,
    });
    const refs = (await store.overview()).rows.flatMap(bankReferences);
    assert.equal(refs.length, 6);
    assert.equal(new Set(refs).size, 6);
    const reports = await Promise.all(
      ids.map(async (id) => paymentRegister((await store.list(undefined, id))[0])),
    );
    assert.equal(
      reports.reduce((total, r) => total + r.paid, 0),
      12500,
    );
    assert.equal(
      reports.reduce((total, r) => total + r.outstanding, 0),
      25000,
    );
  }),
);
console.log(
  'Three runs passed statement, mismatch, return, replay and competing bank reference checks.',
);
