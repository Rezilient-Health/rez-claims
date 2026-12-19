import { createHash } from 'node:crypto';
import { InboundReceiptPoller } from '@rez-claims/domain';
import { indexClaimArchive } from '@rez-claims/x12';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { LocalFolderExchangeAdapter } from '@rez-claims/integrations';
const root = await mkdtemp(join(tmpdir(), 'rez-claims-smoke-'));
try {
  const exchange = await LocalFolderExchangeAdapter.create(root);
  // Abstract envelope for structural testing only. No real claim or guide content.
  const isa = [
    'ISA',
    '00',
    ' '.repeat(10),
    '00',
    ' '.repeat(10),
    'ZZ',
    'SYN'.padEnd(15),
    'ZZ',
    'TEST'.padEnd(15),
    '261216',
    '1200',
    '^',
    '00501',
    '000000001',
    '0',
    'T',
    ':',
  ].join('*');
  const bytes = Buffer.from(
    isa + '~GS*FIX*SYN*TEST***9**FIXTURE~ST*837*01*FIXTURE~CLM*EXAMPLE~SE*3*01~GE*1*9~IEA*1*000000001~',
  );
  const inbound = join(root, 'inbound', 'synthetic.txt');
  await writeFile(inbound, bytes);
  const stored = [];
  const poller = new InboundReceiptPoller(exchange, {
    async record(receipt) {
      stored.push(receipt);
      return 'recorded';
    },
  });
  await poller.poll(Date.now());
  await poller.poll(Date.now());
  assert.equal(stored.length, 1);
  const [receipt] = stored;
  assert.equal(receipt.sha256, createHash('sha256').update(bytes).digest('hex'));
  assert.deepEqual(await readFile(inbound), bytes);
  const copy = await readFile(join(root, 'archive', receipt.archiveRef));
  assert.equal(copy.length, receipt.size);
  assert.equal(createHash('sha256').update(copy).digest('hex'), receipt.sha256);
  const index = indexClaimArchive(copy, receipt, {
    usage: 'T', direction: 'inbound', interchangeVersion: '00501',
    sender: { qualifier: 'ZZ', interchangeId: 'SYN', applicationId: 'SYN' },
    receiver: { qualifier: 'ZZ', interchangeId: 'TEST', applicationId: 'TEST' },
    guides: [{ group: 'FIX', version: 'FIXTURE', format: '837P' }],
  });
  assert.equal(index.entries.length, 1);
  assert.equal(index.entries[0].format, '837P');
  const replay = await exchange.archive(receipt.archiveRef, copy);
  assert.equal(replay.sha256, receipt.sha256);
  assert.deepEqual(await readdir(join(root, 'outbound')), []);
  // Independent explicit probe. A parsed file never triggers the send.
  await exchange.publishOutbound(
    'response-smoke.txt',
    Buffer.from('SYNTHETIC RESPONSE — NOT X12\n'),
  );
  assert.deepEqual(await readdir(join(root, 'outbound')), ['response-smoke.txt']);
  console.info(
    'Verified synthetic receipt, archive-only inspection, replay and separate local publication.',
  );
} finally {
  await rm(root, { recursive: true, force: true });
}
