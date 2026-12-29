import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { S3ExchangeAdapter } from '@rez-claims/integrations';

// Exercise the exact bytes from the local Finance release. This fixture has
// no AWS client, partner configuration or ability to transmit a file.
export async function checkTestTransport(files, receipt) {
  const root = 'rez-claims-demo/' + randomUUID() + '/';
  const layout = {
    exchangeBucket: 'synthetic-drop',
    archiveBucket: 'synthetic-private',
    inboundPrefix: root + 'in/',
    outboundPrefix: root + 'out/',
    archivePrefix: root + 'archive/',
    maxBytes: 65536,
  };
  const { key, digest } = receipt;
  const bytes = await files.readVerifiedArchive(digest);
  assert.equal(await files.outboundDigest(key), digest);
  const archiveKey = digest + '.bin';
  const objects = new Map();
  let loseReply = false;
  let collisions = 0;
  const connect = () => new S3ExchangeAdapter({
    async send({ input, constructor }) {
      const archive = input.Bucket === layout.archiveBucket;
      assert.equal(input.Bucket, archive ? layout.archiveBucket : layout.exchangeBucket);
      assert.equal(input.Key, archive ? layout.archivePrefix + archiveKey : layout.outboundPrefix + key);
      if (constructor.name === 'GetObjectCommand') {
        assert.ok(archive, 'outbound must stay write-only');
        const blob = objects.get(input.Key);
        return { ContentLength: blob.length, Body: { transformToByteArray: async () => blob } };
      }
      assert.equal(constructor.name, 'PutObjectCommand');
      assert.equal(input.IfNoneMatch, '*');
      assert.equal(input.ChecksumSHA256, createHash('sha256').update(bytes).digest('base64'));
      if (objects.has(input.Key)) {
        collisions++;
        throw Object.assign(Error('Already stored'), { $metadata: { httpStatusCode: 412 } });
      }
      objects.set(input.Key, Buffer.from(input.Body));
      if (loseReply) throw Error('LOST_REPLY');
      return { ChecksumSHA256: input.ChecksumSHA256 };
    },
  }, layout);
  const adapter = connect();
  assert.equal((await adapter.archive(archiveKey, bytes)).sha256, digest);
  assert.deepEqual(await connect().readVerifiedArchive(digest), bytes);
  const result = await adapter.publishOutbound(key, bytes);
  assert.deepEqual(result, { key, sha256: digest, size: bytes.length });
  assert.deepEqual(objects.get(layout.outboundPrefix + key), bytes);
  // Separate rehearsal of ambiguous delivery. A collision after restart
  // cannot prove pickup or permit overwriting the existing object.
  objects.clear();
  await adapter.archive(archiveKey, bytes);
  loseReply = true;
  await assert.rejects(adapter.publishOutbound(key, bytes), /OUTBOUND_UNCONFIRMED/);
  loseReply = false;
  const previous = objects.get(layout.outboundPrefix + key);
  assert.deepEqual(previous, bytes);
  await assert.rejects(connect().publishOutbound(key, bytes), /OUTBOUND_UNCONFIRMED/);
  assert.equal(objects.get(layout.outboundPrefix + key), previous);
  assert.equal(collisions, 1);
  assert.equal(objects.size, 2);
  assert.deepEqual(await connect().readVerifiedArchive(digest), bytes);
}
