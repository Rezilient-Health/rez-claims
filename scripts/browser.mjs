import { chromium } from 'playwright';
import { createPreview } from '@rez-claims/api';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
const root = 'http://127.0.0.1:4311';
const b = await chromium.launch();
try {
  const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
  p.setDefaultTimeout(45000);
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  const demo = async () => (await p.request.get(root + '/api/preview')).json();
  const snapshot = await demo();
  const click = async (name) => p.getByRole('button', { name, exact: true }).click();
  const visible = async (name) => p.getByText(name, { exact: false }).first().waitFor();
  const summary = async (name) => p.locator('summary').filter({ hasText: name }).first().click();
  const fit = async () =>
    assert.ok(
      await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      'Horizontal overflow',
    );
  await p.goto(root + '/operations?tab=Settings');
  await p.getByRole('button', { name: 'Developer tools' }).click();
  await p.getByRole('link', { name: 'Local claims' }).click();
  await click('Run tools');
  await summary('Reference data');
  const draft = p.getByLabel('Draft JSON');
  const input = JSON.parse(await draft.inputValue());
  input.version = 'SYN-LAB-' + randomUUID().slice(0, 8).toUpperCase();
  input.entries[0].rateCents = 11200;
  await draft.fill(JSON.stringify(input));
  await visible('1 change');
  await click('Save synthetic version');
  await visible('Version saved and selected');
  await summary('Reference data');
  await p.getByLabel('New run · balance').selectOption('empty');
  await click('Start local run');
  await click('Run tools');
  await visible('Run pinned to synthetic version ' + input.version);
  await click('Close tools');
  await visible('Submissions · 14');
  await p.locator('.run-detail').getByText('$112.00', { exact: true }).first().waitFor();
  await summary('Files and history');
  const receiptId = (
    await p.locator('.run-detail small').filter({ hasText: 'Receipt ·' }).first().innerText()
  )
    .split('·')[1]
    .trim();
  await summary('Review team');
  async function update(action, note, team) {
    if (team) await p.getByLabel('Assign to').selectOption(team);
    await p.getByLabel('Internal note').fill(note);
    await click(action);
    await p.getByText(note, { exact: false }).first().waitFor({ state: 'attached' });
  }
  await update('Assign', 'Synthetic case assigned', 'REVIEWER');
  await update('Add note', 'Pricing evidence present');
  await update('Escalate to selected specialist', 'Please verify rate', 'PRICING');
  const guidance = p.locator('button.review-path');
  if ((await guidance.innerText()) === 'Use manual workflow') await guidance.click();
  await visible('Approval paused');
  assert.equal(await p.getByRole('button', { name: 'Approve as priced' }).count(), 0);
  await p.goto(root + '/review');
  await p
    .getByRole('button', { name: /Escalated/ })
    .first()
    .click();
  await p.getByLabel('Search claims').fill(receiptId);
  await p.getByRole('link', { name: /Review escalation · Pricing/ }).click();
  await p.locator('.escalation-reason').waitFor();
  assert.equal(await p.locator('.escalation-reason').innerText(), 'Please verify rate');
  await p.route('**/api/operator', (route) => route.fulfill({ json: { role: 'benefits' } }));
  await p.reload();
  await p.getByRole('group', { name: 'Viewing as Benefits', exact: true }).waitFor();
  await p.getByText(/Waiting for Pricing/).waitFor();
  assert.equal(await p.getByLabel('Specialist note').count(), 0);
  await p.unroute('**/api/operator');
  await p.route('**/api/operator', (route) => route.fulfill({ json: { role: 'pricing' } }));
  await p.reload();
  await p.getByRole('group', { name: 'Viewing as Pricing', exact: true }).waitFor();
  await p.getByLabel('Specialist note').fill('Checking the rate');
  const nextStep = p.getByRole('combobox', { name: 'Next step', exact: true });
  await nextStep.selectOption({ label: 'Keep with Pricing' });
  assert.equal(await p.getByRole('button', { name: 'Resolve and return to review' }).count(), 0);
  await click('Add note and keep escalated');
  await p
    .locator('.escalation-case')
    .getByText(/Checking the rate/)
    .waitFor();
  await p.reload();
  await p.getByLabel('Specialist note').fill('Reviewed rate evidence');
  await nextStep.selectOption({ label: 'Return finding to Claims Review' });
  const confirmation = p.getByLabel(/I reviewed the claim evidence/);
  assert.equal(await confirmation.isChecked(), false);
  assert.ok(await p.getByRole('button', { name: 'Resolve and return to review' }).isDisabled());
  await confirmation.check();
  await click('Resolve and return to review');
  await p.locator('.case-resolution').getByText('Reviewed rate evidence').waitFor();
  assert.equal(await p.getByRole('button', { name: 'Approve as priced' }).count(), 0);
  await p.unroute('**/api/operator');
  await p.reload();
  await summary('Files and history');
  await click('Approve as priced');
  await click('Reserve funds');
  await visible('Insufficient funds');
  await click('Run tools');
  await summary('Operational alerts');
  await p.getByLabel('Alert scope').selectOption('selected');
  await click('Apply thresholds');
  await p.locator('.lab .work-item').filter({ hasText: 'Funding wait' }).first().waitFor();
  await summary('Operational alerts');
  await click('Close tools');
  await click('Add $5,000 in simulated funds');
  await click('Recheck and reserve');
  await click('Initiate simulated payout');
  await click('Simulate matching 999');
  await visible('Response · 999 ACCEPTED');
  await click('Simulate one cent short');
  await visible('Bank amount differs');
  await click('Confirm corrected settlement');
  await click('Reconcile payment');
  await visible('Settlement and remittance matched');
  await p.reload();
  await visible('Settlement and remittance matched');
  await click('Run tools');
  await summary('Payment register');
  const [download] = await Promise.all([
    p.waitForEvent('download'),
    p.getByRole('button', { name: /Export full register/ }).click(),
  ]);
  const csv = await readFile(await download.path(), 'utf8');
  assert.match(csv, /11200/);
  assert.match(csv, /RECONCILED/);
  assert.ok(!csv.includes('Pricing evidence'));
  await click('Close tools');
  await p.setViewportSize({ width: 390, height: 844 });
  await fit();
  await summary('Submissions');
  await p.locator('.run-list button').filter({ hasText: 'Possible duplicate' }).click();
  await click('Claim actions');
  await visible('Confirm separate encounter');
  await click('Close claim actions');
  await summary('Submissions');
  await p.locator('.run-list button').filter({ hasText: 'Exact duplicate' }).click();
  await click('Claim actions');
  await visible('Stopped before the pricing queue');
  await click('Close claim actions');
  assert.deepEqual(errors, []);
  assert.deepEqual(await demo(), snapshot);
  console.log('Synthetic draft, review, funding, alert, bank correction and CSV passed');
  await p.close();
  for (const width of [1280, 390]) {
    const p = await b.newPage({ viewport: { width, height: 900 } });
    p.setDefaultTimeout(30000);
    const errors = [],
      calls = [];
    p.on('pageerror', (e) => errors.push(e.message));
    p.on('request', (r) => calls.push(new URL(r.url()).pathname));
    const nav = (name, group = 'Main') =>
      p.getByRole('navigation', { name: group }).getByRole('link', { name, exact: true }).click();
    const check = async (selector) => {
      await p.locator(selector).first().waitFor();
      assert.ok(
        await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        p.url(),
      );
    };
    await p.goto('http://127.0.0.1:4311/');
    await check('.pipeline-status');
    assert.equal(await p.locator('h1').innerText(), 'Review');
    await nav('Review queue', 'Review views');
    await check('table tbody tr');
    assert.ok(!calls.includes('/api/intake'));
    assert.ok(!calls.includes('/api/preview'));
    await p.getByLabel('Search claims').fill(receiptId);
    await p.locator('tbody tr td a').first().click();
    const launch = p.locator('.local-launch');
    await launch.waitFor({ state: 'attached' });
    if (await launch.isVisible()) await launch.click();
    await check('.run-layout .next-step');
    assert.ok(p.url().includes('/runs?batch=') && p.url().includes('&claim='));
    await p.getByText('Settlement and remittance matched.', { exact: true }).waitFor();
    const closeActions = p.getByRole('button', { name: 'Close claim actions' });
    if (await closeActions.isVisible()) await closeActions.click();
    await nav('Review');
    await nav('Activity', 'Review views');
    await check('.event');
    assert.ok(!calls.includes('/api/preview'));
    if (width === 390) await p.locator('.workspace-menu').click();
    await nav('Settings');
    await p.getByRole('switch',{name:'Show Demo in header'}).click();
    await nav('Demo');
    await check('table tbody tr');
    assert.ok(p.url().endsWith('/demo/queue'));
    assert.equal(
      await p.getByRole('navigation', { name: 'Demo pages' }).getByRole('link').first().innerText(),
      'Review queue',
    );
    await nav('Pipeline', 'Demo pages');
    await check('.pipeline li');
    await nav('File intake', 'Demo pages');
    await check('.pipeline li');
    assert.ok(p.url().endsWith('/demo/intake'));
    calls.length = 0;
    await p.reload();
    await check('.pipeline li');
    await p.getByRole('button',{name:'Review 837'}).first().click();
    await p.getByRole('dialog',{name:'Incoming 837'}).getByText('Submitted services').waitFor();
    assert.ok(calls.includes('/api/preview'));
    assert.deepEqual(calls.filter(path=>path.startsWith('/api/') && path!=='/api/preview'),[]);
    await p.goto('http://127.0.0.1:4311/operations/intake');
    calls.length = 0;
    await p.reload();
    await check('.intake tbody tr');
    assert.ok(calls.includes('/api/intake') && !calls.includes('/api/preview'));
    await p.getByLabel('Search receipt ID').fill(receiptId);
    const receipt = p.locator('.intake tbody tr').filter({ hasText: receiptId });
    await receipt.locator('td').nth(1).click();
    const file = p.getByRole('dialog');
    await file.getByText('Service lines').waitFor();
    await file.getByRole('button', { name: 'File text' }).click();
    const bytes = await file.locator('pre').innerText();
    assert.ok(JSON.parse(bytes).envelope.includes('ST*837*'));
    assert.ok(await file.evaluate((el) => el.scrollWidth <= el.clientWidth));
    await p.keyboard.press('Escape');
    await p.locator('dialog.received-file').waitFor({ state: 'detached' });
    await receipt.getByRole('button', { name: receiptId }).press('Enter');
    await file.getByText('Service lines').waitFor();
    await file.getByRole('button', { name: 'Close' }).click();
    await p.locator('dialog.received-file').waitFor({ state: 'detached' });
    await nav('Demo');
    await check('table tbody tr');
    await nav('Activity', 'Demo pages');
    await check('.event, p.empty:text("Advance a claim to see its history here.")');
    await nav('Pipeline', 'Demo pages');
    await check('.pipeline li');
    await p.locator('.pipe-secondary').first().click();
    await check('.flow-detail');
    await nav('Review');
    await nav('Review queue', 'Review views');
    await check('table tbody tr');
    assert.deepEqual(errors, []);
    await p.close();
    console.log(width, 'nav passed');
  }
  // Prepare a completed remittance without changing the operator's Demo history.
  const dir = await mkdtemp(join(tmpdir(), 'claims-browser-'));
  const preview = createPreview(dir);
  try {
    const actions = [
      'Archive file',
      'Accept interchange',
      'Accept claim',
      'Check eligibility',
      'Price claim',
      'Approve claim',
      'Prepare payment run',
      'Confirm funding',
      'Approve payment',
      'Record initiation',
      'Send remittance',
      'Match 999',
      'Confirm settlement',
      'Reconcile payment',
    ];
    for (const [revision, action] of actions.entries())
      assert.ok(preview.update({ id: 'WM-10468', revision, action }), action);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
  for (const width of [1280, 390]) {
    const p = await b.newPage({ viewport: { width, height: 900 } });
    p.setDefaultTimeout(18000);
    const errors = [],
      calls = [];
    p.on('pageerror', (e) => errors.push(e.message));
    p.on('request', (r) => calls.push(new URL(r.url()).pathname));
    const nav = (name, group = 'Main') =>
      p.getByRole('navigation', { name: group }).getByRole('link', { name, exact: true }).click();
    const check = async (selector) => {
      await p.locator(selector).first().waitFor();
      assert.ok(
        await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        p.url(),
      );
    };
    const root = 'http://127.0.0.1:4311/demo';
    const read = async () => (await p.request.get('http://127.0.0.1:4311/api/preview')).json();
    const before = await read();
    await p.route('**/api/preview', (route) => route.fulfill({ json: preview.list() }));
    const row = p.locator('.pipeline li').filter({ hasText: 'WM-10468' });
    const button = (name) => row.getByRole('button', { name, exact: true }).click();
    const dialog = p.getByRole('dialog');
    const inspect = async (...terms) => {
      await dialog.waitFor();
      const content = await dialog.innerText();
      for (const term of terms) assert.ok(content.includes(term), term + ' missing ' + content);
      assert.ok(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth));
      await dialog.getByRole('button', { name: 'Close' }).click();
      await dialog.waitFor({ state: 'hidden' });
    };
    const remit = [
      '835',
      'WM-10468',
      'DEMO-WM-10468-1',
      'BPR02',
      '$192.50',
      'Balanced',
      'Inbound 999 matched',
    ];
    await p.goto(root + '/pipeline');
    await button('Review 837');
    await inspect('837P', 'WM-10468', 'CLM01', 'CLM02', '$372.50');
    await p
      .locator('.pipeline li')
      .filter({ hasText: 'WM-10481' })
      .getByRole('button', { name: 'Review 837' })
      .click();
    await inspect('837I', 'WM-10481');
    await p.getByRole('button', { name: /Payments/ }).click();
    await button('Review 835');
    await inspect(...remit);
    await p.getByRole('button', { name: /Outbound/ }).click();
    await button('Review 835');
    await inspect(...remit);
    for (const name of ['Review 837', 'Review 835']) {
      await p.goto(root + '/flow?claim=WM-10468');
      await p.getByRole('link', { name, exact: true }).click();
      await dialog.waitFor();
      await p.reload();
      await inspect(...(name === 'Review 837' ? ['837P', 'WM-10468'] : remit));
    }
    assert.deepEqual(await read(), before);
    assert.deepEqual(errors, []);
    await p.close();
    console.log(width, 'review-retry passed');
  }
} finally {
  await b.close();
}
