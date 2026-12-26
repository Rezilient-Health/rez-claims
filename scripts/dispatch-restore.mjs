import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { cp, readFile } from 'node:fs/promises';
import { paymentRegister, ReportResult } from '@rez-claims/contracts';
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
        const beforeAuthorization = archiveDatabase('pg_dump', source.name, [
          '-Fc',
          '--no-owner',
          '--no-acl',
        ]);
        const command = { action: 'initiate', id, version: version + 2 };
        // A lost or substituted reservation audit must stop dispatch before the bank sees it.
        for (const action of ['APPROVE', 'RESERVE']) {
          const change = (from, to) =>
            source.db.query('UPDATE audit_events SET action=$3 WHERE entity_id=$1 AND action=$2', [
              id,
              from,
              to,
            ]);
          await change(action, 'MISSING');
          await assert.rejects(api.run('finance', command), /command_conflict/);
          assert.equal(bank.submissions(), 0);
          await assert.rejects(store.registeredReport(ids[0]), /BANK_EVIDENCE_MISMATCH/);
          assert.ok((await store.overview()).rows.find((r) => r.id === id).bankIssue);
          await change('MISSING', action);
        }
        await assert.rejects(api.run('finance', command), /command_conflict/);
        assert.equal(bank.submissions(), 1);
        const record = await bank.client.lookup({ clientReference: id, amountCents: 12500 });
        assert.equal(record.state, 'ACCEPTED');
        const [run] = await store.list(undefined, ids[0]);
        const pending = run.claims.find((c) => c.id === id);
        assert.equal(pending.bankDispatch.state, 'PENDING');
        return { batch: ids[0], pending, command, record, beforeAuthorization };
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
    const reviewer = (
      await target.db.query(
        "SELECT employee_id FROM audit_events WHERE entity_id=$1 AND action='APPROVE'",
        [id],
      )
    ).rows[0].employee_id;
    await target.db.query(
      "UPDATE audit_events SET employee_id=d.employee_id FROM local_bank_dispatch d WHERE d.claim_id=$1 AND entity_id=d.claim_id AND action='APPROVE'",
      [id],
    );
    await assert.rejects(store.registeredReport(batch), /BANK_EVIDENCE_MISMATCH/);
    await target.db.query(
      "UPDATE audit_events SET employee_id=$2 WHERE entity_id=$1 AND action='APPROVE'",
      [id, reviewer],
    );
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
    const challengePublication = async () => {
      const queued = (await store.unsent()).filter((d) => d.claim_id === id && d.kind === '835');
      assert.equal(queued.length, 1);
      const doc = queued[0];
      const digest = createHash('sha256').update(JSON.stringify(doc.payload)).digest('hex');
      await store.verifyOutbound(doc);
      // Simulate a restored audit conflict after preflight and before the sent flag commits.
      const reservation = (
        await target.db.query(
          "UPDATE audit_events SET employee_id=$2 WHERE entity_id=$1 AND action='RESERVE' RETURNING id",
          [id, reviewer],
        )
      ).rows;
      assert.equal(reservation.length, 1);
      await assert.rejects(store.sent(doc.id, digest), /BANK_EVIDENCE_MISMATCH/);
      for (let attempt = 0; attempt < 2; attempt++) {
        await tick();
        const held = await current();
        assert.equal(held.remit, 'READY');
        assert.equal(held.payment, trigger === 'INITIATION' ? 'INITIATED' : 'SETTLED');
        const [waiting] = await remittances();
        assert.equal(waiting.id, doc.id);
        assert.ok(waiting.failed && !waiting.sent);
        await assert.rejects(
          readFile(join(target.root, 'rehearsal', 'outbound', doc.id + '.json')),
          { code: 'ENOENT' },
        );
        assert.equal(bank.submissions(), 1);
      }
      const attempts = await target.db.query(
        "SELECT action FROM audit_events WHERE entity='local_document' AND entity_id=$1",
        [doc.id],
      );
      assert.deepEqual(attempts.rows, [{ action: 'PUBLICATION_FAILED' }]);
      await target.db.query('UPDATE audit_events SET employee_id=$2 WHERE id=$1', [
        reservation[0].id,
        originalFinance,
      ]);
      await tick();
      const [sent] = await remittances();
      assert.equal(sent.id, doc.id);
      assert.equal(sent.sha256, digest);
      assert.ok(sent.sent && !sent.failed);
    };
    const originalFinance = (
      await target.db.query(
        "SELECT employee_id FROM audit_events WHERE entity_id=$1 AND action='RESERVE'",
        [id],
      )
    ).rows[0].employee_id;
    if (trigger === 'INITIATION') await challengePublication();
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
    if (trigger === 'SETTLEMENT') await challengePublication();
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

// These are employee test grants for audience previews, never partner sessions.
async function checkReportBoundaries(api, finance, batch, id, reference) {
  const observer = await api.issue('observer');
  const admin = await api.issue('admin');
  const sample = '?group=SYN-A&from=2026-01-01&through=2026-12-31&basis=service&site=all&audience=';
  const previews = new Map();
  const ask = (actor, path, preview) => api.request(actor.jwt, undefined, path, preview);
  for (const suffix of ['', '.csv']) {
    const registered = 'registered-report' + suffix + '?batch=' + batch;
    for (const actor of [finance, observer]) {
      const denied = await ask(actor, registered);
      assert.equal(denied.status, 403);
      assert.deepEqual(await denied.json(), { error: 'permission_denied' });
    }
    for (const range of ['', '&from=2025-01-01&through=2025-01-31']) {
      const result = await ask(
        admin,
        registered + range + (suffix ? '&group=SYN-A&version=' + '0'.repeat(64) : ''),
      );
      assert.equal(result.status, 409);
      assert.equal(result.headers.has('content-disposition'), false);
      assert.equal(result.headers.has('X-Report-Version'), false);
      assert.deepEqual(await result.json(), { error: 'unverified_totals' });
    }
    for (const [actor, audience, forbidden] of [
      [observer, 'employer', 'carrier'],
      [finance, 'carrier', 'employer'],
    ]) {
      const path = 'sample-report' + suffix + sample;
      const preview = suffix ? previews.get(audience) : undefined;
      if (suffix) {
        assert.ok(preview);
        const missing = await ask(actor, path + audience);
        assert.equal(missing.status, 412);
        assert.deepEqual(await missing.json(), { error: 'report_changed' });
        assert.equal(missing.headers.has('content-disposition'), false);
      }
      for (const url of [path + forbidden, path.replace('SYN-A', 'SYN-B') + audience]) {
        const denied = await ask(actor, url, preview);
        assert.equal(denied.status, 403);
        assert.deepEqual(await denied.json(), { error: 'permission_denied' });
      }
      const response = await ask(actor, path + audience, preview);
      assert.equal(response.status, 200);
      const text = await response.text();
      const refs = {
        agreement: response.headers.get('X-Report-Agreement'),
        version: response.headers.get('X-Report-Version'),
      };
      if (suffix) assert.deepEqual(refs, preview);
      else {
        assert.match(refs.agreement, /^[0-9a-f]{64}$/);
        assert.equal(refs.version, createHash('sha256').update(text).digest('hex'));
        previews.set(audience, refs);
      }
      for (const key of [batch, id, reference, 'SYN-B', 'bankReference', 'unmatchedReference'])
        assert.ok(!text.includes(key));
      if (suffix) {
        const header = text.split('\r\n')[0].split(',');
        for (const key of ['person', 'claim', 'encounter'])
          assert.equal(header.includes(key), audience === 'carrier');
      } else {
        const report = ReportResult.parse(JSON.parse(text));
        assert.equal(report.audience, audience);
        assert.equal(report.group, 'SYN-A');
        assert.equal('detail' in report, audience === 'carrier');
      }
    }
  }
}

// An older snapshot has the reservation but no local authority to adopt the bank result.
async function olderSnapshot(target, bank, { batch, command, record }) {
  const { id } = command;
  const store = createLocalClaims(target.url, undefined, false, bank.client);
  const api = await operatorLab(store);
  try {
    const finance = await api.issue('finance');
    const res = await api.request(finance.jwt, command);
    assert.equal(res.status, 409);
    assert.equal((await res.json()).reason, 'bank_authorization_missing');
    const [run] = await store.list(undefined, batch);
    const claim = run.claims.find((c) => c.id === id);
    assert.equal(claim.bankIssue, true);
    assert.equal(claim.bankDispatch, undefined);
    assert.equal(claim.payment, 'RESERVED');
    assert.equal(claim.remit, 'NONE');
    assert.equal(paymentRegister(run).paid, 0);
    assert.equal(paymentRegister(run).reserved, 12500);
    const event = claim.events.find((e) => e.action === 'BANK_AUTHORIZATION_MISSING');
    assert.equal(event.evidence_ref, record.bankReference);
    assert.equal(event.amount, 12500);
    assert.equal((await store.worklist({ kind: 'INITIATE' })).total, 0);
    assert.equal((await store.worklist({ kind: 'BANK_HISTORY_CONFLICT' })).total, 1);
    assert.ok(
      (await store.alerts({ team: 'Finance' })).rows.some(
        (r) => r.kind === 'Bank history conflict',
      ),
    );
    const audit = await target.db.query(
      "SELECT employee_id FROM audit_events WHERE entity_id=$1 AND action='BANK_AUTHORIZATION_MISSING'",
      [id],
    );
    assert.deepEqual(audit.rows, [{ employee_id: finance.employeeId }]);
    await checkReportBoundaries(api, finance, batch, id, record.bankReference);
  } finally {
    api.close();
    await store.close();
  }
  const offline = createLocalClaims(target.url);
  try {
    const [run] = await offline.list(undefined, batch);
    const claim = run.claims.find((c) => c.id === id);
    const retry = { ...command, version: claim.version };
    const finance = { role: 'finance', employeeId: randomUUID() };
    await assert.rejects(offline.command(retry, 'finance', finance), /BANK_EVIDENCE_MISMATCH/);
    await target.db.query(
      "DELETE FROM local_events WHERE claim_id=$1 AND action='BANK_AUTHORIZATION_MISSING'",
      [id],
    );
    await assert.rejects(offline.command(retry, 'finance', finance), /BANK_EVIDENCE_MISMATCH/);
    assert.equal((await offline.unsent()).length, 0);
    assert.equal(bank.submissions(), 1);
  } finally {
    await offline.close();
  }
}

for (const trigger of ['INITIATION', 'SETTLEMENT']) {
  const bank = await mockBank();
  try {
    await sandbox(async (source) => {
      const saved = await loseConfirmation(source, bank, trigger);
      const dump = archiveDatabase('pg_dump', source.name, ['-Fc', '--no-owner', '--no-acl']);
      for (const [snapshot, check] of [
        [saved.beforeAuthorization, olderSnapshot],
        [dump, resume],
      ])
        await sandbox(
          async (target) => {
            archiveDatabase(
              'pg_restore',
              target.name,
              ['--exit-on-error', '--single-transaction', '--no-owner', '--no-acl'],
              snapshot,
            );
            await cp(source.root, target.root, { recursive: true });
            await check(target, bank, saved, trigger);
          },
          { migrate: false },
        );
    });
    console.log(
      trigger +
        ' passed with a pre-authorization hold, lost reply, restored authorization, concurrent lookup, one bank POST, one 835 and one reconciliation.',
    );
  } finally {
    bank.close();
  }
}
