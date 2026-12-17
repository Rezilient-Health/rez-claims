import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { mkdtemp, rm, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from 'pg';
import { createDeliveryStore } from '@rez-claims/db';
import { publishSyntheticProbe } from '@rez-claims/domain';
import { LocalFolderExchangeAdapter } from '@rez-claims/integrations';

test('restart after local publication, duplicate sends, missing and mismatched responses', async (t) => {
  const url = process.env.DATABASE_URL!;
  const target = new URL(url);
  assert.equal(target.pathname, '/claims_integration_test');
  assert.ok(['localhost', '127.0.0.1', 'postgres'].includes(target.hostname));
  assert.equal(target.search, '');
  const client = new Client({ connectionString: url });
  await client.connect();
  let store = createDeliveryStore(url);
  const root = await mkdtemp(join(tmpdir(), 'delivery-test-'));
  const files = await LocalFolderExchangeAdapter.create(root);
  const id = randomUUID(),
    other = randomUUID();
  t.after(async () => {
    await store.close();
    await rm(root, { recursive: true, force: true });
    try {
      await client.query('DELETE FROM audit_events WHERE entity_id IN ($1,$2)', [id, other]);
      await client.query('DELETE FROM outbound_files WHERE id IN ($1,$2)', [id, other]);
    } finally {
      await client.end();
    }
  });
  await assert.rejects(
    publishSyntheticProbe(
      files,
      {
        ...store,
        async confirm() {
          throw new Error('SIMULATED_STOP');
        },
      },
      id,
    ),
    /SIMULATED_STOP/,
  );
  assert.deepEqual(await readdir(join(root, 'outbound')), [id + '.txt']);
  await store.close();
  store = createDeliveryStore(url);
  await assert.rejects(
    store.acknowledge({ kind: 'TA1', interchange: 'SYN-I-' + id, result: 'REJECTED' }),
    /UNMATCHED/,
  );
  const [first] = await Promise.all([
    publishSyntheticProbe(files, store, id),
    publishSyntheticProbe(files, store, id),
  ]);
  await publishSyntheticProbe(
    {
      async publishOutbound() {
        throw new Error('UNEXPECTED_REPEAT');
      },
    },
    store,
    id,
  );
  assert.deepEqual(await readdir(join(root, 'outbound')), [id + '.txt']);
  assert.ok((await store.overdue(new Date(Date.now() + 1000))).some((r) => r.id === id));
  const response = { ...first, kind: '999', result: 'ACCEPTED' } as const;
  await assert.rejects(store.acknowledge({ ...response, transaction: 'SYN-wrong' }), /UNMATCHED/);
  await assert.rejects(store.prepare({ ...first, sha256: 'a'.repeat(64), size: 1 }), /CONFLICT/);
  assert.deepEqual(await Promise.all([store.acknowledge(response), store.acknowledge(response)]), [
    id,
    id,
  ]);
  await assert.rejects(store.acknowledge({ ...response, result: 'REJECTED' }), /CONFLICTING/);
  assert.ok(!(await store.overdue(new Date(Date.now() + 1000))).some((r) => r.id === id));
  const second = await publishSyntheticProbe(files, store, other);
  assert.equal(
    await store.acknowledge({ kind: 'TA1', interchange: second.interchange, result: 'REJECTED' }),
    other,
  );
  assert.equal(
    (await client.query('SELECT id FROM audit_events WHERE entity_id=$1', [id])).rowCount,
    3,
  );
});
