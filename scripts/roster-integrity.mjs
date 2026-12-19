import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { createRosterStore } from '@rez-claims/db';
import { referenceTemplate } from '@rez-claims/contracts';
import { sandbox } from './lab-db.mjs';
import { stage } from './contention.mjs';
import { setTimeout as delay } from 'node:timers/promises';

await sandbox((lab) =>
  stage(lab, 1, async ({ store, worker, ids: [batch], rows: [claim] }) => {
    const snapshots = createRosterStore(lab.url);
    const original = await snapshots.read(claim.review.roster);
    let other;
    try {
      // Identical eligibility for this claim, but the imported CSV bytes differ.
      other = await snapshots.load({
        ...referenceTemplate.roster,
        members: referenceTemplate.roster.members + '\n',
      });
    } finally {
      await snapshots.close();
    }
    assert.notEqual(other, original.id);
    const current = async () =>
      (await store.list(undefined, batch))[0].claims.find((c) => c.id === claim.id);
    const review = (value) =>
      lab.db.query('UPDATE local_claims SET review=$2 WHERE id=$1', [claim.id, value]);
    const change = (records, hash = original.sourceHash) =>
      lab.db.query('UPDATE roster_snapshots SET records=$2,source_hash=$3 WHERE id=$1', [
        original.id,
        records,
        hash,
      ]);
    const restore = () => change(original.records);
    const drift = structuredClone(original.records);
    drift.members[1].engaged = 'N';
    const approval = { action: 'approve', id: claim.id, version: claim.version };
    const mismatch = () => store.worklist({ kind: 'ROSTER_MISMATCH', hours: '0', page: '0' });
    await review({ ...claim.review, roster: other });
    assert.deepEqual(
      (await mismatch()).items.map((c) => c.claim),
      [claim.id],
    );
    await assert.rejects(store.command(approval), /ROSTER_CHANGED/);
    await review(claim.review);
    await change(original.records, '0'.repeat(64));
    await assert.rejects(store.command(approval), /ROSTER_CHANGED/);
    await restore();
    assert.deepEqual(await current(), claim);
    for (const action of ['approve', 'reserve', 'initiate', 'settle']) {
      const before = await current();
      const cmd = {
        id: claim.id,
        action,
        version: before.version,
        ...(action === 'settle' ? { confirmedCents: 12500, bankReference: randomUUID() } : {}),
      };
      await change(drift);
      const flagged = await mismatch();
      assert.equal(flagged.total, 11);
      assert.ok(
        flagged.items.every(
          (c) => !c.flags.some((f) => ['RESERVE', 'INITIATE', 'CONFIRM_SETTLEMENT'].includes(f)),
        ),
      );
      await assert.rejects(store.command(cmd), /ROSTER_CHANGED/);
      assert.deepEqual(await current(), { ...before, referenceIssues: ['ROSTER_MISMATCH'] });
      await restore();
      assert.equal((await mismatch()).total, 0);
      await store.command(cmd);
    }
    const doc = (await store.unsent()).find((d) => d.claim_id === claim.id && d.kind === '835');
    await store.verifyOutbound(doc);
    await review({ ...claim.review, eligible: false });
    await assert.rejects(store.verifyOutbound(doc), /REPRICE_REQUIRED/);
    await review(claim.review);
    await change(drift);
    await assert.rejects(store.verifyOutbound(doc), /ROSTER_CHANGED/);
    await assert.rejects(
      store.sent(doc.id, createHash('sha256').update(JSON.stringify(doc.payload)).digest('hex')),
      /ROSTER_CHANGED/,
    );
    assert.equal((await current()).remit, 'READY');
    const next = randomUUID();
    const processNext = async () => {
      const deadline = Date.now() + 30000;
      while ((await store.pending()).some((r) => r.id === next)) {
        assert.ok(Date.now() < deadline);
        await worker.tick();
        await delay(100);
      }
      return (await store.list(undefined, next))[0];
    };
    await store.command({ action: 'start', id: next, trigger: 'SETTLEMENT' });
    const blocked = await processNext();
    assert.equal(blocked.failureStage, 'PRICE_BATCH');
    assert.ok(blocked.claims.every((c) => !c.review));
    await restore();
    await store.command({ action: 'retry', id: next });
    assert.equal((await processNext()).ready, true);
    assert.equal((await current()).remit, 'SENT');
    console.log(
      'Alternate roster, changed hash, unrelated member drift, eligibility mismatch, 835 rollback and worker recovery verified.',
    );
  }),
);
