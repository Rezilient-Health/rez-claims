import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir, rename, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { InboundReceiptPoller, type ArchivedReceipt } from '@rez-claims/domain';
import { LocalFolderExchangeAdapter } from '@rez-claims/integrations';
import { runIntake } from '@rez-claims/worker';

async function fixture(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), 'claims-intake-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const files = await LocalFolderExchangeAdapter.create(root);
  const records: ArchivedReceipt[] = [];
  const receipts = {
    async record(row: ArchivedReceipt) {
      records.push(row);
      return 'recorded' as const;
    },
  };
  const inbound = join(root, 'inbound', 'synthetic.dat');
  const now = Date.now();
  const put = async (value: string, age = 0) => {
    await writeFile(inbound, value);
    const date = new Date(now - age);
    await utimes(inbound, date, date);
  };
  return { root, now, files, records, receipts, inbound, put };
}

test('requires two stable sizes, then archives exact bytes and records opaque provenance', async (t) => {
  const { root, now, files, records, receipts, inbound, put } = await fixture(t);
  const poller = new InboundReceiptPoller(files, receipts);
  await put('SYN');
  await poller.poll(now);
  await put('SYNTHETIC');
  await poller.poll(now);
  assert.equal(records.length, 0);
  await poller.poll(now);
  await poller.poll(now);
  const digest = createHash('sha256').update('SYNTHETIC').digest('hex');
  assert.deepEqual(records, [
    {
      sourceHash: createHash('sha256').update('synthetic.dat').digest('hex'),
      sha256: digest,
      size: 9,
      archiveRef: digest + '.bin',
    },
  ]);
  assert.equal(await readFile(inbound, 'utf8'), 'SYNTHETIC');
  assert.equal(await readFile(join(root, 'archive', digest + '.bin'), 'utf8'), 'SYNTHETIC');
});

test('old files ingest immediately and retry a failed database write using the same archive', async (t) => {
  const { root, now, files, receipts, records, put } = await fixture(t);
  await put('SYNTHETIC', 61_000);
  let attempts = 0;
  const poller = new InboundReceiptPoller(files, {
    async record(row) {
      if (!attempts++) throw new Error('database offline');
      return receipts.record(row);
    },
  });
  const failure = await poller.poll(now);
  assert.equal(failure.failed, 1);
  assert.equal(failure.firstFailure, 'SAVE_RECEIPT');
  assert.equal(records.length, 0);
  assert.equal((await poller.poll(now)).recorded, 1);
  assert.equal(records.length, 1);
  assert.equal((await readdir(join(root, 'archive'))).length, 1);
});

test('archive mismatch and changing bytes prevent a receipt until verified', async (t) => {
  const { now, files, records, receipts, put } = await fixture(t);
  await put('SYNTHETIC', 61_000);
  const read = files.readInbound.bind(files);
  const archive = files.archive.bind(files);
  const poller = new InboundReceiptPoller(files, receipts);
  files.readInbound = async () => Buffer.from('PARTIAL');
  await poller.poll(now);
  files.readInbound = read;
  files.archive = async (key, bytes) => ({ ...(await archive(key, bytes)), sha256: 'corrupt' });
  const mismatch = await poller.poll(now);
  assert.equal(mismatch.verificationFailures, 1);
  assert.equal(mismatch.firstFailure, 'VERIFY_ARCHIVE');
  assert.equal(records.length, 0);
  files.archive = archive;
  assert.equal((await poller.poll(now)).recorded, 1);
});

test('shutdown drains the active poll without an additional pass', async (t) => {
  const { files, records, receipts, put } = await fixture(t);
  await put('SYNTHETIC', 61_000);
  const controller = new AbortController();
  const poller = new InboundReceiptPoller(files, {
    async record(row) {
      controller.abort();
      return receipts.record(row);
    },
  });
  let heartbeats = 0;
  await runIntake(poller, controller.signal, undefined, async () => {
    heartbeats++;
  });
  assert.equal(heartbeats, 1);
  assert.equal(records.length, 1);
});

test('read and archive faults expose only the stage and clear after retry', async (t) => {
  const { now, files, receipts, put } = await fixture(t);
  await put('SYNTHETIC', 61000);
  const read = files.readInbound.bind(files);
  const archive = files.archive.bind(files);
  const poller = new InboundReceiptPoller(files, receipts);
  const fail = async () => {
    throw Error('private file location');
  };
  files.readInbound = fail;
  assert.equal((await poller.poll(now)).firstFailure, 'READ_INPUT');
  files.readInbound = read;
  files.archive = fail;
  const result = await poller.poll(now);
  assert.equal(result.firstFailure, 'WRITE_ARCHIVE');
  assert.doesNotMatch(JSON.stringify(result), /private file location/);
  files.archive = archive;
  const retry = await poller.poll(now);
  assert.equal(retry.recorded, 1);
  assert.equal(retry.firstFailure, null);
});

test('worker distinguishes poll, processing and heartbeat failures without logging private details', async (t) => {
  const { files, receipts } = await fixture(t);
  const poller = new InboundReceiptPoller(files, receipts);
  const errors: string[] = [];
  t.mock.method(console, 'error', (line: string) => errors.push(line));
  const list = files.listInbound.bind(files);
  const calls: string[] = [];
  for (const step of ['poll', 'process', 'heartbeat']) {
    const controller = new AbortController();
    const fail = async () => {
      controller.abort();
      throw Error('private file path and patient information');
    };
    files.listInbound = step === 'poll' ? fail : list;
    await runIntake(
      poller,
      controller.signal,
      async () => {
        calls.push('process');
        if (step === 'process') await fail();
      },
      async () => {
        calls.push('heartbeat');
        await fail();
      },
    );
  }
  assert.deepEqual(calls, ['process', 'process', 'heartbeat']);
  assert.deepEqual(
    errors.map((line) => JSON.parse(line)),
    [
      { event: 'inbound_poll_failed' },
      { event: 'local_processing_failed' },
      { event: 'worker_heartbeat_failed' },
    ],
  );
});

test('failed archive verification withholds processing and health until the retry succeeds', async (t) => {
  const { files, receipts, records, put } = await fixture(t);
  await put('SYNTHETIC', 61000);
  const poller = new InboundReceiptPoller(files, receipts);
  const archive = files.archive.bind(files);
  let attempts = 0;
  files.archive = async (key, bytes) => {
    const result = await archive(key, bytes);
    return ++attempts === 1 ? { ...result, sha256: 'mismatch' } : result;
  };
  const messages: string[] = [];
  for (const method of ['info', 'error'] as const)
    t.mock.method(console, method, (line: string) => messages.push(line));
  const controller = new AbortController();
  const calls: string[] = [];
  const stop = setTimeout(() => controller.abort(), 15000);
  t.after(() => clearTimeout(stop));
  await runIntake(
    poller,
    controller.signal,
    async () => {
      calls.push('process');
    },
    async () => {
      calls.push('heartbeat');
      controller.abort();
    },
  );
  assert.equal(attempts, 2);
  assert.equal(records.length, 1);
  assert.deepEqual(calls, ['process', 'heartbeat']);
  assert.deepEqual(
    messages.map((line) => JSON.parse(line)),
    [
      { event: 'archive_verification_failed' },
      { event: 'receipt_poll_completed', recorded: 1 },
      { event: 'worker_poll_recovered' },
    ],
  );
});

test('missing and failed listings interrupt consecutive size checks at the age threshold', async (t) => {
  const { now, files, receipts, put } = await fixture(t);
  await put('SYNTHETIC');
  const list = files.listInbound.bind(files);
  const threshold = (await list())[0]!.modifiedAt.getTime() + 60_000;
  const poller = new InboundReceiptPoller(files, receipts);
  assert.equal((await poller.poll(now)).recorded, 0);
  files.listInbound = async () => [];
  await poller.poll(now);
  files.listInbound = list;
  assert.equal((await poller.poll(threshold)).recorded, 0);
  files.listInbound = async () => { throw Error('offline'); };
  await assert.rejects(poller.poll(threshold), /offline/);
  files.listInbound = list;
  assert.equal((await poller.poll(threshold)).recorded, 0);
  assert.equal((await poller.poll(threshold)).recorded, 1);
  assert.equal((await new InboundReceiptPoller(files, receipts).poll(threshold + 1)).recorded, 1);
});

test('same-size swaps preserve timestamps but invalidate the listed and cached revisions', async (t) => {
  const { root, now, files, records, receipts, inbound, put } = await fixture(t);
  await put('FIRST', 61_000);
  const replace = async (value: string) => {
    const temp = join(root, 'replacement');
    const date = new Date(now - 61_000);
    await writeFile(temp, value);
    await utimes(temp, date, date);
    await rename(temp, inbound);
  };
  const poller = new InboundReceiptPoller(files, receipts);
  const read = files.readInbound.bind(files);
  files.readInbound = async (key, revision) => {
    await replace('OTHER');
    return read(key, revision);
  };
  assert.equal((await poller.poll(now)).firstFailure, 'READ_INPUT');
  assert.deepEqual(await readdir(join(root, 'archive')), []);
  files.readInbound = read;
  assert.equal((await poller.poll(now)).recorded, 1);
  await replace('THIRD');
  assert.equal((await poller.poll(now)).recorded, 1);
  assert.deepEqual(records.map(row => row.sha256),
    ['OTHER', 'THIRD'].map(value => createHash('sha256').update(value).digest('hex')));
});

test('a fresh same-size replacement needs its own second observation even with the same mtime', async (t) => {
  const { root, now, files, receipts, records, put, inbound } = await fixture(t);
  const poller = new InboundReceiptPoller(files, receipts);
  await put('FIRST');
  await poller.poll(now);
  for (const value of ['OTHER', 'FINAL']) {
    const path = join(root, 'replacement');
    await writeFile(path, value);
    await utimes(path, new Date(now), new Date(now));
    await rename(path, inbound);
    assert.equal((await poller.poll(now)).recorded, 0);
    assert.deepEqual(await readdir(join(root, 'archive')), []);
  }
  assert.equal((await poller.poll(now)).recorded, 1);
  assert.deepEqual(records.map((r) => r.sha256), [createHash('sha256').update('FINAL').digest('hex')]);
});

test('an adapter without a revision must observe the same modification time twice for fresh files', async (t) => {
  const { now, files, receipts, put } = await fixture(t);
  await put('FIRST');
  const list = files.listInbound.bind(files);
  let time = now;
  files.listInbound = async () => (await list()).map(({ key, size }) => ({
    key, size, modifiedAt: new Date(time),
  }));
  const poller = new InboundReceiptPoller(files, receipts);
  assert.equal((await poller.poll(now)).recorded, 0);
  time++;
  assert.equal((await poller.poll(time)).recorded, 0);
  assert.equal((await poller.poll(time)).recorded, 1);
});

test('fresh unversioned bytes must repeat, including replacements under unchanged metadata', async (t) => {
  const { now, files, receipts, records, put } = await fixture(t);
  await put('FIRST');
  files.listInbound = async () => [{ key: 'synthetic.dat', size: 5, modifiedAt: new Date(now) }];
  const poller = new InboundReceiptPoller(files, receipts);
  await poller.poll(now);
  await put('OTHER');
  assert.equal((await poller.poll(now)).recorded, 0);
  assert.equal((await poller.poll(now)).recorded, 1);
  await put('FINAL');
  assert.equal((await poller.poll(now)).recorded, 0);
  assert.equal((await poller.poll(now)).recorded, 1);
  assert.equal((await poller.poll(now)).recorded, 0);
  assert.deepEqual(records.map((r) => r.sha256),
    ['OTHER', 'FINAL'].map((value) => createHash('sha256').update(value).digest('hex')));
});

test('a short read reports a transport failure and leaves the sibling receipt intact', async (t) => {
  const { root, files, receipts, put, now, records } = await fixture(t);
  await put('FIRST', 61000);
  await writeFile(join(root, 'inbound', 'other.dat'), 'OTHER');
  const poller = new InboundReceiptPoller(files, receipts);
  const read = files.readInbound.bind(files);
  files.readInbound = async (key, revision) =>
    key === 'synthetic.dat' ? Buffer.from('PART') : read(key, revision);
  const pass = await poller.poll(now + 120000);
  assert.equal(pass.firstFailure, 'READ_INPUT');
  assert.equal(pass.failed, 1);
  assert.equal(pass.recorded, 1);
  files.readInbound = read;
  assert.equal((await poller.poll(now + 120000)).recorded, 1);
  assert.equal(records.length, 2);
});

test('duplicate or invalid observations stop the listing before any archive writes', async (t) => {
  const { root, files, receipts, put, now, records } = await fixture(t);
  await put('FIRST');
  const list = files.listInbound.bind(files);
  const entry = (await list())[0]!;
  const poller = new InboundReceiptPoller(files, receipts);
  for (const invalid of [
    entry,
    { ...entry, key: 'other', size: -1 },
    { ...entry, key: 'other', modifiedAt: new Date(NaN) },
    { ...entry, key: 'other', revision: '' },
  ]) {
    await poller.poll(now);
    files.listInbound = async () => [entry, invalid];
    await assert.rejects(poller.poll(now), /INVALID_INBOUND_LIST/);
    files.listInbound = list;
  }
  assert.deepEqual(await readdir(join(root, 'archive')), []);
  assert.equal(records.length, 0);
  assert.equal((await poller.poll(now)).recorded, 0);
  assert.equal((await poller.poll(now)).recorded, 1);
});

test('a verified revision retries a transport error directly but a short read breaks stability', async (t) => {
  const { files, receipts, put, now } = await fixture(t);
  const read = files.readInbound.bind(files);
  for (const short of [false, true]) {
    await put(short ? 'SECOND' : 'FIRST');
    const poller = new InboundReceiptPoller(files, receipts);
    assert.equal((await poller.poll(now)).recorded, 0);
    files.readInbound = async () => {
      if (short) return Buffer.from('PART');
      throw Error('TRANSPORT_UNAVAILABLE');
    };
    assert.equal((await poller.poll(now)).firstFailure, 'READ_INPUT');
    files.readInbound = read;
    if (short) assert.equal((await poller.poll(now)).recorded, 0);
    assert.equal((await poller.poll(now)).recorded, 1);
    assert.equal((await poller.poll(now)).recorded, 0);
  }
});
