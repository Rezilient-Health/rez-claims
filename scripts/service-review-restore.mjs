import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { cp } from 'node:fs/promises';
import { createLocalClaims } from '@rez-claims/db';
import { paymentRegister } from '@rez-claims/contracts';
import { localRuns } from '../apps/worker/dist/localRuns.js';
import { stage } from './contention.mjs';
import { archiveDatabase, sandbox } from './recovery-lab.mjs';

const file = c => c.documents.find(d => d.kind === '835');
const selected = run => run.claims.find(c => c.scenario === 'multi-line');
const admin = { role: 'admin', employeeId: randomUUID() };
const review = c => ({
  action: 'review_services', id: c.id, version: c.version,
  evidenceKey: c.serviceReviewKey, confirmed: true,
});
function shifted(original, cents) {
  const payload = structuredClone(original);
  for (const [i, delta] of [cents, -cents].entries()) {
    payload.lines[i].paid += delta;
    payload.lines[i].adjustment -= delta;
  }
  return payload;
}
const replace = (db, id, payload) => db.query(
  'UPDATE local_documents SET payload=$1::jsonb WHERE id=$2', [JSON.stringify(payload), id],
);

await sandbox(async source => {
  const { before, batch, original } = await stage(source, 1, async ({ store, worker, ids: [batch] }) => {
    const read = async () => selected((await store.list(undefined, batch))[0]);
    const claim = await read();
    for (const action of ['approve', 'reserve', 'initiate', 'settle']) {
      await store.command({
        action, id: claim.id, version: claim.version++,
        ...(action === 'settle' ? { confirmedCents: 15000, bankReference: randomUUID() } : {}),
      }, action === 'approve' ? 'reviewer' : 'finance');
    }
    await worker.tick();
    const doc = file(await read());
    assert.ok(doc.sent);
    const { rows: [{ payload: original }] } = await source.db.query(
      'SELECT payload FROM local_documents WHERE id=$1', [doc.id],
    );
    for (const cents of [1, 2]) {
      await replace(source.db, doc.id, shifted(original, cents));
      await store.operate(review(await read()), admin);
    }
    const before = await read();
    assert.deepEqual(before.serviceReviews.map(r => r.current), [false, true]);
    return { before, batch, original };
  });

  // Two independent exports of the same quiescent synthetic batch. The second
  // deliberately omits the review rows while retaining their audit events.
  for (const incomplete of [false, true]) {
    const dump = archiveDatabase('pg_dump', source.name, [
      '-Fc', '--no-owner', '--no-acl',
      ...(incomplete ? ['--exclude-table-data=public.local_service_reviews'] : []),
    ]);
    await sandbox(async target => {
      archiveDatabase('pg_restore', target.name,
        ['--exit-on-error', '--single-transaction', '--no-owner', '--no-acl'], dump);
      await cp(source.root, target.root, { recursive: true });
      const store = createLocalClaims(target.url);
      let worker;
      const read = async () => (await store.list(undefined, batch))[0];
      const { id } = before;
      const documentId = file(before).id;
      const acknowledge = { action: 'acknowledge', id, version: before.version, documentId,
        response: '999_ACCEPTED' };
      async function held(kind) {
        const run = await read();
        const c = selected(run);
        assert.equal(file(c).summary, null);
        assert.deepEqual(c.events, before.events);
        assert.equal(c.version, before.version);
        assert.equal(c.payment, 'SETTLED');
        assert.equal(c.remit, 'SENT');
        assert.equal(paymentRegister(run).rows.find(r => r.trace === id).verification, 'Needs verification');
        assert.equal((await store.overview()).rows.find(r => r.id === id).serviceWork, kind);
        const work = await store.worklist({ kind });
        assert.equal(work.total, 1);
        assert.equal(work.items[0].claim, id);
        assert.equal((await store.worklist({ kind: 'CONFIRM_835_REPLY' })).total, 0);
        await assert.rejects(store.registeredReport(batch), /RESPONSE_EVIDENCE_MISMATCH/);
        await assert.rejects(store.command(acknowledge, 'admin'),
          /UNMATCHED_RESPONSE|RESPONSE_EVIDENCE_MISMATCH/);
        return c;
      }
      try {
        // The saved outbound copy is unchanged. Its mismatch with the disputed
        // database payload must stop the worker before any scheduling or delivery.
        await assert.rejects(localRuns(target.url, target.root), /LOCAL_PUBLICATION_PREFLIGHT_FAILED/);
        const events = await target.db.query(
          "SELECT id,employee_id,employee_role FROM audit_events WHERE entity_id=$1 AND action='SERVICE_CORRECTION_NEEDED' ORDER BY at",
          [id],
        );
        assert.deepEqual(events.rows.map(e => e.id), before.serviceReviews.map(r => r.eventId));
        assert.ok(events.rows.every(e => e.employee_id === admin.employeeId && e.employee_role === 'admin'));
        if (incomplete) {
          const missing = await held('SERVICE_AUDIT_REQUIRED');
          assert.equal(missing.serviceReviewIssue, true);
          assert.equal(missing.serviceReviewKey, undefined);
          await assert.rejects(store.operate(review(before), admin), /STALE_SERVICE_REVIEW/);
          await replace(target.db, documentId, original);
          assert.equal((await held('SERVICE_AUDIT_REQUIRED')).responseProblem, 'SERVICE_AUDIT');
          return;
        }
        assert.deepEqual(await held('SERVICE_CORRECTION_PENDING'), before);
        await assert.rejects(store.operate(review(before), admin), /STALE_SERVICE_REVIEW/);
        await replace(target.db, documentId, shifted(original, 3));
        const fresh = await held('SERVICE_REVIEW_REQUIRED');
        assert.ok(fresh.serviceReviews.every(r => !r.current));
        await assert.rejects(store.operate(review(before), admin), /STALE_SERVICE_REVIEW/);
        await store.operate(review(fresh), admin);
        assert.equal((await held('SERVICE_CORRECTION_PENDING')).serviceReviews.length, 3);
        await replace(target.db, documentId, original);
        worker = await localRuns(target.url, target.root);
        await worker.tick();
        const corrected = selected(await read());
        assert.equal(corrected.responseIssue, undefined);
        assert.deepEqual(corrected.serviceReviews.map(r => r.current), [false, false, false]);
        assert.equal((await store.worklist({ kind: 'REMITTANCE_MISMATCH' })).total, 0);
        await store.command(acknowledge, 'admin');
        await store.command({ action: 'reconcile', id, version: before.version + 1 }, 'finance');
        const final = selected(await read());
        assert.equal(final.payment, 'RECONCILED');
        assert.equal(final.events.filter(e => e.action === 'SETTLE').length, 1);
        assert.equal(final.events.filter(e => e.action === 'REMITTANCE_SENT').length, 1);
        assert.deepEqual(final.serviceReviews, corrected.serviceReviews);
      } finally {
        await worker?.close();
        await store.close();
      }
    }, { migrate: false });
  }
});
console.log('Complete and incomplete 835 review restores, audit attribution, worklist holds and reconciliation passed.');
