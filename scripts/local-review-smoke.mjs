// Read-only check for an existing synthetic workspace. Do not seed, reset or
// submit a claim. Compare the displayed totals to the exact overview rendered.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { FrameworkStatusSchema, Overview, allowed, dailyReport } from '@rez-claims/contracts';

const origin = 'http://127.0.0.1:4311';
const status = await fetch(origin + '/api/status', { redirect: 'error' });
assert.ok(status.ok && FrameworkStatusSchema.safeParse(await status.json()).success);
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
  await page.goto(origin);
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
  for (const [flag, label] of [
    ['missingBatchApproval', 'Batch approval list missing'],
    ['missingPaymentActor', 'Approval or reservation actor ID missing'],
  ]) {
    const expected = finance ? data.rows.filter((row) => row[flag]).length : 0;
    assert.equal(await evidence.locator('.op-line').filter({ hasText: label }).count(), expected);
    console.log(label, expected);
  }
  if (report.conflicts) {
    assert.equal(await page.getByRole('button', { name: 'Download daily CSV' }).count(), 0);
  }
  await fit();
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
