// Read-only, bounded rehearsal of the local review queue and Operations poll.
import assert from 'node:assert/strict';
import { AlertSettings, Alerts, FrameworkStatusSchema, Overview } from '@rez-claims/contracts';

const origin = 'http://127.0.0.1:4311/api/';
async function read(path, schema, inspect) {
  const start = performance.now();
  const response = await fetch(origin + path, {
    redirect: 'error',
    cache: 'no-store',
    signal: AbortSignal.timeout(35000),
  });
  assert.equal(response.status, 200, path + ' HTTP ' + response.status);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const body = await response.json();
  const ms = Math.round(performance.now() - start);
  assert.ok(schema.safeParse(body).success, 'Unexpected response for ' + path);
  inspect?.(body);
  return { ms, count: body.total ?? body.rows?.length };
}

await read('status', FrameworkStatusSchema);
const alerts = 'local-alerts?' + new URLSearchParams(AlertSettings.parse({}));
const held = new Set();
function collectHolds(data) {
  const ready = new Set(data.runs.filter((r) => r.ready).map((r) => r.id));
  for (const row of data.rows) {
    if (ready.has(row.batch) && (row.missingBatchApproval || row.approvalAuditIssue || row.bankIssue))
      held.add(row.batch);
  }
}
for (const pairs of [1, 3, 1]) {
  const requests = Array.from({ length: pairs }, () => [
    read('operations', Overview, collectHolds),
    read(alerts, Alerts),
  ]).flat();
  const results = await Promise.all(requests);
  const queues = results.filter((_, index) => index % 2 === 0);
  const feeds = results.filter((_, index) => index % 2 === 1);
  // Timed alerts can change during the sample. Keep the results aggregate.
  console.log(JSON.stringify({
    pairs,
    queueMs: queues.map((r) => r.ms),
    alertMs: feeds.map((r) => r.ms),
    claims: queues.map((r) => r.count),
    alerts: feeds.map((r) => r.count),
  }));
}

// Compare like-for-like concurrent reads. A timeout or a server error does
// not prove that the register was blocked for the right reason.
async function register(batch) {
  const start = performance.now();
  const response = await fetch(origin + 'payment-register.csv?batch=' + batch, {
    redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(30000),
  });
  assert.equal(response.status, 409, 'Expected a held register');
  assert.equal(response.headers.has('content-disposition'), false);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await response.json(), { error: 'unverified_totals' });
  return Math.round(performance.now() - start);
}
if (!held.size) console.log('No disputed registers available for concurrent verification.');
for (const batch of [...held].slice(0, 3)) {
  const [first, second, finance, ...registerMs] = await Promise.all([
    read('operations', Overview),
    read('operations', Overview),
    read('local-alerts?team=Finance', Alerts),
    ...Array.from({ length: 4 }, () => register(batch)),
  ]);
  console.log(JSON.stringify({ queueMs: [first.ms, second.ms], alertMs: finance.ms, registerMs }));
}
