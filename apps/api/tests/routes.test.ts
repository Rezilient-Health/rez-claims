import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { available, defaults, routeDraftDigest, routes, template } from '@rez-claims/contracts';
import { createApiServer } from '@rez-claims/api';
test('only admins can exercise isolated adapters and all test routes verify their results', async (t) => {
  for (const role of ['reviewer', 'admin'] as const) {
    let revision = 1;
    let changeAfterRead = false;
    const api = createApiServer(undefined, undefined, {
      worklist: async () => ({ total: 0, items: [] }),
      list: async () => [],
      command: async () => assert.fail('read only'),
      settingsRevision: async () => changeAfterRead ? revision++ : revision,
    }, role);
    api.listen(0, '127.0.0.1');
    await once(api, 'listening');
    t.after(() => {
      api.close();
      api.closeAllConnections();
    });
    const addr = api.address();
    assert.ok(addr && typeof addr !== 'string');
    const requestId = randomUUID();
    const check = (flow: string, profiles: unknown) =>
      fetch('http://127.0.0.1:' + addr.port + '/api/route-check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Synthetic-Run': '1' },
        body: JSON.stringify({ flow, profiles, revision: 1, requestId }),
      });
    if (role === 'reviewer') {
      assert.equal((await check('inbound', defaults.connections)).status, 403);
      continue;
    }
    assert.equal((await check('unknown', {})).status, 400);
    for (const flow of ['inbound', 'response', 'status', 'payout', 'remit'] as const) {
      const transport = flow === 'status' || flow === 'payout' ? 'Bank API' : 'HTTPS';
      const response = await check(flow, {
        ...defaults.connections,
        [flow]: { ...template(flow, transport), authentication: 'Signed webhook' },
      });
      if (flow === 'remit' || flow === 'payout') {
        assert.equal(response.status, 400);
        continue;
      }
      assert.equal(response.status, 200);
      const { steps, offline } = await response.json();
      assert.equal(offline, true);
      assert.match(steps.join(' '), /signed test event/);
      assert.match(steps.join(' '), /blocked conflicting reuse/);
      assert.doesNotMatch(steps.join(' '), /Listed|USD balance|instruction by reference/);
      assert.match(steps.at(-1), flow === 'response' ? /835 document/ :
        flow === 'status' ? /settlement notice/ : /inbound test receipt/);
    }
    for (const flow of ['status', 'funding', 'payout'] as const) {
      for (const authentication of ['Mutual TLS', 'OAuth 2.0 client credentials']) {
        const path = 'rez-claims-demo/alternate/' + flow + '/';
        const res = await check(flow, {
          ...defaults.connections, [flow]: { ...template(flow, 'Bank API'), path, authentication },
        });
        assert.equal(res.status, 200);
        const { steps, offline } = await res.json();
        assert.equal(offline, true);
        const summary = steps.join(' ');
        if (flow === 'status') assert.match(summary, /Read status only/);
        if (flow === 'funding') assert.match(summary, /USD balance only/);
        if (flow === 'payout') assert.match(summary, /without resubmitting/);
        else assert.doesNotMatch(summary, /instruction by reference/);
        assert.ok(!summary.includes(path));
      }
    }
    changeAfterRead = true;
    assert.equal((await check('inbound', defaults.connections)).status, 409);
    changeAfterRead = false;
    assert.equal((await check('inbound', defaults.connections)).status, 409);
    revision = 1;
    for (const flow of routes)
      for (const transport of available(flow)) {
        const profiles = {
          ...defaults.connections,
          [flow]: template(flow, transport),
        };
        const res = await check(flow, profiles);
        assert.equal(res.status, 200, flow + ' ' + transport);
        const { steps, at, draftDigest, ...binding } = await res.json();
        assert.equal(draftDigest, await routeDraftDigest(profiles));
        assert.notEqual(draftDigest, await routeDraftDigest({
          ...profiles, archive: { ...profiles.archive, credential: 'SYN-OTHER' },
        }));
        assert.ok(Number.isFinite(Date.parse(at)));
        assert.deepEqual(binding, { flow, revision: 1, requestId, offline: true });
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
