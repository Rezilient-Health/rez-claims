import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { Client } from 'pg';
import { createRosterStore } from '@rez-claims/db';

test('roster bundle replay, snapshot provenance and rejection without partial imports', async (t) => {
  const url = process.env.DATABASE_URL!;
  const target = new URL(url);
  assert.equal(target.pathname, '/claims_integration_test');
  assert.ok(['localhost', '127.0.0.1', 'postgres'].includes(target.hostname));
  assert.equal(target.search, '');
  const client = new Client({ connectionString: url });
  await client.connect();
  const store = createRosterStore(url);
  const member = 'SYN-' + randomUUID().toUpperCase();
  const period = '2026-01-01,2026-12-31';
  const row = member + ',SYN-E,Y,Y,' + period;
  const bundle = {
    members: 'member,employer,engaged,raleigh,start,end\r\n' + row + '\r\n',
    employers: 'employer,start,end\nSYN-E,' + period,
    providers: 'provider,npi,start,end\nSYN-P,0000000000,' + period,
  };
  const match = "records->'members'->0->>'member'=$1";
  t.after(async () => {
    await store.close();
    try {
      await client.query(
        'DELETE FROM audit_events WHERE entity_id IN (SELECT id FROM roster_snapshots WHERE ' +
          match +
          ')',
        [member],
      );
      await client.query('DELETE FROM roster_snapshots WHERE ' + match, [member]);
    } finally {
      await client.end();
    }
  });
  for (const members of [
    bundle.members + row,
    // A generated member can also start with SYN-E. Only change the employer column.
    bundle.members.replace(',SYN-E,', ',SYN-X,'),
    bundle.members.replace('2026-01-01', '2026-02-30'),
    bundle.members.replace('Y,Y', 'yes,Y'),
    bundle.members + 'extra',
  ]) {
    await assert.rejects(store.load({ ...bundle, members }), /INVALID_ROSTER/);
  }
  await assert.rejects(store.load({ ...bundle, providers: 'wrong' }), /INVALID_ROSTER_HEADER/);
  assert.equal(
    (await client.query('SELECT id FROM roster_snapshots WHERE ' + match, [member])).rowCount,
    0,
  );
  const [a, b] = await Promise.all([store.load(bundle), store.load(bundle)]);
  assert.equal(a, b);
  assert.equal(
    (await client.query('SELECT id FROM audit_events WHERE entity_id=$1', [a])).rowCount,
    1,
  );
  const other = await store.load({ ...bundle, members: bundle.members.replace('Y,Y', 'N,Y') });
  const original = await store.read(a);
  assert.equal(original?.records.members[0]?.engaged, 'Y');
  assert.equal((await store.read(other))?.records.members[0]?.engaged, 'N');
  assert.notEqual(original?.sourceHash, (await store.read(other))?.sourceHash);
});
