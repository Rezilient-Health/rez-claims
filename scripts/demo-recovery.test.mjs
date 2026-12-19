import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPreview } from '@rez-claims/api';
import { demoPaymentAudit, demoDelivery } from '@rez-claims/contracts';
import { backupDemo, rehearseDemo } from './demo-recovery.mjs';

const hash = (data) => createHash('sha256').update(data).digest('hex');
const id = 'WM-10472';
const row = (demo) => demo.list().find((c) => c.id === id);
function act(demo, action, replyDelivery) {
  const revision = row(demo).history.length;
  return demo.update({ id, revision, action, ...(replyDelivery ? { replyDelivery } : {}) });
}
async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'demo-gates-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const demo = createPreview(root);
  assert.ok(act(demo, 'Resolve hold'));
  const read = () => readFile(join(root, 'review-history.json'));
  const backup = async () => backupDemo(hash(await read()), root, read, demo.list);
  return { root, demo, read, backup };
}

test('recovery preserves independent decisions through approval, funding, 835 rejection and settlement', async (t) => {
  const { root, demo, read, backup } = await fixture(t);
  const delivery = demoDelivery(row(demo));
  for (const [allowed, forbidden, reply] of [
    ['Approve claim', 'Prepare payment run'],
    ['Prepare payment run', 'Approve payment'],
    ['Confirm funding', 'Approve payment'],
    ['Approve payment', 'Record initiation'],
    ['Record initiation', 'Send remittance'],
    ['Send remittance', 'Confirm settlement'],
    ['Simulate 999 rejection', 'Reconcile payment', delivery],
    ['Confirm settlement', 'Send remittance'],
    ['Record 835 rejection review', 'Reconcile payment', delivery],
  ]) {
    const saved = await read();
    const digest = await backup();
    let scratch;
    const result = await rehearseDemo(digest, root, (copy, dir) => {
      scratch = dir;
      assert.deepEqual(demo.list(), copy.list());
      assert.equal(act(copy, forbidden), false, forbidden);
      assert.ok(act(copy, allowed, reply), allowed);
      assert.equal(act(copy, allowed, reply), false);
      assert.deepEqual(createPreview(dir).list(), copy.list());
      if (allowed === 'Record 835 rejection review') {
        const audit = demoPaymentAudit(row(copy), 1);
        assert.equal(audit.stage, 'awaitingCorrection');
        assert.equal(audit.delivery, delivery);
      }
    });
    assert.ok(result.staleRejected > 0);
    await assert.rejects(stat(scratch), { code: 'ENOENT' });
    assert.deepEqual(await read(), saved);
    assert.ok(act(demo, allowed, reply));
  }
});

test('backup fails closed on drift and overwrite, restore rejects corruption and changed projections', async (t) => {
  const { root, demo, read, backup } = await fixture(t);
  await assert.rejects(backupDemo('0'.repeat(64), root, read, demo.list));
  await assert.rejects(backupDemo(hash(await read()), root, read, async () => []));
  const digest = await backup();
  await assert.rejects(backup(), { code: 'EEXIST' });
  const path = join(root, digest + '.json');
  const changed = JSON.parse(await readFile(path));
  changed.queueDigest = 'a'.repeat(64);
  const bytes = JSON.stringify(changed);
  await writeFile(path, bytes);
  await assert.rejects(rehearseDemo(digest, root), /Changed snapshot/);
  await writeFile(join(root, hash(bytes) + '.json'), bytes);
  await assert.rejects(rehearseDemo(hash(bytes), root), /Preview changed/);
});
