import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { LocalFolderExchangeAdapter } from '@rez-claims/integrations';
const root = await mkdtemp(join(tmpdir(), 'rez-claims-smoke-'));
try {
  const exchange = await LocalFolderExchangeAdapter.create(root);
  const bytes = Buffer.from('SYNTHETIC TRANSPORT CHECK — NOT X12\n');
  await writeFile(join(root, 'inbound', 'synthetic.txt'), bytes);
  const inbound = await exchange.readInbound('synthetic.txt');
  const archived = await exchange.archive('receipt-smoke.txt', inbound);
  const replay = await exchange.archive('receipt-smoke.txt', inbound);
  assert.deepEqual(archived, replay);
  assert.deepEqual(await readFile(join(root, 'inbound', 'synthetic.txt')), bytes);
  await exchange.publishOutbound('response-smoke.txt', Buffer.from('SYNTHETIC RESPONSE — NOT X12\n'));
  console.info('PASS: synthetic read, byte-preserving archive, idempotent replay and outbound publication.');
} finally { await rm(root, { recursive: true, force: true }); }
