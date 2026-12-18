import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { cp, readFile } from 'node:fs/promises';
import { paymentRegister } from '@rez-claims/contracts';
import { createLocalClaims } from '@rez-claims/db';
import { mockBank } from '@rez-claims/integrations';
import { localRuns } from '../apps/worker/dist/localRuns.js';
import { stage } from './contention.mjs';
import { operatorLab } from './operator-lab.mjs';
import { sandbox, archiveDatabase } from './recovery-lab.mjs';

// Only the simulated bank survives. Stop the claims client before taking the dump.
async function loseConfirmation(source, bank, trigger) {
  return stage(
    source,
    1,
    async ({ ids, rows }) => {
      const { id, version } = rows[0];
      const store = createLocalClaims(source.url, undefined, false, {
        kind: 'loopback-claims-bank',
        availableCents: () => bank.client.availableCents(),
        submit: (p) => bank.client.submit(p),
        lookup: async () => null,
      });
      const api = await operatorLab(store);
      try {
        await api.run('reviewer', { action: 'approve', id, version });
        await api.run('finance', { action: 'reserve', id, version: version + 1 });
        const command = { action: 'initiate', id, version: version + 2 };
        await assert.rejects(api.run('finance', command), /command_conflict/);
        assert.equal(bank.submissions(), 1);
        const record = await bank.client.lookup({ clientReference: id, amountCents: 12500 });
        assert.equal(record.state, 'ACCEPTED');
        const [run] = await store.list(undefined, ids[0]);
        const pending = run.claims.find((c) => c.id === id);
        assert.equal(pending.bankDispatch.state, 'PENDING');
        return { batch: ids[0], pending, command, record };
      } finally {
        api.close();
        await store.close();
      }
    },
    trigger,
  );
}

async function resume(target, bank, { batch, pending, command, record }, trigger) {
  const { id } = command;
  let visible = false;
  const store = createLocalClaims(target.url, undefined, false, {
    kind: 'loopback-claims-bank',
    availableCents: () => bank.client.availableCents(),
    submit: (p) => bank.client.submit(p),
    lookup: async (p) => (visible ? bank.client.lookup(p) : null),
  });
  const api = await operatorLab(store);
  const run = async () => (await store.list(undefined, batch))[0];
  const current = async () => (await run()).claims.find((c) => c.id === id);
  const tick = async () => {
    const worker = await localRuns(target.url, target.root);
    try {
      await worker.tick();
    } finally {
      await worker.close();
    }
  };
  const remittances = async () => (await current()).documents.filter((d) => d.kind === '835');
  try {
    await tick();
    assert.deepEqual(await current(), pending);
    const lookup = { ...command, lookupOnly: true };
    await api.denied('reviewer', lookup);
    await assert.rejects(api.run('finance', lookup), /command_conflict/);
    assert.deepEqual(await current(), pending);
    assert.equal(bank.submissions(), 1);
    visible = true;
    const results = await Promise.allSettled([
      api.run('finance', lookup),
      api.run('finance', lookup),
    ]);
    assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
    assert.match(results.find((r) => r.status === 'rejected').reason.message, /command_conflict/);
    await assert.rejects(api.run('finance', command), /command_conflict/);
    const accepted = await current();
    assert.equal(accepted.bankDispatch.reference, record.bankReference);
    assert.equal(accepted.payment, 'INITIATED');
    await tick();
    assert.equal((await remittances()).length, trigger === 'INITIATION' ? 1 : 0);
    assert.equal(paymentRegister(await run()).paid, 0);
    const settle = {
      action: 'settle',
      id,
      version: (await current()).version,
      confirmedCents: 12500,
      bankReference: record.bankReference,
    };
    await assert.rejects(api.run('finance', settle), /command_conflict/);
    bank.settle(id);
    await api.run('finance', settle);
    await tick();
    await tick();
    const docs = await remittances();
    assert.equal(docs.length, 1);
    assert.ok(docs[0].sent);
    const bytes = await readFile(join(target.root, 'rehearsal', 'outbound', docs[0].id + '.json'));
    assert.equal(createHash('sha256').update(bytes).digest('hex'), docs[0].sha256);
    const published = await target.db.query(
      "SELECT actor FROM audit_events WHERE entity='local_document' AND entity_id=$1 AND action='LOCAL_PUBLICATION'",
      [docs[0].id],
    );
    assert.deepEqual(published.rows, [{ actor: 'worker' }]);
    await api.run('admin', {
      action: 'acknowledge',
      id,
      version: (await current()).version,
      documentId: docs[0].id,
      response: '999_ACCEPTED',
    });
    await api.run('finance', { action: 'reconcile', id, version: (await current()).version });
    const final = await current();
    assert.equal(final.payment, 'RECONCILED');
    assert.ok(!final.bankIssue && !final.responseIssue);
    assert.equal(paymentRegister(await run()).paid, 12500);
    const audit = (await store.audit({ search: id })).rows;
    for (const action of ['BANK_DISPATCH_AUTHORIZED', 'INITIATE', 'SETTLE', 'RECONCILE'])
      assert.equal(audit.filter((e) => e.action === action).length, 1, action);
    assert.equal(bank.submissions(), 1);
    assert.equal(await bank.client.availableCents(), 487500);
  } finally {
    api.close();
    await store.close();
  }
}

for (const trigger of ['INITIATION', 'SETTLEMENT']) {
  const bank = await mockBank();
  try {
    await sandbox(async (source) => {
      const saved = await loseConfirmation(source, bank, trigger);
      const dump = archiveDatabase('pg_dump', source.name, ['-Fc', '--no-owner', '--no-acl']);
      await sandbox(
        async (target) => {
          archiveDatabase(
            'pg_restore',
            target.name,
            ['--exit-on-error', '--single-transaction', '--no-owner', '--no-acl'],
            dump,
          );
          await cp(source.root, target.root, { recursive: true });
          await resume(target, bank, saved, trigger);
        },
        { migrate: false },
      );
    });
    console.log(
      trigger +
        ' passed with a lost reply, restored authorization, concurrent lookup, one bank POST, one 835 and one reconciliation.',
    );
  } finally {
    bank.close();
  }
}
