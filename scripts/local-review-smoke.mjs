// Read-only check for an existing synthetic workspace. Do not seed, reset or
// submit a claim. Compare the displayed totals to the exact overview rendered.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { Alerts, AlertTeam, FrameworkStatusSchema, Overview, allowed, dailyReport } from '@rez-claims/contracts';

const origin = 'http://127.0.0.1:4311';
const status = await fetch(origin + '/api/status', { redirect: 'error' });
assert.ok(status.ok && FrameworkStatusSchema.safeParse(await status.json()).success);
// Exercise simultaneous team reads at the current workspace size. Use a
// one-minute test threshold for this request only. Nothing is persisted.
for (let cycle = 1; cycle <= 3; cycle++) {
  const totals = await Promise.all(['', ...AlertTeam.options].map(async (team) => {
    const url = new URL('/api/local-alerts?review=1', origin);
    if (team) url.searchParams.set('team', team);
    const res = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(30000) });
    assert.ok(res.ok, 'Alert read failed for ' + (team || 'all teams') + ' · ' + res.status);
    const result = Alerts.parse(await res.json());
    if (team) assert.ok(result.rows.every((row) => row.team === team));
    return result.total;
  }));
  assert.equal(totals[0], totals.slice(1).reduce((sum, n) => sum + n, 0),
    'Team counts diverged. Check for concurrent updates or an aging threshold crossing.');
  console.log('Verified concurrent team totals', cycle, totals[0]);
}
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ serviceWorkers: 'block' });
  page.setDefaultTimeout(45000);
  let blocked = 0;
  let errors = 0;
  page.on('pageerror', () => errors++);
  await page.route('**/*', (route) => {
    const request = route.request();
    if (new URL(request.url()).origin === origin && request.method() === 'GET')
      return route.continue();
    blocked++;
    return route.abort();
  });
  const fit = async () => {
    for (const width of [320, 660, 1440]) {
      await page.setViewportSize({ width, height: 840 });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
        'Horizontal overflow at ' + width);
    }
  };
  await page.goto(origin + '/review');
  const team = page.getByRole('combobox', { name: 'Filter by Team' });
  await team.waitFor();
  await fit();
  await team.selectOption('admin');
  const count = (await team.locator('option:checked').innerText()).split(' · ')[1];
  await page.getByRole('heading', { name: 'Operations ' + count, exact: true }).waitFor();
  const response = page.waitForResponse((res) => res.url() === origin + '/api/operations' && res.ok());
  await page.goto(origin + '/operations?tab=Reports');
  const data = Overview.parse(await (await response).json());
  const report = dailyReport(data, {});
  const withheld = report.evidence.some(({ row }) => row.responseIssue);
  for (const [label, value] of [
    ['835 replies to confirm', report.totals.repliesToConfirm],
    ['835 acknowledged', report.totals.acknowledged],
  ]) {
    const line = page.locator('.op-line').filter({ hasText: label });
    assert.equal(await line.locator('strong').innerText(), withheld ? 'Withheld' : String(value));
  }
  const evidence = page.getByRole('region', { name: 'Payment evidence', exact: true });
  const finance = allowed(data.role, 'reserve') || allowed(data.role, 'register_employer');
  const checks = [];
  for (const [flag, label] of [
    ['missingBatchApproval', 'Batch approval list missing'],
    ['missingPaymentActor', 'Approval or reservation actor ID missing'],
  ]) {
    const expected = finance ? data.rows.filter((row) => row[flag]).length : 0;
    assert.equal(await evidence.locator('.op-line').filter({ hasText: label }).count(), expected);
    console.log(label, expected);
    if (!expected) continue;
    const filter = evidence.getByLabel('Filter payment evidence');
    await filter.selectOption(label);
    const links = evidence.getByRole('link', { name: 'Check payment' });
    const targets = await links.evaluateAll((nodes) => nodes.map((node) => node.getAttribute('href')));
    const rows = data.rows.filter((row) => row[flag] && row.claim === 'APPROVED');
    assert.deepEqual(targets.sort(), rows.map((r) =>
      '/operations?tab=Payments&run=' + r.batch + '&claim=' + r.id).sort());
    assert.equal(await evidence.locator('.op-line').count(), expected);
    await fit();
    const sample = rows[0];
    if (sample) checks.push({ flag, sample });
    await filter.selectOption('');
  }
  if (report.conflicts) {
    assert.equal(await page.getByRole('button', { name: 'Download daily CSV' }).count(), 0);
  }
  await fit();
  for (const { flag, sample } of checks) {
    const path = '/operations?tab=Payments&run=' + sample.batch + '&claim=' + sample.id;
    await evidence.locator('a[href="' + path + '"]').click();
    await page.waitForURL(origin + path);
    const payment = page.getByRole('region', { name: 'Claim payment', exact: true });
    await payment.getByRole('heading', { name: 'Needs verification' }).waitFor();
    await payment.getByText('Payment trace · ' + sample.id, { exact: true }).waitFor();
    const review = payment.getByRole('region', { name: 'Finance evidence review' });
    if (flag === 'missingPaymentActor') {
      await review.getByText('Actor ID missing', { exact: true }).first().waitFor();
    } else {
      await review.getByText('Batch approval list missing.').waitFor();
      await review.getByText(/Reservation trace .*Batch unverified/).first().waitFor();
    }
    await fit();
    await page.goBack();
    await evidence.waitFor();
  }
  // Ask the CSV endpoint directly. A hidden button alone cannot prove a server-side hold.
  const ready = new Set(data.runs.filter((run) => run.ready).map((run) => run.id));
  const held = new Set(data.rows.filter((row) => ready.has(row.batch) &&
    (row.missingBatchApproval || row.approvalAuditIssue || row.bankIssue)).map((row) => row.batch));
  if (finance && held.size) {
    for (const batch of held) {
      const result = await fetch(origin + '/api/payment-register.csv?batch=' + batch, {
        redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(30000),
      });
      assert.equal(result.status, 409, 'A disputed register must not be downloadable');
      assert.equal(result.headers.has('content-disposition'), false);
      assert.deepEqual(await result.json(), { error: 'unverified_totals' });
    }
    console.log('Verified blocked full-register downloads', held.size);
    for (const { sample } of checks) {
      if (!held.has(sample.batch)) continue;
      await page.goto(origin + '/runs?batch=' + sample.batch + '&claim=' + sample.id);
      await page.getByRole('button', { name: 'Run tools', exact: true }).click();
      const register = page.locator('.payment-register');
      await register.locator('summary').click();
      await register.getByText(/Totals and export paused/).waitFor();
      await page.getByText(/Bank totals paused/).waitFor();
      await register.getByLabel('Find payment').fill(sample.id);
      await register.locator('tbody tr').filter({ hasText: sample.id }).waitFor();
      assert.equal(await register.getByRole('button', { name: /Export full register/ }).count(), 0);
      await fit();
    }
  }
  const disputed = data.rows.filter((row) => row.responseProblem === 'RESERVATION');
  for (const row of disputed) {
    await page.goto(origin + '/operations?tab=Payments&run=' + row.batch + '&claim=' + row.id);
    const evidence = page.getByRole('region', { name: '835 response', exact: true });
    await evidence.getByText('Payment authorization could not be verified').waitFor();
    assert.equal(await evidence.getByText(/locate the original 999/).count(), Number(!!row.missingAcceptance));
    await fit();
  }
  console.log('Reservation conflicts', disputed.length, 'missing acceptance',
    disputed.filter((row) => row.missingAcceptance).length);
  // Match each filtered queue across pages by full claim ID. A shared
  // reservation trace can affect several independent claims.
  for (const [reason, flag] of [
    ['MISSING_BATCH_APPROVAL', 'missingBatchApproval'],
    ['MISSING_PAYMENT_ACTOR', 'missingPaymentActor'],
  ]) {
    const expected = data.rows.filter((r) => r[flag]).map((r) => r.id);
    if (!finance || !expected.length) continue;
    const target = new URLSearchParams({ team: 'finance', status: 'On hold', reason });
    await page.goto(origin + '/?' + target);
    const list = page.locator('.live-list');
    await list.getByRole('heading', { name: 'On hold ' + expected.length, exact: true }).waitFor();
    const seen = [];
    for (let start = 0; start < expected.length; start += 10) {
      if (start) await list.getByRole('button', { name: 'Next page' }).click();
      await list.locator('footer').filter({ hasText: (start + 1) + '–' }).waitFor();
      const ids = await list.locator('tbody tr td:first-child a').evaluateAll(
        (links) => links.map((link) => new URL(link.href).searchParams.get('claim')),
      );
      assert.equal(await list.locator('tbody tr').filter({ hasText: 'Payment paused' }).count(), ids.length);
      seen.push(...ids);
    }
    assert.deepEqual(seen.sort(), expected.sort());
    await fit();
    console.log('Verified Finance holds against payment evidence', flag, seen.length);
  }
  // Compare the Finance alert pages to the exact approved claims in the report.
  const affected = data.rows.filter((row) => row.missingPaymentActor && row.claim === 'APPROVED');
  if (finance && affected.length) {
    const seen = new Set();
    let total;
    for (let index = 0; total === undefined || index * 10 < total; index++) {
      const source = origin + '/operations?alerts=' + index + '&alertTeam=Finance';
      const pending = page.waitForResponse((res) => {
        const url = new URL(res.url());
        return url.pathname === '/api/local-alerts' && url.searchParams.get('team') === 'Finance' &&
          url.searchParams.get('page') === String(index) && res.ok();
      });
      await page.goto(source);
      const result = Alerts.parse(await (await pending).json());
      total ??= result.total;
      assert.equal(result.total, total, 'Finance alert count changed during verification');
      const panel = page.locator('.operational-alerts');
      await panel.getByText('Page ' + (index + 1), { exact: true }).waitFor();
      for (const [position, alert] of result.rows.entries()) {
        if (!alert.missingActors) continue;
        const claim = affected.find((row) => row.id === alert.claim && row.batch === alert.batch);
        assert.ok(claim && !seen.has(claim.id), 'Unexpected or repeated posting alert');
        seen.add(claim.id);
        const item = panel.locator('button.work-item').nth(position);
        await item.getByText(/actor IDs? missing/).waitFor();
        await item.click();
        await page.waitForURL(origin + '/operations?tab=Payments&run=' + claim.batch + '&claim=' + claim.id);
        const detail = page.getByRole('region', { name: 'Finance evidence review' });
        await detail.waitFor();
        const missing = detail.locator('.op-line').filter({ hasText: 'Actor ID missing' });
        assert.equal(await missing.count(), alert.missingActors.length);
        for (const action of alert.missingActors)
          await missing.getByText(action === 'APPROVE' ? 'Approval' : 'Reservation', { exact: true }).waitFor();
        await fit();
        await page.getByRole('button', { name: 'Back to alerts' }).click();
        await page.waitForURL(source);
        await item.getByText(/actor IDs? missing/).waitFor();
        assert.equal(await panel.getByLabel('Suggested team').inputValue(), 'Finance');
      }
    }
    assert.equal(seen.size, affected.length);
    console.log('Verified posting alerts against payment evidence', seen.size);
  }
  await page.goto(origin + '/demo/queue');
  await page.getByRole('heading', { name: /All claims/ }).waitFor();
  await fit();
  assert.equal(blocked, 0);
  assert.equal(errors, 0);
  console.log('Read-only queue, remittance totals and Demo passed at 320, 660 and 1440 pixels.',
    data.rows.length, 'claims,', data.runs.length, 'runs.');
} finally {
  await browser.close();
}
