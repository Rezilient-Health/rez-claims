import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { writeFile, readdir, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { createReceiptStore } from '@rez-claims/db';
import { InboundReceiptPoller } from '@rez-claims/domain';
import { LocalFolderExchangeAdapter } from '@rez-claims/integrations';
import { preflight837 } from '@rez-claims/worker';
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

await browserSandbox(async ({ url, root, db }) => {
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
    const first = await drop('original.837', file);
    const result = await check(first);
    assert.equal(result.status, 'indexed');
    assert.deepEqual(result.index.entries.map((e) => e.format), ['837P', '837I']);
    const repeat = await drop('repeat.837', file);
    assert.deepEqual(await check(repeat), { status: 'duplicate', receiptId: repeat, original: first });
    const broken = await drop('mixed.837', file.replace('837*01*FAC', '835*01*FAC'));
    await assert.rejects(check(broken), /TRANSACTION_ROUTE_MISMATCH/);
    await assert.rejects(check(first, { ...route, usage: 'P' }), /TEST_INBOUND_ONLY/);
    await assert.rejects(check(first, { ...route, receiver: route.sender }), /INTERCHANGE_ROUTE_MISMATCH/);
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
