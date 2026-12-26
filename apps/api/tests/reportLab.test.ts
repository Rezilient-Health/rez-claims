import { reportAgreement } from '@rez-claims/contracts';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createApiServer } from '@rez-claims/api';
test('YZ-01 report access is scoped server-side even on direct requests', async () => {
  for (const role of ['reviewer', 'observer', 'finance', 'admin'] as const) {
    const server = createApiServer(undefined, undefined, undefined, role);
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    try {
      const host = server.address();
      assert.ok(host && typeof host !== 'string');
      const get = (audience: string, group = 'SYN-A', suffix = '') =>
        fetch(
          'http://127.0.0.1:' +
            host.port +
            '/api/sample-report?from=2026-01-01&through=2026-12-31&basis=service&site=all&group=' +
            group +
            '&audience=' +
            audience +
            suffix,
          { headers: { 'x-role': 'admin' } },
        );
      const summary = await get('employer');
      assert.equal(summary.status, ['admin', 'observer'].includes(role) ? 200 : 403);
      assert.doesNotMatch(await summary.text(), /SYN-P1|detail|encounter"/);
      const stop = await get('stop-loss');
      assert.equal(stop.status, ['admin', 'finance'].includes(role) ? 200 : 403);
      if (stop.ok) assert.doesNotMatch(await stop.text(), /SYN-[CE][0-9]|"detail"|"service":/);
      assert.equal((await get('stop-loss', 'SYN-B')).status, 403);
      for (const key of ['recipient=Yuzu', 'purpose=marketing', 'audience=stop-loss']) {
        assert.equal((await get('carrier', 'SYN-A', '&' + key)).status, 400);
      }
      const carrier = await get('carrier');
      assert.equal(carrier.status, ['admin', 'finance'].includes(role) ? 200 : 403);
      if (carrier.ok) {
        const bytes = await carrier.text();
        assert.match(bytes, /SYN-P1/);
        assert.equal(carrier.headers.get('X-Report-Version'), createHash('sha256').update(bytes).digest('hex'));
      }
      for (const audience of ['carrier', 'stop-loss', 'employer', 'Yuzu']) {
        const denied = await get(audience, 'SYN-A', audience === 'Yuzu' ? '' : '&recipient=Yuzu');
        assert.equal(denied.status, 400);
        assert.equal(denied.headers.get('X-Report-Version'), null);
        assert.doesNotMatch(await denied.text(), /SYN-|person|claim/);
      }
      assert.equal((await get('carrier', 'SYN-B')).status, role === 'admin' ? 200 : 403);
      assert.equal((await get('employer', 'SYN-B')).status, role === 'admin' ? 200 : 403);
      assert.equal((await get('employer', 'SYN-A', '&audience=carrier')).status, 400);
      assert.equal((await get('employer', 'SYN-A', '&person=SYN-P1')).status, 400);
    } finally {
      server.close();
    }
  }
});

test('CSV repeats role and group checks at download time even after role change or logout', async () => {
  const server = createApiServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const host = server.address();
    assert.ok(host && typeof host !== 'string');
    const root = 'http://127.0.0.1:' + host.port + '/api/';
    let cookie = '';
    const switchRole = async (role: string) => {
      const response = await fetch(root + 'session', {
        method: 'POST',
        headers: { cookie, 'x-synthetic-run': '1', 'x-synthetic-operator': role },
      });
      assert.equal(response.status, 200);
      cookie = response.headers.get('set-cookie')!.split(';')[0]!;
    };
    const get = async (audience: string, group = 'SYN-A', suffix = '') => {
      const query = '?from=2026-01-01&through=2026-12-31&basis=service&site=all&group=' +
          group +
          '&audience=' +
          audience +
          suffix;
      const headers = { cookie, 'x-role': 'admin' };
      const preview = await fetch(root + 'sample-report' + query, { headers });
      return fetch(root + 'sample-report.csv' + query, {
        headers: { ...headers, ...references(preview) },
      });
    };
    for (const role of [
      'admin',
      'observer',
      'finance',
      'pricing',
      'benefits',
      'reviewer',
      'logout',
    ]) {
      await switchRole(role);
      if (role === 'admin' || role === 'finance') {
        for (const audience of ['stop-loss', 'employer', 'Yuzu']) {
          const denial = await get(audience, 'SYN-A', audience === 'Yuzu' ? '' : '&recipient=Yuzu');
          assert.equal(denial.status, 400);
          assert.equal(denial.headers.get('content-disposition'), null);
          assert.doesNotMatch(await denial.text(), /SYN-|person|claim/);
        }
        for (const extra of ['recipient=Yuzu', 'purpose=marketing', 'person=SYN-P1', 'group=SYN-B']) {
          const denied = await get('carrier', 'SYN-A', '&' + extra);
          assert.equal(denied.status, 400);
          assert.equal(denied.headers.get('content-disposition'), null);
          assert.doesNotMatch(await denied.text(), /SYN-|person,|encounter,/);
        }
      }
      for (const audience of ['carrier', 'employer', 'stop-loss']) {
        for (const group of ['SYN-A', 'SYN-B']) {
          const response = await get(audience, group);
          const permit =
            audience === 'stop-loss'
              ? group === 'SYN-A' && ['finance', 'admin'].includes(role)
              : role === 'admin' ||
                (group === 'SYN-A' &&
                  (audience === 'carrier' ? role === 'finance' : role === 'observer'));
          assert.equal(response.status, role === 'logout' ? 401 : permit ? 200 : 403);
          assert.equal(response.headers.get('cache-control'), 'no-store');
          const text = await response.text();
          if (!permit) {
            assert.equal(response.headers.get('content-disposition'), null);
            assert.doesNotMatch(text, /SYN-|person|encounter/);
            continue;
          }
          assert.match(response.headers.get('content-type')!, /^text\/csv/);
          assert.match(response.headers.get('content-disposition')!, /^attachment;/);
          if (audience === 'stop-loss') {
            assert.match(text, /SYN-P1/);
            assert.equal(
              text.split('\r\n')[0],
              'group,basis,from,through,siteFilter,person,claims,liability,net',
            );
            assert.doesNotMatch(text, /SYN-[CE]\d|,encounter,|,claim,/);
          } else if (audience === 'employer')
            assert.doesNotMatch(text, /SYN-[PEC]\d|,person,|,encounter,|,claim,/);
          else if (group === 'SYN-A') {
            assert.match(text, /SYN-P1/);
            assert.doesNotMatch(text, /SYN-P3/);
          } else {
            assert.match(text, /SYN-P3/);
            assert.doesNotMatch(text, /SYN-P[12]/);
          }
        }
      }
    }
  } finally {
    server.close();
    server.closeAllConnections();
  }
});

test('download scope matches the inclusive period, site and ledger, including reversals', async () => {
  const server = createApiServer(undefined, undefined, undefined, 'admin');
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const host = server.address();
    assert.ok(host && typeof host !== 'string');
    const root = 'http://127.0.0.1:' + host.port + '/api/sample-report';
    const base = {
      from: '2026-01-01',
      through: '2026-02-15',
      group: 'SYN-A',
      site: 'north',
      basis: 'service',
      audience: 'employer',
    };
    for (const audience of ['employer', 'carrier']) {
      for (const [basis, from, through, site, net, count] of [
        ['service', '2026-01-02', '2026-01-02', 'north', 0, 2],
        ['service', '2026-01-01', '2026-02-14', 'north', 13000, 2],
        ['service', '2026-01-01', '2026-02-15', 'north', 3000, 2],
        ['payment', '2026-02-10', '2026-02-10', 'all', 3000, 1],
        ['service', '2026-02-01', '2026-02-28', 'south', 0, 1],
      ] as const) {
        const query = '?' + new URLSearchParams({ ...base, audience, basis, from, through, site });
        const result = await fetch(root + query);
        const headers = references(result);
        for (const invalid of [
          {},
          { ...headers, 'X-Report-Version': '0'.repeat(64) },
          { ...headers, 'X-Report-Agreement': '0'.repeat(64) },
        ]) {
          const withheld = await fetch(root + '.csv' + query, { headers: invalid });
          assert.equal(withheld.status, 412);
          assert.equal(withheld.headers.get('content-disposition'), null);
          assert.deepEqual(await withheld.json(), { error: 'report_changed' });
        }
        const response = await fetch(root + '.csv' + query, { headers });
        assert.equal(response.headers.get('X-Report-Version'), headers['X-Report-Version']);
        assert.equal(response.status, 200);
        const [header, ...lines] = (await response.text()).trim().split('\r\n');
        const fields = header!.split(',');
        const rows = lines.map((l) =>
          Object.fromEntries(l.split(',').map((v, i) => [fields[i]!, v])),
        );
        const preview = await result.json();
        const expected = createHash('sha256').update(JSON.stringify(reportAgreement(preview))).digest('hex');
        assert.equal(result.headers.get('X-Report-Agreement'), expected);
        assert.equal(response.headers.get('X-Report-Agreement'), expected);
        assert.equal(preview.ledgerNet, net);
        assert.equal(
          rows.reduce((sum, r) => sum + Number(r.net), 0),
          net,
        );
        assert.equal(
          rows.reduce((sum, r) => sum + (audience === 'carrier' ? 1 : Number(r.claims)), 0),
          count,
        );
        for (const row of rows) {
          assert.deepEqual(
            [row.group, row.basis, row.from, row.through, row.siteFilter],
            ['SYN-A', basis, from, through, site],
          );
          if (site !== 'all') assert.equal(row.site, 'SYN-' + site.toUpperCase());
          if (audience === 'carrier') {
            const date = row[basis]!;
            assert.ok(date >= from && date <= through);
            assert.ok(!row.returnDate || row.returnDate <= through);
          }
        }
      }
    }
    for (const suffix of ['&group=SYN-B', '&from=2026-02-15', '&person=SYN-P1', '?extra=true']) {
      assert.equal((await fetch(root + '.csv?' + new URLSearchParams(base) + suffix)).status, 400);
    }
    const empty = await fetch(
      root + '.csv?' + new URLSearchParams({ ...base, from: '2026-02-10' }),
    );
    assert.equal(empty.status, 404);
    assert.equal(empty.headers.get('content-disposition'), null);
  } finally {
    server.close();
    server.closeAllConnections();
  }
});

function references(preview: Response) {
  return {
    'X-Report-Agreement': preview.headers.get('X-Report-Agreement') ?? '',
    'X-Report-Version': preview.headers.get('X-Report-Version') ?? '',
  };
}
