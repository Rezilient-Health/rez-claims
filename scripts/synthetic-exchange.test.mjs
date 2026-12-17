import { test } from 'node:test';
import assert from 'node:assert/strict';
import { exercise } from './synthetic-exchange.mjs';
function fake(fault) {
  const keys = new Map();
  const reads = [];
  return {
    keys,
    reads,
    async send({ input, constructor }) {
      const { Key } = input;
      if (constructor.name === 'ListObjectsV2Command') {
        assert.ok(keys.has(input.Prefix));
        return {
          Contents: [
            {
              Key: input.Prefix,
              Size: keys.get(input.Prefix).length,
              LastModified: new Date(),
              ETag: fault === 'changed' ? 'other' : 'tag',
            },
          ],
        };
      }
      assert.ok(Key.startsWith('rez-claims-demo/'));
      if (constructor.name === 'PutObjectCommand') {
        assert.equal(input.IfNoneMatch, '*');
        assert.equal(input.ServerSideEncryption, 'AES256');
        assert.ok(!keys.has(Key));
        if (fault === 'collision') throw Error('COLLISION');
        keys.set(Key, Buffer.from(input.Body));
        return { VersionId: 'version', ETag: 'tag', ChecksumSHA256: input.ChecksumSHA256 };
      }
      assert.equal(constructor.name, 'GetObjectCommand');
      assert.equal(input.VersionId, 'version');
      assert.equal(input.IfMatch, 'tag');
      const data = Buffer.from(keys.get(Key));
      reads.push(Key);
      if (fault === 'archive' && Key.includes('archive/raw/')) data[0] ^= 1;
      return {
        ContentLength: data.length,
        VersionId: 'version',
        Body: { transformToByteArray: async () => data },
      };
    },
  };
}
test('fresh version-bound synthetic drop, archive, processing and pickup', async () => {
  const client = fake();
  const result = await exercise(client, {});
  assert.equal(client.keys.size, 5);
  assert.equal(client.reads.length, 5);
  assert.deepEqual(client.keys.get(result.inbound), client.keys.get(result.archive));
  assert.equal(JSON.parse(client.keys.get(result.output)).id, result.id);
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
