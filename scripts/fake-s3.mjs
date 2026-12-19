import assert from 'node:assert/strict';
export function fake(fault) {
  const keys = new Map();
  const modified = new Map();
  const reads = [];
  return {
    keys,
    fault,
    reads,
    async send({ input, constructor }) {
      const { Key } = input;
      if (constructor.name === 'ListObjectsV2Command') {
        if (input.Prefix.endsWith('/')) {
          const start = Number(input.ContinuationToken ?? 0);
          const all = [...keys.keys()].filter((k) => k.startsWith(input.Prefix));
          const rows = all.slice(start, start + 2).map((Key) => ({ Key }));
          return {
            Contents: rows,
            IsTruncated: start + 2 < all.length,
            NextContinuationToken: String(start + 2),
          };
        }
        assert.ok(keys.has(input.Prefix));
        return {
          Contents: [
            {
              Key: input.Prefix,
              Size: keys.get(input.Prefix).length,
              LastModified: modified.get(input.Prefix),
              ETag: this.fault === 'changed' ? 'other' : 'tag',
            },
          ],
        };
      }
      assert.ok(Key.startsWith('rez-claims-demo/'));
      if (constructor.name === 'PutObjectCommand') {
        assert.equal(input.IfNoneMatch, '*');
        assert.equal(input.ServerSideEncryption, 'AES256');
        assert.ok(!keys.has(Key));
        if (this.fault === 'collision') throw Error('COLLISION');
        keys.set(Key, Buffer.from(input.Body));
        modified.set(Key, new Date());
        return { VersionId: 'version', ETag: 'tag', ChecksumSHA256: input.ChecksumSHA256 };
      }
      assert.equal(constructor.name, 'GetObjectCommand');
      assert.equal(input.VersionId, 'version');
      assert.equal(input.IfMatch, 'tag');
      const data = Buffer.from(keys.get(Key));
      reads.push(Key);
      if (this.fault === 'pickup' && Key.includes('exchange/outbound/')) throw Error('INTERRUPTED');
      if (this.fault === 'archive' && Key.includes('archive/raw/')) data[0] ^= 1;
      return {
        ContentLength: data.length,
        VersionId: 'version',
        Body: { transformToByteArray: async () => data },
      };
    },
  };
}
