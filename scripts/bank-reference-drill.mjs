import assert from 'node:assert/strict';
import { localRuns } from '../apps/worker/dist/localRuns.js';
import { copyFile, readFile, rename, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import {
  bankReferences,
  matchSettlements,
  paymentRegister,
  settlementHeader,
} from '@rez-claims/contracts';
import { browserSandbox } from './lab-db.mjs';
import { stage } from './contention.mjs';

await browserSandbox((lab) =>
  stage(lab, 3, async ({ store, rows, ids, worker }) => {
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
      const overview = (await store.overview()).rows;
      const used = overview.flatMap(bankReferences);
      return matchSettlements(
        [settlementHeader, [rows[i].id, ref, 12500].join(',')].join('\n'),
        paymentRegister(batch).rows,
        used,
        overview,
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
    for (const trace of [a.id, b.id.toUpperCase()]) {
      await conflict(store.command({ ...a, bankReference: trace }));
      assert.equal(await preview(0, trace), 'Claim trace used as bank reference');
    }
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
    for (const reference of [a.bankReference, a.id, b.id.toUpperCase()])
      await conflict(store.operate({ ...ret, reference }));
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
    // A historical return can collide with a settlement posted in a different
    // run. Both original postings must be held, even in a single-run query.
    await lab.db.query('BEGIN');
    try {
      await lab.db.query(`INSERT INTO local_events(claim_id,revision,action,actor,amount,evidence_ref)
        SELECT id,version+1,'PAYMENT_RETURNED','simulated finance',12500,$2
        FROM local_claims WHERE id=$1`, [b.id, a.bankReference]);
      for (const [index, key] of [
        [0, 'PAYMENT_SETTLED:' + a.id], [1, 'PAYMENT_RETURNED:' + b.id], [2, null],
      ]) {
        const { rows: issues } = await lab.db.query(
          'SELECT posting_key FROM local_ledger_discrepancies WHERE batch_id=$1', [ids[index]]);
        assert.deepEqual(issues, key ? [{ posting_key: key }] : []);
        const { rows: [balance] } = await lab.db.query(
          'SELECT matched FROM local_ledger_balances WHERE batch_id=$1', [ids[index]]);
        assert.equal(balance.matched, key === null);
      }
    } finally {
      await lab.db.query('ROLLBACK');
    }
    await store.operate({ ...ret, reference: ret.reference.toUpperCase() });
    await conflict(store.command({ ...a, bankReference: ret.reference }));
    await conflict(store.command({ ...c, bankReference: ret.reference }));
    assert.equal(await preview(2, ret.reference), 'Reference in use');
    assert.equal(await preview(2, c.bankReference), 'Matched');
    // A changed source event must never free a reference retained by the journal.
    for (const [action, field, ref] of [
      ['SETTLE', 'bank_reference', a.bankReference],
      ['PAYMENT_RETURNED', 'evidence_ref', ret.reference],
    ]) {
      const replace = value => lab.db.query(
        `UPDATE local_events SET ${field}=$1 WHERE claim_id=$2 AND action=$3`, [value, a.id, action]);
      // A restored posting that used another claim's trace must be held
      // even if that claim has never recorded a bank event with this UUID.
      await replace(c.id);
      try {
        const [restored] = await store.list(undefined, ids[0]);
        assert.equal(restored.claims.find(row => row.id === a.id).bankIssue, true);
        assert.equal((await store.overview()).rows.find(row => row.id === a.id).bankIssue, true);
      } finally {
        await replace(ref);
      }
      const inconsistent = randomUUID();
      await replace(inconsistent);
      try {
        await conflict(store.command({ ...c, bankReference: ref.toUpperCase() }));
        assert.equal(await preview(2, ref), 'Reference in use');
        assert.equal(await preview(2, inconsistent), 'Reference in use');
        const source = (await store.overview()).rows.find(row => row.id === a.id);
        assert.deepEqual(source.detachedReferences, [ref]);
        assert.equal(source.ledgerIssue, true);
        assert.equal((await lab.db.query("SELECT id FROM local_events WHERE claim_id=$1 AND action='SETTLE'", [c.id])).rowCount, 0);
      } finally {
        await replace(ref);
      }
      assert.equal((await store.overview()).rows.find(row => row.id === a.id).detachedReferences, undefined);
    }
    await store.command(c);
    // Challenge a completed settlement after the 835 has been acknowledged.
    // This fixture only changes the competing return, leaving the selected claim untouched.
    const claim = async (i) =>
      (await store.list(undefined, ids[i]))[0].claims.find((r) => r.id === rows[i].id);
    const changeReturn = async (from, to) => {
      const update = await lab.db.query(
        "UPDATE local_events SET evidence_ref=$3 WHERE claim_id=$1 AND action='PAYMENT_RETURNED' AND evidence_ref=$2",
        [a.id, from, to],
      );
      assert.equal(update.rowCount, 1);
    };
    const pending = (await store.unsent()).find((d) => d.kind === '835' && d.claim_id === b.id);
    assert.ok(pending);
    const output = join(lab.root, 'rehearsal', 'outbound', pending.id + '.json');
    const publication = async () =>
      (
        await lab.db.query(
          "SELECT action FROM audit_events WHERE entity='local_document' AND entity_id=$1 ORDER BY action",
          [pending.id],
        )
      ).rows.map((e) => e.action);
    // A source timestamp can change after preflight without changing the 835.
    await store.verifyOutbound(pending);
    const shift = (seconds) => lab.db.query(
      "UPDATE local_events SET at=at + $2::int * interval '1 second' WHERE claim_id=$1 AND action='SETTLE'",
      [b.id, seconds],
    );
    await shift(1);
    try {
      const digest = createHash('sha256').update(JSON.stringify(pending.payload)).digest('hex');
      await assert.rejects(store.command(b), /LEDGER_CONFLICT/);
      await assert.rejects(store.sent(pending.id, digest), /LEDGER_CONFLICT/);
      assert.deepEqual(await publication(), []);
      await assert.rejects(store.verifyOutbound(pending), /LEDGER_CONFLICT/);
      await worker.tick();
      assert.equal((await claim(1)).remit, 'READY');
      assert.ok((await claim(2)).documents.some((d) => d.kind === '835' && d.sent));
      await assert.rejects(readFile(output), { code: 'ENOENT' });
      assert.deepEqual(await publication(), ['PUBLICATION_FAILED']);
    } finally {
      await shift(-1);
    }
    await changeReturn(ret.reference, b.bankReference);
    try {
      await assert.rejects(store.verifyOutbound(pending), /BANK_EVIDENCE_MISMATCH/);
      for (let attempt = 0; attempt < 2; attempt++) {
        await worker.tick();
        const blocked = await claim(1);
        assert.equal(blocked.remit, 'READY');
        assert.ok(blocked.documents.some((d) => d.id === pending.id && d.failed && !d.sent));
        await assert.rejects(readFile(output), { code: 'ENOENT' });
        assert.deepEqual(await publication(), ['PUBLICATION_FAILED']);
      }
      assert.ok((await claim(2)).documents.some((d) => d.kind === '835' && d.sent));
    } finally {
      await changeReturn(b.bankReference, ret.reference);
    }
    await worker.tick();
    await worker.tick();
    assert.deepEqual(await publication(), ['LOCAL_PUBLICATION', 'PUBLICATION_FAILED']);
    assert.deepEqual(await readFile(output), Buffer.from(JSON.stringify(pending.payload)));
    const sent = await claim(1);
    const remit = sent.documents.find((d) => d.kind === '835');
    assert.ok(remit?.sent);
    assert.equal(remit.id, pending.id);
    assert.equal(sent.events.filter((e) => e.action === 'REMITTANCE_SENT').length, 1);
    // Restart preflight must catch a valid 835 belonging to a different claim.
    const original = join(lab.root, 'original-835');
    const other = (await claim(2)).documents.find((d) => d.kind === '835');
    const identity = async () => {
      const file = await stat(output, { bigint: true });
      return [file.ino, file.mtimeNs];
    };
    const stamp = await identity();
    const startup = () => localRuns(lab.url, lab.root);
    const stored = async () =>
      (await lab.db.query('SELECT * FROM local_documents WHERE id=$1', [pending.id])).rows;
    const published = await stored();
    const refuse = async (expected = sent) => {
      await assert.rejects(startup(), { message: 'LOCAL_PUBLICATION_PREFLIGHT_FAILED' });
      assert.deepEqual(await stored(), published);
      assert.deepEqual(await claim(1), expected);
    };
    await rename(output, original);
    try {
      await copyFile(join(lab.root, 'rehearsal', 'outbound', other.id + '.json'), output);
      await refuse();
    } finally {
      await rename(original, output);
    }
    const journal = async (actor) => {
      const changed = await lab.db.query(
        "UPDATE audit_events SET actor=$1 WHERE entity='local_document' AND entity_id=$2 AND action='LOCAL_PUBLICATION'",
        [actor, pending.id],
      );
      assert.equal(changed.rowCount, 1);
    };
    const replay = () => store.sent(pending.id, published[0].sha256);
    const dispute = async () => {
      await assert.rejects(replay(), /PUBLICATION_AUDIT_MISMATCH/);
      await refuse({
        ...sent,
        responseIssue: true,
        responseProblem: 'PUBLICATION', missingAcceptance: undefined,
        documents: sent.documents.map((d) => (d.id === pending.id ? { ...d, summary: null } : d)),
      });
    };
    await journal('unexpected');
    try {
      await dispute();
    } finally {
      await journal('worker');
    }
    await lab.db.query(
      "UPDATE audit_events SET employee_id=$2,employee_role='admin' WHERE entity_id=$1 AND action='LOCAL_PUBLICATION'",
      [pending.id, randomUUID()],
    );
    try {
      await dispute();
    } finally {
      await lab.db.query(
        "UPDATE audit_events SET employee_id=NULL,employee_role=NULL WHERE entity_id=$1 AND action='LOCAL_PUBLICATION'",
        [pending.id],
      );
    }
    const publicationConflict = randomUUID();
    await lab.db.query(
      "INSERT INTO audit_events(id,entity,entity_id,actor,action) VALUES ($1,'inbound_file',$2,'worker','S3_DEMO_PICKUP')",
      [publicationConflict, pending.id],
    );
    try {
      await dispute();
    } finally {
      await lab.db.query('DELETE FROM audit_events WHERE id=$1', [publicationConflict]);
    }
    await replay();
    const resumed = await startup();
    try {
      await resumed.tick();
    } finally {
      await resumed.close();
    }
    assert.deepEqual(await identity(), stamp);
    assert.deepEqual(await claim(1), sent);
    assert.deepEqual(await publication(), ['LOCAL_PUBLICATION', 'PUBLICATION_FAILED']);
    await store.command({
      action: 'acknowledge',
      id: b.id,
      version: sent.version,
      documentId: remit.id,
      response: '999_ACCEPTED',
    });
    const before = await claim(1);
    const reconcile = { action: 'reconcile', id: b.id, version: before.version };
    const work = async (kind) =>
      new Set((await store.worklist({ kind })).items.map((r) => r.claim));
    assert.ok((await work('RECONCILE')).has(b.id));
    await changeReturn(ret.reference, b.bankReference);
    try {
      assert.deepEqual(await work('BANK_HISTORY_CONFLICT'), new Set([a.id, b.id]));
      assert.ok(!(await work('RECONCILE')).has(b.id));
      assert.equal(!!(await claim(2)).bankIssue, false);
      await assert.rejects(store.command(reconcile), /BANK_EVIDENCE_MISMATCH/);
      const held = await claim(1);
      assert.equal(held.version, before.version);
      assert.deepEqual(held.events, before.events);
      assert.deepEqual(held.documents, before.documents);
    } finally {
      await changeReturn(b.bankReference, ret.reference);
    }
    assert.equal((await work('BANK_HISTORY_CONFLICT')).size, 0);
    assert.ok((await work('RECONCILE')).has(b.id));
    await store.command(reconcile);
    const after = await claim(1);
    assert.equal(after.payment, 'RECONCILED');
    assert.deepEqual(after.documents, before.documents);
    assert.equal(after.events.filter((e) => e.action === 'RECONCILE').length, 1);
    assert.equal(after.events.filter((e) => e.action === 'SETTLE').length, 1);
    const third = await claim(2);
    const returns = [b, c].map((cmd) => ({
      action: 'return_payment',
      id: cmd.id,
      version: cmd.id === b.id ? after.version : third.version,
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
  'Three runs passed settlement, return, reference conflict, 835 recovery and reconciliation checks.',
);
