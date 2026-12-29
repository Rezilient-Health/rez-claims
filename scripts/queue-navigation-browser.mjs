import { createPreview } from '@rez-claims/api';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright';
import { preview } from 'vite';
import { defaults, Overview } from '@rez-claims/contracts';

// Route every API request to a browser-local fixture. Release an earlier
// response only after its page has gone away and the new access check ran.
const server = await preview({
  configFile: false, root: 'apps/web', preview: { host: '127.0.0.1', port: 0 },
});
const directory = await mkdtemp(join(tmpdir(), 'claims-queue-age-'));
let browser;
try {
  const demo = createPreview(directory).list();
  browser = await chromium.launch();
  const root = 'http://127.0.0.1:' + server.httpServer.address().port;
  for (const width of [390, 1440]) {
    const page = await browser.newPage({ timezoneId: 'America/Denver', viewport: { width, height: 840 } });
    page.setDefaultTimeout(7000);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.name));
    const batch = randomUUID();
    const row = {
      id: randomUUID(), batch, receipt: randomUUID(), version: 1, scenario: 'reused-control',
      at: '2026-03-08T07:30:00Z', reference: 'SYN-NAV', member: 'SYN-BEFORE', type: '837P',
      billed: 5000, amount: null, owner: null, escalated: false, claim: 'REJECTED',
      payment: 'NONE', remit: 'NONE', reasons: ['REUSED_CONTROL'], bank: [], returned: false, docs: [],
    };
    let named = false;
    let sessionRole = 'sandbox';
    let role = 'sandbox';
    let status = 200;
    let hold;
    let writes = 0;
    let mixedAttempts = 0;
    await page.route('**/api/**', async (route) => {
      const path = new URL(route.request().url()).pathname;
      if (route.request().method() !== 'GET') {
        writes++;
        return route.abort();
      }
      if (path === '/api/preview') return route.fulfill({ json: demo });
      if (path === '/api/session')
        return route.fulfill({ json: { mode: 'simulation', role: sessionRole, expiresAt: null } });
      if (path === '/api/operator') return route.fulfill({ json: { role: 'sandbox' } });
      if (path === '/api/local-alerts') return route.fulfill({ json: { total: 0, rows: [] } });
      if (path === '/api/mixed-queue') {
        if (role !== 'pricing') return route.fulfill({json: {role, rows: []}});
        if (!mixedAttempts++) return route.fulfill({status:503, json:{}});
        return route.fulfill({json:{role,rows:[{
          claim:randomUUID(),receipt:randomUUID(),reference:'SYN-MIXED',received:'2026-12-17T18:00:00.000Z',
          outcome:'Rate review'
        }]}});
      }
      if (path !== '/api/operations') return route.fulfill({ json: [] });
      if (status !== 200) return route.fulfill({ status, json: {} });
      const json = Overview.parse({ role, version: 1, settings: defaults, runs: [], rows: named ? [
        {...row, coverageLabel:'SYN-A', groupName:'Example Health'},
        {...row, id:batch, coverageLabel:'SYN-B', groupName:'Example Health'},
      ] : [row], activity: named ? [{claim:row.id,at:row.at,actor:'admin',action:'REVIEW'}] : [] });
      if (hold) {
        const barrier = hold;
        hold = undefined;
        barrier.started.resolve();
        await barrier.release.promise;
        await route.fulfill({ json });
        barrier.finished.resolve();
        return;
      }
      await route.fulfill({ json });
    });
    // Just after midnight following the spring clock change. Only 22h45 have elapsed.
    await page.clock.install({ time: new Date('2026-03-09T06:15:00Z') });
    const refresh = () => page.clock.fastForward(10500);
    const queue = page.locator('tbody');
    const dialog = page.getByRole('dialog', { name: 'Review reason' });
    await page.goto(root + '/?team=admin&stage=Intake');
    await queue.getByText('SYN-BEFORE').waitFor();
    const fields = page.locator('.queue-fields');
    const boxes = await fields.locator('input, select').evaluateAll(nodes =>
      nodes.map(node => node.getBoundingClientRect().toJSON()));
    assert.ok(boxes.length >= 4);
    assert.ok(boxes.every(box => box.height === 44 && box.left >= 0 && box.right <= width));
    assert.equal(new Set(boxes.map(box => box.top)).size, width === 390 ? boxes.length : 1);
    const heading = await page.locator('.queue-heading h2').boundingBox();
    const clear = await page.getByRole('button', {name:'Clear filters'}).boundingBox();
    assert.ok(Math.abs(heading.x - boxes[0].left) <= 1);
    assert.ok(Math.abs(clear.x + clear.width - boxes.at(-1).right) <= 1);
    const age = page.getByLabel('Claim receipt age');
    await age.selectOption('today');
    await page.getByText('No matching claims.').waitFor();
    await age.selectOption('1');
    await queue.getByText('SYN-BEFORE').waitFor();
    assert.equal(new URL(page.url()).searchParams.get('page'), '0');
    await queue.getByRole('button', { name: /Control number reused/ }).click();
    await dialog.getByText('Control number reused').waitFor();
    row.reasons = ['EXACT_DUPLICATE'];
    await refresh();
    await dialog.getByText('Duplicate', { exact: true }).waitFor();
    await dialog.getByRole('button', { name: 'Close' }).click();

    const delayed = {
      started: Promise.withResolvers(), release: Promise.withResolvers(), finished: Promise.withResolvers(),
    };
    hold = delayed;
    await refresh();
    await delayed.started.promise;
    const canceled = page.waitForEvent('requestfailed', (req) => req.url().endsWith('/api/operations'));
    await queue.locator('a').first().click();
    await canceled;
    assert.equal(new URL(page.url()).searchParams.get('claim'), row.id);
    status = 403;
    await page.locator('main.runs').getByRole('link', { name: 'Review queue' }).click();
    assert.equal(new URL(page.url()).searchParams.get('team'), 'admin');
    assert.equal(new URL(page.url()).searchParams.get('stage'), 'Intake');
    assert.equal(new URL(page.url()).searchParams.get('age'), '1');
    await page.getByText(/Could not verify queue access/).waitFor();
    delayed.release.resolve();
    await delayed.finished.promise;
    assert.equal(await queue.count(), 0);
    status = 200;
    role = 'finance';
    await page.getByRole('button', { name: 'Retry' }).click();
    await page.getByText(/Your role changed/).waitFor();
    assert.equal(await queue.count(), 0);
    role = 'sandbox';
    row.member = 'SYN-AFTER';
    await page.getByRole('button', { name: 'Retry' }).click();
    await queue.getByText('SYN-AFTER').waitFor();
    assert.equal(await page.getByText('SYN-BEFORE').count(), 0);
    assert.equal(await dialog.count(), 0);
    await queue.getByRole('button', { name: /Duplicate/ }).click();
    await dialog.waitFor();
    status = 403;
    await refresh();
    await page.getByText(/Could not verify queue access/).waitFor();
    assert.equal(await dialog.count(), 0);
    status = 200;
    await page.getByRole('button', { name: 'Retry' }).click();
    await queue.getByText('SYN-AFTER').waitFor();
    assert.equal(await dialog.count(), 0);
    status = 503;
    await refresh();
    await page.getByText(/Refresh delayed/).waitFor();
    await queue.getByText('SYN-AFTER').waitFor();
    await queue.getByRole('button', { name: /Duplicate/ }).click();
    await dialog.waitFor();
    status = 409;
    await refresh();
    await page.getByText(/Could not verify the queue records/).waitFor();
    assert.equal(await dialog.count(), 0);
    assert.equal(await queue.count(), 0);
    status = 200;
    await page.getByRole('button', { name: 'Retry' }).click();
    await queue.getByText('SYN-AFTER').waitFor();
    row.at = '2026-03-09T06:50:00Z';
    await refresh();
    await page.getByText('No matching claims.').waitFor();
    await age.selectOption('unknown');
    await queue.getByText('SYN-AFTER').waitFor();
    await page.getByRole('button', { name: 'Clear filters' }).click();
    assert.equal(await age.inputValue(), '');
    await page.clock.setFixedTime(new Date('2026-12-18T06:30:00Z'));
    await page.goto(root + '/demo');
    await age.selectOption('3');
    // Dec 17 locally. Dec 14 and earlier qualify, four claims per date.
    const list = page.locator('.demo-list');
    await list.getByRole('heading', { name: 'All claims 16' }).waitFor();
    await age.selectOption('7');
    await list.getByRole('heading', { name: 'All claims 0' }).waitFor();
    await list.getByRole('button', { name: 'Reset' }).click();
    await list.getByRole('heading', { name: 'All claims 24' }).waitFor();
    assert.equal(await age.inputValue(), '');
    const team = page.getByLabel('Filter by Team');
    for (const employee of ['benefits','pricing','finance','reviewer','admin','observer']) {
      sessionRole = role = employee;
      await page.goto(root + '/review');
      await team.waitFor();
      assert.equal(await team.inputValue(), employee === 'observer' ? '' : employee);
      if (employee === 'pricing') {
        const retry = page.getByRole('button', { name: 'Retry holds' });
        await retry.waitFor();
        await page.getByText('No matching claims in this list.').waitFor();
        if (process.env.CLAIMS_ROLE_SHOTS) await page.screenshot({path:process.env.CLAIMS_ROLE_SHOTS+'retry'+width+'.png'});
        await retry.press('Enter');
        await page.getByRole('button', {name:'Review hold'}).waitFor();
        assert.equal(await team.inputValue(), 'pricing');
        assert.equal(await retry.count(), 0);
        assert.equal(mixedAttempts, 2);
        if (process.env.CLAIMS_ROLE_SHOTS) await page.screenshot({path:process.env.CLAIMS_ROLE_SHOTS+'queue'+width+'.png'});
        await page.getByRole('button', {name:'View all teams'}).click();
        await queue.getByText('SYN-AFTER').waitFor();
        assert.equal(await team.inputValue(), '');
        await team.selectOption('admin');
        await queue.getByText('SYN-AFTER').waitFor();
        await page.getByRole('button', { name: 'Clear filters' }).click();
        assert.equal(await team.inputValue(), '');
      }
    }
    assert.equal(writes, 0);
    Object.assign(row, {
      scenario: 'zero-pay', claim: 'HELD', reasons: ['ZERO_PAY_REVIEW'], amount: 0,
      owner: 'REVIEWER', reassessmentPending: true, comparisonIssue: true, submissionIssue: true,
    });
    for (const employee of ['admin', 'reviewer']) {
      sessionRole = role = employee;
      await page.goto(root + '/review');
      await queue.getByText('Operations · Check original 837').waitFor();
      await queue.getByText('Operations · Verify prior comparison').waitFor();
      await queue.getByText('Claims reviewer · Reassess prior claim').waitFor();
      assert.equal(await queue.locator('tr').count(), 1);
      const firstTask = queue.locator('[data-field="Status"] small').first();
      assert.equal(await firstTask.innerText(), employee === 'reviewer'
        ? 'Claims reviewer · Reassess prior claim' : 'Operations · Verify prior comparison');
      assert.equal(await queue.getByRole('link', { name: 'Review changes' }).count(),
        employee === 'reviewer' ? 1 : 0);
      if (employee === 'reviewer') {
        const badge = await queue.getByRole('button', { name: /Check original 837/ }).boundingBox();
        const link = await queue.getByRole('link', { name: 'Review changes' }).boundingBox();
        assert.ok(link.y >= badge.y + badge.height + 7);
      }
      if (process.env.CLAIMS_ROLE_SHOTS)
        await queue.screenshot({ path: process.env.CLAIMS_ROLE_SHOTS + employee + width + '.png' });
    }
    assert.equal(writes, 0);
    named = true;
    role = sessionRole = 'sandbox';
    await page.goto(root + '/review');
    const groupName = page.getByLabel('Employer group name');
    await groupName.selectOption({label:'Example Health · SYN-A'});
    assert.equal(await page.getByLabel('Employer coverage').inputValue(),'SYN-A');
    assert.equal(await page.locator('.live-list tbody tr').count(),1);
    const views = page.getByRole('navigation',{name:'Review views'});
    for (const view of ['Activity','Pipeline','Review queue']) {
      await views.getByRole('link',{name:view,exact:true}).click();
      await groupName.waitFor();
      assert.equal(await groupName.inputValue(),'SYN-A');
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      if (view === 'Pipeline') assert.equal(await page.locator('.pipeline-status b').first().innerText(),'1');
      if (process.env.REVIEW_SHOTS) await page.screenshot({path:process.env.REVIEW_SHOTS+width+view+'.png'});
    }
    await page.getByLabel('Employer coverage').selectOption('SYN-B');
    assert.equal(await groupName.inputValue(),'SYN-B');
    await views.getByRole('link',{name:'Activity'}).click();
    await page.getByText('No activity yet.').waitFor();
    assert.equal(writes,0);
    assert.deepEqual(errors, []);
    await page.close();
    console.log(width + 'px queue cancellation, evidence refresh, access denial and filter recovery passed.');
  }
} finally {
  await browser?.close();
  await server.close();
  await rm(directory, { recursive: true, force: true });
}
