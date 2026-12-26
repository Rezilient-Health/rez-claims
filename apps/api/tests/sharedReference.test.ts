import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import { createApiServer } from '@rez-claims/api';
import { defaults, type Overview } from '@rez-claims/contracts';

test('daily CSV rejects cross-source reference conflicts even when filters hide one owner', async (t) => {
  const runs = [false, true].map((s3) => ({
    id: randomUUID(),
    at: '2026-04-10T00:00:00.000Z',
    s3,
    ready: true,
    problem: null,
    replay: null,
    revoked: [],
  }));
  const reference = randomUUID();
  const rows: Overview['rows'] = runs.map(({ id, s3 }) => ({
    id: randomUUID(),
    receipt: randomUUID(),
    batch: id,
    scenario: 'professional',
    at: s3 ? '2026-04-11T00:00:00.000Z' : '2026-04-10T00:00:00.000Z',
    reference: 'SYN-TEST',
    member: 'SYN-M1',
    type: '837P',
    billed: 30000,
    owner: null,
    escalated: false,
    claim: 'APPROVED',
    payment: 'SETTLED',
    remit: 'SENT',
    amount: 12500,
    reasons: [],
    bank: [reference],
    returned: false,
    docs: [],
  }));
  const server = createApiServer(
    undefined,
    undefined,
    {
      worklist: async () => ({ total: 0, items: [] }),
      list: async () => [],
      command: async () => assert.fail('unexpected command'),
      operate: async () => assert.fail('unexpected operation'),
      overview: async () => ({
        role: 'finance',
        settings: defaults,
        version: 1,
        activity: [],
        runs,
        rows,
      }),
    },
    'finance',
  );
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const download = (query: string) =>
    fetch('http://127.0.0.1:' + address.port + '/api/daily-report.csv' + query);
  for (const query of ['', '?source=local', '?source=s3', '?from=2026-04-11', '?to=2026-04-10']) {
    const response = await download(query);
    assert.equal(response.status, 409);
    assert.deepEqual(await response.json(), { error: 'unverified_totals' });
  }
  rows[1]!.bank = [randomUUID()];
  // An excess approval blocks every selection containing the affected row.
  rows[1]!.billed = 12499;
  for (const query of ['', '?source=s3', '?from=2026-04-11']) {
    const response = await download(query);
    assert.equal(response.status, 409);
    assert.deepEqual(await response.json(), { error: 'unverified_totals' });
  }
  const clean = await download('?source=local');
  assert.equal(clean.status, 200);
  assert.match(await clean.text(), /2026-04-10,1,1,0,0,30000,12500,12500/);
});
