import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { fork } from 'node:child_process';
import { writeFile, readdir, rename, unlink, utimes } from 'node:fs/promises';
import { join } from 'node:path';
import { createReceiptStore } from '@rez-claims/db';
import { InboundReceiptPoller } from '@rez-claims/domain';
import { GetObjectCommand, ListObjectsV2Command, PutObjectCommand } from '@aws-sdk/client-s3';
import { LocalFolderExchangeAdapter, S3ExchangeAdapter } from '@rez-claims/integrations';
import { preflight837, register837 } from '@rez-claims/worker';
import { browserSandbox } from './lab-db.mjs';

const route = {
  usage: 'T', direction: 'inbound', interchangeVersion: '00501',
  sender: { qualifier: 'ZZ', interchangeId: 'SYN', applicationId: 'FROM' },
  receiver: { qualifier: 'ZZ', interchangeId: 'TEST', applicationId: 'TO' },
  guides: [
    { group: 'FIX', version: 'PRO', format: '837P' },
    { group: 'FIX', version: 'FAC', format: '837I' },
  ],
};
const isa = [
  'ISA', '00', ' '.repeat(10), '00', ' '.repeat(10), 'ZZ', 'SYN'.padEnd(15),
  'ZZ', 'TEST'.padEnd(15), '261216', '1200', '^', '00501', '000000001', '0', 'T', ':',
].join('*');
const file = [
  isa, 'GS*FIX*FROM*TO***9**PRO', 'ST*837*01*PRO', 'CLM*FIRST', 'SE*3*01', 'GE*1*9',
  'GS*FIX*FROM*TO***10**FAC', 'ST*837*01*FAC', 'CLM*SECOND', 'SE*3*01', 'GE*1*10',
  'IEA*2*000000001', '',
].join('~');

// A disconnected receipt write must survive loss of the inbound drop.
// Only the isolated adapter stub below can read or write these objects.
async function recoverArchivedBatch(url, db, receipts) {
  const layout = {
    exchangeBucket: 'synthetic-drop', archiveBucket: 'synthetic-private',
    inboundPrefix: 'in/', outboundPrefix: 'out/', archivePrefix: 'archive/', maxBytes: 4096,
  };
  const source = Buffer.from(file.replaceAll('000000001', '000000003'));
  const digest = createHash('sha256').update(source).digest('hex');
  const key = 'archive/' + digest + '.bin';
  let archived;
  let dropped = true;
  const adapter = () => new S3ExchangeAdapter({
    async send(command) {
      const input = command.input;
      if (input.Bucket === layout.exchangeBucket) {
        assert.ok(dropped);
        if (command instanceof ListObjectsV2Command) {
          assert.equal(input.Prefix, 'in/');
          return { Contents: [{ Key: 'in/batch.837', Size: source.length, ETag: 'v1', LastModified: new Date(0) }] };
        }
        assert.ok(command instanceof GetObjectCommand);
        assert.equal(input.Key, 'in/batch.837');
        assert.equal(input.IfMatch, 'v1');
        return { ETag: 'v1', ContentLength: source.length, Body: { transformToByteArray: async () => source } };
      }
      assert.equal(input.Bucket, layout.archiveBucket);
      assert.equal(input.Key, key);
      if (command instanceof PutObjectCommand) {
        assert.equal(input.IfNoneMatch, '*');
        assert.equal(archived, undefined);
        archived = Buffer.from(input.Body);
        return {};
      }
      assert.ok(command instanceof GetObjectCommand);
      if (!archived) throw Error('Missing copy');
      return { ContentLength: archived.length, Body: { transformToByteArray: async () => archived } };
    },
  }, layout);
  const interrupted = new InboundReceiptPoller(adapter(), {
    async record(row) {
      await receipts.record(row);
      throw Error('Disconnected after commit');
    },
  });
  assert.equal((await interrupted.poll(Date.now())).firstFailure, 'SAVE_RECEIPT');
  dropped = false;
  const restarted = createReceiptStore(url);
  try {
    const { rows } = await db.query('SELECT receipt_id FROM inbound_files WHERE sha256=$1', [digest]);
    assert.equal(rows.length, 1);
    const id = rows[0].receipt_id;
    const recover = () => register837(restarted, adapter(), id, route);
    assert.deepEqual(archived, source);
    archived = undefined;
    await assert.rejects(recover(), /ARCHIVE_READ_FAILED/);
    archived = Buffer.from(source.toString().replace('FIRST', 'OTHER'));
    await assert.rejects(recover(), /ARCHIVE_READ_FAILED/);
    const history = () => db.query("SELECT action FROM audit_events WHERE entity_id=$1 AND action LIKE 'TEST_837_CONTROL_%'", [id]);
    assert.equal((await history()).rowCount, 0);
    archived = Buffer.from(source);
    const result = await recover();
    assert.equal(result.status, 'indexed');
    assert.deepEqual(result.index.entries.map(e => e.format), ['837P', '837I']);
    assert.deepEqual(await recover(), result);
    assert.equal((await history()).rowCount, 1);
    console.log('Isolated S3 recovery after lost receipt response, missing drop and damaged archive passed.');
  } finally {
    await restarted.close();
  }
}

await browserSandbox(async ({ url, root, db, name: database }) => {
  const exchange = await LocalFolderExchangeAdapter.create(root);
  const receipts = createReceiptStore(url);
  const poller = new InboundReceiptPoller(exchange, receipts);
  const check = (id, profile = route) => preflight837(receipts, exchange, id, profile);
  async function drop(name, content) {
    const path = join(root, 'inbound', name);
    await writeFile(path, content, { flag: 'wx' });
    const now = Date.now();
    assert.equal((await poller.poll(now)).recorded, 0);
    assert.equal((await poller.poll(now + 1)).recorded, 1);
    await unlink(path);
    const result = await db.query('SELECT receipt_id FROM inbound_files WHERE source_hash=$1',
      [createHash('sha256').update(name).digest('hex')]);
    return result.rows[0].receipt_id;
  }
  try {
    const name = join(root, 'inbound', 'original.837');
    const stamp = new Date();
    const replace = async (content) => {
      const path = join(root, 'replacement');
      await writeFile(path, content, { flag: 'wx' });
      await utimes(path, stamp, stamp);
      await rename(path, name);
    };
    const changed = file.replace('837*01*FAC', '835*01*FAC');
    const now = stamp.getTime();
    await replace(changed);
    const interrupted = new InboundReceiptPoller(exchange, {
      async record(row) {
        await receipts.record(row);
        throw Error('Simulated disconnect after commit');
      },
    });
    await interrupted.poll(now);
    await replace(file);
    assert.equal((await interrupted.poll(now)).failed, 0);
    assert.deepEqual(await readdir(join(root, 'archive')), []);
    assert.equal((await interrupted.poll(now)).firstFailure, 'SAVE_RECEIPT');
    const [original] = await receipts.list();
    const first = original.id;
    const replay = new InboundReceiptPoller(exchange, receipts);
    await replay.poll(now);
    assert.equal((await replay.poll(now)).replayed, 1);
    assert.equal((await receipts.list()).length, 1);
    await replace(changed);
    const child = fork(new URL('./claim-archive-restart.mjs', import.meta.url), [], { timeout: 30000 });
    const ended = once(child, 'exit');
    child.send({ url, root, receiptId: first, route, expectedDigest: createHash('sha256').update(file).digest('hex') });
    assert.deepEqual(await ended, [0, null]);
    await unlink(name);
    const records = await receipts.list();
    assert.equal(records.length, 2);
    const broken = records.find((row) => row.id !== first).id;
    console.log('Same-size replacement, interrupted receipt write, replay and fresh process archive routing passed.');
    const result = await check(first);
    assert.equal(result.status, 'indexed');
    assert.deepEqual(result.index.entries.map((e) => e.format), ['837P', '837I']);
    const repeat = await drop('repeat.837', file);
    assert.deepEqual(await check(repeat), { status: 'duplicate', receiptId: repeat, original: first });
    await assert.rejects(check(broken), /TRANSACTION_ROUTE_MISMATCH/);
    await assert.rejects(check(first, { ...route, usage: 'P' }), /TEST_INBOUND_ONLY/);
    await assert.rejects(check(first, { ...route, receiver: route.sender }), /INTERCHANGE_ROUTE_MISMATCH/);
    const register = (id, profile = route) => register837(receipts, exchange, id, profile);
    await assert.rejects(register(broken), /TRANSACTION_ROUTE_MISMATCH/);
    await assert.rejects(register(first, { ...route, usage: 'P' }), /TEST_INBOUND_ONLY/);
    assert.equal((await register(repeat)).status, 'duplicate');
    assert.equal((await db.query('SELECT * FROM test_interchange_controls')).rowCount, 0);
    const other = await drop('other.837', file.replace('SECOND', 'CHANGE'));
    const peer = createReceiptStore(url);
    let winner, rejected;
    try {
      const race = await Promise.all([
        register(first), register837(peer, exchange, other, route), register(first), register(other),
      ]);
      assert.deepEqual(race.slice(0, 2), race.slice(2));
      winner = race.find((item) => item.status === 'indexed').receiptId;
      rejected = winner === first ? other : first;
      assert.deepEqual(race.find((item) => item.status === 'conflict'), {
        status: 'conflict', reason: 'REUSED_CONTROL', receiptId: rejected, original: winner,
      });
    } finally {
      await peer.close();
    }
    const reopened = createReceiptStore(url);
    try {
      assert.equal((await register837(reopened, exchange, rejected, route)).original, winner);
      assert.equal((await register837(reopened, exchange, winner, route)).status, 'indexed');
    } finally {
      await reopened.close();
    }
    const next = await drop('next.837', file.replaceAll('000000001', '000000002'));
    assert.equal((await register(next)).status, 'indexed');
    // Verify both the existing registration and the owner behind a reused
    // control. Damage to either record must not silently authorize replay.
    const control = (await db.query(`SELECT id FROM audit_events
      WHERE entity_id=$1 AND action='TEST_837_CONTROL_REGISTERED'`, [winner])).rows[0];
    await db.query("UPDATE audit_events SET action='UNKNOWN' WHERE id=$1", [control.id]);
    await assert.rejects(register(winner), /INVALID_CONTROL_SOURCE/);
    await assert.rejects(register(rejected), /INVALID_CONTROL_SOURCE/);
    await assert.rejects(receipts.testControlEvidence(), /INVALID_CONTROL_EVIDENCE/);
    assert.equal((await register(next)).status, 'indexed');
    await db.query("UPDATE audit_events SET action='TEST_837_CONTROL_REGISTERED' WHERE id=$1", [control.id]);
    const conflictEvent = (await db.query(`INSERT INTO audit_events(actor,entity,entity_id,action)
      VALUES ('system','inbound_file',$1,'FILE_ARCHIVED') RETURNING id`, [repeat])).rows[0];
    await assert.rejects(check(repeat), /INVALID_CONTROL_SOURCE/);
    await assert.rejects(receipts.testControlEvidence(), /INVALID_CONTROL_EVIDENCE/);
    await db.query('DELETE FROM audit_events WHERE id=$1', [conflictEvent.id]);
    const archived = (await db.query(`UPDATE audit_events a SET at=f.received_at-interval '1 second'
      FROM inbound_files f WHERE f.receipt_id=$1 AND a.entity_id=f.receipt_id
      AND a.action='FILE_ARCHIVED' RETURNING a.id`, [rejected])).rows[0];
    await assert.rejects(register(rejected), /INVALID_CONTROL_SOURCE/);
    await assert.rejects(receipts.testControlEvidence(), /INVALID_CONTROL_EVIDENCE/);
    await db.query(`UPDATE audit_events a SET at=f.received_at FROM inbound_files f
      WHERE a.id=$1 AND a.entity_id=f.receipt_id`, [archived.id]);
    assert.equal((await register(rejected)).original, winner);
    assert.equal((await receipts.testControlEvidence()).length, 3);
    const sender = { ...route.sender, interchangeId: 'ALT' };
    const separate = await drop('alternate.837', file.replace('SYN', 'ALT'));
    assert.equal((await register(separate, { ...route, sender })).status, 'indexed');
    const events = await db.query(
      "SELECT action, entity_id FROM audit_events WHERE action LIKE 'TEST_837_CONTROL_%'",
    );
    assert.equal(events.rowCount, 4);
    assert.deepEqual(events.rows.filter((row) => row.action === 'TEST_837_CONTROL_REUSED'),
      [{ action: 'TEST_837_CONTROL_REUSED', entity_id: rejected }]);
    assert.equal((await db.query('SELECT * FROM test_interchange_controls')).rowCount, 4);
    console.log('Concurrent control reuse, replay, separate senders and audit counts passed.');
    if (process.argv.includes('--restore')) {
      const { restoreControls } = await import('./control-restore.mjs');
      await restoreControls({ name: database, root, db }, rejected, separate, repeat, broken);
    }
    if (process.argv.includes('--browser')) {
      const { reviewControls } = await import('./control-browser.mjs');
      await reviewControls(root, receipts, winner, rejected, repeat, first);
    }
    await recoverArchivedBatch(url, db, receipts);
    await db.query('UPDATE inbound_files SET duplicate_of=$1 WHERE receipt_id=$2', [broken, repeat]);
    await assert.rejects(check(repeat), /INVALID_DUPLICATE_RECEIPT/);
    await writeFile(join(root, 'archive', result.index.sha256 + '.bin'), file.replace('FIRST', 'OTHER'));
    await assert.rejects(check(first), /ARCHIVE_READ_FAILED/);
    assert.deepEqual(await readdir(join(root, 'outbound')), []);
    for (const table of ['claim_jobs', 'local_claims', 'local_mixed_claims'])
      assert.equal((await db.query('SELECT count(*)::int AS n FROM ' + table)).rows[0].n, 0);
    console.log('Archived 837 routes, mixed-file rejection, duplicate links and zero downstream writes passed.');
  } finally {
    await receipts.close();
  }
});
