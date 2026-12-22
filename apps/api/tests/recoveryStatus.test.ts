import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApiServer } from '@rez-claims/api';

test('local status serves only the closed synthetic summary and rejects changes', async (t) => {
  const folder = await mkdtemp(join(tmpdir(), 'claims-status-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const file = join(folder, 'latest.json');
  const endpoint = async (role: 'sandbox' | 'admin') => {
    const server = createApiServer(undefined, undefined, undefined, role, undefined, folder);
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => {
      server.close();
      server.closeAllConnections();
    });
    const addr = server.address();
    assert.ok(addr && typeof addr !== 'string');
    return 'http://127.0.0.1:' + addr.port + '/api/recovery-status';
  };
  const url = await endpoint('sandbox');
  assert.deepEqual(await (await fetch(url)).json(), { state: 'empty' });
  assert.equal((await fetch(url, { method: 'POST' })).status, 405);
  const checkedAt = new Date().toISOString();
  const valid = { state: 'verified', version: 9, checkedAt };
  await writeFile(file, JSON.stringify(valid));
  const result = await fetch(url);
  assert.equal(result.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await result.json(), valid);
  const latest = { ...valid, version: 13 };
  await writeFile(file, JSON.stringify(latest));
  assert.deepEqual(await (await fetch(url)).json(),latest);
  assert.equal((await fetch(await endpoint('admin'))).status, 404);
  for (const bad of [
    { ...valid, path: 'private' },
    { ...valid, version: 14 },
    { state: 'failed', checkedAt, claim: 'SYN-ID' },
    'x'.repeat(600),
  ]) {
    await writeFile(file, JSON.stringify(bad));
    const response = await fetch(url);
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), { error: 'unavailable' });
  }
  await rm(file);
  await writeFile(join(folder, 'other'), JSON.stringify(valid));
  await symlink(join(folder, 'other'), file);
  assert.equal((await fetch(url)).status, 503);
});
