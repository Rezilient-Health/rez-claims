import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createLocalClaims, paymentRuntime } from '@rez-claims/db';
import { stripeOperations } from '@rez-claims/integrations';
import { browserSandbox } from './lab-db.mjs';
import { stage } from './contention.mjs';
import { operatorLab } from './operator-lab.mjs';

const env = {
  CLAIMS_PAYMENT_REGISTRY: 'sandbox',
  CLAIMS_MANAGED_TEST: 'on',
  CLAIMS_ENV: 'local',
  CLAIMS_DATA_MODE: 'synthetic',
  CLAIMS_OPERATIONS_STRIPE: 'test',
};
const scope = { organization: 'SYN-TEST', group: 'SYN-GROUP' };
const staff = (role) => ({
  role,
  employeeId: randomUUID(),
  workspaceKey: randomUUID(),
  expiresAt: Date.now() + 180000,
});

export function wire(grant) {
  const { account, platform, email, testBank, amount } = grant;
  const state = { transfers: [], payouts: [], funds: 0, connected: 0, interval: 'manual' };
  state.send = async (url, { headers, body }) => {
    const path = new URL(url).pathname.slice(4);
    const connected = headers.get('Stripe-Account');
    if (connected) assert.equal(connected, account);
    let data;
    if (path === 'account') data = { object: 'account', id: platform, percent_ownership: 25.5 };
    else if (path === 'accounts/' + account)
      data = {
        object: 'account',
        id: account,
        email,
        payouts_enabled: true,
        capabilities: { transfers: 'active' },
        settings: { payouts: { schedule: { interval: state.interval } } },
      };
    else if (path.endsWith('/' + testBank))
      data = {
        object: 'bank_account',
        id: testBank,
        status: 'verified',
        currency: 'usd',
        country: 'US',
      };
    else if (path === 'balance')
      data = {
        object: 'balance',
        livemode: false,
        available: [{ currency: 'usd', amount: connected ? state.connected : state.funds }],
      };
    else {
      assert.ok(['transfers', 'payouts'].includes(path));
      const rows = state[path];
      if (!body) data = { object: 'list', has_more: false, data: rows };
      else {
        assert.equal(rows.length, 0);
        assert.equal(body.get('amount'), String(amount));
        assert.ok(headers.has('Idempotency-Key'));
        for (const id of [grant.claim, grant.billingNpi, grant.schedule])
          assert.ok(!body.toString().includes(id));
        const base = { amount, currency: 'usd', livemode: false };
        data =
          path === 'transfers'
            ? {
                ...base,
                object: 'transfer',
                id: 'tr_example1',
                destination: account,
                reversed: false,
                amount_reversed: 0,
                transfer_group: body.get('transfer_group'),
              }
            : {
                ...base,
                object: 'payout',
                id: 'po_example1',
                destination: testBank,
                automatic: false,
                type: 'bank_account',
                method: 'standard',
                status: 'pending',
                metadata: {
                  transfer: body.get('metadata[transfer]'),
                  rehearsal: body.get('metadata[rehearsal]'),
                },
              };
        rows.push(data);
        if (previewOnly && path === 'payouts')
          setTimeout(() => {
            data.status = 'paid';
          }, 2000);
        if (state.lost === path) throw Error('interrupted');
      }
    }
    return Response.json(data);
  };
  return state;
}

const previewOnly = process.env.CLAIMS_OFFLINE_PREVIEW === '1';
if (import.meta.main)
  for (const scenario of previewOnly ? ['professional'] : ['professional', 'facility'])
    await browserSandbox((lab) =>
      stage(lab, 1, async ({ ids: [batch], store, worker }) => {
        const snapshot = async () => (await store.list(undefined, batch))[0];
        const current = async () => (await snapshot()).claims.find((c) => c.scenario === scenario);
        const c = await current();
        const { id, version } = c;
        const grant = {
          ...scope,
          claim: id,
          batch,
          schedule: c.review.schedule,
          amount: c.review.total,
          billingNpi: c.submission.billingNpi,
          authorized: true,
          key: 'sk_test_' + 'x'.repeat(24),
          email: 'fixture@rezilienthealth.com',
          platform: 'acct_Platform1',
          account: 'acct_Recipient1',
          testBank: 'ba_Example1',
        };
        const mock = wire(grant);
        if (process.env.CLAIMS_PAYOUT_BROWSER === '1') mock.funds = 500000;
        const open = () =>
          paymentRuntime(env, lab.url, scope, () => ({ ...scope, accounts: [batch] }), undefined, {
            read: () => grant,
            open: (cfg, cents) => ({ ...stripeOperations(cfg, cents, mock.send), offline: true }),
          });
        const admin = staff('admin'),
          finance = staff('finance');
        let registry = await open();
        let local = createLocalClaims(lab.url, undefined, false, registry);
        let api = await operatorLab(local);
        const close = async () => {
          api.close();
          await local.close();
          await registry.close();
        };
        const active = async () =>
          (await registry.access(finance, async () => true)).find((r) => r.stripe);
        try {
          for (const action of ['connect', 'test', 'verify', 'select']) {
            const row = await active();
            await registry.access(action === 'verify' ? finance : admin, async () => true, {
              account: batch,
              connection: row.id,
              revision: row.revision,
              profileRevision: row.profileRevision,
              action,
              confirmed: true,
              ...(action === 'verify'
                ? { fundingVerified: true, payeeVerified: true, payoutVerified: true }
                : {}),
            });
          }
          assert.equal((await active()).status, 'selected');
          await api.run('reviewer', { id, version, action: 'approve' });
          if (process.env.CLAIMS_PAYOUT_BROWSER === '1') {
            await browserFlow(api, batch, id, mock, current, worker, scenario);
            return;
          }
          await api.run('finance', { id, version: version + 1, action: 'reserve' });
          const init = { id, version: version + 2, action: 'initiate' };
          await assert.rejects(api.run('finance', init));
          const command = {
            ...init,
            stripeAuthorization: { confirmed: true, connection: (await active()).id },
          };
          await api.denied('reviewer', command);
          await assert.rejects(api.run('finance', command));
          assert.equal(mock.transfers.length, 0);
          mock.funds = grant.amount;
          mock.interval = 'daily';
          await assert.rejects(api.run('finance', command));
          assert.equal(mock.transfers.length, 0);
          mock.interval = 'manual';
          mock.lost = 'transfers';
          await assert.rejects(api.run('finance', command));
          assert.equal(mock.transfers.length, 1);
          assert.equal(mock.payouts.length, 0);
          await close();
          registry = await open();
          local = createLocalClaims(lab.url, undefined, false, registry);
          api = await operatorLab(local);
          mock.connected = grant.amount;
          await assert.rejects(api.run('finance', { ...init, lookupOnly: true }));
          assert.equal(mock.payouts.length, 0);
          const attempts = await Promise.allSettled([
            api.run('finance', command),
            api.run('finance', command),
          ]);
          assert.equal(attempts.filter((x) => x.status === 'fulfilled').length, 1);
          await assert.rejects(api.run('finance', command));
          const paid = await current();
          assert.equal(paid.payment, 'INITIATED');
          const settle = {
            id,
            version: paid.version,
            action: 'settle',
            confirmedCents: grant.amount,
            bankReference: paid.bankDispatch.reference,
          };
          await assert.rejects(api.run('finance', settle));
          mock.payouts[0].status = 'paid';
          await api.run('finance', settle);
          await worker.tick();
          await worker.tick();
          const settled = await current();
          assert.equal(settled.payment, 'SETTLED');
          const doc = settled.documents.find((d) => d.kind === '835');
          assert.equal(doc.summary.amount, grant.amount);
          await api.run('admin', {
            id,
            version: settled.version,
            action: 'acknowledge',
            documentId: doc.id,
            response: '999_ACCEPTED',
          });
          await api.run('finance', { id, version: (await current()).version, action: 'reconcile' });
          assert.equal((await current()).payment, 'RECONCILED');
          assert.equal((await snapshot()).ledger.balances.netPaid, grant.amount);
          assert.equal(mock.transfers.length, 1);
          assert.equal(mock.payouts.length, 1);
          assert.deepEqual(
            (await active()).stripe.events.map((e) => e.stage),
            ['sending', 'transferred', 'paying', 'pending', 'paid'],
          );
          console.log(scenario, 'offline Stripe transport verified through 835');
        } finally {
          await close();
        }
      }),
    );

async function browserFlow(api, batch, id, mock, current, worker, scenario) {
  const { chromium } = await import('playwright');
  const { preview } = await import('vite');
  const viewer = await api.issue('finance');
  const browser = await chromium.launch();
  const web = await preview({
    configFile: false,
    root: 'apps/web',
    preview: {
      host: '127.0.0.1',
      port: 0,
      proxy: {
        '/api/': {
          target: new URL(api.endpoint).origin,
          configure(proxy) {
            proxy.on('proxyReq', (out) => out.setHeader('authorization', 'Bearer ' + viewer.jwt));
          },
        },
      },
    },
  });
  const page = await browser.newPage();
  page.setDefaultTimeout(9000);
  const panel = page.getByRole('region', { name: 'Stripe sandbox payout' });
  const button = (name) => panel.getByRole('button', { name });
  async function capture(step) {
    for (const width of [320, 390, 768, 1440]) {
      await page.setViewportSize({ width, height: 930 });
      assert.ok(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
      if (process.env.SCOPE_SHOTS)
        await panel.screenshot({
          path: process.env.SCOPE_SHOTS + '/' + scenario + step + width + '.png',
        });
    }
  }
  try {
    mock.funds = mock.connected = 500000;
    await page.goto(
      'http://127.0.0.1:' +
        web.httpServer.address().port +
        '/operations?tab=Payments&view=Finance&run=' +
        batch +
        '&claim=' +
        id,
    );
    if (previewOnly) {
      await button(/Reserve /).waitFor();
      console.log('Offline only', page.url(), id);
      const until = Date.now() + 235000;
      while (Date.now() < until) {
        await new Promise((resolve) => setTimeout(resolve, 2000));
        await worker.tick();
      }
      return;
    }
    await button(/Reserve /).click();
    await button(/Authorize/).waitFor();
    assert.ok(await button(/Authorize/).isDisabled());
    await capture('reserve');
    await panel.getByRole('checkbox').check();
    await button(/Authorize/).click();
    await button(/Check and record/).waitFor();
    mock.payouts[0].status = 'paid';
    await button(/Check and record/).click();
    await panel.getByText(/Review the linked/).waitFor();
    await worker.tick();
    await worker.tick();
    await page.reload();
    await panel.getByText(/Review the linked/).waitFor();
    await capture('settled');
    assert.equal((await current()).payment, 'SETTLED');
    console.log(scenario, 'Finance UI test passed');
  } catch (e) {
    console.log((await page.locator('body').innerText()).slice(0, 1100));
    throw e;
  } finally {
    await browser.close();
    await web.close();
  }
}
