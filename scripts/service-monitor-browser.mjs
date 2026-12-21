import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import {
  createReceiptStore,
  createLocalClaims,
  createServiceDesk,
  serviceMonitor,
  missedFeed,
  monitorAlert,
} from '@rez-claims/db';
import { browserSandbox } from './lab-db.mjs';
import { withControlBrowser } from './control-browser.mjs';
import { checkPhonePanel } from './phone-layout.mjs';
await browserSandbox(async ({ url, root }) => {
  const receipts = createReceiptStore(url),
    local = createLocalClaims(url);
  const employer = 'SYN-OPS';
  const employee = {
    employeeId: randomUUID(),
    workspaceKey: randomUUID(),
    role: 'admin',
    expiresAt: Date.now() + 300000,
  };
  const grant = { employee, employer, team: 'Operations' };
  let active = grant;
  const desk = createServiceDesk(url, async () => active);
  const at = (m) => new Date(Date.now() + m * 60000).toISOString();
  const policy = {
    employer,
    revision: 1,
    calendar: 'SYN-LAB',
    shifts: [[at(-120), at(240)]],
    targetMinutes: 30,
    remindBefore: 5,
    pauseExternal: true,
    owners: Object.fromEntries(
      [
        'Reviewer',
        'Benefits',
        'Pricing',
        'Operations',
        'Engineering',
        'Finance',
        'Failed file',
        'Payment discrepancy',
        'External follow-up',
      ].map((q) => [q, { primary: 'Operations', backup: 'Engineering' }]),
    ),
  };
  const expected = { employer, source: 'SYN-837P-NORTH', due: at(-40) };
  const receipt = { employer, source: expected.source, verified: true };
  const received = [];
  const feed = () => missedFeed(expected, received, Date.now());
  assert.equal(missedFeed({ ...expected, due: at(60) }, [], Date.now()), undefined);
  assert.equal(missedFeed(expected, [receipt, receipt], Date.now()).resolved, false);
  const alerts = [
    'Response overdue',
    'Job stalled',
    'Dead letter',
    'Funding wait',
    'Bank mismatch',
    'Reconciliation overdue',
  ].map((kind) =>
    monitorAlert(employer, { batch: randomUUID(), claim: randomUUID(), since: at(-10), kind }),
  );
  const monitor = serviceMonitor(desk, grant, policy, async () => [feed(), ...alerts]);
  assert.equal(
    missedFeed(expected, [{ ...receipt, employer: 'SYN-B' }], Date.now()).resolved,
    false,
  );
  await assert.rejects(
    serviceMonitor(desk, grant, policy, async () => [{ ...feed(), employer: 'SYN-B' }])(),
    /SERVICE_DENIED/,
  );
  const list = await monitor();
  assert.equal(list.length, 7);
  const { key, revision } = list[0];
  const decision = {
    key,
    revision,
    employer,
    base: 1,
    step: 'close',
    confirmed: true,
    evidence: 'SYN-X',
  };
  try {
    await withControlBrowser(
      root,
      receipts,
      async (page, origin) => {
        page.on('pageerror', (e) => console.error(e.message));
        const api = origin + '/api/service-monitor';
        const post = (data) =>
          page.request
            .post(api, {
              headers: {
                'x-synthetic-run': '1',
                'x-claims-workspace': 'admin:' + employee.workspaceKey,
              },
              data,
            })
            .then((r) => r.status());
        assert.equal((await page.request.get(api)).status(), 403);
        assert.equal(await post({ ...decision, confirmed: false }), 400);
        await page.goto(origin + '/operations');
        const panel = page.getByRole('region', { name: 'Service follow-up' });
        await panel.getByText('Missing feed', { exact: true }).waitFor();
        const act = async (name, count) => {
          const button = panel.getByRole('button', { name, exact: true });
          const input = panel.getByLabel('Evidence reference');
          await input.fill('SYN-PROOF');
          assert.ok(await button.isDisabled());
          const box = panel.getByRole('checkbox');
          await box.check();
          await input.fill('SYN-PROOF-' + count);
          assert.ok(!(await box.isChecked()));
          await box.focus();
          await page.keyboard.press('Space');
          if (count === 1) {
            await page.keyboard.press('Tab');
            await page.keyboard.press('Enter');
          } else await button.tap();
          if (count === 2) {
            const retry = panel.getByRole('button', { name: 'Refresh history' });
            await retry.waitFor();
            if (process.env.MONITOR_SHOTS)
              await panel.screenshot({ path: process.env.MONITOR_SHOTS + 'interrupted.png' });
            assert.ok(await retry.evaluate((el) => document.activeElement === el));
            await page.keyboard.press('Enter');
          }
          await panel.getByText('Activity · ' + count, { exact: true }).waitFor();
        };
        await checkPhonePanel(page, panel);
        for (const width of [1440, 768, 320]) {
          await page.setViewportSize({ width, height: 850 });
          if (process.env.MONITOR_SHOTS)
            await panel.screenshot({ path: process.env.MONITOR_SHOTS + width + '.png' });
        }
        await act('Acknowledge', 1);
        await panel.locator('form select:focus').waitFor();
        assert.equal(await post(decision), 409);
        let posts = 0;
        await page.route('**/api/service-monitor', async (route) => {
          if (route.request().method() !== 'POST') return route.continue();
          posts++;
          const res = await route.fetch();
          assert.equal(res.status(), 200);
          await route.abort('failed');
        });
        await act('Wait for reply', 2);
        await page.unroute('**/api/service-monitor');
        assert.equal(posts, 1);
        received.push(receipt);
        await page.reload();
        await act('Resume work', 3);
        await act('Close alert', 4);
        await panel.locator('h3:focus').waitFor();
        await panel.getByText('Closed by Operations').waitFor();
        assert.equal((await monitor()).find((r) => r.key === key).clock.status, 'Closed');
        if (process.env.MONITOR_SHOTS)
          for (const width of [1440, 768, 320]) {
            await page.setViewportSize({ width, height: 850 });
            await panel.screenshot({
              path: process.env.MONITOR_SHOTS + 'closed-' + width + '.png',
            });
          }
        active = null;
        assert.equal(await post(decision), 403);
        const requests = [];
        page.on('request', (r) => requests.push(r.url()));
        await page.goto(origin + '/demo');
        await page.waitForLoadState('networkidle');
        assert.ok(!requests.some((x) => x.includes('service-monitor')));
      },
      local,
      'dist',
      { access: async () => employee, monitor: () => monitor },
    );
    console.log(
      'Service alerts, recovery proof, signed closure, revocation and Demo isolation passed.',
    );
  } finally {
    await desk.close();
    await receipts.close();
    await local.close();
  }
});
