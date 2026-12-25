import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { readFile, writeFile, utimes } from 'node:fs/promises';
import { join } from 'node:path';
import { createReceiptStore } from '@rez-claims/db';
import { InboundReceiptPoller } from '@rez-claims/domain';
import { LocalFolderExchangeAdapter } from '@rez-claims/integrations';
import { browserSandbox } from './lab-db.mjs';

// A different process for every pass ensures no cached observations survive.
if (process.send) {
  const [{ root, url }] = await once(process, 'message');
  assert.match(
    url,
    /^postgresql:\/\/claims_local:claims_local_only@127\.0\.0\.1:\d+\/claims_drill_[a-f0-9]{32}$/,
  );
  const store = createReceiptStore(url);
  try {
    const files = await LocalFolderExchangeAdapter.create(root);
    const poller = new InboundReceiptPoller(files, store);
    process.send(await poller.poll(Date.now()));
  } finally {
    await store.close();
    process.disconnect();
  }
} else {
  await browserSandbox(async ({ root, url, db }) => {
    await LocalFolderExchangeAdapter.create(root);
    const pass = async () => {
      const child = fork(new URL(import.meta.url), [], { timeout: 30000 });
      let result;
      child.once('message', (value) => {
        result = value;
      });
      const end = once(child, 'exit');
      child.send({ root, url });
      const [code] = await end;
      assert.equal(code, 0);
      assert.ok(result);
      return result;
    };
    const put = async (key, content) => {
      const path = join(root, 'inbound', key);
      await writeFile(path, content, { mode: 0o600 });
      const old = new Date(Date.now() - 120000);
      await utimes(path, old, old);
    };
    const history = async () =>
      (
        await db.query(
          "SELECT receipt_id,duplicate_of,sha256,action FROM inbound_files JOIN audit_events ON entity_id=receipt_id WHERE entity='inbound_file' ORDER BY receipt_id",
        )
      ).rows;
    const bytes = Buffer.from('SYNTHETIC-A');
    const sha = createHash('sha256').update(bytes).digest('hex');
    const archive = join(root, 'archive', sha + '.bin');
    await put('a.txt', bytes);
    const both = await Promise.all([pass(), pass()]);
    assert.equal(
      both.reduce((n, r) => n + r.recorded, 0),
      1,
    );
    assert.equal(
      both.reduce((n, r) => n + r.replayed, 0),
      1,
    );
    const original = await history();
    assert.equal(original.length, 1);
    assert.equal(original[0].action, 'FILE_ARCHIVED');
    assert.equal(original[0].sha256, sha);
    await put('b.txt', bytes);
    const corrupt = Buffer.from('SYNTHETIC-X');
    await writeFile(archive, corrupt);
    const failed = await pass();
    assert.equal(failed.failed, 2);
    assert.equal(failed.firstFailure, 'WRITE_ARCHIVE');
    assert.equal(failed.recorded + failed.replayed, 0);
    assert.deepEqual(await readFile(archive), corrupt);
    assert.deepEqual(await history(), original);
    await writeFile(archive, bytes);
    const recovered = await pass();
    assert.equal(recovered.recorded, 1);
    assert.equal(recovered.replayed, 1);
    const saved = await history();
    assert.equal(saved.length, 2);
    assert.equal(
      saved.find((r) => r.action === 'DUPLICATE_RECEIVED').duplicate_of,
      original[0].receipt_id,
    );
    // A conflicting archive event must not be hidden by one matching event.
    const extra = (await db.query(`INSERT INTO audit_events(actor,entity,entity_id,action)
      VALUES ('system','inbound_file',$1,'DUPLICATE_RECEIVED') RETURNING id`,
      [original[0].receipt_id])).rows[0].id;
    const disputed = await pass();
    assert.equal(disputed.failed, 2);
    assert.equal(disputed.replayed + disputed.recorded, 0);
    assert.equal(disputed.firstFailure, 'SAVE_RECEIPT');
    await db.query('DELETE FROM audit_events WHERE id=$1', [extra]);
    const duplicate = saved.find(r => r.duplicate_of);
    await db.query("UPDATE audit_events SET actor='other' WHERE entity_id=$1", [duplicate.receipt_id]);
    const isolated = await pass();
    assert.equal(isolated.failed, 1);
    assert.equal(isolated.replayed, 1);
    assert.equal(isolated.recorded, 0);
    await db.query("UPDATE audit_events SET actor='system' WHERE entity_id=$1", [duplicate.receipt_id]);
    const replay = await pass();
    assert.equal(replay.replayed, 2);
    assert.equal(replay.recorded, 0);
    assert.deepEqual(await history(), saved);
    await put('a.txt', 'SYNTHETIC-B');
    const replacement = await pass();
    assert.equal(replacement.recorded, 1);
    assert.equal(replacement.replayed, 1);
    assert.equal((await history()).length, 3);
    assert.deepEqual(await readFile(archive), bytes);
    assert.deepEqual(await readFile(join(root, 'inbound', 'b.txt')), bytes);
    // A damaged restore points the original at a different digest. A third
    // delivery must not promote itself or silently relink the existing copies.
    const replacementId = (await history()).find(row => row.sha256 !== sha).receipt_id;
    await db.query('UPDATE inbound_files SET duplicate_of=$1 WHERE receipt_id=$2',
      [replacementId, original[0].receipt_id]);
    await put('c.txt', bytes);
    const orphaned = await pass();
    assert.equal(orphaned.recorded, 0);
    assert.equal(orphaned.failed, 2);
    assert.equal(orphaned.replayed, 1);
    assert.equal((await history()).length, 3);
    console.log(
      'Concurrent receipt, corrupt archive, duplicate source, restart replay and same-size replacement passed.',
    );
  });
}
