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
      const carrier = await get('carrier');
      assert.equal(carrier.status, ['admin', 'finance'].includes(role) ? 200 : 403);
      if (carrier.ok) assert.match(await carrier.text(), /SYN-P1/);
      assert.equal((await get('carrier', 'SYN-B')).status, role === 'admin' ? 200 : 403);
      assert.equal((await get('employer', 'SYN-B')).status, role === 'admin' ? 200 : 403);
      assert.equal((await get('employer', 'SYN-A', '&audience=carrier')).status, 400);
      assert.equal((await get('employer', 'SYN-A', '&person=SYN-P1')).status, 400);
    } finally {
      server.close();
    }
  }
});
