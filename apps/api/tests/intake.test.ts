import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createApiServer, createPreview } from '@rez-claims/api';

test('intake exposes only receipt metadata and stays separate from demo activity', async (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'intake-test-'));
  const demo = createPreview(directory);
  const receipt = {
    id: randomUUID(),
    receivedAt: new Date().toISOString(),
    size: 12,
    duplicateOf: null,
  };
  let mode = 'empty';
  const server = createApiServer(demo, {
    list: async () => {
      if (mode === 'empty') return [];
      if (mode === 'failure') throw new Error('synthetic database details');
      if (mode === 'invalid') return [{ ...receipt, id: 'unsafe input' }];
      return [{ ...receipt, archiveRef: 'synthetic file path' }];
    },
  });
  t.after(() => {
    server.close();
    rmSync(directory, { recursive: true, force: true });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const base = 'http://127.0.0.1:' + address.port;
  const url = base + '/api/intake';
  assert.deepEqual(await (await fetch(url)).json(), { receipts: [] });
  mode = 'ready';
  const response = await fetch(url);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await response.json(), { receipts: [receipt] });
  assert.equal((await fetch(url, { method: 'POST' })).status, 404);
  for (mode of ['invalid', 'failure']) {
    const unavailable = await fetch(url);
    assert.equal(unavailable.status, 503);
    assert.deepEqual(await unavailable.json(), { error: 'intake_unavailable' });
  }
  assert.deepEqual(await (await fetch(base + '/api/preview')).json(), demo.list());
});
