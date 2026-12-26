import { AlertKind, alertTeams } from '@rez-claims/contracts';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import {
  createReceiptStore,
  createLocalClaims,
  createServiceDesk,
  serviceMonitor,
  missedFeed,
  monitorFeeds,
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
  try {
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
    policy.queueClocks = {
      Benefits: {
        calendar: 'SYN-BENEFITS',
        shifts: policy.shifts,
        targetMinutes: 90,
        remindBefore: 10,
        pauseExternal: false,
      },
    };
    const expected = { employer, source: 'SYN-837P-NORTH', due: at(-40) };
    const receipt = { ...expected, receipt: randomUUID(), digest: 'a'.repeat(64), verified: true };
    const alternate = { ...receipt, receipt: randomUUID() };
    const observe = (...rows) => missedFeed(expected, rows, Date.now());
    assert.equal(observe({ ...receipt, due: at(-80) }).resolved, false);
    for (const field of ['due', 'receipt', 'digest', 'verified'])
      assert.throws(() => observe({ ...receipt, [field]: undefined }), /INVALID_RECEIPT/);
    assert.deepEqual(observe(receipt, alternate), observe(alternate, receipt));
    assert.notEqual(observe(receipt).feed.digest, observe({ ...receipt, digest: 'b'.repeat(64) }).feed.digest);
    const otherTime = { ...receipt, due: at(-80) };
    const otherSource = { ...receipt, source: 'SYN-837I-NORTH' };
    for (const second of [otherTime, otherSource]) {
      const slots = [expected, second];
      const current = monitorFeeds(employer, slots, [receipt, second], Date.now());
      assert.deepEqual(current.map(r => [r.resolved, r.feed.reused]), [[false, true], [false, true]]);
      assert.deepEqual(current, monitorFeeds(employer, slots, [second, receipt], Date.now()));
      assert.deepEqual(observe(receipt, second), current[0]);
      assert.notEqual(observe(receipt, {...second, verified:false}).feed.digest, current[0].feed.digest);
      assert.notEqual(observe(receipt, {...second, digest:'d'.repeat(64)}).feed.digest, current[0].feed.digest);
      assert.deepEqual(observe(receipt, {...second, employer:'SYN-OTHER'}), observe(receipt));
      const separate = monitorFeeds(employer, slots, [receipt, {...second,receipt:randomUUID()}], Date.now());
      assert.ok(separate.every(r => r.resolved));
    }
    assert.throws(() => monitorFeeds(employer,[expected,expected],[],Date.now()), /INVALID_MANIFEST/);
    assert.throws(() => monitorFeeds(employer,[{...expected,employer:'SYN-OTHER'}],[],Date.now()), /INVALID_MANIFEST/);
    const received = [];
    const feed = () => missedFeed(expected, received, Date.now());
    assert.equal(missedFeed({ ...expected, due: at(60) }, [], Date.now()), undefined);
    assert.equal(missedFeed(expected, [receipt, receipt], Date.now()).resolved, false);
    const source = (kind) => ({
      batch: randomUUID(),
      claim: kind === 'Replay evidence conflict' ? null : randomUUID(),
      since: at(-10),
      kind,
      team: alertTeams[kind],
      ...(kind === 'Delivery overdue' && { delivery: ['835'] }),
      ...(kind === 'Remittance mismatch' && { responseProblem: 'DOCUMENT' }),
      ...(['Dead letter', 'Job stalled'].includes(kind) && {
        job: {
          status: kind === 'Dead letter' ? 'DEAD' : 'READY',
          attempts: 1,
          limit: kind === 'Dead letter' ? 1 : 3,
          lastFailure: 'TRANSIENT',
          deadLetterRecorded: kind === 'Dead letter',
        },
      }),
    });
    const alerts = AlertKind.options.map((kind) => monitorAlert(employer, source(kind)));
    alerts.find((a) => a.reason === 'Pickup failed').alert.documents = ['277CA', '999'];
    const review = { ...source('Review overdue'), team: 'Benefits' };
    const finance = { ...source('Remittance mismatch'), team: 'Finance', responseProblem: 'PAYMENT' };
    alerts.push(monitorAlert(employer, review), monitorAlert(employer, finance));
    assert.throws(() => monitorAlert(employer, { ...finance, team: 'Operations' }));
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
    assert.equal(list.length, AlertKind.options.length + 3);
    for (const reason of AlertKind.options) assert.ok(list.some((r) => r.reason === reason));
    for (const [kind, team, queue] of [
      ['Remittance mismatch', 'Finance', 'Payment discrepancy'],
      ['Remittance mismatch', 'Operations', 'Operations'],
      ['Review overdue', 'Benefits', 'Benefits'],
      ['Delivery overdue', 'Operations', 'Failed file'],
      ['835 confirmation overdue', 'Operations', 'External follow-up'],
      ['Roster mismatch', 'Benefits', 'Benefits'],
      ['Schedule mismatch', 'Pricing', 'Pricing'],
      ['Dead letter', 'Engineering', 'Engineering'],
    ])
      assert.ok(
        list.some((r) => r.reason === kind && r.alert?.team === team && r.queue === queue),
        kind,
      );
    const late = list.find(r => r.reason === 'Delivery overdue');
    assert.deepEqual(late.alert.delivery, ['835']);
    assert.equal(late.alert.documents, undefined);
    const target = list.find((r) => r.reason === 'Review overdue' && r.alert.team === 'Benefits');
    const command = {
      key: target.key,
      employer,
      base: 0,
      revision: 1,
      step: 'acknowledge',
      confirmed: true,
      evidence: 'SYN-ASSIGN',
    };
    await assert.rejects(monitor(command), /SERVICE_CHANGED/);
    const signed = { ...command, alertDigest: target.alert.digest };
    let reads = 0;
    const competing = serviceMonitor(desk, grant, policy, async () => [
      monitorAlert(employer, ++reads === 1 ? review : { ...review, team: 'Pricing' }),
    ]);
    await assert.rejects(competing(signed), /SERVICE_CHANGED/);
    await monitor(signed);
    assert.equal(
      (await monitor()).find((r) => r.key === target.key).history[0].alertDigest,
      signed.alertDigest,
    );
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
    // The team can see an unresolved case throughout a change from no receipt
    // to conflicting receipts. An old confirmation must not apply to the new evidence.
    const pendingFeed = serviceMonitor(desk, grant, policy, async () => [feed()]);
    const [initial] = await pendingFeed();
    const prior = {
      employer, key: initial.key, revision: 1, base: 0, confirmed: true,
      step: 'acknowledge', evidence: 'SYN-FEED', alertDigest: initial.feed?.digest,
    };
    received.push(receipt, receipt);
    await assert.rejects(pendingFeed(prior), /SERVICE_CHANGED/);
    assert.equal((await pendingFeed())[0].history.length, 0);
    received.length = 0;
    // A recovered feed with no prior action vanishes from the board.
    // A stale primary or transfer request must not create a new assignment.
    const recovered = serviceMonitor(desk, grant, policy, async () => [
      missedFeed(expected, [receipt], Date.now()),
    ]);
    const missing = list.find((row) => row.reason === 'Missing feed');
    assert.deepEqual(await recovered(), []);
    for (const step of ['acknowledge', 'transfer'])
      await assert.rejects(recovered({ ...command, key: missing.key, step }), /SERVICE_CHANGED/);
    assert.equal((await monitor()).find((row) => row.key === missing.key).history.length, 0);
    const stalled = source('Job stalled');
    const jobSource = serviceMonitor(desk, grant, policy, async () => [monitorAlert(employer, stalled)]);
    const [earlier] = await jobSource();
    stalled.job.attempts++;
    await assert.rejects(jobSource({ ...command, key: earlier.key, alertDigest: earlier.alert.digest }), /SERVICE_CHANGED/);
    const [latest] = await jobSource();
    assert.equal(latest.history.length, 0);
    assert.equal(latest.alert.job.attempts, 2);
    let currentMonitor = monitor;
    let otherViewer;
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
        otherViewer = { ...employee, employeeId: randomUUID() };
        const wrong = await page.request.get(api, {
          headers: { 'x-claims-workspace': 'admin:' + employee.workspaceKey },
        });
        assert.equal(wrong.status(), 403);
        assert.equal(await post(decision), 403);
        assert.equal((await (await page.request.get(origin + '/api/session')).json()).serviceMonitor, undefined);
        otherViewer = undefined;
        // The trusted desk grant remains valid while the browser switches employees.
        // Change it during the second source read, after the POST has entered the transaction.
        let sources = 0;
        currentMonitor = serviceMonitor(desk, grant, policy, async () => {
          if (++sources === 2) otherViewer = { ...employee, employeeId: randomUUID() };
          return [monitorAlert(employer, stalled)];
        });
        assert.equal(await post({ ...command, key: latest.key, alertDigest: latest.alert.digest }), 401);
        otherViewer = undefined;
        assert.equal(sources, 2);
        assert.equal((await jobSource())[0].history.length, 0);
        currentMonitor = monitor;
        assert.equal(await post({ ...decision, confirmed: false }), 400);
        const unavailable = route => route.fulfill({ status: 503, body: '{}' });
        await page.route('**/api/service-monitor', unavailable);
        await page.goto(origin + '/operations');
        const panel = page.getByRole('region', { name: 'Service follow-up' });
        const retryRead = panel.getByRole('button', { name: 'Retry', exact: true });
        await retryRead.waitFor();
        await page.unroute('**/api/service-monitor', unavailable);
        await retryRead.press('Enter');
        await panel.getByText('Missing feed', { exact: true }).waitFor();
        assert.ok(await panel.locator('h3').first().evaluate(el => document.activeElement === el), 'Retry needs context');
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
        const picker = panel.getByLabel('Assigned alerts');
        for (const reason of ['Dead letter', 'Job stalled']) {
          const failure = list.find((r) => r.reason === reason);
          await picker.selectOption(failure.key);
          await panel.getByText(/Attempts used 1 of [13].*Temporary processing failure/).waitFor();
          await panel.getByText(reason === 'Dead letter' ? /Pricing stopped/ : /Waiting for a worker/).waitFor();
          if (process.env.MONITOR_SHOTS && reason === 'Dead letter')
            for (const width of [1440, 320]) {
              await page.setViewportSize({ width, height: 900 });
              await panel.screenshot({ path: process.env.MONITOR_SHOTS + 'dead-' + width + '.png' });
            }
        }
        await picker.selectOption(target.key);
        await panel.getByText(/clock keeps running/).waitFor();
        await panel.getByText(/Review the escalation and latest specialist note/).waitFor();
        if (process.env.MONITOR_SHOTS)
          await panel.screenshot({ path: process.env.MONITOR_SHOTS + 'review-320.png' });
        const rate = list.find((r) => r.reason === 'Schedule mismatch');
        await picker.selectOption(rate.key);
        await panel.getByText(/Ask Pricing to verify/).waitFor();
        await page.setViewportSize({ width: 1440, height: 900 });
        if (process.env.MONITOR_SHOTS)
          await panel.screenshot({ path: process.env.MONITOR_SHOTS + 'rate-1440.png' });
        await picker.selectOption(late.key);
        await panel.getByRole('heading', { name: 'Delivery overdue' }).waitFor();
        await panel.getByText('Awaiting publication · 835', { exact: true }).waitFor();
        for (const width of [1440, 320]) {
          await page.setViewportSize({ width, height: 850 });
          if (process.env.MONITOR_SHOTS)
            await panel.screenshot({ path: process.env.MONITOR_SHOTS + 'overdue-' + width + '.png' });
        }
        await checkPhonePanel(page, panel);
        await picker.selectOption(list.find((r) => r.reason === 'Pickup failed').key);
        assert.equal(await panel.getByText('Awaiting publication · 835').count(), 0);
        await panel.getByRole('heading', { name: 'Outbound publication failure' }).waitFor();
        await panel.getByText(/Outbound · 277CA and 999/).waitFor();
        for (const width of [1440, 320]) {
          await page.setViewportSize({ width, height: 850 });
          if (process.env.MONITOR_SHOTS)
            await panel.screenshot({
              path: process.env.MONITOR_SHOTS + 'delivery-' + width + '.png',
            });
        }
        await picker.selectOption(key);
        await page.setViewportSize({ width: 320, height: 850 });
        // A lost request needs fresh confirmation, never an automatic retry.
        const evidence = panel.getByLabel('Evidence reference');
        const sign = panel.getByRole('checkbox');
        const acknowledge = panel.getByRole('button', { name: 'Acknowledge', exact: true });
        let attempts = 0;
        const drop = async route => {
          if (route.request().method() !== 'POST') return route.continue();
          attempts++;
          await route.abort('failed');
        };
        await page.route('**/api/service-monitor', drop);
        await evidence.fill('SYN-UNSENT');
        await sign.check();
        await acknowledge.press('Enter');
        const refresh = panel.getByRole('button', { name: 'Refresh history' });
        await refresh.waitFor();
        await refresh.press('Enter');
        await evidence.waitFor();
        assert.equal(await evidence.inputValue(), 'SYN-UNSENT');
        assert.ok(await evidence.evaluate(el => document.activeElement === el), 'Unsent evidence needs focus');
        await panel.getByText(/No new action recorded/).waitFor();
        assert.ok(!(await sign.isChecked()));
        if (process.env.MONITOR_SHOTS)
          for (const width of [1440, 768, 320]) {
            await page.setViewportSize({ width, height: 850 });
            await panel.screenshot({ path: process.env.MONITOR_SHOTS + 'draft-' + width + '.png' });
          }
        assert.ok(await acknowledge.isDisabled());
        assert.equal(attempts, 1);
        await page.unroute('**/api/service-monitor', drop);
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
        await panel.getByText(/Waiting for a reply. Service time is paused/).waitFor();
        await panel.getByText(/Was due/).waitFor();
        await page.unroute('**/api/service-monitor');
        assert.equal(posts, 1);
        // A receipt arrived after confirmation. A known rejection differs from a lost response.
        await evidence.fill('SYN-PRIOR');
        await sign.check();
        received.push({ ...receipt, verified: false });
        const [rejected] = await Promise.all([
          page.waitForResponse(r => r.url().endsWith('/api/service-monitor') && r.request().method() === 'POST'),
          panel.getByRole('button', { name: 'Resume work' }).click(),
        ]);
        assert.equal(rejected.status(), 409);
        const review = panel.getByRole('button', { name: 'Review latest evidence' });
        await review.waitFor();
        await panel.getByText('Action not saved').waitFor();
        assert.equal(await refresh.count(), 0);
        for (const width of [1440, 768, 320]) {
          await page.setViewportSize({ width, height: 850 });
          await checkPhonePanel(page, panel);
          if (process.env.MONITOR_SHOTS)
            await panel.screenshot({ path: process.env.MONITOR_SHOTS + 'stale-' + width + '.png' });
        }
        await review.press('Enter');
        await panel.getByText(/One receipt needs verification/).waitFor();
        await panel.locator('form select:focus').waitFor();
        assert.equal(await evidence.inputValue(), '');
        assert.equal(await sign.isChecked(), false);
        assert.equal((await monitor()).find(r => r.key === key).history.length, 2);
        received.push(receipt);
        await page.reload();
        await panel.getByText(/2 matching receipts/).waitFor();
        await panel.getByText(/Was due/).waitFor();
        assert.equal(await panel.getByText('Close alert', {exact:true}).count(), 0);
        for (const width of [1440, 320]) {
          await page.setViewportSize({ width, height: 850 });
          await checkPhonePanel(page, panel);
          if (process.env.MONITOR_SHOTS)
            await panel.screenshot({path:process.env.MONITOR_SHOTS+'feed-'+width+'.png'});
        }
        received.shift();
        received.push(otherTime);
        await page.reload();
        await panel.getByText('Receipt linked to another delivery').waitFor();
        assert.equal(await panel.getByText('Close alert', {exact:true}).count(), 0);
        assert.ok(!(await panel.innerText()).includes(receipt.receipt));
        for (const width of [1440, 320]) {
          await page.setViewportSize({ width, height: 850 });
          await checkPhonePanel(page, panel);
          if (process.env.MONITOR_SHOTS)
            await panel.screenshot({path:process.env.MONITOR_SHOTS+'reuse-'+width+'.png'});
        }
        received.pop();
        await page.reload();
        await panel.getByText(/Recovery verified. Resume work before closing/).waitFor();
        await act('Resume work', 3);
        const before = (await monitor()).find(r => r.key === key);
        received.push(otherSource);
        await assert.rejects(monitor({ ...prior, key, base: 3, step: 'close',
          alertDigest: before.feed.digest }), /SERVICE_CHANGED/);
        assert.deepEqual((await monitor()).find(r => r.key === key).history, before.history);
        received.pop();
        received[0] = alternate;
        await assert.rejects(monitor({ ...prior, key, base: 3, step: 'close',
          alertDigest: before.feed.digest }), /SERVICE_CHANGED/);
        assert.deepEqual((await monitor()).find(r => r.key === key).history, before.history);
        received[0] = receipt;
        await act('Close alert', 4);
        received.push(otherTime);
        await assert.rejects(monitor(), /RECOVERY_DISPUTED/);
        received.pop();
        received[0] = alternate;
        await assert.rejects(monitor(), /RECOVERY_DISPUTED/);
        received[0] = receipt;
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
        // The former primary sees the case as read-only until a fresh transfer.
        const delivery = list.find((r) => r.reason === 'Pickup failed');
        await picker.selectOption(delivery.key);
        await panel.getByLabel('Next action').selectOption('transfer');
        await panel.getByText(/Engineering must acknowledge/).waitFor();
        await panel.getByLabel('Evidence reference').fill('SYN-HANDOFF');
        const transfer = panel.getByRole('button', { name: 'Transfer to Engineering' });
        assert.ok(await transfer.isDisabled());
        await panel.getByRole('checkbox').check();
        await transfer.click();
        await panel.getByText('Backup only', { exact: true }).waitFor();
        await panel.getByText('Awaiting acknowledgment from Engineering').waitFor();
        assert.equal(await panel.locator('form').count(), 0);
        assert.equal(
          await picker.locator('optgroup[label="Backup only · 1"] option').getAttribute('value'),
          delivery.key,
        );
        const handoff = {
          ...command,
          key: delivery.key,
          base: 1,
          alertDigest: delivery.alert.digest,
        };
        assert.equal(await post(handoff), 409);
        await panel.getByText(/Service clock · .* of 30 min/).click();
        await panel.getByText('SYN-LAB · Policy revision 1').waitFor();
        await panel.getByText(/Reminder 5 min before the deadline/).waitFor();
        for (const width of [320, 1440]) {
          await page.setViewportSize({ width, height: 900 });
          assert.ok(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
          if (process.env.MONITOR_SHOTS)
            await panel.screenshot({
              path: process.env.MONITOR_SHOTS + 'backup-' + width + '.png',
            });
        }
        active = {
          ...grant,
          team: 'Engineering',
          employee: { ...employee, employeeId: randomUUID() },
        };
        const backup = serviceMonitor(desk, active, policy, async () => alerts);
        await assert.rejects(backup({ ...handoff, step: 'wait' }), /SERVICE_CHANGED/);
        await assert.rejects(backup({ ...handoff, step: 'transfer' }), /SERVICE_CHANGED/);
        const incoming = (await backup()).find(row => row.key === delivery.key);
        assert.equal(incoming.history.length, 1);
        assert.equal(incoming.clock.acknowledged, false);
        currentMonitor = backup;
        await page.reload();
        await panel.getByText(/Acknowledge the handoff from Operations to continue/).waitFor();
        assert.equal(await panel.getByLabel('Next action').count(), 0);
        assert.equal(await post({ ...handoff, step: 'transfer' }), 409);
        for (const width of [1440, 768, 320]) {
          await page.setViewportSize({ width, height: 900 });
          assert.ok(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
          if (process.env.MONITOR_SHOTS)
            await panel.screenshot({path: process.env.MONITOR_SHOTS + 'incoming-' + width + '.png'});
        }
        await panel.getByLabel('Evidence reference').fill('SYN-RECEIVED');
        await panel.getByRole('checkbox').check();
        await panel.getByRole('button', { name: 'Acknowledge', exact: true }).click();
        await panel.getByLabel('Next action').waitFor();
        assert.equal(await panel.getByLabel('Next action').locator('option[value="transfer"]').count(), 1);
        const assigned = (await backup()).find((row) => row.key === delivery.key);
        assert.equal(assigned.clock.dueAt, delivery.clock.dueAt);
        assert.equal(assigned.clock.acknowledged, true);
        assert.deepEqual(
          assigned.history.map((e) => [e.role, e.step]),
          [
            ['Operations', 'transfer'],
            ['Engineering', 'acknowledge'],
          ],
        );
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
      { access: async () => otherViewer ?? active?.employee ?? employee, monitor: () => currentMonitor },
    );
    console.log(
      'Service alerts, recovery proof, signed closure, revocation and Demo isolation passed.',
    );
  } finally {
    await Promise.all([desk.close(), receipts.close(), local.close()]);
  }
});
