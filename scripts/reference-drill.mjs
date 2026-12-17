import { sandbox } from './lab-db.mjs';
import { stage } from './contention.mjs';
import { referenceTemplate, Reference } from '@rez-claims/contracts';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
await sandbox(async (lab) =>
  stage(lab, 1, async ({ store, worker, ids }) => {
    const draft = Reference.parse(referenceTemplate);
    draft.entries[0].rateCents = 9900;
    draft.roster.members = draft.roster.members.replace('SYN-M1,SYN-E,Y', 'SYN-M1,SYN-E,N');
    await assert.rejects(store.importReference({ ...draft, status: 'SIGNED' }));
    await store.importReference(draft);
    await store.importReference(draft);
    await assert.rejects(store.importReference(referenceTemplate), /VERSION_CONFLICT/);
    const id = randomUUID();
    await store.command({
      action: 'start',
      id,
      trigger: 'INITIATION',
      referenceVersion: draft.version,
    });
    for (let i = 0; i < 4 && (await store.pending()).length; i++) await worker.tick();
    const get = async (id) => (await store.list(undefined, id))[0].claims;
    const rows = await get(id);
    const claim = rows.find((c) => c.scenario === 'professional');
    assert.equal(claim.review.total, 9900);
    assert.equal(rows.find((c) => c.scenario === 'facility').claim, 'HELD');
    await store.command({ action: 'approve', id: claim.id, version: claim.version });
    assert.equal(
      (await get(ids[0])).find((c) => c.scenario === 'professional').review.total,
      12500,
    );
    console.log('Reference version pinned, roster hold preserved, previous price unchanged.');
  }),
);
