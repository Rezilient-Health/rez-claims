import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import {
  GetObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  type S3Client,
} from '@aws-sdk/client-s3';
import { S3ExchangeAdapter } from '@rez-claims/integrations';
import { InboundReceiptPoller } from '@rez-claims/domain';

type Command = GetObjectCommand | ListObjectsV2Command | PutObjectCommand;
const layout = {
  exchangeBucket: 'synthetic-exchange',
  archiveBucket: 'synthetic-archive',
  inboundPrefix: 'test/in/',
  outboundPrefix: 'test/out/',
  archivePrefix: 'original/',
  maxBytes: 100,
};
const client = (send: (cmd: Command) => unknown) =>
  ({ send: async (cmd: Command) => send(cmd) }) as unknown as Pick<S3Client, 'send'>;
const bytes = Buffer.from('sample');
const body = (value: Buffer) => ({
  ContentLength: value.length,
  Body: { transformToByteArray: async () => value },
});
const entry = { Key: 'test/in/sub/test', Size: 6, LastModified: new Date(0), ETag: 'version1' };

test('poll all pages, pin reads and verify archive on replay and same-size replacement', async () => {
  let version = 'version1';
  let modified = entry.LastModified;
  const copies = new Map<string, Buffer>();
  const stored = new Set<string>();
  let corrupt = false;
  const s3 = client((cmd) => {
    const input = cmd.input;
    if (cmd instanceof ListObjectsV2Command) {
      assert.equal(cmd.input.Prefix, layout.inboundPrefix);
      return cmd.input.ContinuationToken === 'two'
        ? { Contents: [{ ...entry, LastModified: modified, ETag: version }] }
        : {
            Contents: [{ Key: 'test/in/', Size: 0 }],
            IsTruncated: true,
            NextContinuationToken: 'two',
          };
    }
    if (cmd instanceof GetObjectCommand) {
      if (input.Bucket === layout.exchangeBucket) {
        assert.equal(cmd.input.IfMatch, version);
        assert.equal(cmd.input.Key, entry.Key);
        return { ...body(version === 'version1' ? bytes : Buffer.from('second')), ETag: version };
      }
      return body(corrupt ? Buffer.from('broken') : copies.get(cmd.input.Key!)!);
    }
    if (cmd instanceof PutObjectCommand) {
      assert.equal(input.Bucket, layout.archiveBucket);
      assert.equal(cmd.input.IfNoneMatch, '*');
      const key = cmd.input.Key!;
      assert.ok(key.startsWith(layout.archivePrefix));
      if (copies.has(key)) throw { $metadata: { httpStatusCode: 412 } };
      copies.set(key, Buffer.from(cmd.input.Body as Buffer));
      return {};
    }
    throw new Error();
  });
  const exchange = new S3ExchangeAdapter(s3, layout);
  const receipts = {
    async record(row: { sha256: string }) {
      if (stored.has(row.sha256)) return 'replayed' as const;
      stored.add(row.sha256);
      return 'recorded' as const;
    },
  };
  const poll = new InboundReceiptPoller(exchange, receipts);
  corrupt = true;
  assert.equal((await poll.poll(Date.now())).failed, 1);
  assert.equal(stored.size, 0);
  corrupt = false;
  assert.equal((await poll.poll(Date.now())).recorded, 1);
  assert.equal((await poll.poll(Date.now())).recorded, 0);
  // A replacement can share its timestamp and length with the prior object.
  modified = new Date();
  version = 'transient';
  assert.equal((await poll.poll(modified.getTime())).recorded, 0);
  version = 'version2';
  assert.equal((await poll.poll(modified.getTime())).recorded, 0);
  assert.equal(copies.size, 1);
  assert.equal(stored.size, 1);
  await assert.rejects(exchange.readInbound('sub/test', 'version1'), /EXCHANGE_READ_FAILED/);
  assert.equal((await poll.poll(Date.now())).recorded, 1);
  const restart = new InboundReceiptPoller(new S3ExchangeAdapter(s3, layout), receipts);
  assert.equal((await restart.poll(modified.getTime())).replayed, 0);
  const replay = await restart.poll(modified.getTime());
  assert.equal(replay.recorded, 0);
  assert.equal(replay.replayed, 1);
  assert.equal(stored.size, 2);
  assert.equal(copies.size, 2);
});
test('write-only outbound requires confirmed checksum and never reads on collision', async () => {
  const calls: string[] = [];
  const exchange = new S3ExchangeAdapter(
    client((cmd) => {
      calls.push(cmd.constructor.name);
      assert.ok(cmd instanceof PutObjectCommand);
      assert.equal(cmd.input.Bucket, layout.exchangeBucket);
      assert.equal(cmd.input.Key, 'test/out/example.txt');
      assert.equal(cmd.input.IfNoneMatch, '*');
      if (calls.length === 1) return { ChecksumSHA256: cmd.input.ChecksumSHA256 };
      if (calls.length === 2) throw new Error('private detail');
      if (calls.length === 3) throw { $metadata: { httpStatusCode: 412 } };
      return { ChecksumSHA256: 'wrong' };
    }),
    layout,
  );
  const result = await exchange.publishOutbound('example.txt', bytes);
  assert.equal(result.sha256, createHash('sha256').update(bytes).digest('hex'));
  for (let i = 0; i < 3; i++)
    await assert.rejects(exchange.publishOutbound('example.txt', bytes), {
      message: 'OUTBOUND_UNCONFIRMED',
    });
  assert.deepEqual(calls, Array(4).fill('PutObjectCommand'));
});
test('reject overlapping layouts, escaped paths, unlisted reads and broken pagination', async () => {
  const s3 = client(() => ({ IsTruncated: true, NextContinuationToken: 'repeat' }));
  for (const override of [
    { inboundPrefix: '' },
    { archiveBucket: layout.exchangeBucket },
    { outboundPrefix: 'test/' },
    { archivePrefix: '../' },
  ])
    assert.throws(
      () => new S3ExchangeAdapter(s3, { ...layout, ...override }),
      /INVALID_EXCHANGE_LAYOUT/,
    );
  const exchange = new S3ExchangeAdapter(s3, layout);
  await assert.rejects(exchange.listInbound(), /EXCHANGE_LIST_FAILED/);
  await assert.rejects(exchange.readInbound('unknown'), /EXCHANGE_READ_FAILED/);
  await assert.rejects(exchange.publishOutbound('../path', bytes), /INVALID_OUTBOUND_KEY/);
  await assert.rejects(exchange.archive('bad', bytes), /INVALID_ARCHIVE_KEY/);
  const bad = new S3ExchangeAdapter(
    client(() => ({ Contents: [{ ...entry, Key: 'test/out/leak' }] })),
    layout,
  );
  await assert.rejects(bad.listInbound(), { message: 'EXCHANGE_LIST_FAILED' });
});

test('archive recovery bounds the read and requires the original digest without listing', async () => {
  const digest = createHash('sha256').update(bytes).digest('hex');
  let reads = 0;
  let destroyed = 0;
  let consumed = 0;
  let size: number | undefined;
  let value = bytes;
  const exchange = new S3ExchangeAdapter(
    client((cmd) => {
      reads++;
      assert.ok(cmd instanceof GetObjectCommand);
      assert.equal(cmd.input.Bucket, layout.archiveBucket);
      assert.equal(cmd.input.Key, 'original/' + digest + '.bin');
      return {
        ContentLength: size,
        Body: {
          destroy() { destroyed++; },
          async transformToByteArray() { consumed++; return value; },
        },
      };
    }),
    layout,
  );
  await assert.rejects(exchange.readVerifiedArchive('../' + digest), /INVALID_ARCHIVE_DIGEST/);
  assert.equal(reads, 0);
  for (size of [undefined, -1, 1.5, layout.maxBytes + 1]) {
    await assert.rejects(exchange.readVerifiedArchive(digest), /ARCHIVE_READ_FAILED/);
  }
  assert.equal(destroyed, 4);
  assert.equal(consumed, 0);
  size = bytes.length + 1;
  await assert.rejects(exchange.readVerifiedArchive(digest), /ARCHIVE_READ_FAILED/);
  size = bytes.length;
  value = Buffer.from('broken');
  await assert.rejects(exchange.readVerifiedArchive(digest), /ARCHIVE_READ_FAILED/);
  value = bytes;
  assert.deepEqual(await exchange.readVerifiedArchive(digest), bytes);
  const missing = new S3ExchangeAdapter(client(() => { throw Error('private key'); }), layout);
  await assert.rejects(missing.readVerifiedArchive(digest), { message: 'ARCHIVE_READ_FAILED' });
});

test('incomplete S3 discovery and unconfirmed same-size reads cannot create receipts', async () => {
  let tag: string | undefined;
  let consumed = 0, closed = 0, writes = 0;
  let incomplete = false;
  const exchange = new S3ExchangeAdapter(client(cmd => {
    if (cmd instanceof ListObjectsV2Command)
      return { Contents: [entry], IsTruncated: false, NextContinuationToken: incomplete ? 'next' : undefined };
    if (cmd instanceof PutObjectCommand) {
      writes++;
      return {};
    }
    assert.equal(cmd.input.IfMatch, entry.ETag);
    return { ETag: tag, ContentLength: bytes.length, Body: {
      destroy() { closed++; },
      async transformToByteArray() { consumed++; return bytes; },
    } };
  }), layout);
  const poll = new InboundReceiptPoller(exchange, {
    async record() { assert.fail('Unexpected receipt'); },
  });
  for (tag of [undefined, 'replacement']) {
    assert.equal((await poll.poll(Date.now())).failed, 1);
  }
  assert.deepEqual([closed, consumed, writes], [2, 0, 0]);
  tag = entry.ETag;
  incomplete = true;
  await assert.rejects(exchange.listInbound(), /EXCHANGE_LIST_FAILED/);
  await assert.rejects(exchange.readInbound('sub/test'), /EXCHANGE_READ_FAILED/);
  incomplete = false;
  await exchange.listInbound();
  assert.deepEqual(await exchange.readInbound('sub/test'), bytes);
  assert.deepEqual([closed, consumed, writes], [2, 1, 0]);
});
