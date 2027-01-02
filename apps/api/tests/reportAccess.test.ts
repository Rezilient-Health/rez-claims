import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test, type TestContext } from 'node:test';
import { createApiServer } from '@rez-claims/api';
import { defaults } from '@rez-claims/contracts';

const batch = randomUUID();
const scope = '?batch=' + batch;
const pair = scope + '&baseline=' + randomUUID();
const download = pair + '&version=' + 'a'.repeat(64);
const daily = 'daily-report.csv';

function signal() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

async function delayedRead(
  t: TestContext,
  access: Parameters<typeof createApiServer>[3],
  fail = false,
) {
  const started = signal();
  const release = signal();
  let reads = 0;
  const wait = async () => {
    reads++;
    started.resolve();
    await release.promise;
    if (fail) throw Error('disputed evidence');
    return null;
  };
  const empty = async () => {
    await wait();
    return [];
  };
  const unavailable = async (): Promise<never> => {
    await wait();
    throw Error('evidence unavailable');
  };
  const api = createApiServer(
    undefined,
    { list: empty, detail: wait },
    {
      worklist: async () => ({ total: 0, items: await empty() }),
      registryPage: unavailable,
      patients: empty,
      audit: unavailable,
      alerts: unavailable,
      employers: unavailable,
      references: empty,
      importReference: async () => assert.fail('unexpected import'),
      command: async () => assert.fail('unexpected command'),
      operate: async () => assert.fail('unexpected operation'),
      list: empty,
      registeredComparison: wait,
      registeredReport: wait,
      scheduleCoverage: wait,
      scheduleLines: wait,
      overview: async () => {
        await wait();
        return {
          role: 'admin',
          settings: defaults,
          version: 1,
          activity: [],
          runs: [
            {
              id: batch,
              at: '2026-04-10T00:00:00.000Z',
              s3: false,
              ready: true,
              problem: null,
              replay: null,
              revoked: [],
            },
          ],
          rows: [
            {
              id: randomUUID(),
              receipt: randomUUID(),
              batch,
              scenario: 'professional',
              at: '2026-04-10T00:00:00.000Z',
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
              bank: [randomUUID()],
              returned: false,
              docs: [],
            },
          ],
        };
      },
    },
    access,
  );
  api.listen(0, '127.0.0.1');
  await once(api, 'listening');
  t.after(() => {
    release.resolve();
    api.close();
    api.closeAllConnections();
  });
  const address = api.address();
  assert.ok(address && typeof address !== 'string');
  const root = 'http://127.0.0.1:' + address.port + '/api/';
  return {
    root,
    async interrupt(path: string, change: () => Promise<void>, cookie = '') {
      const pending = fetch(
        root + path,
        path === 'patients/search'
          ? {
              method: 'POST',
              headers: { cookie, 'content-type': 'application/json', 'x-synthetic-run': '1' },
              body: JSON.stringify({ mode: 'claim', claim: batch, historyPage: 0 }),
            }
          : { headers: { cookie } },
      );
      const early = await Promise.race([started.promise, pending]);
      assert.equal(early?.status, undefined, 'expected a pending read');
      await change();
      release.resolve();
      const response = await pending;
      assert.equal(reads, 1);
      assert.equal(response.status, 401);
      assert.equal(response.headers.get('cache-control'), 'no-store');
      assert.equal(response.headers.get('content-disposition'), null);
      assert.equal(response.headers.get('x-report-version'), null);
      assert.deepEqual(await response.json(), { error: 'unauthorized' });
    },
  };
}

const employee = () => ({
  role: 'admin' as const,
  employeeId: randomUUID(),
  workspaceKey: randomUUID(),
  expiresAt: Date.now() + 60000,
});

for (const [path, change] of [
  [daily, 'employee'],
  ['registered-report' + scope, 'workspace'],
  ['registered-report.csv' + scope, 'role'],
  ['registered-report' + pair, 'expiry'],
  ['registered-report.csv' + download, 'revoked'],
  ['schedule-coverage' + scope, 'role'],
  ['schedule-lines' + scope, 'unavailable'],
] as const) {
  test('rechecks ' + change + ' during ' + path.split('?')[0], async (t) => {
    const original = employee();
    let changed = false;
    const lab = await delayedRead(
      t,
      async () => {
        if (!changed) return original;
        switch (change) {
          case 'employee':
            return { ...original, employeeId: randomUUID() };
          case 'workspace':
            return { ...original, workspaceKey: randomUUID() };
          case 'role':
            return { ...original, role: 'reviewer' };
          case 'expiry':
            return { ...original, expiresAt: Date.now() - 1 };
          case 'revoked':
            return null;
          case 'unavailable':
            throw Error('verification unavailable');
        }
      },
      change === 'revoked',
    );
    await lab.interrupt(path, async () => {
      changed = true;
    });
    if (change === 'employee') {
      changed = false;
      const fresh = await fetch(lab.root + daily);
      assert.equal(fresh.status, 200);
      assert.match(fresh.headers.get('content-type') ?? '', /text\/csv/);
    }
  });
}

for (const choice of ['logout', 'reviewer', 'admin']) {
  test('a pending daily export cannot outlive its simulated session after ' + choice, async (t) => {
    const lab = await delayedRead(t, 'sandbox');
    const login = async (role: string, cookie = '') => {
      const response = await fetch(lab.root + 'session', {
        method: 'POST',
        headers: { 'x-synthetic-run': '1', 'x-synthetic-operator': role, cookie },
      });
      assert.equal(response.status, 200);
      return response.headers.get('set-cookie')!.split(';')[0]!;
    };
    const cookie = await login('admin');
    await lab.interrupt(
      daily,
      async () => {
        await login(choice, cookie);
      },
      cookie,
    );
  });
}

for (const path of [
  'patients',
  'patients?claim=' + batch,
  'patients/search',
  'audit',
  'employers',
  'local-alerts',
  'local-references',
  'local-work',
  'local-runs',
  'local-runs' + scope,
  'local-runs?before=' + batch,
  'intake',
  'intake/' + batch,
]) {
  test('withholds pending ' + path.replace(batch, 'fixture') + ' after workspace change', async (t) => {
    const session = employee();
    const lab = await delayedRead(t, async () => session);
    await lab.interrupt(path, async () => {
      session.workspaceKey = randomUUID();
    });
  });
}

test('restricted daily filters cannot probe hidden employer and service fields', async t => {
  const lab = await delayedRead(t, 'observer');
  for (const query of ['employer=SYN-A','provider=1234567890','service=VISIT','basis=service']) {
    const res = await fetch(lab.root+daily+'?'+query);
    assert.equal(res.status,403);
  }
});
