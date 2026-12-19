import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, open, readFile, readdir, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { LocalFolderExchangeAdapter } from '@rez-claims/integrations';

async function fixture(t: { after(fn: () => Promise<void>): void }) {
  const root = await mkdtemp(join(tmpdir(), 'claims-adapter-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  return { root, adapter: await LocalFolderExchangeAdapter.create(root) };
}
test('lists and reads exact binary bytes without changing inbound', async (t) => {
  const { root, adapter } = await fixture(t);
  const bytes = Buffer.from([0, 255, 13, 10, 42, 126]);
  await writeFile(join(root, 'inbound', 'synthetic.dat'), bytes);
  const objects = await adapter.listInbound();
  assert.equal(objects.length, 1);
  assert.equal(objects[0]?.size, bytes.length);
  assert.deepEqual(await adapter.readInbound('synthetic.dat'), bytes);
  const stored = await adapter.archive('receipt.dat', bytes);
  assert.equal(stored.sha256, createHash('sha256').update(bytes).digest('hex'));
  assert.deepEqual(await readFile(join(root, 'archive', 'receipt.dat')), bytes);
  assert.deepEqual(await readFile(join(root, 'inbound', 'synthetic.dat')), bytes);
});
test('fixture, archive and outbound replay are idempotent under concurrent writers and never overwrite', async (t) => {
  const { root, adapter } = await fixture(t);
  for (const [area, publish] of [
    ['inbound', adapter.publishFixture.bind(adapter)],
    ['archive', adapter.archive.bind(adapter)],
    ['outbound', adapter.publishOutbound.bind(adapter)],
  ] as const) {
    const bytes = Buffer.from('SYNTHETIC');
    const results = await Promise.all(Array.from({ length: 8 }, () => publish('same.txt', bytes)));
    for (const result of results) assert.deepEqual(result, results[0]);
    await assert.rejects(publish('same.txt', Buffer.from('DIFFERENT')), { message: 'OBJECT_CONTENT_CONFLICT' });
    assert.deepEqual(await readFile(join(root, area, 'same.txt')), bytes);
    assert.deepEqual(await readdir(join(root, area)), ['same.txt']);
  }
});
test('competing different writes yield exactly one stored value', async (t) => {
  const { root, adapter } = await fixture(t);
  const outcomes = await Promise.allSettled([
    adapter.archive('race.txt', Buffer.from('FIRST')),
    adapter.archive('race.txt', Buffer.from('SECOND')),
  ]);
  assert.equal(outcomes.filter((o) => o.status === 'fulfilled').length, 1);
  assert.equal(outcomes.filter((o) => o.status === 'rejected').length, 1);
  assert.ok(['FIRST', 'SECOND'].includes(await readFile(join(root, 'archive', 'race.txt'), 'utf8')));
});
test('rejects traversal, symlinks and unsafe directory replacement with opaque errors', async (t) => {
  const { root, adapter } = await fixture(t);
  const secret = join(root, 'outside.txt');
  await writeFile(secret, 'SYNTHETIC OUTSIDE CONTENT');
  for (const key of ['../outside.txt', '/tmp/outside.txt', 'a/b', '..', 'a\\b']) {
    await assert.rejects(adapter.readInbound(key), { message: 'LOCAL_READ_FAILED' });
    await assert.rejects(adapter.archive(key, Buffer.from('no')), { message: 'LOCAL_WRITE_FAILED' });
  }
  await symlink(secret, join(root, 'inbound', 'link.txt'));
  assert.deepEqual(await adapter.listInbound(), []);
  await assert.rejects(adapter.readInbound('link.txt'), { message: 'LOCAL_READ_FAILED' });
  await symlink(secret, join(root, 'archive', 'link.txt'));
  await assert.rejects(adapter.archive('link.txt', Buffer.from('no')), { message: 'LOCAL_WRITE_FAILED' });
  await rm(join(root, 'outbound'), { recursive: true });
  await symlink(join(root, 'inbound'), join(root, 'outbound'));
  await assert.rejects(adapter.publishOutbound('no.txt', Buffer.from('no')), { message: 'LOCAL_WRITE_FAILED' });
  assert.equal(await readFile(secret, 'utf8'), 'SYNTHETIC OUTSIDE CONTENT');
});
test('snapshots caller bytes before asynchronous publication', async (t) => {
  const { root, adapter } = await fixture(t);
  const bytes = Buffer.from('ORIGINAL');
  const pending = adapter.archive('snapshot.txt', bytes);
  bytes.fill(0);
  await pending;
  assert.equal(await readFile(join(root, 'archive', 'snapshot.txt'), 'utf8'), 'ORIGINAL');
});

test('local rehearsal reads only its exact keys and fails closed on missing or unsafe inputs', async (t) => {
  const { root, adapter } = await fixture(t);
  const inbound = join(root, 'inbound');
  await writeFile(join(inbound, 'old batch.json'), 'old');
  await writeFile(join(inbound, 'first.json'), 'one');
  await writeFile(join(inbound, 'second.json'), 'two');
  const found = await adapter.listExpectedInbound(['second.json', 'first.json', 'first.json']);
  assert.deepEqual(found.map((f) => [f.key, f.size]), [['first.json', 3], ['second.json', 3]]);
  await symlink(join(inbound, 'first.json'), join(inbound, 'link.json'));
  for (const key of ['missing.json', '../input.json', 'link.json'])
    await assert.rejects(adapter.listExpectedInbound(['first.json', key]), { message: 'LOCAL_LIST_FAILED' });
  assert.equal(await readFile(join(inbound, 'old batch.json'), 'utf8'), 'old');
});

test('outbound verification reads a known key without writing or following links', async (t) => {
  const { root, adapter } = await fixture(t);
  assert.equal(await adapter.outboundDigest('missing.json'), null);
  const stored = await adapter.publishOutbound('saved.json', Buffer.from('synthetic'));
  assert.equal(await adapter.outboundDigest('saved.json'), stored.sha256);
  await symlink(join(root, 'outbound', 'saved.json'), join(root, 'outbound', 'link.json'));
  for (const key of ['link.json', '../saved.json']) {
    await assert.rejects(adapter.outboundDigest(key), { message: 'LOCAL_OUTBOUND_READ_FAILED' });
  }
  assert.deepEqual((await readdir(join(root, 'outbound'))).sort(), ['link.json', 'saved.json']);
});

test('a replacement while the original descriptor is open invalidates its bytes', async (t) => {
  const { root, adapter } = await fixture(t);
  const key = 'synthetic.dat';
  const path = join(root, 'inbound', key);
  const temp = join(root, 'replacement');
  await writeFile(path, 'FIRST');
  await writeFile(temp, 'OTHER');
  const [item] = await adapter.listExpectedInbound([key]);
  const handle = await open(path);
  await handle.close();
  const prototype = Object.getPrototypeOf(handle);
  const read = prototype.readFile;
  t.mock.method(prototype, 'readFile', async function (this: typeof handle) {
    const bytes = await read.call(this);
    await rename(temp, path);
    return bytes;
  }, { times: 1 });
  await assert.rejects(adapter.readInbound(key, item!.revision), /LOCAL_READ_FAILED/);
  const [next] = await adapter.listInbound();
  assert.deepEqual(await adapter.readInbound(key, next!.revision), Buffer.from('OTHER'));
});
