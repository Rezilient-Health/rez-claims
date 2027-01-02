import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import { createHash, randomUUID } from 'node:crypto';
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
  const receipts: import('@rez-claims/contracts').ReportReceipt[] = [];
  let rejectAudit = false;
  const server = createApiServer(
    undefined,
    undefined,
    {
      recordExport: async (receipt,actor) => {
        assert.equal(actor,'finance');
        if (rejectAudit) throw Error('audit unavailable');
        receipts.push(receipt);
      },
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
  const body = await clean.text();
  assert.match(body, /2026-04-10,1,1,0,0,30000,12500,12500/);
  assert.equal(receipts.length,1);
  const version = createHash('sha256').update(body).digest('hex');
  assert.equal(receipts[0]?.digest,version);
  assert.equal(receipts[0]?.scope,JSON.stringify({source:'local'}));
  const url = clean.url.replace('.csv','.pdf');
  const pdf = (v:string) => fetch(url,{headers:{'X-Report-Version':v}});
  assert.equal((await pdf('stale')).status,412);
  const file = await pdf(version);
  assert.equal(file.headers.get('content-type'),'application/pdf');
  const bytes = await file.arrayBuffer();
  assert.equal((await PDFDocument.load(bytes)).getPageCount(),1);
  assert.equal(receipts[1]?.digest,createHash('sha256').update(Buffer.from(bytes)).digest('hex'));
  rejectAudit = true;
  assert.equal((await download('?source=local')).status,503);
  assert.equal((await pdf(version)).status,503);
  assert.equal(receipts.length,2);
});
