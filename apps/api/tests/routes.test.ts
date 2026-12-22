import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { available, defaults, routes, template } from '@rez-claims/contracts';
import { createApiServer } from '@rez-claims/api';
test('only admins can exercise isolated adapters and all test routes verify their results', async (t) => {
  for (const role of ['reviewer', 'admin'] as const) {
    const api = createApiServer(undefined, undefined, undefined, role);
    api.listen(0, '127.0.0.1');
    await once(api, 'listening');
    t.after(() => {
      api.close();
      api.closeAllConnections();
    });
    const addr = api.address();
    assert.ok(addr && typeof addr !== 'string');
    const check = (flow: string, profiles: unknown) =>
      fetch('http://127.0.0.1:' + addr.port + '/api/route-check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Synthetic-Run': '1' },
        body: JSON.stringify({ flow, profiles }),
      });
    if (role === 'reviewer') {
      assert.equal((await check('inbound', defaults.connections)).status, 403);
      continue;
    }
    assert.equal((await check('unknown', {})).status, 400);
    for (const flow of routes)
      for (const transport of available(flow)) {
        const res = await check(flow, {
          ...defaults.connections,
          [flow]: template(flow, transport),
        });
        assert.equal(res.status, 200, flow + ' ' + transport);
        const { steps } = await res.json();
        assert.ok(steps.length >= 2);
        if (flow === 'response') {
          assert.ok(
            steps.includes(
              'Matched the 835 document, trace and checksum to the test acknowledgment',
            ),
          );
          assert.equal(
            steps.some((s: string) => s.includes('pickup partner')),
            transport === 'SFTP',
          );
        }
        if (flow === 'archive')
          assert.ok(steps.includes('Verified archive checksum after readback and repeat storage'));
        if (
          ['response', 'inbound', 'rates', 'roster', 'funding', 'status'].includes(flow) &&
          transport !== 'Bank API'
        ) {
          assert.ok(
            steps.includes('Rejected a stale file revision and verified the listed version'),
          );
        }
        if (flow === 'remit') {
          assert.ok(steps.includes('Checked the separate 835 pickup directory'));
          assert.ok(
            steps.includes(
              transport === 'S3'
                ? 'Duplicate held for independent delivery verification'
                : 'Verified identical retry without replacing the file',
            ),
          );
        }
      }
  }
});
