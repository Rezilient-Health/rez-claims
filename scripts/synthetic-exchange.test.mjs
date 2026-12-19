import { test } from 'node:test';
import assert from 'node:assert/strict';
import { exercise } from './synthetic-exchange.mjs';
import { fake } from './fake-s3.mjs';
test('fresh version-bound synthetic drop, archive, processing and pickup', async () => {
  const client = fake();
  const result = await exercise(client, {});
  assert.equal(client.keys.size, 5);
  assert.equal(client.reads.length, 5);
  assert.deepEqual(client.keys.get(result.inbound), client.keys.get(result.archive));
  assert.equal(JSON.parse(client.keys.get(result.output)).id, result.id);
  const manifest = JSON.parse(client.keys.get(result.processing + 'receipt.json'));
  assert.equal(manifest.index.sha256, manifest.sha256);
  assert.deepEqual(manifest.index.entries, [{
    group: '9', transaction: '01', version: 'FIXTURE', format: '837P', firstSegment: 3, lastSegment: 6,
  }]);
  assert.ok(
    client.reads.indexOf(result.archive) < client.reads.indexOf(result.processing + 'receipt.json'),
  );
});
for (const fault of ['collision', 'changed', 'archive'])
  test('stop before processing on ' + fault, async () => {
    const client = fake(fault);
    await assert.rejects(
      exercise(client, {}),
      fault === 'archive' ? /INTAKE_FAILED/ : fault === 'changed' ? /SOURCE_CHANGED/ : /COLLISION/,
    );
    assert.ok(
      [...client.keys.keys()].every((k) => !k.includes('outbound') && !k.includes('processing')),
    );
    if (fault !== 'archive') assert.equal(client.reads.length, 0);
  });
