import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { sandbox } from './lab-db.mjs';
import { stage } from './contention.mjs';

await sandbox((lab) =>
  stage(lab, 1, async ({ store, worker }) => {
    const { rows } = await lab.db.query(
      `SELECT d.*,c.scenario FROM local_documents d JOIN local_claims c ON c.id=d.claim_id`,
    );
    assert.equal(rows.length, 26);
    const item = (scenario, kind) => rows.find((r) => r.scenario === scenario && r.kind === kind);
    const targets = [
      item('bad-isa', 'TA1'),
      item('reused-control', 'TA1'),
      item('professional', '999'),
      item('professional', '277CA'),
      item('exact-duplicate', '999'),
      item('exact-duplicate', '277CA'),
      item('possible-duplicate', '277CA'),
    ];
    // Roll the disposable database back to before its publication confirmations.
    await lab.db.query(
      "DELETE FROM audit_events WHERE entity='local_document' AND action='LOCAL_PUBLICATION'",
    );
    await lab.db.query('UPDATE local_documents SET sha256=NULL,sent_at=NULL');
    const update = async (id, payload) =>
      (
        await lab.db.query('UPDATE local_documents SET payload=$2 WHERE id=$1 RETURNING *', [
          id,
          payload,
        ])
      ).rows[0];
    for (const original of targets) {
      const { id, payload } = original;
      const valid = await update(id, payload);
      await store.verifyOutbound(valid);
      for (const change of [
        { receipt: randomUUID() },
        { kind: 'other' },
        { synthetic: false },
        { accepted: !payload.accepted },
        { errors: ['unexpected'] },
        { extra: true },
      ]) {
        const changed = { ...payload, ...change };
        await assert.rejects(
          store.verifyOutbound({ ...valid, payload: changed }),
          /INVALID_ACKNOWLEDGMENT/,
        );
        const damaged = await update(id, changed);
        await assert.rejects(store.verifyOutbound(damaged), /INVALID_ACKNOWLEDGMENT/);
        const digest = createHash('sha256').update(JSON.stringify(damaged.payload)).digest('hex');
        await assert.rejects(store.sent(id, digest), /INVALID_ACKNOWLEDGMENT/);
        await update(id, payload);
      }
    }
    const rejected = item('exact-duplicate', '277CA');
    await update(rejected.id, { ...rejected.payload, accepted: true });
    await worker.tick();
    const held = await store.unsent();
    assert.equal(held.length, 2);
    assert.ok(held.every((d) => d.claim_id === rejected.claim_id && d.failed_at));
    await update(rejected.id, rejected.payload);
    await worker.tick();
    await worker.tick();
    assert.equal((await store.unsent()).length, 0);
    const audit = await lab.db.query(
      "SELECT count(*)::int n,count(DISTINCT entity_id)::int ids FROM audit_events WHERE entity='local_document' AND action='LOCAL_PUBLICATION'",
    );
    assert.deepEqual(audit.rows, [{ n: 26, ids: 26 }]);
    console.log(
      '42 acknowledgment faults rejected before delivery and at commit. Both related responses held, 24 independent confirmations continued and 26 recovered once.',
    );
  }),
);
