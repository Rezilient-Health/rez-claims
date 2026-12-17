import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm, utimes, writeFile } from 'node:fs/promises';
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
      await receipts.record(row);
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
      await receipts.record(row);
    },
  });
  let heartbeats = 0;
  await runIntake(poller, controller.signal, async () => {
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
