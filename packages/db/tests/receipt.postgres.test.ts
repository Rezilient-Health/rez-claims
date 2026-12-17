import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { Client } from 'pg';
import { createReceiptStore } from '@rez-claims/db';

test('concurrent deliveries record one original, distinct duplicates and one audit per receipt', async t => {
  const url = process.env.DATABASE_URL!;
  const target = new URL(url);
  assert.equal(target.pathname, '/claims_integration_test');
  assert.ok(['localhost', '127.0.0.1', 'postgres'].includes(target.hostname));
  assert.equal(target.search, '');
  const client = new Client({ connectionString: url });
  await client.connect();
  const store = createReceiptStore(url);
  const hash = () => randomBytes(32).toString('hex');
  const sha256 = hash();
  const data = { sha256, size: 121, archiveRef: sha256 + '.bin' };
  t.after(async () => {
    await store.close();
    try {
      await client.query('DELETE FROM audit_events WHERE entity_id IN (SELECT receipt_id FROM inbound_files WHERE sha256 = $1)', [sha256]);
      await client.query('DELETE FROM inbound_files WHERE sha256 = $1 AND duplicate_of IS NOT NULL', [sha256]);
      await client.query('DELETE FROM inbound_files WHERE sha256 = $1', [sha256]);
    } finally { await client.end(); }
  });

  const sources = [hash(), hash(), hash()];
  await Promise.all([...sources, ...sources].map(sourceHash => store.record({ ...data, sourceHash })));
  await assert.rejects(store.record({ ...data, sourceHash: hash(), size: 123 }), /RECEIPT_SIZE_MISMATCH/);
  await assert.rejects(store.record({ ...data, sourceHash: 'invalid' }), /INVALID_RECEIPT/);
  const { rows } = await client.query(
    'SELECT receipt_id, action FROM inbound_files JOIN audit_events ON entity_id = receipt_id WHERE sha256 = $1', [sha256],
  );
  assert.deepEqual(rows.map(r => r.action).sort(), ['DUPLICATE_RECEIVED', 'DUPLICATE_RECEIVED', 'FILE_ARCHIVED']);
  const receipts = (await store.list()).filter(r => rows.some(a => a.receipt_id === r.id));
  assert.equal(receipts.length, 3);
  const original = receipts.find(r => !r.duplicateOf)!;
  assert.ok(original);
  for (const row of receipts) {
    assert.deepEqual(Object.keys(row).sort(), ['duplicateOf', 'id', 'receivedAt', 'size']);
    if (row !== original) assert.equal(row.duplicateOf, original.id);
  }
});
