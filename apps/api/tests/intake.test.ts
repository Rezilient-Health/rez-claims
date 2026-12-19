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
    detail: async (id) => {
      if (mode === 'failure') throw Error('private details');
      if (id !== receipt.id) return null;
      return {
        scenario: 'bad-isa' as const,
        format: '837' as const,
        text: 'SYNTHETIC',
        claim: null,
        state: 'REJECTED',
        reasons: ['INVALID_ISA'],
        archiveRef: 'private path',
      };
    },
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
  const detail = url + '/' + receipt.id;
  const viewed = await fetch(detail);
  assert.equal(viewed.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await viewed.json(), {
    scenario: 'bad-isa',
    format: '837',
    text: 'SYNTHETIC',
    claim: null,
    state: 'REJECTED',
    reasons: ['INVALID_ISA'],
  });
  assert.equal((await fetch(url + '/not-a-uuid')).status, 404);
  assert.equal(await (await fetch(url + '/' + randomUUID())).json(), null);
  mode = 'failure';
  assert.deepEqual(await (await fetch(detail)).json(), { error: 'verification_unavailable' });
  for (mode of ['invalid', 'failure']) {
    const unavailable = await fetch(url);
    assert.equal(unavailable.status, 503);
    assert.deepEqual(await unavailable.json(), { error: 'intake_unavailable' });
  }
  assert.deepEqual(await (await fetch(base + '/api/preview')).json(), demo.list());
});

test('fixed employee roles cannot read or trigger the sandbox intake exercise', async (t) => {
  let calls = 0;
  const server = createApiServer(undefined, {
    list: async () => [],
    requestExercise: async () => { calls++; },
    exerciseStatus: async () => { calls++; return { state: 'idle', attempt: 0 }; },
  }, undefined, 'admin');
  t.after(() => { server.close(); });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const url = 'http://127.0.0.1:' + address.port + '/api/intake-exercise';
  for (const method of ['GET', 'POST']) {
    const result = await fetch(url, { method, headers: { 'x-synthetic-run': '1' } });
    assert.equal(result.status, 404);
  }
  assert.equal(calls, 0);
});
