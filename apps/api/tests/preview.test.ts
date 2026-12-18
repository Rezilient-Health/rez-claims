import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApiServer } from '@rez-claims/api';
import { createPreview } from '@rez-claims/api';

test('preview persists one competing update and prevents clearing unresolved holds', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'review-'));
  const preview = createPreview(root);
  const server = createApiServer(preview);
  t.after(() => {
    server.close();
    rmSync(root, { recursive: true, force: true });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const url = 'http://127.0.0.1:' + address.port + '/api/preview';
  const post = async (action: string, revision: number, id = 'WM-10482') =>
    (
      await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Claims-Preview': '1' },
        body: JSON.stringify({ action, revision, id }),
      })
    ).status;
  assert.deepEqual(
    (await Promise.all([post('Start review', 0), post('Start review', 0)])).sort(),
    [200, 409],
  );
  for (const injected of [
    { generated: true },
    { snapshot: {} },
    { transition: { run: 3 } },
    { at: new Date().toISOString() },
  ]) {
    const forged = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Claims-Preview': '1' },
      body: JSON.stringify({ id: 'WM-10482', revision: 1, action: 'Escalate', ...injected }),
    });
    assert.equal(forged.status, 400);
  }
  assert.equal(await post('Mark reviewed', 1), 409);
  assert.equal(await post('Escalate', 1), 200);
  assert.equal(await post('Pay', 2), 400);
  assert.equal(await post('Mark reviewed', 0, 'WM-10481'), 200);
  const provider = preview.list().find((c) => c.id === 'WM-10479')!;
  assert.equal(
    await post('Request updated provider roster', provider.history.length, provider.id),
    200,
  );
  assert.equal(
    await post('Request updated provider roster', provider.history.length, provider.id),
    409,
  );
  const restored = createPreview(root).list();
  const pending = restored.find((c) => c.id === provider.id)!;
  assert.equal(pending.stage, 'held');
  assert.deepEqual(pending.flowActions, ['Confirm provider match', 'Reject provider match']);
  assert.equal(pending.history.at(-1)?.action, 'Request updated provider roster');
  assert.equal(restored[0]?.status, 'Escalated');
  assert.equal(restored[0]?.history.length, 2);
  assert.equal(restored[1]?.status, 'Reviewed');
});
