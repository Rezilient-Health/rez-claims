import { createHash } from 'node:crypto';
import { checkPhonePanel } from './phone-layout.mjs';
import { chromium } from 'playwright';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const root = 'http://127.0.0.1:' + Number(process.env.CLAIMS_DRILL_PORT || '4311');
const browser = await chromium.launch();
try {
  const context = await browser.newContext({
    viewport: { width: 320, height: 740 },
    isMobile: true,
    hasTouch: true,
  });
  const p = await context.newPage();
  await p.goto(root + '/operations?tab=Reports');
  const lab = p.getByRole('region', { name: 'Audience preview' });
  await lab.getByText('Net paid $30.00', { exact: true }).waitFor();
  await checkPhonePanel(p, lab);
  await lab.getByText(/100.00 without a recorded payment · .100.00 returned/).waitFor();
  if (process.env.REPORT_SHOTS) {
    for (const width of [1440, 320]) {
      await p.setViewportSize({ width, height: 740 });
      await lab.screenshot({ path: '/private/tmp/report-' + width + '.png' });
    }
  }
  let path;
  const exportText = async (name) => {
    const [download, request] = await Promise.all([
      p.waitForEvent('download'),
      p.waitForRequest((r) => r.url().includes('/api/sample-report.csv?')),
      lab.getByRole('button', { name }).tap(),
    ]);
    path = request.url();
    const q = new URL(path).searchParams;
    assert.equal(
      download.suggestedFilename(),
      'synthetic-' +
        ['group', 'audience', 'site', 'basis', 'from', 'through'].map((k) => q.get(k)).join('-') +
        '.csv',
    );
    const csv = await readFile(await download.path(), 'utf8');
    await download.delete();
    return csv;
  };
  await lab.getByText('Benchmark coverage · 2 of 3 claims').waitFor();
  await lab.getByText('Benchmark coverage · 0 of 1 claim').waitFor();
  await lab.getByText('Benchmark $195.00 · Allowed $150.00').waitFor();
  const agreement = lab.locator('.report-agreement');
  const verifyAgreement = async (csv, recipient, prompt) => {
    assert.equal(await agreement.evaluate(el => el.open), false);
    await agreement.locator(':scope > summary').press('Enter');
    await agreement.getByText(/Decisions still required/).waitFor();
    assert.ok((await agreement.innerText()).includes(recipient));
    assert.ok((await agreement.innerText()).includes(prompt));
    await agreement.locator('details summary').tap();
    assert.deepEqual(await agreement.locator('ul li').allTextContents(), csv.split('\r\n')[0].split(','));
    const refs = await agreement.locator('code').allTextContents();
    assert.equal(new Set(refs).size, 2);
    refs.forEach(ref => assert.match(ref, /^[a-f0-9]{64}$/));
    await agreement.getByText('Definition v1 · Review scope').waitFor();
    await checkPhonePanel(p, lab);
    for (const width of [1440, 768, 320]) {
      await p.setViewportSize({ width, height: 740 });
      if (process.env.REPORT_SHOTS) await agreement.screenshot({
        path: process.env.REPORT_SHOTS + recipient + '-' + width + '.png',
      });
    }
  };
  const employer = await exportText('Download employer sample CSV');
  assert.doesNotMatch(employer, /SYN-P1|person,|encounter,/);
  const [header, north, south] = employer.trim().split('\r\n').map((row) => row.split(','));
  assert.deepEqual(header.slice(-6, -3), ['withoutPaymentCents', 'liabilityLessNetCents', 'missingBenchmarkClaims']);
  assert.deepEqual(north.slice(-6, -3), ['0', '10000', '0']);
  assert.deepEqual(south.slice(-6, -3), ['10000', '10000', '1']);
  assert.deepEqual(header.slice(-3), ['benchmarkSource', 'benchmarkClaims', 'benchmarkCents']);
  assert.deepEqual(north.slice(-3), ['SYN-REFERENCE-2026', '2', '19500']);
  assert.equal(north[header.indexOf('savings')], '4500');
  assert.deepEqual(south.slice(-3), ['SYN-REFERENCE-2026', '0', '']);
  assert.equal(south[header.indexOf('savings')], '');
  await verifyAgreement(employer, 'SYN-EMPLOYER-A', 'suppression');
  await lab.getByLabel('Report location').selectOption('north');
  await lab.getByText('Benchmark coverage · 2 of 3 claims').waitFor({ state: 'detached' });
  await lab.getByText('Sample benchmark less allowed $45.00').waitFor();
  await lab.getByLabel('Preview audience').selectOption('carrier');
  await lab.getByText('SYN-P1 · SYN-C1').waitFor();
  await checkPhonePanel(p, lab);
  await lab.getByText(/Claim detail includes/).waitFor();
  if (process.env.REPORT_SHOTS) {
    for (const width of [1440, 320]) {
      await p.setViewportSize({ width, height: 740 });
      await lab.screenshot({ path: process.env.REPORT_SHOTS + 'carrier-' + width + '.png' });
    }
  }
  const carrierFile = await exportText('Download carrier sample CSV');
  await verifyAgreement(carrierFile, 'SYN-CARRIER-A', 'identifiers and dates');
  assert.match(carrierFile, /SYN-P1/);
  assert.doesNotMatch(carrierFile, /SYN-P2|SYN-P3/);
  await lab.getByLabel('Preview audience').selectOption('stop-loss');
  await lab.getByText(/Internal stop-loss review/).waitFor();
  assert.equal(await lab.getByLabel('Report group').locator('option').count(),1);
  const reduced=await exportText('Download stop-loss sample CSV');
  await verifyAgreement(reduced, 'SYN-STOP-LOSS-A', 'recovery terms');
  await agreement.locator(':scope > summary').tap();
  assert.match(reduced,/SYN-P1/);
  assert.doesNotMatch(reduced,/SYN-[CE]\d|SYN-P[23]/);
  await checkPhonePanel(p,lab);
  const exportButton = lab.getByRole('button', { name: 'Download stop-loss sample CSV' });
  await exportButton.evaluate(el => el.scrollIntoView({block: 'center', behavior: 'instant'}));
  await exportButton.hover();
  await p.waitForFunction(el => el.matches(':hover'), await exportButton.elementHandle());
  assert.ok(await exportButton.evaluate(el => {
    const css = getComputedStyle(el);
    return el.getBoundingClientRect().height >= 44 &&
      css.backgroundColor === 'rgb(37, 99, 235)' && css.color === 'rgb(255, 255, 255)';
  }), 'Mobile export button must retain its blue hover background and readable label');
  if(process.env.REPORT_SHOTS){
    for(const width of [1440,320]){
      await p.setViewportSize({width,height:740});
      await lab.screenshot({path:process.env.REPORT_SHOTS+width+'.png'});
    }
  }
  // Balanced totals cannot establish a participant's identity.
  await p.route('**/api/sample-report?*', async route => {
    const response = await route.fetch();
    const data = await response.json();
    data.participants[0].person = 'SYN-P3';
    await route.fulfill({ response, json: data });
  }, { times: 1 });
  await lab.getByLabel('Report location').selectOption('all');
  await lab.getByText(/Report evidence does not match/).waitFor();
  assert.doesNotMatch(await lab.innerText(), /SYN-P[0-9]|SYN-STOP-LOSS/);
  assert.equal(await lab.getByRole('button', {name:/Download/}).count(), 0);
  await lab.getByLabel('Report location').selectOption('north');
  await lab.getByText(/Each person’s row includes/).waitFor();
  for (const header of ['x-report-version', 'x-report-agreement']) {
    await p.route('**/api/sample-report?*', async route => {
      const response = await route.fetch();
      const headers = { ...response.headers() };
      delete headers[header];
      await route.fulfill({ response, headers });
    }, { times: 1 });
    await lab.getByLabel('Report location').selectOption('all');
    await lab.getByText(/Report evidence does not match/).waitFor({ timeout: 6000 });
    assert.doesNotMatch(await lab.innerText(), /SYN-P[0-9]|SYN-STOP-LOSS/);
    assert.equal(await lab.getByRole('button', {name:/Download/}).count(), 0);
    await lab.getByLabel('Report location').selectOption('north');
    await lab.getByText(/Each person’s row includes/).waitFor();
  }
  // Returning to a previously viewed recipient must not expose cached detail
  // or a download until the response and current session have been checked.
  const incoming = Promise.withResolvers();
  await p.route('**/api/sample-report?*', route => incoming.resolve(route), {times:1});
  await lab.getByLabel('Preview audience').selectOption('carrier');
  const pending = await incoming.promise;
  await lab.getByText('Loading preview…').waitFor({timeout:6000});
  assert.doesNotMatch(await lab.innerText(), /SYN-P1|SYN-C1/);
  assert.equal(await lab.getByRole('button', {name:/Download/}).count(), 0);
  await pending.continue();
  await lab.getByText('SYN-P1 · SYN-C1').waitFor();
  // Keep the version consistent for the following malformed fixtures so the independent
  // scope and encounter checks still have to reject their contents.
  const fulfillVersioned = (route, response, data) => {
    const body = JSON.stringify(data);
    const version = createHash('sha256').update(body).digest('hex');
    return route.fulfill({ response, body, headers: { ...response.headers(), 'x-report-version': version } });
  };
  await lab.getByText('SYN-CARRIER-A', { exact: true }).waitFor();
  await p.route('**/api/sample-report?*', async route => {
    const response = await route.fetch();
    const data = await response.json();
    data.disclosure.recipient = 'SYN-CARRIER-B';
    await fulfillVersioned(route, response, data);
  }, { times: 1 });
  await lab.getByLabel('Report location').selectOption('south');
  await lab.getByText(/Report evidence does not match/).waitFor();
  assert.doesNotMatch(await lab.innerText(), /SYN-P[123]|SYN-CARRIER|Download carrier/);
  await lab.getByLabel('Report location').selectOption('north');
  await lab.getByText('SYN-P1 · SYN-C1').waitFor();
  // Keep all monetary and distinct counts balanced while attributing one
  // shared encounter to two different people.
  await p.route('**/api/sample-report?*', async route => {
    const response = await route.fetch();
    const data = await response.json();
    data.detail[1].person = data.detail[2].person;
    data.bySite.find(s => s.site === 'SYN-NORTH').totals.people = 2;
    await fulfillVersioned(route, response, data);
  }, { times: 1 });
  await lab.getByLabel('Report location').selectOption('all');
  await lab.getByText(/Report evidence does not match/).waitFor();
  assert.doesNotMatch(await lab.innerText(), /SYN-P[0-9]|SYN-C[0-9]/);
  assert.equal(await lab.getByRole('button', { name: /Download/ }).count(), 0);
  for (const width of [320, 1440]) {
    await p.setViewportSize({width, height:740});
    await checkPhonePanel(p, lab);
    if (process.env.REPORT_SHOTS)
      await lab.screenshot({path:process.env.REPORT_SHOTS+'conflict-'+width+'.png'});
  }
  await p.setViewportSize({width:320,height:740});
  await lab.getByLabel('Report location').selectOption('north');
  await lab.getByText('SYN-P1 · SYN-C1').waitFor();
  await lab.getByLabel('Report group').selectOption('SYN-B');
  await lab.getByText('SYN-P3 · SYN-C4').waitFor();
  assert.equal(await lab.getByLabel('Preview audience').locator('option[value="stop-loss"]').count(), 0);
  assert.equal(await lab.getByLabel('Preview audience').locator('option[value="Yuzu" i]').count(), 0);
  assert.doesNotMatch(await exportText('Download carrier sample CSV'), /SYN-P1/);
  await lab.getByLabel('Period start').fill('2027-01-01');
  await lab.getByRole('alert').waitFor();
  assert.equal(await lab.getByRole('button', { name: /Download/ }).count(), 0);

  await lab.getByLabel('Period start').fill('2026-01-21');
  await lab.getByLabel('Period end').fill('2026-01-21');
  await lab.getByLabel('Date basis').selectOption('payment');
  await lab.getByText('Net paid $100.00', { exact: true }).waitFor();
  const scoped = await exportText('Download carrier sample CSV');
  assert.match(scoped, /SYN-B,payment,2026-01-21,2026-01-21,north/);
  await p.route('**/api/sample-report?*', async (route) => {
    const response = await route.fetch();
    await fulfillVersioned(route, response, { ...await response.json(), basis: 'service' });
  }, { times: 1 });
  await lab.getByLabel('Period end').fill('2026-01-22');
  await lab.getByText(/Report evidence does not match/).waitFor();
  assert.equal(await lab.getByRole('button', { name: /Download/ }).count(), 0);
  assert.doesNotMatch(await lab.innerText(), /SYN-P3/);
  await lab.getByLabel('Period end').fill('2026-01-21');
  await lab.getByText('Net paid $100.00', { exact: true }).waitFor();
  let unexpected = 0;
  p.on('download', () => unexpected++);
  async function holdExport(audience) {
    const held = Promise.withResolvers();
    await p.route(
      '**/api/sample-report.csv?*',
      async (route) => {
        try {
          const response = await route.fetch();
          held.resolve({ response, route });
        } catch (e) {
          held.reject(e);
        }
      },
      { times: 1 },
    );
    await lab.getByRole('button', { name: 'Download ' + audience + ' sample CSV' }).tap();
    const { response, route } = await held.promise;
    assert.equal(response.status(), 200);
    return () => route.fulfill({ response });
  }
  // An invalid export invalidates the preview. Keep the refresh under test
  // until the scoped response is verified, before installing another CSV route.
  async function rejectCarrierExport(message, status = 200) {
    const button = lab.getByRole('button', { name: 'Download carrier sample CSV' });
    // A date edit can still be moving the mobile viewport. Activate the focused
    // control and check the rejected CSV before accepting its preview refresh.
    await button.focus();
    assert.equal(await button.isEnabled(), true);
    const matches = (response, pathname) => {
      const url = new URL(response.url());
      return url.pathname === pathname && url.searchParams.get('audience') === 'carrier';
    };
    // Hold the next preview until the old download control disappears. A fast
    // response can otherwise make the prior button satisfy the next iteration.
    const gate = Promise.withResolvers();
    const preview = '**/api/sample-report?*';
    await p.route(preview, route => gate.resolve(route), { times: 1 });
    const [csv] = await Promise.all([
      p.waitForResponse(r => matches(r, '/api/sample-report.csv')),
      button.press('Enter'),
    ]);
    assert.equal(csv.status(), status);
    await lab.getByText(message).waitFor();
    await lab.getByText('Loading preview…').waitFor();
    assert.equal(await button.count(), 0);
    const held = await gate.promise;
    const [response] = await Promise.all([
      p.waitForResponse(r => matches(r, '/api/sample-report')),
      held.continue(),
    ]);
    assert.equal(new URL(csv.url()).search, new URL(response.url()).search);
    assert.equal(response.status(), 200);
    const data = await response.json();
    assert.deepEqual([data.group, data.site, data.basis, data.from, data.through],
      ['SYN-B', 'north', 'payment', '2026-01-21', '2026-01-21']);
    await lab.getByText('Net paid $100.00', { exact: true }).waitFor();
    await button.waitFor();
    assert.equal(unexpected, 0);
  }
  await p.route(
    '**/api/sample-report.csv?*',
    (route) =>
      route.fulfill({
        status: 200,
        contentType: 'text/csv',
        headers: { 'content-disposition': 'attachment; filename="wrong-group.csv"' },
        body: 'synthetic,wrong-group',
      }),
    { times: 1 },
  );
  await rejectCarrierExport(/Download unavailable/);
  // Exercise the real server refusal before any CSV bytes leave the API.
  for (const key of ['x-report-version', 'x-report-agreement']) {
    await p.route('**/api/sample-report.csv?*', route => {
      const headers = route.request().headers();
      assert.match(headers[key], /^[0-9a-f]{64}$/);
      return route.continue({ headers: { ...headers, [key]: '0'.repeat(64) } });
    }, { times: 1 });
    await rejectCarrierExport(/Review the refreshed evidence/, 412);
  }
  // Identical CSV bytes do not prove the scope is unchanged.
  for (const revision of [undefined, '0'.repeat(64)]) {
    await p.route('**/api/sample-report.csv?*', async route => {
      const response = await route.fetch();
      const headers = { ...response.headers() };
      if (revision === undefined) delete headers['x-report-agreement'];
      else headers['x-report-agreement'] = revision;
      await route.fulfill({ response, headers });
    }, { times: 1 });
    await rejectCarrierExport(/Reporting scope changed/);
  }
  // An unchanged agreement still requires the exact reviewed CSV.
  await p.route('**/api/sample-report.csv?*', async route => {
    const response = await route.fetch();
    await route.fulfill({ response, body: carrierFile });
  }, { times: 1 });
  await rejectCarrierExport(/report changed/i);
  const second = await context.newPage();
  await second.goto(root + '/operations');
  const signIn = async (role) => {
    await second.getByRole('button', { name: 'Employee session' }).tap();
    await second.getByLabel('Employee role').selectOption(role);
    await second.getByRole('button', { name: 'Simulate sign-in' }).tap();
    const caption = role[0].toUpperCase() + role.slice(1);
    await second.locator('.employee-trigger').getByText(caption).waitFor();
    await p.locator('.employee-trigger').getByText(caption).waitFor();
  };
  const releaseCarrier = await holdExport('carrier');
  await signIn('observer');
  await lab.getByText('Net paid $30.00', { exact: true }).waitFor();
  await releaseCarrier();
  assert.equal(await lab.getByLabel('Preview audience').inputValue(), 'employer');
  assert.equal(await lab.getByLabel('Report group').locator('option').count(), 1);
  assert.doesNotMatch(await lab.innerText(), /SYN-P[0-9]/);
  assert.equal((await p.request.get(path)).status(), 403);
  const releaseEmployer = await holdExport('employer');
  await lab.getByLabel('Report location').selectOption('north');
  await lab.getByText('Benchmark coverage · 2 of 3 claims').waitFor({ state: 'detached' });
  await lab.getByText('Sample benchmark less allowed $45.00').waitFor();
  await releaseEmployer();
  await signIn('finance');
  await lab.getByText('SYN-P1 · SYN-C1').waitFor();
  assert.equal(await lab.getByLabel('Preview audience').inputValue(), 'carrier');
  assert.equal(await lab.getByLabel('Report group').locator('option').count(), 1);
  await signIn('reviewer');
  await p
    .getByText(/· reviewer ·/)
    .first()
    .waitFor();
  assert.equal(await lab.count(), 0);
  assert.equal(unexpected, 0);
  await second.close();
  console.log('Mobile carrier and employer exports canceled on role and location changes.');
  const logout = await p.request.post(root + '/api/session', {
    headers: { 'x-synthetic-run': '1', 'x-synthetic-operator': 'logout' },
  });
  assert.ok(logout.ok());
  assert.equal((await p.request.get(path)).status(), 401);
  console.log(
    'Employer summary, carrier detail, date and group filters, browser downloads and signed-out link denial passed.',
  );
} finally {
  await browser.close();
}
