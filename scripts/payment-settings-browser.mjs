import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { preview } from 'vite';
import { createLocalClaims, paymentRuntime } from '@rez-claims/db';
import { browserSandbox } from './lab-db.mjs';
import { stage } from './contention.mjs';
import { operatorLab } from './operator-lab.mjs';
import { checkPhonePanel } from './phone-layout.mjs';

await browserSandbox(lab => stage(lab, 2, async ({ ids: [account, second], rows: [example] }) => {
  const scope = { organization: 'SYN-TEST', group: 'SYN-GROUP' };
  const routes = await paymentRuntime({
    CLAIMS_PAYMENT_REGISTRY: 'sandbox', CLAIMS_MANAGED_TEST: 'on',
    CLAIMS_ENV: 'local', CLAIMS_DATA_MODE: 'synthetic',
  }, lab.url, scope, () => ({ ...scope, accounts: [account, second] }));
  const store = createLocalClaims(lab.url, undefined, false, routes);
  const api = await operatorLab(store);
  const browser = await chromium.launch();
  let web;
  try {
    const admin = await api.issue('admin');
    const finance = await api.issue('finance');
    let viewer = admin;
    web = await preview({
      configFile: false, root: 'apps/web',
      preview: {
        host: '127.0.0.1', port: 0, strictPort: true,
        proxy: { '/api/': {
          target: new URL(api.endpoint).origin,
          configure(proxy) {
            proxy.on('proxyReq', outgoing => outgoing.setHeader('authorization', 'Bearer ' + viewer.jwt));
          },
        } },
      },
    });
    const root = 'http://127.0.0.1:' + web.httpServer.address().port + '/operations?tab=';
    const page = await browser.newPage({ hasTouch: true });
    page.setDefaultTimeout(9000);
    page.on('pageerror', e => console.error(e.message));
    const simulatorReads = [];
    page.on('request', r => {
      if (['/api/direct-test','/api/payment-rehearsal'].includes(new URL(r.url()).pathname))
        simulatorReads.push(r.url());
    });
    const settings = root + 'Settings&section=payments&view=Integration';
    const panel = page.getByRole('region', { name: 'Payment integrations' });
    const button = name => panel.getByRole('button', { name, exact: true });
    const tap = name => button(name).tap();
    const capture = async name => {
      await checkPhonePanel(page, panel);
      for (const width of [320,390,430,768,1440]) {
        await page.setViewportSize({ width, height: 1050 });
        assert.ok(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
        for (const label of await panel.locator('.payment-attestation').all()) {
          assert.ok(await label.evaluate(el => {
            const check = el.querySelector('input').getBoundingClientRect();
            const text = el.querySelector('span').getBoundingClientRect();
            return check.right < text.left && text.top < check.bottom && text.bottom > check.top;
          }), 'Keep each verification checkbox beside its label');
        }
        if (process.env.SCOPE_SHOTS)
          await panel.screenshot({ path: process.env.SCOPE_SHOTS + '/' + name + width + '.png' });
      }
    };
    await api.run('reviewer', { action:'approve', id:example.id, version:example.version });
    const owner = async () => (await store.list(undefined,account))[0].claims.find(c=>c.id===example.id).setupOwner;
    assert.equal(await owner(),'Integration');
    const reviewer = await api.issue('reviewer');
    viewer = reviewer;
    const reads = [];
    page.on('request', request => {
      if (viewer === reviewer && request.url().includes('/api/payment-integrations')) reads.push(request.url());
    });
    await page.goto(new URL('/runs?batch='+account+'&claim='+example.id, root).href);
    await page.getByText('Blocked pending Integration', {exact:true}).waitFor();
    assert.equal(await page.getByText('Waiting for Finance',{exact:true}).count(),0);
    assert.deepEqual(reads, []);
    // A scoped board may contain a valid connection for a different payer only.
    const otherOnly = async route => {
      assert.equal(route.request().method(), 'GET');
      const response = await route.fetch();
      const rows = (await response.json()).filter(r => r.account === second);
      assert.ok(rows.length);
      await route.fulfill({response, json:rows});
    };
    await page.route('**/api/payment-integrations', otherOnly);
    for (viewer of [finance, admin]) {
      await page.goto(new URL('/runs?batch='+account+'&claim='+example.id, root).href);
      const hold = page.locator('.payment-hold');
      await hold.getByText(/No matching connection/).waitFor();
      await page.getByText('Blocked pending Integration', {exact:true}).waitFor();
      assert.equal(await hold.getByRole('link').count(), Number(viewer === admin));
      assert.equal(await page.getByRole('button', {name:'Reserve funds',exact:true}).count(),0);
    }
    await page.goto(root+'Claims&view=Integration');
    const unmapped = page.getByRole('region',{name:'Payment connection queue'});
    await unmapped.getByText('Check payer mapping').waitFor();
    for (const width of [390,1440]) {
      await page.setViewportSize({width,height:900});
      assert.ok(await unmapped.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
      if (process.env.SCOPE_SHOTS) await unmapped.screenshot({path:process.env.SCOPE_SHOTS+'/mapping'+width+'.png'});
    }
    await unmapped.getByRole('link',{name:'Review organization'}).click();
    await page.getByRole('region',{name:'Organization onboarding'}).waitFor();
    // Let any onboarding refresh finish before restoring the real test board.
    await page.unrouteAll({ behavior: 'wait' });
    await page.goto(root+'Overview');
    await page.getByRole('link',{name:'Integration',exact:true}).click();
    await page.getByRole('heading',{name:'Integration work queue'}).waitFor();
    await page.getByRole('link',{name:'Connections setup'}).click();
    await panel.getByRole('heading',{name:'Connections setup'}).waitFor();
    await page.getByRole('link',{name:/Integration work queue/}).click();
    await page.getByRole('link',{name:'Onboard organization'}).click();
    const org = page.getByRole('region',{name:'Organization onboarding'});
    const enter = async values => {
      for (const [key,value] of Object.entries(values)) await org.locator('input[name="'+key+'"]').fill(value);
    };
    async function checkOrg(step) {
      for (const width of [320,390,1440]) {
        await page.setViewportSize({width,height:960});
        assert.ok(await org.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
        assert.ok(await org.locator('.claim-button').evaluateAll(nodes=>nodes.every(node=>
          node.offsetHeight >= 44 && node.scrollHeight <= node.clientHeight + 1)));
        if(process.env.SCOPE_SHOTS) await org.screenshot({path:process.env.SCOPE_SHOTS+'/'+step+width+'.png'});
      }
    }
    await org.getByText('Existing connections').waitFor();
    await checkOrg('register');
    for(const group of ['SYN-OTHER',scope.group]) {
      await org.getByLabel('Start or resume').selectOption('');
      await enter({group,issuer:'SYN-ID',roster:'SYN-ROSTER'});
      await org.getByText('Review organization').click();
      assert.ok(await org.getByText('Register group',{exact:true}).isDisabled());
      await org.getByRole('checkbox').check();
      await org.getByText('Register group',{exact:true}).click();
      await enter({plan:'SYN-PLAN',system:'SYN-X',location:'SYN-NORTH',contract:'SYN-A',schedule:'SYN-V1',funding:'SYN-F',start:'2026-01-01',end:'2025-12-31'});
      await org.getByText('Review route').click();
      await org.getByRole('alert').waitFor();
      await enter({end:'2026-12-31'});
      await org.getByText('Review route').click();
      await org.getByRole('checkbox').check();
      await checkOrg('route');
      await org.getByText('Save plan route').click();
      await org.getByText('Saved routes · '+group).waitFor();
      if(group!==scope.group) {
        await org.getByText(/Provisioning required/).waitFor();
        assert.equal(await org.getByText('Start setup').count(),0);
      }
    }
    await page.reload();
    await org.getByLabel('Start or resume').selectOption(scope.group);
    await org.getByText('Start setup').first().waitFor();
    await checkOrg('connections');
    await org.getByText('Start setup').first().click();
    await panel.getByText('Setup required').waitFor();
    assert.equal(await panel.getByRole('combobox').count(), 0);
    await page.goto(settings);
    const funding = panel.getByRole('combobox', { name: 'Funding account' });
    await funding.selectOption(second);
    await panel.getByRole('definition').filter({ hasText: 'SYN-TEST · ' + second.slice(0, 8) }).waitFor();
    await funding.selectOption(account);
    const selector = panel.getByRole('combobox', { name: 'Bank connection' });
    await selector.selectOption({ index: 1 });
    await panel.getByText('Alternate test bank · Sandbox').waitFor();
    await selector.selectOption({ index: 0 });
    await panel.getByRole('list', { name: 'Setup checklist' }).waitFor();
    assert.equal(await button('Setup guide').count(), 0);
    await panel.getByText(/Match the employer and masked destination/).waitFor();
    await tap('Connect');
    await tap('Cancel');
    await tap('Connect');
    await tap('Confirm connection');
    await tap('Test connection');
    await tap('Confirm test');
    await panel.getByText('Finance review', { exact: true }).waitFor();
    assert.equal(await owner(),'Finance');
    assert.equal(await button('Verify readiness').count(), 0);
    await panel.getByText(/Finance must independently match/).waitFor();
    viewer = await api.issue('finance', {}, admin.employeeId);
    await page.goto(root + 'Payments');
    await page.getByRole('link', { name: 'Connections setup' }).tap();
    await panel.getByText('Independent review needed').waitFor();
    await panel.getByText(/Another Finance employee/).waitFor();
    assert.equal(await button('Verify readiness').count(), 0);
    await capture('handoff');
    viewer = finance;
    await page.goto(root + 'Payments');
    await page.getByRole('link', { name: 'Connections setup' }).tap();
    await panel.getByRole('list', { name: 'Setup checklist' }).waitFor();
    assert.equal(await button('Setup guide').count(), 0);
    await panel.getByText(/independent enrollment evidence/).waitFor();
    await capture('guide');
    await tap('Verify readiness');
    assert.equal(await button('Disable connection').count(), 0);
    const confirm = button('Confirm verification');
    for (const checkbox of await panel.getByRole('checkbox').all()) {
      assert.equal(await confirm.isDisabled(), true);
      await checkbox.tap();
    }
    await capture('verify');
    await confirm.tap();
    await panel.getByText('Connection verified · Activation pending', { exact: true }).waitFor();
    assert.equal(await owner(),'Integration');
    viewer = admin;
    await page.goto(settings);
    await panel.getByRole('list', { name: 'Setup checklist' }).waitFor();
    assert.equal(await button('Setup guide').count(), 0);
    await panel.getByText(/Monitor pending payments/).waitFor();
    await tap('Activate connection');
    await tap('Confirm activation');
    await panel.getByText('Active for new payments', { exact: true }).waitFor();
    assert.equal(await owner(),undefined);
    assert.equal(await panel.getByText(/Connection audit/).count(),0);
    await panel.getByText(/return to the Finance queue automatically/).waitFor();
    await capture('selected');
    await page.goto(root + 'Audit');
    await page.getByRole('link',{name:'Integration audit'}).click();
    await page.getByRole('heading',{name:'Integration audit trail'}).waitFor();
    await page.getByText('Connection activated',{exact:true}).first().waitFor();
    await page.getByText('Connection verified',{exact:true}).first().waitFor();
    await page.getByLabel('Search audit history').fill('PAYMENT_SELECT_SELECTED');
    await page.getByRole('button',{name:'Search events'}).click();
    await page.getByText('Connection verified',{exact:true}).first().waitFor({state:'hidden'});
    await page.getByText('Connection activated',{exact:true}).first().waitFor();
    await page.goto(settings);
    await tap('Disable connection');
    await tap('Confirm deactivation');
    await button('Reconnect').waitFor();
    assert.equal((await lab.db.query('SELECT * FROM sandbox_bank_receipts')).rowCount, 0);
    // Isolate rendering of an unavailable bank and a diagnostic reply. The setup
    // drill covers these requests against the actual API with a test provider.
    let requests = 0;
    await page.route('**/api/payment-integrations', async route => {
      assert.equal(route.request().method(), 'GET');
      const response = await route.fetch();
      const rows = await response.json();
      rows[0].status = 'failed';
      rows[0].history = [];
      await route.fulfill({response, json: rows, headers: {...response.headers(), 'x-setup-diagnostic':'available'}});
    });
    await page.route('**/api/payment-integrations/diagnostic', async route => {
      assert.deepEqual(Object.keys(route.request().postDataJSON()).sort(),
        ['account','connection','profileRevision','revision']);
      requests++;
      if (requests === 1) return route.fulfill({status:409, json:{}});
      await route.fulfill({json:{first:'balance',finding:'unconfirmed'}});
    });
    await page.goto(settings);
    await tap('Prioritize checks with AI');
    await panel.getByText(/Guidance unavailable/).waitFor();
    assert.equal(await button('Test connection').isEnabled(), true);
    await tap('Prioritize checks with AI');
    await panel.getByText(/AI suggested order/).waitFor();
    assert.match(await panel.getByRole('listitem').first().innerText(), /valid available balance/);
    await capture('diagnostic');
    await selector.selectOption({index:1});
    assert.equal(await panel.getByText(/AI suggested order/).count(), 0);
    assert.equal(requests, 2);
    await page.goto(settings + '&test=seller');
    await panel.getByRole('combobox', { name: 'Funding account' }).waitFor();
    assert.equal(await page.getByRole('combobox', { name: 'Test workflow' }).count(), 0);
    assert.deepEqual(simulatorReads, []);
    console.log('Admin setup, Finance verification, selection, history, disable and phone layout passed.');
  } finally {
    await browser.close();
    await web?.close();
    api.close();
    await store.close();
    await routes.close();
  }
}));
