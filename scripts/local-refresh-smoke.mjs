// Read-only, bounded rehearsal of the local review queue and Operations poll.
import assert from 'node:assert/strict';
import { AlertSettings, Alerts, FrameworkStatusSchema, Overview } from '@rez-claims/contracts';

const origin = 'http://127.0.0.1:4311/api/';
async function read(path, schema) {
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
  return { ms, count: body.total ?? body.rows?.length };
}

await read('status', FrameworkStatusSchema);
const alerts = 'local-alerts?' + new URLSearchParams(AlertSettings.parse({}));
for (const pairs of [1, 3, 1]) {
  const requests = Array.from({ length: pairs }, () => [
    read('operations', Overview),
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
