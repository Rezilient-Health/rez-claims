import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { sandbox } from './lab-db.mjs';
import { stage } from './contention.mjs';

// Mutate only rows generated in the disposable database. A change to a
// different service must also invalidate the version for this claim.
await sandbox((lab) =>
  stage(lab, 1, async ({ store, worker, ids: [batch], rows: [claim] }) => {
    const schedule = claim.review.schedule;
    const current = async () =>
      (await store.list(undefined, batch))[0].claims.find((c) => c.id === claim.id);
    const entry = async (code, rate) =>
      lab.db.query(
        'UPDATE fee_schedule_entries SET rate_cents=$3 WHERE schedule_id=$1 AND entry_id=$2',
        [schedule, code, rate],
      );
    const alter = () => entry('SYN-1', 2501);
    const restore = () => entry('SYN-1', 2500);
    const approval = { id: claim.id, version: claim.version, action: 'approve' };
    const metadata = (await lab.db.query('SELECT * FROM fee_schedules WHERE id=$1', [schedule]))
      .rows[0];
    for (const [column, value] of [
      ['import_hash', '0'.repeat(64)],
      ['source_sha256', '1'.repeat(64)],
      ['effective_from', '2026-01-02'],
      ['source_doc_ref', 'SYN-OTHER'],
    ]) {
      const change = (v) =>
        lab.db.query('UPDATE fee_schedules SET ' + column + '=$2 WHERE id=$1', [schedule, v]);
      await change(value);
      await assert.rejects(store.command(approval), /SCHEDULE_CHANGED/);
      await change(column === 'effective_from' ? '2026-01-01' : metadata[column]);
    }
    const editReview = (review) =>
      lab.db.query('UPDATE local_claims SET review=$2 WHERE id=$1', [claim.id, review]);
    const manipulated = structuredClone(claim.review);
    manipulated.total++;
    manipulated.lines[0].paid++;
    manipulated.lines[0].adjustment--;
    manipulated.lines[0].rate++;
    await entry('SYN-0', 12501);
    await editReview(manipulated);
    await assert.rejects(store.command(approval), /SCHEDULE_CHANGED/);
    await editReview(claim.review);
    await entry('SYN-0', 12500);
    assert.deepEqual(await current(), claim);

    for (const action of ['approve', 'reserve', 'initiate', 'settle']) {
      const before = await current();
      const request = {
        action,
        id: claim.id,
        version: before.version,
        ...(action === 'settle' ? { bankReference: randomUUID(), confirmedCents: 12500 } : {}),
      };
      await alter();
      const work = (kind) => store.worklist({ kind, hours: '0', page: '0' });
      assert.equal((await work('SCHEDULE_MISMATCH')).total, 11);
      for (const kind of ['RESERVE', 'INITIATE', 'CONFIRM_SETTLEMENT'])
        assert.equal((await work(kind)).total, 0);
      assert.ok(
        (await store.scheduleLines(batch)).claims.every((c) => c.evidence === 'Schedule mismatch'),
      );
      await assert.rejects(store.command(request), /SCHEDULE_CHANGED/);
      assert.deepEqual(await current(), { ...before, referenceIssues: ['SCHEDULE_MISMATCH'] });
      await restore();
      await store.command(request);
    }
    const doc = (await store.unsent()).find((d) => d.claim_id === claim.id && d.kind === '835');
    await store.verifyOutbound(doc);
    const hash = createHash('sha256').update(JSON.stringify(doc.payload)).digest('hex');
    await alter();
    await assert.rejects(store.verifyOutbound(doc), /SCHEDULE_CHANGED/);
    await assert.rejects(store.sent(doc.id, hash), /SCHEDULE_CHANGED/);
    assert.equal((await current()).remit, 'READY');
    assert.ok((await store.unsent()).some((d) => d.id === doc.id));
    const next = randomUUID();
    await store.command({ action: 'start', id: next, trigger: 'SETTLEMENT' });
    for (let i = 0; i < 10 && (await store.pending()).some((r) => r.id === next); i++)
      await worker.tick();
    const [stopped] = await store.list(undefined, next);
    assert.equal(stopped.failureStage, 'PRICE_BATCH');
    assert.ok(stopped.claims.every((c) => !c.review));
    await restore();
    await store.command({ action: 'retry', id: next });
    for (let i = 0; i < 10 && (await store.pending()).some((r) => r.id === next); i++)
      await worker.tick();
    assert.equal((await store.list(undefined, next))[0].ready, true);
    assert.equal((await current()).remit, 'SENT');
    console.log(
      'Verified metadata, altered rate and matching review, unrelated rate, failed pricing, release gates, 835 rollback and recovery.',
    );
  }),
);
