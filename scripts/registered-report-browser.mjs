import { checkDailyControls } from './daily-report-controls.mjs';
import { pilotEvidence } from '@rez-claims/domain/review-readiness';
import { checkPhonePanel } from './phone-layout.mjs';
import { rateCsv, referenceTemplate, Reference } from '@rez-claims/contracts';
import { createLocalClaims, createReceiptStore } from '@rez-claims/db';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { preview as vitePreview } from 'vite';
import { chromium } from 'playwright';
import { createApiServer } from '@rez-claims/api';
import { browserSandbox } from './lab-db.mjs';
import { stage } from './contention.mjs';

await browserSandbox((lab) =>
  stage(lab, 3, async ({ store, worker, ids: [batch, baseline, outside], rows }) => {
    const [run] = await store.list(undefined, batch);
    const sample = (name) => run.claims.find((c) => c.scenario === name);
    const period = { start: '2026-01-01', end: '2026-12-31' };
    const register = async (group, scenario) => {
      const plan = group + '-PLAN';
      await store.operate({
        action: 'register_employer',
        group,
        revision: 0,
        issuer: 'SYN-ISSUER',
        roster: 'SYN-ROSTER',
      });
      await store.operate({
        action: 'add_route',
        group,
        revision: 1,
        plan,
        system: 'SYN-X',
        location: 'SYN-NORTH',
        contract: 'SYN-CONTRACT',
        funding: 'SYN-FUND',
        schedule: 'SYN-RATE',
        ...period,
      });
      await store.operate({
        action: 'add_coverage',
        group,
        revision: 2,
        plan,
        personId: sample(scenario).personId,
        individual: 'SYN-IND',
        eligibilityId: group + '-FAM',
        ...period,
      });
    };
    await register('SYN-A', 'professional');
    await register('SYN-B', 'facility');
    for (const name of ['professional', 'facility', 'multi-line']) {
      const { id, version } = sample(name);
      await store.command({ action: 'approve', id, version }, 'reviewer');
    }
    await store.command(
      { action: 'approve', id: rows[1].id, version: rows[1].version },
      'reviewer',
    );
    const { id, version } = sample('professional');
    for (const [index, action] of ['reserve', 'initiate', 'settle'].entries()) {
      await store.command(
        {
          action,
          id,
          version: version + 1 + index,
          ...(action === 'settle' ? { confirmedCents: 12500, bankReference: randomUUID() } : {}),
        },
        'finance',
      );
    }
    const paidOverview = await store.overview(false, true, true);
    const paymentRow = paidOverview.rows.find(row => row.id === id);
    assert.ok(Date.parse(paymentRow.milestones.initiated) >= Date.parse(paymentRow.approvedAt));
    assert.ok(Date.parse(paymentRow.milestones.settled) >= Date.parse(paymentRow.milestones.initiated));
    const transactions = paidOverview.transactions;
    assert.deepEqual(transactions.map(t=>t.kind).sort(),['PAYMENT_INITIATED','PAYMENT_RESERVED','PAYMENT_SETTLED']);
    assert.ok(transactions.every(t=>t.claim===id && t.cents===12500 && t.groupId==='SYN-A' &&
      t.attribution==='coverage' && t.receipt && t.schedule && t.remittance && !t.discrepancy));
    assert.equal((await store.overview(true)).transactions, undefined);
    await assert.rejects(lab.db.query("UPDATE local_transaction_owners SET employer_group='SYN-B'"));
    const receipts = createReceiptStore(lab.url);
    const submission = sample('professional').submission;
    const third = (await store.list(undefined, outside))[0].claims.find(c => c.id === rows[2].id);
    const benchmarkStore = createLocalClaims(lab.url, undefined, false, undefined, {
      mode: 'synthetic-reference', source: 'SYN-COMPARISON', revision: 2, confirmed: true,
      entries: [{
        batch, claim: id, line: 1, digest: submission.source.sha256,
        group: 'SYN-A', plan: 'SYN-A-PLAN', system: 'SYN-X', location: 'SYN-NORTH',
        date: submission.lines[0].serviceDate, amount: 15000,
      }, {
        batch: outside, claim: third.id, line: 1, digest: third.submission.source.sha256,
        group: 'SYN-A', plan: 'SYN-A-PLAN', system: 'SYN-X', location: 'SYN-NORTH',
        date: third.submission.lines[0].serviceDate, amount: 14000,
      }],
    });
    const server = createApiServer(undefined, receipts, benchmarkStore);
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const api = 'http://127.0.0.1:' + server.address().port;
    const base = api + '/api/registered-report.csv?batch=' + batch;
    const browser = await chromium.launch();
    let web;
    try {
      web = await vitePreview({
        configFile: false, root: 'apps/web',
        // Let the browser cancel obsolete reads during navigation. The proxy
        // keeps traffic on this drill's API without detached route.fetch calls.
        preview: { host: '127.0.0.1', port: 0, proxy: { '/api': api } },
      });
      const root = 'http://127.0.0.1:' + web.httpServer.address().port;
      const alertsPage = await browser.newPage();
      await alertsPage.goto(root+'/operations?tab=Reports');
      const alerts = alertsPage.getByRole('region',{name:'High-dollar notifications'});
      await alerts.getByLabel('Alert employer group').selectOption('SYN-A');
      await alerts.getByLabel('Notify at or above').fill('125.00');
      await alerts.getByRole('button',{name:'Review alert rule'}).click();
      await alerts.getByRole('button',{name:'Confirm alert rule'}).click();
      const link = alerts.getByRole('link',{name:'Claim '+id.slice(0,8).toUpperCase()});
      await link.waitFor({timeout:10000});
      await alerts.getByRole('button',{name:'Refresh alerts'}).click();
      await alerts.getByRole('button',{name:'Refresh alerts',disabled:false}).waitFor();
      await alerts.getByText('Revision 1',{exact:true}).waitFor();
      await checkPhonePanel(alertsPage,alerts);
      if (process.env.REPORT_SHOTS) for (const width of [1280,320]) {
        await alertsPage.setViewportSize({width,height:900});
        await alerts.screenshot({path:'/private/tmp/alerts-'+width+'.png'});
      }
      await alerts.getByLabel('Alert employer group').selectOption('SYN-B');
      assert.equal(await link.count(),0);
      const aging = alertsPage.getByRole('region',{name:'Queue aging'});
      await aging.getByLabel('Work stage').selectOption('Remittance');
      const clock = aging.locator('.aging-row').filter({hasText:id.slice(0,8).toUpperCase()});
      await clock.getByText('Timing evidence · UTC').click({timeout:10000});
      await clock.getByText('Initiation to settlement').waitFor();
      assert.equal(await clock.getByText('Verify timing').count(),0);
      await checkPhonePanel(alertsPage,clock);
      if (process.env.REPORT_SHOTS) for (const width of [1280,320]) {
        await alertsPage.setViewportSize({width,height:900});
        await clock.screenshot({path:'/private/tmp/clocks-'+width+'.png'});
      }
      await checkDailyControls(alertsPage);
      await alertsPage.close();
      const refreshAlerts = {action:'refresh'};
      const readNotices = role=>store.amountAlerts(refreshAlerts,role,undefined,async()=>true);
      assert.equal((await readNotices('finance')).delivered.filter(e=>e.notice.claim===id).length,1);
      assert.equal((await readNotices('admin')).delivered.length,0);
      await assert.rejects(readNotices('benefits'));
      await assert.rejects(store.amountAlerts(refreshAlerts,'finance',undefined,async()=>false));
      const saved = (await readNotices('finance')).rules[0];
      await assert.rejects(store.amountAlerts({...saved,action:'configure',confirmed:true},'finance',undefined,async()=>true));
      // Simulate an unavailable inbox in the disposable database. Never acknowledge a failed delivery.
      const snapshot = await store.overview(true);
      const deliver = () => store.amountAlerts(refreshAlerts,'finance',undefined,async()=>true,snapshot);
      await lab.db.query("ALTER TABLE audit_events ADD CONSTRAINT inbox_down CHECK (action <> 'QUEUE_AMOUNT_NOTICE') NOT VALID");
      try {
        await store.amountAlerts({...saved,revision:2,recipient:'admin',action:'configure',confirmed:true},
        'finance',undefined,async()=>true);
        await assert.rejects(deliver(), /inbox_down|23514|check constraint/i);
        assert.equal((await readNotices('admin')).delivered.length,0);
      } finally {
        await lab.db.query('ALTER TABLE audit_events DROP CONSTRAINT inbox_down');
      }
      await deliver();
      await deliver();
      assert.equal((await readNotices('admin')).delivered.filter(e=>e.notice.claim===id).length,1);
      assert.ok((await readNotices('finance')).delivered.every(e=>e.notice.revision===1));
      assert.equal((await store.overview(false,true,true)).transactions.length,transactions.length);
      console.log('Employer alert threshold, internal delivery, role isolation and duplicate suppression passed.');
      if (process.argv.includes('--amount-only')) return;
      const beforeDates = (await store.list(undefined, batch))[0].claims;
      const datesUrl = api + '/api/schedule-coverage?batch=' + batch;
      const linesUrl = api + '/api/schedule-lines?batch=' + batch;
      const projected = await (await fetch(linesUrl)).json();
      assert.equal(projected.claims.length, 11);
      assert.equal(projected.claims.flatMap((c) => c.lines).length, 12);
      assert.doesNotMatch(
        JSON.stringify(projected),
        /"(memberId|billingNpi|source|claimReference|personId|payerId)"/,
      );
      assert.equal((await fetch(linesUrl + '&batch=' + batch)).status, 400);
      assert.equal((await fetch(linesUrl.replace(batch, randomUUID()))).status, 404);
      const initial = await (await fetch(datesUrl)).json();
      assert.equal(initial.claims.length, 11);
      assert.equal(initial.rejected, 3);
      assert.ok(
        initial.claims.every((c) => c.days.every((d) => d.unsigned === 1 && !d.signed.length)),
      );
      assert.equal((await fetch(datesUrl + '&batch=' + baseline)).status, 400);
      assert.equal((await fetch(datesUrl.replace(batch, randomUUID()))).status, 404);
      assert.deepEqual(Object.keys(initial).sort(), ['batch', 'claims', 'rejected']);
      for (const claim of initial.claims) {
        assert.deepEqual(Object.keys(claim).sort(), ['days', 'id', 'scenario']);
        for (const day of claim.days)
          assert.deepEqual(Object.keys(day).sort(), [
            'date',
            'invalid',
            'lines',
            'signed',
            'unsigned',
          ]);
      }
      const report = await store.registeredReport(batch);
      assert.ok(report.groups.every(g => !g.benchmark));
      assert.equal((await fetch(base + '&benchmark=SYN-COMPARISON')).status, 400);
      assert.equal(report.totals.approved, 67500);
      assert.equal(report.ledgerNet, 12500);
      assert.equal(report.excluded, 1);
      const all = await (await fetch(base)).text();
      assert.equal(all.trim().split('\r\n').length, 3);
      assert.doesNotMatch(all, /SYN-IND|SYN-ROSTER|SYN-ISSUER|personId|No coverage/);
      const a = base + '&group=SYN-A';
      const b = base + '&group=SYN-B';
      assert.equal((await fetch(base + '&group=SYN-Z')).status, 404);
      assert.equal((await fetch(a + '&group=SYN-B')).status, 400);
      assert.equal((await fetch(a + '&plan=SYN-A-PLAN')).status, 400);
      assert.equal((await fetch(base.replace(batch, randomUUID()))).status, 404);
      const compareUrl = api + '/api/registered-report?batch=' + batch + '&baseline=';
      for (const invalid of [
        batch,
        batch.toUpperCase(),
        baseline + '&baseline=' + batch,
        baseline + '&group=SYN-A',
      ]) {
        assert.equal((await fetch(compareUrl + invalid)).status, 400);
      }
      assert.equal((await fetch(compareUrl + randomUUID())).status, 404);
      assert.equal((await fetch(base + '&baseline=' + baseline)).status, 400);
      const version = (await fetch(compareUrl + baseline)).headers.get('X-Report-Version');
      assert.match(version, /^[a-f0-9]{64}$/);
      const paired = a + '&baseline=' + baseline + '&version=' + version;
      assert.equal((await fetch(paired)).status, 200);
      assert.equal((await fetch(paired + '&version=' + version)).status, 400);
      assert.equal((await fetch(a + '&version=bad')).status, 400);
      assert.equal((await fetch(a + '&version=' + version)).status, 412);
      const firstDay = sample('professional').submission.lines[0].serviceDate;
      const range = '&from=' + firstDay + '&through=' + firstDay;
      const dated = await fetch(compareUrl + baseline + range);
      assert.equal(dated.status, 200);
      const datedReport = await dated.json();
      assert.deepEqual(datedReport.current.period, { from: firstDay, through: firstDay });
      assert.deepEqual(datedReport.baseline.period, datedReport.current.period);
      const benchmarkForA = r => r.groups.find(g => g.group === 'SYN-A').benchmark;
      assert.equal(benchmarkForA(datedReport.current).amount, 15000);
      assert.equal(benchmarkForA(datedReport.baseline).amount, null);
      assert.equal(benchmarkForA(datedReport.baseline).missing, 1);
      assert.ok(!JSON.stringify(datedReport).includes(submission.source.sha256));
      assert.equal(datedReport.current.ledgerNet, 12500);
      assert.equal(datedReport.baseline.ledgerNet, 0);
      assert.equal((await fetch(paired + range)).status, 412);
      const datedUrl =
        a + '&baseline=' + baseline + range + '&version=' + dated.headers.get('X-Report-Version');
      assert.equal((await fetch(datedUrl)).status, 200);
      assert.equal((await fetch(datedUrl.replace(range, ''))).status, 412);
      const emptyPeriod = '&from=2025-01-01&through=2025-12-31';
      const emptyRun = await (await fetch(compareUrl + baseline + emptyPeriod)).json();
      assert.equal(emptyRun.current.totals.claims, 0);
      assert.equal(emptyRun.current.ledgerNet, 0);
      const context = await browser.newContext({
        hasTouch: true,
        isMobile: true,
        viewport: { width: 390, height: 845 },
      });
      const page = await context.newPage();
      await page.goto(root + '/operations?tab=Reference%20data&run=' + batch);
      const dates = page.getByRole('region', { name: 'Schedule dates' });
      await dates.getByText(/11 of 11 accepted claims need date review/).waitFor();
      await dates.getByText('Professional', { exact: true }).click();
      await dates
        .locator('details[open]')
        .getByText(/1 proposed/)
        .first()
        .waitFor();
      assert.equal(
        await dates.getByRole('link').getAttribute('href'),
        '/runs?batch=' + batch + '&claim=' + id,
      );
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      const impact = page.getByRole('region', { name: 'Draft date impact' });
      await impact.getByText(/0 of 11 accepted claims change/).waitFor();
      const startDate = page.getByLabel('Effective from', { exact: true });
      await startDate.fill('2026-04-11');
      await impact.getByText(/11 of 11 accepted claims change.*Moving out · 12/).waitFor();
      await impact
        .locator('summary')
        .filter({ hasText: /Multi line/i })
        .click();
      await impact.getByText(/2 lines · Now outside/).waitFor();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await startDate.fill('2027-01-01');
      await impact.waitFor({ state: 'detached' });
      await startDate.fill('2026-04-10');
      await impact.getByText(/0 of 11 accepted claims change/).waitFor();
      const preview = page.getByRole('region', { name: 'Draft pricing' });
      const rates = Reference.parse(referenceTemplate);
      const invalid = structuredClone(rates);
      invalid.version = 'SYN-LAB-BAD-RANGE';
      Object.assign(invalid.entries[0], { codeStart: 'A01', codeEnd: 'B99' });
      const beforeRefs = await store.references();
      await assert.rejects(store.importReference(invalid), /same prefix/);
      const rejected = await fetch(api + '/api/local-references', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-synthetic-run': '1',
          'x-synthetic-operator': 'admin',
        },
        body: JSON.stringify(invalid),
      });
      assert.equal(rejected.status, 400);
      assert.deepEqual(await store.references(), beforeRefs);
      // Reproduce a verified import admitted before the range policy changed.
      const historical = Reference.parse(invalid);
      const json = JSON.stringify(historical);
      const digest = createHash('sha256').update(json).digest('hex');
      const prior = await lab.db.query(
        'INSERT INTO local_references(version,content,digest) VALUES ($1,$2,$3) RETURNING id',
        [historical.version, json, digest],
      );
      await lab.db.query(
        "INSERT INTO audit_events(entity,entity_id,actor,action) VALUES ('local_reference',$1,'simulated reviewer','DRAFT_IMPORTED')",
        [prior.rows[0].id],
      );
      assert.deepEqual((await store.references()).find(r => r.version === historical.version), historical);
      for (const replayOf of [undefined, sample('unlisted').id]) {
        const command = { action: 'start', id: randomUUID(), trigger: 'SETTLEMENT',
          referenceVersion: historical.version, ...(replayOf && { replayOf }) };
        await assert.rejects(store.command(command, 'admin'), /REFERENCE_CHANGED/);
        const result = await fetch(api + '/api/local-runs', {
          method: 'POST', headers: { 'content-type': 'application/json',
            'x-synthetic-run': '1', 'x-synthetic-operator': 'admin' },
          body: JSON.stringify(command),
        });
        assert.equal(result.status, 409);
        assert.equal((await lab.db.query('SELECT id FROM local_batches WHERE id=$1', [command.id])).rowCount, 0);
        assert.equal((await lab.db.query('SELECT id FROM audit_events WHERE entity_id=$1', [command.id])).rowCount, 0);
      }
      const history = await context.newPage();
      history.setDefaultTimeout(8000);
      await history.goto(root + '/operations?tab=Reference%20data');
      await history.getByLabel('Source version').selectOption(historical.version);
      const notice = history.getByText(/Comparison only. Correct unsupported/);
      await notice.waitFor();
      assert.ok(await history.getByRole('button', { name: 'Run saved version' }).isDisabled());
      for (const width of [1440, 390, 320]) {
        await history.setViewportSize({ width, height: 860 });
        await notice.scrollIntoViewIfNeeded();
        assert.ok(await history.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        if (process.env.REFERENCE_SHOTS)
          await history.screenshot({ path: process.env.REFERENCE_SHOTS + 'history' + width + '.png' });
      }
      await history.goto(root + '/runs?batch=' + batch);
      await history.getByRole('button', { name: 'Run tools', exact: true }).click();
      await history.locator('summary').filter({ hasText: 'Reference data' }).click();
      await history.getByLabel('Compare against').selectOption(historical.version);
      const inactive = history.getByRole('combobox', { name: 'New local run' })
        .locator('option[value="' + historical.version + '"]');
      assert.equal(await inactive.evaluate(option => option.matches(':disabled')), true);
      assert.match(await inactive.innerText(), /Compare only/);
      await history.getByRole('button', { name: 'Load comparison version' }).click();
      await history.getByText(/same prefix and digit count/).waitFor();
      assert.equal(await history.getByRole('button', { name: 'Save synthetic version' }).count(), 0);
      const loaded = history.waitForResponse(r => r.url() === root + '/api/local-references');
      await history.goto(root + '/operations?tab=Exceptions&run=' + batch + '&claim=' + sample('unlisted').id);
      assert.ok((await (await loaded).json()).some(r => r.version === historical.version));
      await history.getByText('Reprocess in a fresh local run').click();
      await history.getByLabel('Replay reference').click();
      await history.getByRole('option', { name: 'Baseline references' }).waitFor();
      assert.equal(await history.getByRole('option', { name: historical.version }).count(), 0);
      await history.close();
      console.log('Historical rates remain comparable but cannot enter new runs or replays.');
      const upload = (name, data) => page.getByLabel('Import ' + name + ' CSV').setInputFiles({
        name: 'synthetic.csv', mimeType: 'text/csv', buffer: Buffer.from(data),
      });
      const competing = structuredClone(rates);
      competing.entries.push({ ...rates.entries[0], id: 'SYN-OTHER', rateCents: 0 });
      await upload('Fee schedule', rateCsv(competing));
      const overlaps = page.getByText('Overlapping rates · 2 entries');
      await overlaps.waitFor();
      await page.getByText('Code VISIT also matches SYN-OTHER').waitFor();
      await page.getByText('Code VISIT also matches SYN-0').waitFor();
      for (const width of [1440, 320]) {
        await page.setViewportSize({ width, height: 845 });
        await overlaps.evaluate(node => node.scrollIntoView({ block: 'center' }));
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        if (process.env.REFERENCE_SHOTS)
          await page.screenshot({ path: process.env.REFERENCE_SHOTS + 'ties' + width + '.png' });
      }
      await upload('Fee schedule', rateCsv(rates));
      await overlaps.waitFor({ state: 'detached' });
      await upload('Fee schedule', rateCsv(invalid));
      const failure = page.getByRole('alert').filter({ hasText: 'Check rate row 2' });
      await failure.waitFor();
      const draftVersion = page.getByLabel('Draft version', { exact: true });
      await draftVersion.fill('SYN-LAB-TRY-AGAIN');
      const save = page.getByRole('button', { name: 'Save test version' });
      assert.ok(await save.isDisabled());
      assert.equal(await preview.count(), 0);
      await page.getByRole('button', { name: /^Members ·/ }).click();
      await upload('Members', 'invalid');
      await page.getByText('Members import failed').waitFor();
      for (const width of [1440, 768, 320, 390]) {
        await page.setViewportSize({ width, height: 845 });
        await failure.scrollIntoViewIfNeeded();
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        if (process.env.REFERENCE_SHOTS)
          await page.screenshot({ path: process.env.REFERENCE_SHOTS + width + '.png' });
      }
      await page.getByRole('button', { name: /^Fee schedule ·/ }).click();
      await upload('Fee schedule', rateCsv(rates));
      await failure.waitFor({ state: 'detached' });
      assert.ok(await save.isDisabled());
      await page.getByRole('button', { name: 'Keep previous members' }).click();
      assert.ok(await save.isEnabled());
      await draftVersion.fill(rates.version);
      rates.entries[0].rateCents = 13000;
      await page.getByLabel('Import Fee schedule CSV').setInputFiles({
        name: 'synthetic.csv',
        mimeType: 'text/csv',
        buffer: Buffer.from(rateCsv(rates)),
      });
      await preview.getByRole('button', { name: 'Compare line pricing' }).click();
      await preview.getByText(/8 of 11 claims comparable/).waitFor();
      await preview.getByText('Change · +$35.00').waitFor();
      await preview.getByLabel('Show pricing results').selectOption('Changed lines');
      await preview.getByText('Multi unit', { exact: true }).click();
      await preview.getByText(/Draft · \$260.00/).waitFor();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await startDate.fill('2026-04-11');
      await preview.getByText(/0 of 11 claims comparable/).waitFor();
      assert.equal(await preview.getByText(/Change ·/).count(), 0);
      await startDate.fill('2026-04-10');
      await preview.getByText('Change · +$35.00').waitFor();
      await preview.getByText(/11 of 11 claims match the pinned version/).waitFor();
      const originalReview = (
        await lab.db.query('SELECT review FROM local_claims WHERE id=$1', [id])
      ).rows[0].review;
      await lab.db.query(
        "UPDATE local_claims SET review=jsonb_set(review,'{total}','1') WHERE id=$1",
        [id],
      );
      await preview.getByRole('button', { name: 'Recheck recorded pricing' }).click();
      await preview.getByText(/Professional · Total mismatch/).waitFor();
      assert.equal(await preview.getByText(/Change ·/).count(), 0);
      await lab.db.query('UPDATE local_claims SET review=$1 WHERE id=$2', [originalReview, id]);
      await preview.getByRole('button', { name: 'Recheck recorded pricing' }).click();
      await preview.getByText('Change · +$35.00').waitFor();
      // Temporary catalog metadata in the disposable database only.
      for (const n of [1, 2]) {
        await lab.db.query(
          `INSERT INTO fee_schedules(version,status,effective_from,effective_through,signed_by,source_doc_ref,source_sha256,import_hash)
        SELECT $1,'SIGNED',effective_from,effective_through,'test-fixture',source_doc_ref,source_sha256,import_hash FROM fee_schedules WHERE version='SYN-LOCAL-V1'`,
          ['SYN-DATES-' + n],
        );
        await dates.getByRole('button', { name: 'Refresh dates' }).click();
        await dates
          .locator('summary')
          .getByText(n === 1 ? 'One signed version' : 'Overlapping versions')
          .first()
          .waitFor();
      }
      assert.deepEqual((await store.list(undefined, batch))[0].claims, beforeDates);
      const drawer = page.getByRole('dialog', { name: 'Claim actions' });
      const openActions = async () => {
        await drawer.waitFor({ state: 'detached' });
        await page.getByRole('button', { name: 'Claim actions', exact: true }).click();
        await drawer.evaluate(async (el) =>
          Promise.all(el.getAnimations().map((a) => a.finished.then(() => true))),
        );
      };
      const closeActions = async () => {
        await drawer.getByRole('button', { name: 'Close claim actions' }).click();
        await drawer.waitFor({ state: 'detached' });
      };
      // Inject integrity failures in the disposable database only.
      const candidate = sample('multi-unit');
      await page.goto(root + '/runs?batch=' + batch + '&claim=' + candidate.id);
      const approve = page.getByRole('button', { name: 'Approve as priced' });
      await openActions();
      await approve.waitFor({ timeout: 8000 });
      const roster = (
        await lab.db.query('SELECT source_hash FROM roster_snapshots WHERE id=$1', [
          candidate.review.roster,
        ])
      ).rows[0];
      const setHash = (hash) =>
        lab.db.query('UPDATE roster_snapshots SET source_hash=$1 WHERE id=$2', [
          hash,
          candidate.review.roster,
        ]);
      // Keep interception active until the browser receives the rejection. Removing
      // the last route while its POST is paused can let the write race the fault.
      const verifyConflict = async (button, change, reason, path = '/api/local-runs', activate = () => button.click()) => {
        const url = root + path;
        let writes = 0;
        const intercept = async (route) => {
          if (route.request().method() !== 'POST') return route.fallback();
          writes++;
          const result = await change();
          assert.equal(result.rowCount, 1, 'Expected one evidence record to change');
          await route.continue();
        };
        await page.route(url, intercept);
        try {
          const [response] = await Promise.all([
            page.waitForResponse((res) => res.url() === url && res.request().method() === 'POST'),
            activate(),
          ]);
          assert.equal(writes, 1);
          assert.equal(response.status(), 409);
          assert.equal((await response.json()).reason, reason);
          return response.request();
        } finally {
          await page.unroute(url, intercept);
        }
      };
      const verifyGuidance = async (message) => {
        const alert = drawer.locator('.command-alert');
        await alert.getByText(message).waitFor();
        assert.equal(await page.locator('.command-alert').count(), 1,
          'Only the active panel should announce the rejection');
        await drawer.locator('.command-alert:focus').waitFor({ timeout: 3000 });
      };
      // Hold the post-conflict refresh until the reviewer can see the rejection.
      const refreshUrl = root + '/api/local-runs?batch=' + batch;
      const heldRefresh = Promise.withResolvers();
      const started = Promise.withResolvers();
      let hold = false;
      const refreshing = [];
      const pauseRefresh = route => {
        const done = proceed(route);
        refreshing.push(done);
        return done;
      };
      const proceed = async route => {
        if (hold) {
          started.resolve();
          await heldRefresh.promise;
        }
        await route.continue();
      };
      await page.route(refreshUrl, pauseRefresh);
      try {
        await verifyConflict(approve, () => {
          hold = true;
          return setHash('2'.repeat(64));
        }, 'roster');
        await Promise.race([
          started.promise,
          new Promise((_, reject) => setTimeout(() => reject(Error('Missing conflict refresh')), 8000)),
        ]);
        await verifyGuidance(/Ask Benefits to verify coverage/);
        assert.ok(await approve.isDisabled(), 'No second approval during refresh');
      } finally {
        hold = false;
        heldRefresh.resolve();
        await Promise.all(refreshing);
        await page.unroute(refreshUrl, pauseRefresh);
      }
      await closeActions();
      await page.locator('.command-alert').getByText(/Ask Benefits to verify coverage/).waitFor();
      await page.getByRole('button', { name: 'Run tools', exact: true }).click();
      await page.getByRole('button', { name: /Open worklist/ }).click();
      await page.getByLabel('Needs attention').selectOption('ROSTER_MISMATCH');
      await page.getByText('33 matching items · Oldest first').waitFor();
      await page.getByText(/Ask Benefits to verify the roster/).waitFor();
      assert.equal(await page.locator('.worklist .work-item').count(), 10);
      const alertPanel = page
        .locator('details')
        .filter({ has: page.getByLabel('Alert scope') })
        .last();
      await page.getByText('Operational alerts · 33', { exact: true }).click();
      await page.getByLabel('Alert scope').selectOption('selected');
      await page.getByText('Operational alerts · 11', { exact: true }).waitFor();
      await alertPanel.getByRole('button', { name: 'More alerts' }).click();
      await alertPanel.getByRole('button', { name: /Roster mismatch.*Ask Benefits/ }).waitFor();
      assert.equal(await alertPanel.locator('.work-item').count(), 1);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await page.getByRole('button', { name: 'Close tools', exact: true }).click();
      const warning = page.getByRole('heading', {
        name: 'Eligibility needs verification',
        exact: true,
      });
      await warning.waitFor();
      await openActions();
      assert.equal(await approve.count(), 0);
      await closeActions();
      await page.goto(root + '/?search=' + candidate.id + '&reason=ROSTER_MISMATCH');
      await page.getByRole('button', { name: /Eligibility needs verification/ }).click();
      const dialog = page.getByRole('dialog');
      await dialog.getByText(/Ask Benefits to check the original roster/).waitFor();
      await dialog.getByRole('link', { name: /Open claim history/ }).click();
      await warning.waitFor();
      await page.locator('summary').filter({ hasText: 'Review team' }).waitFor();
      await setHash(roster.source_hash);
      await openActions();
      await approve.waitFor({ timeout: 8000 });
      const originalAck = (
        await lab.db.query(
          "SELECT id,sha256 FROM local_documents WHERE claim_id=$1 AND kind='999'",
          [candidate.id],
        )
      ).rows[0];
      const changeAck = (hash) =>
        lab.db.query('UPDATE local_documents SET sha256=$1 WHERE id=$2', [hash, originalAck.id]);
      await verifyConflict(approve, () => changeAck('0'.repeat(64)), 'acknowledgment');
      await verifyGuidance(/Ask Operations to compare the 999 and 277CA/);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await closeActions();
      const ackWarning = page.getByRole('heading', {
        name: 'Check acknowledgments',
        exact: true,
      });
      await ackWarning.waitFor();
      await openActions();
      assert.equal(await approve.count(), 0);
      await closeActions();
      await page.getByRole('button', { name: 'Run tools', exact: true }).click();
      await page.getByRole('button', { name: /Open worklist/ }).click();
      await page.getByLabel('Needs attention').selectOption('ACKNOWLEDGMENT_MISMATCH');
      await page
        .locator('.worklist .work-item')
        .filter({ hasText: 'Check acknowledgments' })
        .click();
      await ackWarning.waitFor();
      await page.goto(
        root + '/?search=' + candidate.id + '&reason=ACKNOWLEDGMENT_MISMATCH',
      );
      await page.getByRole('button', { name: /Check acknowledgments/ }).click();
      await dialog.getByText(/Ask Operations to compare the 837 receipt/).waitFor();
      await dialog.getByRole('link', { name: /Open claim history/ }).click();
      await ackWarning.waitFor();
      await openActions();
      await drawer.getByText('999 · File verification failed').waitFor();
      await closeActions();
      await page.locator('summary').filter({ hasText: 'Files and history' }).click();
      const responses = page.getByRole('region', { name: 'Intake responses' });
      await responses.getByText(/Response content is hidden/).waitFor();
      assert.equal(await responses.getByText(/File syntax accepted/).count(), 0);
      await changeAck(originalAck.sha256);
      await openActions();
      await approve.waitFor({ timeout: 8000 });
      await closeActions();
      await responses.locator('summary').filter({ hasText: 'File syntax accepted' }).click();
      await responses.getByText(/The 277CA reports the claim decision/).waitFor();
      await responses.getByText(originalAck.sha256).waitFor();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      const setRate = (amount) =>
        lab.db.query(
          "UPDATE fee_schedule_entries SET rate_cents=$1 WHERE schedule_id=$2 AND entry_id='SYN-1'",
          [amount, candidate.review.schedule],
        );
      await openActions();
      await verifyConflict(approve, () => setRate(2501), 'schedule');
      await verifyGuidance(/Ask Pricing to verify the schedule/);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      const phone = page.viewportSize();
      const guidance = page.locator('.command-alert');
      for (const width of [320, 390, 430, 1440]) {
        await page.setViewportSize({ width, height: phone.height });
        if (width === 1440) await drawer.waitFor({ state: 'detached' });
        await guidance.getByText(/Ask Pricing to verify the schedule/).waitFor();
        assert.ok(await guidance.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
        if (process.env.CLAIMS_ROLE_SHOTS)
          await guidance.screenshot({ path: process.env.CLAIMS_ROLE_SHOTS + 'conflict-' + width + '.png' });
      }
      await page.setViewportSize(phone);
      await page.goto(root + '/operations?tab=Payments&run=' + batch);
      await page.getByText(/Reservation paused/).waitFor();
      const batchFunding = page.getByRole('region', { name: 'Batch funding', exact: true });
      const reserve = batchFunding.getByRole('button', { name: 'Approve and reserve batch' });
      assert.ok(await reserve.isDisabled());
      assert.equal((await store.alerts({ batch })).rows[0].kind, 'Schedule mismatch');
      await setRate(2500);
      const groupAck = (
        await lab.db.query(
          "SELECT id,sha256 FROM local_documents WHERE claim_id=$1 AND kind='277CA'",
          [sample('facility').id],
        )
      ).rows[0];
      const groupHash = (value) =>
        lab.db.query('UPDATE local_documents SET sha256=$1 WHERE id=$2', [value, groupAck.id]);
      // Refresh both Operations queries in place. Reloading while the payment
      // panel is still fetching can abandon the run read during navigation.
      const refreshReservation = async (blocked) => {
        const [read] = await Promise.all([
          page.waitForResponse(r => r.url() === refreshUrl && r.request().method() === 'GET'),
          page.getByRole('button', { name: 'Refresh', exact: true }).click(),
        ]);
        assert.equal(read.status(), 200);
        const runs = await read.json();
        assert.equal(runs.length, 1);
        assert.equal(runs[0].id, batch);
        const pending = runs[0].claims.filter(c => c.claim === 'APPROVED' &&
          ['NONE', 'AWAITING_FUNDS'].includes(c.payment));
        assert.deepEqual(pending.map(c => c.id).sort(), [sample('facility').id, sample('multi-line').id].sort());
        assert.deepEqual(pending.filter(c => c.acknowledgmentIssue).map(c => c.id),
          blocked ? [sample('facility').id] : []);
        await batchFunding.getByText('2 awaiting reservation · $550.00', { exact: true }).waitFor();
      };
      await groupHash('1'.repeat(64));
      await refreshReservation(true);
      await page.getByText(/Reservation paused. Check intake acknowledgments/).waitFor();
      assert.ok(await reserve.isDisabled());
      await groupHash(groupAck.sha256);
      assert.equal((await store.alerts({ batch })).total, 0);
      await refreshReservation(false);
      // Activate by keyboard so layout changes cannot redirect the confirmation.
      await batchFunding.getByRole('button', { name: 'Approve and reserve batch', disabled: false }).waitFor();
      await reserve.focus();
      assert.ok(await reserve.evaluate(el => el === document.activeElement));
      const request = await verifyConflict(reserve, () => setRate(2501), 'schedule', '/api/operations', async () => {
        const confirmation = page.waitForEvent('dialog', { timeout: 6000 }).then(async dialog => {
          const expected = dialog.type() === 'confirm' &&
            /^Reserve .* for all 2 approved claims in this local run[?]$/.test(dialog.message());
          if (expected) await dialog.accept();
          else await dialog.dismiss();
          assert.ok(expected, 'Expected confirmation for the two approved claims');
        });
        await Promise.all([confirmation, reserve.press('Enter')]);
      });
      const reservationBody = request.postDataJSON();
      assert.equal(reservationBody.action, 'group');
      assert.equal(reservationBody.batch, batch);
      assert.equal(reservationBody.total, 55000);
      assert.deepEqual(reservationBody.items.map(item => item.id).sort(),
        [sample('facility').id, sample('multi-line').id].sort());
      await page.getByText(/Batch stopped · No funds reserved/).waitFor();
      await page.getByText(/Ask Pricing to verify the schedule/).waitFor();
      await setRate(2500);
      assert.deepEqual((await store.list(undefined, batch))[0].claims, beforeDates);
      for (const [scenario, summary, reason] of [
        ['exact-duplicate', 'Claim rejected', 'Duplicate'],
        ['reused-control', 'Interchange rejected', 'Control number reused'],
      ]) {
        await page.goto(
          root + '/runs?batch=' + batch + '&claim=' + sample(scenario).id,
        );
        await page.locator('summary').filter({ hasText: 'Files and history' }).click();
        await responses.locator('summary').filter({ hasText: summary }).click();
        await responses.getByText(reason, { exact: true }).waitFor();
        assert.equal(
          await responses.locator('summary').count(),
          scenario === 'exact-duplicate' ? 2 : 1,
        );
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      }
      await page.goto(root + '/operations?tab=Tests&run=' + batch);
      const pilot = page.getByRole('region', { name: 'Scenario evidence' });
      await pilot.getByText('14 of 14 passed').waitFor();
      await pilot.getByText('0 of 3 approvals reconciled').waitFor();
      await pilot.getByLabel('Scenario evidence filter').selectOption('open');
      assert.equal(await pilot.locator('article').count(), 3);
      await pilot.getByText('Await 835 publication', { exact: true }).waitFor();
      await checkPhonePanel(page, pilot);
      await pilot.getByLabel('Scenario evidence filter').selectOption('issues');
      await pilot.getByText('No scenarios match this filter.').waitFor();
      await pilot.getByLabel('Scenario evidence filter').selectOption('all');
      assert.equal(await pilot.locator('article').count(), 14);
      const holds = page.getByRole('region', { name: 'Hold reasons' });
      await holds.getByText(/5 of 13 documented reasons/).waitFor();
      await holds.getByRole('button', { name: 'Run hold checks' }).click();
      await holds.getByText(/13 of 13 checks.*Clean claim passed/).waitFor();
      const holdFilter = holds.getByLabel('Show hold reasons');
      await holdFilter.selectOption('Not in this run');
      assert.equal(await holds.locator('details').count(), 8);
      assert.equal(await holds.getByRole('link').count(), 0);
      await holds.getByText('Unsigned schedule').click();
      await holds.getByText(/verify the signed version/).waitFor();
      await holds
        .getByText(/Hold detected · Approval blocked/)
        .filter({ visible: true })
        .waitFor();
      await holdFilter.selectOption('In this run');
      await holds.getByText('Rate missing').click();
      await holds.getByText(/Verify the code, modifier/).waitFor();
      await holds.getByText('Other local holds').click();
      await holds.getByRole('link', { name: /Zero pay/ }).waitFor();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await holds.getByRole('link', { name: /Unlisted/ }).click();
      await page.waitForURL('**/runs?batch=' + batch + '&claim=' + sample('unlisted').id);
      await openActions();
      await page
        .getByText(/No applicable fee schedule entry was found/)
        .first()
        .waitFor();
      assert.equal(await page.getByRole('button', { name: 'Approve as priced' }).count(), 0);
      await closeActions();
      const team = page.locator('summary').filter({ hasText: 'Review team' });
      await team.click();
      await page.getByText(/Suggested review · Pricing/).waitFor();
      assert.equal(await page.getByLabel('Assign to role').inputValue(), 'REVIEWER');
      await page.getByLabel('Assign to role').selectOption('PRICING');
      await page.getByLabel('Internal note').fill('Please verify the rate.');
      // Open the drawer while the main-page escalation response is in flight.
      const escalationGate = Promise.withResolvers();
      const submitted = page.waitForRequest((request) =>
        request.url().endsWith('/api/local-runs') && request.method() === 'POST');
      const delayEscalation = async (route) => {
        if (route.request().method() === 'POST') await escalationGate.promise;
        await route.fallback();
      };
      await page.route('**/api/local-runs', delayEscalation);
      try {
        await page.getByRole('button', { name: 'Escalate to selected specialist' }).click();
        await submitted;
        await openActions();
      } finally {
        escalationGate.resolve();
        await page.unroute('**/api/local-runs', delayEscalation);
      }
      await page.getByLabel('Specialist note').fill('Please check coverage first.');
      await page.getByRole('button', { name: 'Transfer to Benefits' }).click();
      await openActions();
      await page
        .getByText(/Transferred to Benefits/)
        .first()
        .waitFor();
      await page.getByLabel('Specialist note').fill('Coverage checked. Review rate separately.');
      await page.getByLabel(/I reviewed the claim evidence/).check();
      await page.getByRole('button', { name: 'Resolve and return to review' }).click();
      await openActions();
      await drawer.getByText(/Returned by Benefits/).waitFor();
      assert.equal(await approve.count(), 0);
      await closeActions();
      await team.click();
      for (const role of ['Reviewer', 'Pricing', 'Benefits'])
        await page
          .getByText('Recorded by ' + role, { exact: false })
          .first()
          .waitFor();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      const payments = root + '/operations?tab=Payments&run=';
      const beforeFunding = await store.list(undefined, batch);
      await page.goto(payments + batch);
      const ledgerCard = page.getByRole('region', { name: 'Run ledger' });
      const ledgerAmounts = () => ledgerCard.locator('dt + dd').allTextContents();
      await ledgerCard.getByText('Balances match').waitFor();
      assert.deepEqual(await ledgerAmounts(), ['$5,000.00', '$4,875.00', '$0.00', '$125.00', '$0.00']);
      await checkPhonePanel(page, ledgerCard);
      // A timestamp mismatch leaves the claim price and settlement amount intact.
      // Only a comparison with the original posting detects the changed source.
      const shiftSettlement = async (direction) => lab.db.query(
        "UPDATE local_events SET at=at + $2::int * interval '1 second' WHERE claim_id=$1 AND action='SETTLE'",
        [id, direction],
      );
      await shiftSettlement(1);
      await page.reload();
      await ledgerCard.getByText('Settlement · Source mismatch').waitFor();
      assert.deepEqual(await ledgerAmounts(), []);
      await checkPhonePanel(page, ledgerCard);
      assert.ok(await page.getByRole('button', { name: 'Approve and reserve batch' }).isDisabled());
      const pausedFunding = page.getByRole('region', { name: 'Funding simulation' });
      await pausedFunding.getByText('Funding simulation paused').waitFor();
      const settlementHeading = page.getByRole('heading', { name: 'Settlement review' }).locator('..');
      await settlementHeading.getByText('Payment totals paused').waitFor();
      assert.equal(await pausedFunding.getByLabel(/Available dollars/).count(), 0);
      await checkPhonePanel(page, pausedFunding);
      const facilityUrl = root + '/runs?batch=' + batch + '&claim=' + sample('facility').id;
      await page.goto(facilityUrl);
      await openActions();
      await drawer.getByText(/Ask Finance to verify the run ledger/).waitFor();
      assert.equal(await drawer.getByRole('button', { name: 'Reserve funds' }).count(), 0);
      await drawer.getByRole('link', { name: 'Review run ledger' }).click();
      await ledgerCard.getByText('Settlement · Source mismatch').waitFor();
      assert.equal(new URL(page.url()).searchParams.get('run'), batch);
      const exportBatch = (run) => fetch(api + '/api/payment-register.csv?batch=' + run);
      assert.equal((await exportBatch(batch)).status, 409);
      assert.equal((await exportBatch(baseline)).status, 200);
      const auditPayment = api + '/api/payment-audit.csv?batch=' + batch + '&claim=' + id;
      for (const url of [base, paired, compareUrl + baseline + range,
        api + '/api/registered-report?batch=' + baseline + '&baseline=' + batch +
          '&from=2025-01-01&through=2025-01-31', api + '/api/daily-report.csv']) {
        const blocked = await fetch(url);
        assert.equal(blocked.status, 409, url);
        assert.equal(blocked.headers.get('content-disposition'), null);
      }
      await ledgerCard.getByRole('link', { name: /Review Professional/i }).click();
      await page.locator('.claim-payment').getByText('Payment trace · ' + id).waitFor();
      assert.equal(new URL(page.url()).searchParams.get('run'), batch);
      const queueUrl = root + '/review?team=finance&reason=LEDGER_CONFLICT&search=' + id;
      await page.goto(queueUrl);
      const ledgerTask = page.getByText('Finance · Verify run ledger', { exact: true });
      await ledgerTask.waitFor({ timeout: 10000 });
      await page.getByRole('button', { name: /Check run ledger/ }).click();
      await dialog.getByRole('link', { name: 'Review run ledger' }).click();
      await ledgerCard.getByText('Settlement · Source mismatch').waitFor();
      assert.equal(new URL(page.url()).searchParams.get('run'), batch);
      await page.getByRole('button', { name: 'Back to review queue' }).click();
      await ledgerTask.waitFor();
      assert.equal(page.url(), queueUrl);
      const waitingUrl = root + '/?team=finance&search=' + sample('facility').id;
      await page.goto(waitingUrl);
      await page.getByRole('button', { name: /Run funding paused/ }).waitFor();
      await ledgerTask.waitFor();
      await shiftSettlement(-1);
      await page.reload();
      await page.getByText('Finance · Reserve funds', { exact: true }).waitFor();
      assert.equal(await ledgerTask.count(), 0);
      await page.goto(facilityUrl);
      await openActions();
      await drawer.getByRole('button', { name: 'Reserve funds' }).waitFor();
      await closeActions();
      await page.goto(payments + batch);
      await ledgerCard.getByText('Balances match').waitFor();
      assert.equal((await exportBatch(batch)).status, 200);
      for (const url of [base, paired, api + '/api/daily-report.csv'])
        assert.equal((await fetch(url)).status, 200, url);
      console.log('Mobile ledger withheld conflicting totals and scoped exports, then recovered.');
      const funding = page.getByRole('region', { name: 'Funding simulation' });
      const openFunding = () => page.getByText('Compare funding scenarios', { exact: true }).click();
      await openFunding();
      await funding.getByText('2 awaiting reservation · 2 proposed batches').waitFor();
      // A second representation of a claim must not create another funding
      // group or an ambiguous link, even when its UUID uses different casing.
      const fundingUrl = '**/api/local-runs?batch=' + batch;
      const duplicateClaim = async route => {
        const response = await route.fetch({ url: api + '/api/local-runs?batch=' + batch });
        const json = await response.json();
        const claims = json.find(r => r.id === batch).claims;
        const copy = claims.find(c => c.scenario === 'facility');
        copy.id = claims.find(c => c.scenario === 'multi-line').id.toUpperCase();
        await route.fulfill({response, json});
      };
      const fundingViewport = page.viewportSize();
      await page.route(fundingUrl, duplicateClaim);
      try {
        await page.reload();
        await openFunding();
        await funding.getByText('2 awaiting reservation · 0 proposed batches').waitFor();
        assert.equal(await funding.getByText('Finance · Duplicate claim reference').count(), 2);
        assert.equal(await funding.getByRole('link').count(), 0);
        assert.equal(await funding.getByLabel(/Available dollars/).count(), 0);
        for (const width of [1440, 320]) {
          await page.setViewportSize({width, height:900});
          assert.ok(await funding.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
          if (process.env.FUNDING_SHOTS)
            await funding.screenshot({path: process.env.FUNDING_SHOTS + width + '.png'});
        }
      } finally {
        await page.unroute(fundingUrl, duplicateClaim);
        await page.setViewportSize(fundingViewport);
      }
      // A directory match must never override a disputed source document.
      const facilityAck = (await lab.db.query(
        "SELECT id,sha256 FROM local_documents WHERE claim_id=$1 AND kind='999'",
        [sample('facility').id],
      )).rows[0];
      const setFacilityAck = (hash) => lab.db.query(
        'UPDATE local_documents SET sha256=$1 WHERE id=$2', [hash, facilityAck.id],
      );
      await setFacilityAck('0'.repeat(64));
      await page.reload();
      await openFunding();
      await funding.getByText('Operations · Check acknowledgments').waitFor();
      await funding.getByText('2 awaiting reservation · 1 proposed batch').waitFor();
      assert.equal(await funding.getByLabel('Available dollars for SYN-A SYN-FA').count(), 0);
      await funding.getByLabel('Available dollars for SYN-B SYN-FB').fill('900');
      await funding.getByText('Resolve claim exceptions').waitFor();
      await checkPhonePanel(page, funding);
      await setFacilityAck(facilityAck.sha256);
      await setHash('2'.repeat(64));
      await page.reload();
      await openFunding();
      await funding.getByText('2 awaiting reservation · 0 proposed batches').waitFor();
      assert.equal(await funding.getByText('Benefits · Eligibility needs verification').count(), 2);
      assert.equal(await funding.getByLabel(/Available dollars/).count(), 0);
      await setHash(roster.source_hash);
      await page.reload();
      await openFunding();
      await funding.getByText('2 awaiting reservation · 2 proposed batches').waitFor();
      await funding.getByText('SYN-A · SYN-FA').click();
      await funding.getByRole('link', { name: 'Facility' }).waitFor();
      await funding.getByText('SYN-B · SYN-FB').waitFor();
      const firstBalance = funding.getByLabel('Available dollars for SYN-A SYN-FA');
      await firstBalance.fill('399.99');
      await funding.getByLabel('Available dollars for SYN-B SYN-FB').fill('900');
      await funding.getByText('Short by $0.01').waitFor();
      await funding.getByText('Funding shortfall · entire run waits').waitFor();
      await firstBalance.fill('400.001');
      await funding.getByText('Enter dollars with up to two decimal places').waitFor();
      await firstBalance.fill('400');
      await funding.getByText('All proposed batches covered').waitFor();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await funding.getByLabel('Funding scenario').selectOption('Missing location route');
      await funding.getByText('Resolve claim exceptions').waitFor();
      await funding.getByRole('button', { name: 'Clear test balances' }).click();
      await funding.getByText('Balance needed').waitFor();
      await funding.getByText(/Pricing ·/).waitFor();
      await funding.getByText('2 awaiting reservation · 1 proposed batch').waitFor();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      assert.deepEqual(await store.list(undefined, batch), beforeFunding);
      await page.goto(payments + baseline);
      await openFunding();
      await funding.getByLabel('Funding scenario').selectOption('Missing payee');
      await funding.getByText('Finance · Missing payee').waitFor();
      await funding.getByText('1 awaiting reservation · 0 proposed batches').waitFor();
      await store.operate({
        action: 'group',
        batch,
        total: 55000,
        items: ['facility', 'multi-line'].map((name) => ({
          id: sample(name).id,
          version: sample(name).version + 1,
        })),
      });
      await page.goto(payments + batch);
      await ledgerCard.getByText('Balances match').waitFor();
      assert.deepEqual(await ledgerAmounts(), ['$5,000.00', '$4,325.00', '$550.00', '$125.00', '$0.00']);
      const checks = page.getByRole('region', { name: 'Reservation checks' });
      await checks.getByText('Batch verified').click();
      await checks.getByText('$550.00 approved').waitFor();
      await checks.getByText('Reserved $400.00').waitFor();
      const facility = checks.locator('.op-line').filter({ hasText: 'Facility' });
      await facility.getByRole('button', { name: 'View 837' }).click();
      await page
        .getByRole('dialog')
        .getByText(/Local run · JSON with 837/)
        .waitFor();
      await page.getByRole('dialog').getByText(sample('facility').receipt).waitFor();
      await page.getByRole('dialog').getByText('Close').click();
      const changeReserve = (amount) =>
        lab.db.query("UPDATE local_events SET amount=$1 WHERE claim_id=$2 AND action='RESERVE'", [
          amount,
          sample('multi-line').id,
        ]);
      await changeReserve(14999);
      await page.reload();
      await checks.getByText('Finance review required').waitFor();
      await checks.getByText('Reserved $149.99').waitFor();
      await checks.getByText('Approved $150.00').waitFor();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await facility.getByRole('link').click();
      await openActions();
      await page.getByRole('link', { name: 'Review batch evidence' }).waitFor();
      assert.equal(await drawer.getByRole('button', { name: 'Initiate payout' }).count(), 0);
      await closeActions();
      await page.getByRole('button', { name: 'Run tools' }).click();
      await page
        .getByText(/Operational alerts/)
        .first()
        .click();
      await page.getByText('Reservation mismatch', { exact: true }).first().waitFor();
      await page.getByRole('button', { name: /Open worklist/ }).click();
      await page.getByLabel('Needs attention').selectOption('RESERVATION_MISMATCH');
      await page.getByText(/2 matching items/).waitFor();
      await page.locator('.worklist .work-item').first().click();
      await openActions();
      await page.getByRole('link', { name: 'Review batch evidence' }).click();
      await checks.getByText('Finance review required').waitFor();
      const checkGrouped = async (verified) => {
        await page.goto(root + '/operations?tab=Tests&run=' + batch);
        await pilot.getByLabel('Scenario evidence filter').selectOption('grouped');
        const expected = verified ? 'Batch 1 · 2 claims · $550.00 approved'
          : 'Batch reservation · Finance review required';
        await pilot.getByText(expected, { exact: true }).nth(1).waitFor();
        assert.equal(await pilot.locator('article').count(), 2);
        await checkPhonePanel(page, pilot);
        const [download] = await Promise.all([
          page.waitForEvent('download'),
          pilot.getByRole('button', { name: 'Download all scenarios (JSON)' }).click(),
        ]);
        const report = JSON.parse(await readFile(await download.path(), 'utf8'));
        const members = report.scenarios.filter((s) => s.reservation);
        assert.deepEqual(members.map((s) => s.scenario).sort(), ['facility', 'multi-line']);
        for (const member of members) {
          assert.deepEqual(member.reservation, verified
            ? { verified: true, number: 1, claims: 2, approvedCents: 55000 }
            : { verified: false });
          assert.equal(member.issues.includes('Check the payment batch'), !verified);
        }
        const links = pilot.getByRole('link', { name: 'Finance · Reservation evidence' });
        assert.equal(await links.count(), verified ? 0 : 2);
        if (!verified) {
          const entry = pilot.locator('article').filter({ hasText: 'Facility' });
          await entry.getByRole('link', { name: 'Finance · Reservation evidence' }).click();
          await page.getByRole('region', { name: 'Finance evidence review' }).waitFor();
          const params = new URL(page.url()).searchParams;
          assert.equal(params.get('claim'), sample('facility').id);
          assert.equal(params.get('run'), batch);
          await page.goBack();
          await links.nth(1).waitFor();
          assert.equal(await pilot.getByLabel('Scenario evidence filter').inputValue(), 'grouped');
        }
      };
      await checkGrouped(false);
      await changeReserve(15000);
      await checkGrouped(true);
      await page.goto(root + '/operations?tab=Reports');
      const panel = page.getByRole('region', { name: 'Registered group payments' });
      await panel.getByLabel('Payment report run').selectOption(batch);
      await panel.getByText('Unresolved claims · 1').waitFor();
      await panel.getByLabel('Registered employer filter').selectOption('SYN-A');
      await panel
        .locator('.op-line')
        .filter({ hasText: 'SYN-A · Employer total' })
        .getByText('Billed less approved $175.00', { exact: true })
        .waitFor();
      assert.equal(await panel.getByText(/Unresolved claims|All approved claims/).count(), 0);
      assert.equal(await panel.getByText('SYN-B · SYN-B-PLAN').count(), 0);
      const references = panel.getByRole('region', { name: 'Plan benchmarks' });
      await references.getByText('Sample savings $25.00').waitFor();
      const employer = references.locator('.op-line').filter({ hasText: 'SYN-A · Employer savings' });
      await employer.getByText('$25.00', { exact: true }).waitFor();
      assert.match(await employer.innerText(), /SYN-COMPARISON · Revision 2/);
      assert.doesNotMatch(await references.innerText(), /SYN-B/);
      await checkPhonePanel(page, references);
      if (process.env.BENCHMARK_SHOTS) {
        const previous = page.viewportSize();
        for (const width of [1440, 320]) {
          await page.setViewportSize({ width, height: 900 });
          await references.screenshot({ path: process.env.BENCHMARK_SHOTS + width + '.png' });
          await panel.locator('.tools').first().screenshot({
            path: process.env.BENCHMARK_SHOTS + 'filters-' + width + '.png',
          });
        }
        await page.setViewportSize(previous);
      }
      const [file] = await Promise.all([
        page.waitForEvent('download'),
        panel.getByRole('button', { name: 'Download selected group CSV' }).tap(),
      ]);
      const csv = await readFile(await file.path(), 'utf8');
      assert.equal(
        csv.trim().split('\r\n')[1],
        'SYN-A,SYN-A-PLAN,1,1,1,30000,12500,17500,12500,0,12500,0',
      );
      assert.doesNotMatch(csv, /SYN-B|savings/);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      // Preserve the requested filename and MIME type. Changing payload alone
      // must prevent both plan and site exports from being released.
      const rejectMismatchedCsv = async (button, filename, body) => {
        const saved = [];
        const track = (file) => saved.push(file);
        page.on('download', track);
        try {
          await page.route('**/api/registered-report.csv?*', route => route.fulfill({
            status: 200, contentType: 'text/csv',
            headers: { 'content-disposition': 'attachment; filename="' + filename + '"' },
            body,
          }), { times: 1 });
          await button.tap();
          await panel.getByText(/The report changed. Review the refreshed totals/).waitFor();
          assert.equal(saved.length, 0);
        } finally {
          page.off('download', track);
        }
      };
      await rejectMismatchedCsv(panel.getByRole('button', {name: 'Download selected group CSV'}),
        file.suggestedFilename(), csv.replaceAll('SYN-A', 'SYN-B'));
      const comparison = panel.getByRole('region', { name: 'Run comparison' });
      await comparison.getByLabel('Comparison run').selectOption(baseline);
      await comparison.getByText('Change in net +$125.00').waitFor();
      await comparison.getByText('Outstanding −$125.00').waitFor();
      const savings = comparison.getByRole('region', { name: 'Employer savings comparison' });
      await savings.getByText(/Savings change unavailable. The baseline needs/).waitFor();
      assert.doesNotMatch(await savings.innerText(), /SYN-B/);
      assert.match(await savings.innerText(), /Net paid \$125.00/);
      for (const width of [320, 1440, 390]) {
        await page.setViewportSize({ width, height: 845 });
        assert.ok(await savings.evaluate(el => el.scrollWidth <= el.clientWidth));
        if (process.env.SAVINGS_SHOTS)
          await savings.screenshot({ path: process.env.SAVINGS_SHOTS + 'comparison-' + width + '.png' });
      }
      const compareSites = comparison
        .locator('details')
        .filter({ hasText: 'Compare systems and locations' });
      await compareSites.locator('summary').tap();
      await compareSites.getByText('SYN-A · SYN-A-PLAN · SYN-X · SYN-NORTH').waitFor();
      await compareSites.getByText('Net change +$125.00 · Outstanding change −$125.00').waitFor();
      await checkPhonePanel(page, compareSites);
      await compareSites.locator('summary').tap();
      await checkPhonePanel(page, panel);
      assert.equal(await comparison.getByText(/SYN-B|Unresolved/).count(), 0);
      await panel.getByLabel('Registered employer filter').selectOption('SYN-B');
      await comparison.getByText('Outstanding +$400.00').waitFor();
      await comparison.getByText('Change in net $0.00').waitFor();
      assert.equal(await comparison.getByText(/SYN-A|Unresolved/).count(), 0);
      await panel.getByLabel('Registered employer filter').selectOption('');
      await comparison.getByText('Outstanding +$425.00').waitFor();
      await comparison.getByText('Unresolved claims 0 → 1').waitFor();
      await comparison
        .locator('.op-line')
        .filter({ hasText: 'SYN-B · SYN-B-PLAN' })
        .getByText('Baseline · No approved claims')
        .waitFor();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await panel.getByLabel('Payment report run').selectOption(baseline);
      await panel.getByText('Unresolved claims · 0').waitFor();
      assert.equal(await comparison.getByLabel('Comparison run').inputValue(), '');
      const checkedAgain = page.waitForResponse((r) =>
        r.url().endsWith('/api/registered-report?batch=' + baseline + '&baseline=' + batch),
      );
      await comparison.getByLabel('Comparison run').selectOption(batch);
      assert.equal((await checkedAgain).status(), 200);
      await comparison.getByText('Change in net −$125.00').waitFor();
      await worker.tick();
      const latest = async () =>
        (await store.list(undefined, batch))[0].claims.find((c) => c.id === id);
      const settlement = (await latest()).events.find((e) => e.action === 'SETTLE');
      const changeBank = (ref) =>
        lab.db.query(
          "UPDATE local_events SET bank_reference=$1 WHERE claim_id=$2 AND action='SETTLE'",
          [ref, id],
        );
      const refreshOverview = () =>
        page.getByRole('button', { name: 'Refresh', exact: true }).click();
      const evidencePanel = page.getByRole('region', { name: 'Payment evidence' });
      // A third run is outside both sides of the selected comparison.
      const external = rows[2];
      const returnedRef = randomUUID();
      for (const [index, action] of ['approve', 'reserve', 'initiate', 'settle'].entries()) {
        await store.command({
          action, id: external.id, version: external.version + index,
          ...(action === 'settle' ? { confirmedCents: 12500, bankReference: randomUUID() } : {}),
        }, action === 'approve' ? 'reviewer' : 'finance');
      }
      await worker.tick();
      const outsideClaim = (await store.list(undefined, outside))[0].claims.find((c) => c.id === external.id);
      await store.operate({
        action: 'return_payment', id: external.id, version: outsideClaim.version, reference: returnedRef,
      });
      // Compare complete references after the return. Funding changes independently of savings.
      await panel.getByLabel('Payment report run').selectOption(outside);
      await comparison.getByLabel('Comparison run').selectOption(batch);
      await panel.getByLabel('Registered employer filter').selectOption('SYN-A');
      await savings.getByText('Savings $25.00 → $15.00', { exact: false }).waitFor({ timeout: 10000 });
      await savings.getByText('Settled $125.00 · Returned $125.00').waitFor();
      await savings.getByText('Net paid $0.00').waitFor();
      await checkPhonePanel(page, savings);
      for (const width of [1440, 320, 390]) {
        await page.setViewportSize({ width, height: 845 });
        assert.equal(await savings.getByText('−$10.00', { exact: true }).evaluate(
          el => el.getClientRects().length), 1);
        if (process.env.SAVINGS_SHOTS)
          await savings.screenshot({ path: process.env.SAVINGS_SHOTS + 'matched-' + width + '.png' });
      }
      await panel.getByLabel('Registered employer filter').selectOption('');
      await panel.getByLabel('Payment report run').selectOption(baseline);
      await comparison.getByLabel('Comparison run').selectOption(batch);
      await comparison.getByText('Change in net −$125.00').waitFor();
      assert.equal(await savings.count(), 0);
      const checkSharedHold = async () => {
        await refreshOverview();
        await panel.getByText(/verification required for the baseline run.*Shared bank reference/).waitFor({ timeout: 10000 });
        assert.equal(await panel.getByRole('button', { name: /CSV/ }).count(), 0);
        assert.equal(await comparison.getByText(/Change in net/).count(), 0);
        assert.equal(await panel.getByText(/Payment events verified/).count(), 0);
        await checkPhonePanel(page, panel);
      };
      // Test a newly visible conflict before any bank issue flags arrive.
      const duplicateRef = async (route) => {
        const response = await route.fetch({ url: api + '/api/operations' });
        const json = await response.json();
        json.rows.find((r) => r.id === external.id).bank.push(settlement.bank_reference.toUpperCase());
        await route.fulfill({ response, json });
      };
      await page.route('**/api/operations', duplicateRef);
      await checkSharedHold();
      await page.unroute('**/api/operations', duplicateRef);
      await refreshOverview();
      await comparison.getByText('Change in net −$125.00').waitFor();

      // Corrupt only the disposable settlement and verify both sides of the collision.
      const selectedReport = api + '/api/registered-report?batch=' + batch;
      const scopedUrl = async (range, detail) => {
        const response = await fetch(selectedReport + range);
        assert.equal(response.status, 200);
        const version = response.headers.get('X-Report-Version');
        assert.match(version, /^[a-f0-9]{64}$/);
        return b + range + detail + '&version=' + version;
      };
      const siteExportUrl = await scopedUrl('', '&detail=sites');
      const emptyExport = await scopedUrl(emptyPeriod, '');
      assert.equal((await fetch(siteExportUrl)).status, 200);
      assert.equal((await fetch(emptyExport)).status, 404);
      const registerUrl = (run) => api + '/api/payment-register.csv?batch=' + run;
      const auditUrl = (run, claim) => api + '/api/payment-audit.csv?batch=' + run + '&claim=' + claim;
      const exportsToCheck = [
        [registerUrl(batch), 'unverified_totals'],
        [registerUrl(outside), 'unverified_totals'],
        [auditUrl(batch, id), 'unverified_payment'],
        [auditUrl(outside, external.id), 'unverified_payment'],
      ];
      for (const [url] of exportsToCheck) assert.equal((await fetch(url)).status, 200, url);
      // The audit becomes downloadable only after 835 publication.
      await shiftSettlement(1);
      try {
        assert.equal((await fetch(auditPayment)).status, 409);
        assert.equal((await fetch(auditUrl(outside, external.id))).status, 200);
      } finally {
        await shiftSettlement(-1);
      }
      assert.equal((await fetch(auditPayment)).status, 200);
      await changeBank(returnedRef);
      try {
        await checkSharedHold();
        for (const url of [
          base, b, siteExportUrl, emptyExport, paired, datedUrl,
          compareUrl + baseline, compareUrl + baseline + emptyPeriod,
          api + '/api/registered-report?batch=' + baseline + '&baseline=' + batch,
          api + '/api/registered-report?batch=' + outside,
        ]) {
          const response = await fetch(url);
          assert.equal(response.status, 409, url);
          assert.equal(response.headers.get('content-disposition'), null);
          assert.deepEqual(await response.json(), { error: 'unverified_totals' });
        }
        assert.equal((await fetch(base.replace(batch, baseline))).status, 200);
        assert.equal((await fetch(registerUrl(baseline))).status, 200);
        for (const [url, error] of exportsToCheck) {
          const response = await fetch(url);
          assert.equal(response.status, 409, url);
          assert.equal(response.headers.get('content-disposition'), null);
          assert.deepEqual(await response.json(), { error });
        }
        const registerPage = await context.newPage();
        try {
          await registerPage.goto(root + '/runs?batch=' + batch + '&claim=' + id);
          await registerPage.getByRole('button', { name: 'Run tools', exact: true }).click();
          const blocked = registerPage.locator('.payment-register');
          await blocked.locator('summary').click();
          await blocked.getByText(/Totals and export paused.*bank history/).waitFor({ timeout: 8000 });
          await registerPage.getByText(/Bank totals paused.*bank history/).waitFor();
          await blocked.getByLabel('Payment view').selectOption('Needs verification');
          await blocked.locator('tbody tr').filter({ hasText: id }).getByText('Needs verification').waitFor();
          await checkPhonePanel(registerPage, blocked, 7);
          await blocked.getByLabel('Find payment').fill(randomUUID());
          await blocked.getByText('No payments in this view.').waitFor();
          assert.equal(await blocked.getByRole('button', { name: /Export full register/ }).count(), 0);
        } finally {
          await registerPage.close();
        }
      } finally {
        await changeBank(settlement.bank_reference);
      }
      await refreshOverview();
      await comparison.getByText('Change in net −$125.00').waitFor();
      for (const [url] of exportsToCheck) assert.equal((await fetch(url)).status, 200, url);
      assert.equal((await fetch(siteExportUrl)).status, 200);
      console.log('Cross-run settlement and return collision withheld both owners, scoped reports and comparisons.');
      const dailyUrl = api + '/api/daily-report.csv';
      for (const [field, reason] of [['schedule', 'Fee schedule'], ['roster', 'Eligibility roster']]) {
        const changeReview = (review) =>
          lab.db.query('UPDATE local_claims SET review=$1 WHERE id=$2', [review, id]);
        await changeReview({ ...originalReview, [field]: randomUUID() });
        try {
          await refreshOverview();
          await evidencePanel.getByText(reason, { exact: true }).first().waitFor();
          await panel.getByText(/verification required for the baseline run/).waitFor();
          assert.equal(await comparison.getByText(/Change in net/).count(), 0);
          assert.equal(await panel.getByRole('button', { name: /CSV/ }).count(), 0);
          assert.equal(await page.getByRole('button', { name: 'Download daily CSV' }).count(), 0);
          await checkPhonePanel(page, evidencePanel);
          for (const url of [
            dailyUrl, base, siteExportUrl, emptyExport, paired, selectedReport,
            api + '/api/registered-report?batch=' + baseline + '&baseline=' + batch + emptyPeriod,
          ]) {
            const response = await fetch(url);
            assert.equal(response.status, 409, field + ' ' + url);
            assert.deepEqual(await response.json(), { error: 'unverified_totals' });
          }
          assert.equal((await fetch(api + '/api/registered-report?batch=' + baseline)).status, 200);
        } finally {
          await changeReview(originalReview);
        }
        await refreshOverview();
        await comparison.getByText('Change in net −$125.00').waitFor();
        for (const url of [dailyUrl, siteExportUrl]) assert.equal((await fetch(url)).status, 200);
      }
      console.log('Disputed pricing and roster references pause reports and recover independently.');
      for (const kind of ['999', '277CA', '835', 'reserve']) {
        const doc =
          kind === 'reserve'
            ? null
            : (
                await lab.db.query(
                  'SELECT id,sha256 FROM local_documents WHERE claim_id=$1 AND kind=$2',
                  [id, kind],
                )
              ).rows[0];
        const alter = (bad) =>
          doc === null
            ? changeReserve(bad ? 14999 : 15000)
            : lab.db.query('UPDATE local_documents SET sha256=$1 WHERE id=$2', [
                bad ? '0'.repeat(64) : doc.sha256,
                doc.id,
              ]);
        await alter(true);
        await refreshOverview();
        const reason =
          kind === 'reserve'
            ? /Approval and reservation/
            : kind === '835'
              ? /835 history/
              : /837 acknowledgments/;
        await evidencePanel.getByText(reason).first().waitFor({ timeout: 8000 });
        await panel
          .getByText(/Payment evidence verification required for the baseline run/)
          .waitFor({ timeout: 8000 });
        assert.equal(await panel.getByRole('button', { name: /CSV/ }).count(), 0);
        assert.equal(await comparison.getByText(/Change in net/).count(), 0);
        assert.equal(await page.getByRole('button', { name: 'Download daily CSV' }).count(), 0);
        if (kind === 'reserve') {
          assert.equal(await evidencePanel.getByRole('link', { name: 'Review claim' }).count(), 2);
          await checkPhonePanel(page, evidencePanel);
        }
        for (const url of [
          api + '/api/daily-report.csv',
          base,
          paired,
          api +
            '/api/registered-report?batch=' +
            baseline +
            '&baseline=' +
            batch +
            '&from=2025-01-01&through=2025-01-31',
        ]) {
          const response = await fetch(url);
          assert.equal(response.status, 409, kind + ' ' + url);
          assert.equal(response.headers.get('content-disposition'), null);
          assert.deepEqual(await response.json(), { error: 'unverified_totals' });
        }
        await alter(false);
        await panel.getByRole('button', { name: 'Refresh payment report' }).click();
        await comparison.getByText('Change in net −$125.00').waitFor();
      }
      const verifyHold = async (label) => {
        await changeBank(null);
        await refreshOverview();
        await panel
          .getByText(new RegExp('Bank verification required for ' + label))
          .waitFor({ timeout: 8000 });
        assert.equal(await panel.getByRole('button', { name: /CSV/ }).count(), 0);
        assert.equal(await comparison.getByText(/Change in net/).count(), 0);
        assert.equal(await panel.getByText(/Payment events verified/).count(), 0);
        await changeBank(settlement.bank_reference);
        await panel.getByRole('button', { name: 'Refresh payment report' }).click();
      };
      await verifyHold('the baseline run');
      await comparison.getByText('Change in net −$125.00').waitFor();
      const remittance = (await latest()).documents.find((d) => d.kind === '835');
      await page.goto(root + '/runs?batch=' + batch + '&claim=' + id);
      await openActions();
      const replyPanel = page.getByRole('region', { name: '835 response' });
      await replyPanel.getByText(/Awaiting gateway reply/).waitFor();
      await page.getByRole('button', { name: 'Simulate matching 999' }).click();
      await openActions();
      await replyPanel.getByText(/999 accepted/).waitFor();
      await changeBank(null);
      await page.reload();
      await openActions();
      await drawer.getByRole('alert').filter({ hasText: 'Check bank history' }).waitFor();
      assert.equal(await drawer.getByRole('button', { name: 'Reconcile payment' }).count(), 0);
      await closeActions();
      assert.equal((await fetch(base)).status, 409);
      await assert.rejects(
        store.command({ id, version: (await latest()).version, action: 'reconcile' }, 'finance'),
        /BANK_EVIDENCE_MISMATCH/,
      );
      await page.goto(root + '/?search=' + id + '&reason=BANK_HISTORY_CONFLICT');
      await page.getByRole('button', { name: /Check bank history/ }).click();
      await dialog.getByText(/Ask Finance to compare/).waitFor();
      await dialog.getByRole('link', { name: /Open claim history/ }).click();
      await openActions();
      await drawer.getByRole('alert').filter({ hasText: 'Check bank history' }).waitFor();
      await closeActions();
      await page.getByRole('button', { name: 'Run tools', exact: true }).click();
      await page.getByRole('button', { name: /Open worklist/ }).click();
      await page.getByLabel('Needs attention').selectOption('BANK_HISTORY_CONFLICT');
      await page.locator('.worklist .work-item').filter({ hasText: 'Check bank history' }).click();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await changeBank(settlement.bank_reference);
      assert.equal((await fetch(base)).status, 200);
      const changeActor = (actor) =>
        lab.db.query(
          "UPDATE local_events SET actor=$1 WHERE claim_id=$2 AND action='999_ACCEPTED'",
          [actor, id],
        );
      await changeActor('unexpected');
      await assert.rejects(store.registeredReport(batch), /RESPONSE_EVIDENCE_MISMATCH/);
      await page.reload();
      await openActions();
      await replyPanel.getByText(/Verification required/).waitFor();
      assert.equal(await drawer.getByRole('button', { name: 'Reconcile payment' }).count(), 0);
      await closeActions();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await page.getByRole('button', { name: 'Run tools', exact: true }).click();
      const rateComparison = page.locator('.rate-comparison');
      await rateComparison.locator('summary').tap();
      await rateComparison.locator('tbody tr').first().waitFor();
      await checkPhonePanel(page, rateComparison, 3);
      await rateComparison.locator('summary').tap();
      const registerPanel = page
        .locator('details')
        .filter({ has: page.getByLabel('Payment view') })
        .last();
      await page.locator('summary').filter({ hasText: 'Payment register' }).click();
      await page.getByLabel('Payment view').selectOption('Needs verification');
      const disputedPayment = registerPanel.locator('tbody tr').filter({ hasText: id });
      await disputedPayment.getByText('Needs verification').waitFor();
      await checkPhonePanel(page, registerPanel, 7);
      const [ledger] = await Promise.all([
        page.waitForEvent('download', { timeout: 8000 }),
        registerPanel.getByRole('button', { name: /Export full register/ }).click(),
      ]);
      assert.match(
        await readFile(await ledger.path(), 'utf8'),
        /Check 835 response.*Needs verification/,
      );
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await page.getByRole('button', { name: /Open worklist/ }).click();
      await page.getByLabel('Needs attention').selectOption('REMITTANCE_MISMATCH');
      await page.locator('.worklist .work-item').filter({ hasText: 'Check 835 response' }).click();
      await openActions();
      await replyPanel.getByText(/Verification required/).waitFor();
      await closeActions();
      await page.goto(root + '/?search=' + id + '&reason=REMITTANCE_MISMATCH');
      await page.getByRole('button', { name: /Check 835 response/ }).click();
      await dialog.getByText(/Keep reconciliation paused/).waitFor();
      await dialog.getByRole('link', { name: /Open claim history/ }).click();
      await openActions();
      await replyPanel.getByText(/Verification required/).waitFor();
      await closeActions();
      const inspectPilot = async () =>
        pilotEvidence((await store.list(undefined, batch))[0]).find(
          (r) => r.scenario === 'professional',
        );
      assert.ok((await inspectPilot()).issues.includes('Verify the 835 response'));
      await changeActor('synthetic gateway');
      assert.equal((await inspectPilot()).next, 'Reconcile payment');
      await page.reload();
      await openActions();
      await page.getByRole('button', { name: 'Reconcile payment' }).waitFor();
      assert.equal(
        (await latest()).documents.find((d) => d.id === remittance.id).response,
        '999_ACCEPTED',
      );
      await page.goto(root + '/operations?tab=Reports');
      await panel.getByLabel('Payment report run').selectOption(batch);
      await comparison.getByLabel('Comparison run').selectOption(baseline);
      await comparison.getByText('Change in net +$125.00').waitFor();
      await panel.getByLabel('Registered employer filter').selectOption('SYN-A');
      const refresh = async (status = 200) => {
        const response = page.waitForResponse((r) =>
          r.url().endsWith('/api/registered-report?batch=' + batch + '&baseline=' + baseline),
        );
        await panel.getByRole('button', { name: 'Refresh payment report' }).tap();
        assert.equal((await response).status(), status);
      };
      // A failed baseline must hide both halves, including cached download links.
      const adjustBaseline = (delta) =>
        lab.db.query(
          "UPDATE local_events SET amount=amount+$1 WHERE claim_id=$2 AND action='APPROVE'",
          [delta, rows[1].id],
        );
      await adjustBaseline(1);
      await refresh(409);
      await panel.getByText(/Unable to verify both runs/).waitFor();
      assert.equal(await panel.getByRole('button', { name: /CSV/ }).count(), 0);
      assert.equal(await comparison.getByText(/Change in net/).count(), 0);
      await adjustBaseline(-1);
      await refresh();
      await comparison.getByText('Change in net +$125.00').waitFor();
      const download = panel.getByRole('button', { name: 'Download selected group CSV' });
      let filesSaved = 0;
      page.on('download', () => filesSaved++);
      // The CSV was valid when requested but bank evidence changed before delivery.
      const delayed = Promise.withResolvers();
      await page.route(
        '**/api/registered-report.csv?*',
        async (route) => {
          try {
            const url = new URL(route.request().url());
            delayed.resolve({
              route,
              response: await route.fetch({ url: api + url.pathname + url.search }),
            });
          } catch (error) {
            delayed.reject(error);
          }
        },
        { times: 1 },
      );
      await download.tap();
      const heldExport = await delayed.promise;
      assert.equal(heldExport.response.status(), 200);
      await verifyHold('the selected run');
      await comparison.getByText('Change in net +$125.00').waitFor();
      await heldExport.route.fulfill({ response: heldExport.response });
      assert.equal(filesSaved, 0);
      console.log('Both bank hold directions hid cached totals and cancelled an in-flight export.');
      const checkStale = async (change) => {
        // Apply a change after the user taps but before the export reaches the API.
        await page.route(
          '**/api/registered-report.csv?*',
          async (route) => {
            await change();
            await route.fallback();
          },
          { times: 1 },
        );
        const requested = page.waitForResponse((r) =>
          r.url().includes('/api/registered-report.csv?'),
        );
        await download.tap();
        assert.equal((await requested).status(), 412);
        await panel.getByText(/The report changed/).waitFor();
      };
      await checkStale(async () =>
        store.operate({
          action: 'return_payment',
          id,
          version: (await latest()).version,
          reference: randomUUID(),
        }),
      );
      assert.equal((await fetch(paired)).status, 412);
      await comparison.getByText('Change in net $0.00').waitFor();
      await panel.getByText('Settled $125.00 · Returned $125.00').first().waitFor();
      assert.equal(filesSaved, 0);
      const [revised] = await Promise.all([page.waitForEvent('download'), download.tap()]);
      assert.match(await readFile(await revised.path(), 'utf8'), /12500,12500,0,12500\r\n$/);
      assert.equal(filesSaved, 1);
      await checkStale(() => register('SYN-OTHER', 'professional'));
      await panel.getByText('No current match for this group.', { exact: true }).waitFor();
      assert.equal(filesSaved, 1);
      assert.equal(await panel.getByRole('button', { name: /CSV/ }).count(), 0);
      assert.equal(await comparison.getByText(/Change in net/).count(), 0);
      await panel.getByLabel('Registered employer filter').selectOption('');
      await comparison.getByText('Unresolved claims 1 → 2').waitFor();
      await panel.getByLabel('Registered employer filter').selectOption('SYN-B');
      await comparison.getByText('Outstanding +$400.00').waitFor();
      assert.equal(await panel.getByText(/SYN-A ·|Overlapping coverage/).count(), 0);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      // Simulate an authorized file still in transit when a different tab changes role.
      const second = await page.context().newPage();
      await second.goto(root + '/operations');
      const employee = second.getByRole('button', { name: 'Employee session' });
      await employee.click();
      await second.getByLabel('Employee role').selectOption('reviewer');
      const held = Promise.withResolvers();
      await page.route(
        '**/api/registered-report.csv?*',
        async (route) => {
          try {
            const url = new URL(route.request().url());
            const response = await route.fetch({ url: api + url.pathname + url.search });
            held.resolve({ route, response });
          } catch (error) {
            held.reject(error);
          }
        },
        { times: 1 },
      );
      await download.tap();
      const pendingFile = await held.promise;
      assert.equal(pendingFile.response.status(), 200);
      const trigger = page.locator('.employee-trigger');
      await second.getByRole('button', { name: 'Simulate sign-in' }).click();
      await trigger.getByText('Reviewer').waitFor({ timeout: 8000 });
      await panel.waitFor({ state: 'detached' });
      await pendingFile.route.fulfill({ response: pendingFile.response });
      await page
        .getByText(/· reviewer ·/)
        .first()
        .waitFor();
      assert.equal(await panel.count(), 0);
      assert.equal(filesSaved, 1);
      await second.locator('.employee-trigger').getByText('Reviewer').waitFor();
      await employee.click();
      await second.getByRole('button', { name: 'Sign out' }).click();
      await page.getByRole('heading', { name: 'Sign in to Operations' }).waitFor({ timeout: 8000 });
      await second.getByRole('heading', { name: 'Sign in to Operations' }).waitFor();
      await second.goto(root + '/demo/queue');
      await second.getByRole('navigation', { name: 'Demo pages' }).waitFor();
      assert.equal(await employee.count(), 0);
      await second.goto(root + '/operations');
      await second.getByRole('button', { name: 'Return to sandbox' }).click();
      await panel.getByLabel('Payment report run').selectOption(batch, { timeout: 8000 });
      assert.equal(await panel.getByLabel('Registered employer filter').inputValue(), '');
      assert.equal(filesSaved, 1);
      await second.close();
      console.log(
        'Mobile cross-tab role change, pending CSV cancellation, sign-out and clean report recovery passed.',
      );
      assert.equal((await fetch(a)).status, 404);
      assert.equal((await fetch(b)).status, 200);
      assert.ok((await inspectPilot()).issues.includes('Review bank return'));
      console.log(
        'Scenario evidence distinguishes approvals, disputed 835 replies, reconciliation and bank returns.',
      );
      const changed = await store.registeredReport(batch);
      assert.equal(changed.excluded, 2);
      assert.equal(changed.ledgerNet, 0);
      assert.equal(
        changed.unresolved.find((r) => r.reason === 'Overlapping coverage').totals.returned,
        12500,
      );
      assert.equal(changed.groups[0].sites[0].site, null);
      const sitePanel = panel
        .locator('details')
        .filter({ hasText: 'Break down by system and location' });
      await panel.getByLabel('Registered employer filter').selectOption('SYN-B');
      await sitePanel.locator('summary').tap();
      await sitePanel.getByText('Unverified site', { exact: true }).waitFor();
      const siteExport = async () => {
        if (!(await sitePanel.evaluate((el) => el.open))) await sitePanel.locator('summary').tap();
        const [downloaded] = await Promise.all([
          page.waitForEvent('download'),
          sitePanel.getByRole('button', { name: 'Download site CSV' }).tap(),
        ]);
        assert.equal(downloaded.suggestedFilename(), 'registered-sites-SYN-B-' + batch + '.csv');
        const text = await readFile(await downloaded.path(), 'utf8');
        assert.doesNotMatch(text, /SYN-A|SYN-IND|personId|SYN-ROSTER|SYN-ISSUER|SYN-FAM/);
        return text
          .trim()
          .split('\r\n')
          .slice(1)
          .map((line) => line.split(','));
      };
      const unknownRows = await siteExport();
      await rejectMismatchedCsv(sitePanel.getByRole('button', { name: 'Download site CSV' }),
        'registered-sites-SYN-B-' + batch + '.csv', csv.replaceAll('SYN-A', 'SYN-B'));
      assert.deepEqual(await siteExport(), unknownRows);
      assert.equal(unknownRows.length, 1);
      assert.deepEqual(unknownRows[0].slice(0, 5), ['SYN-B', 'SYN-B-PLAN', 'unverified', '', '']);
      const oldVersion = (await fetch(api + '/api/registered-report?batch=' + batch)).headers.get(
        'X-Report-Version',
      );
      const route = {
        action: 'add_route',
        group: 'SYN-B',
        plan: 'SYN-B-PLAN',
        system: 'SYN-Y',
        location: 'SYN-SOUTH',
        contract: 'SYN-C',
        funding: 'SYN-F',
        schedule: 'SYN-S',
        ...period,
      };
      await store.operate({ ...route, revision: 3 });
      assert.equal((await fetch(b + '&version=' + oldVersion)).status, 412);
      await store.operate({
        ...route,
        plan: 'SYN-SECOND',
        system: 'SYN-X',
        location: 'SYN-NORTH',
        revision: 4,
      });
      await store.operate({
        action: 'add_coverage',
        group: 'SYN-B',
        plan: 'SYN-SECOND',
        personId: sample('multi-line').personId,
        individual: 'SYN-SECOND',
        eligibilityId: 'SYN-SECOND',
        revision: 5,
        ...period,
      });
      await panel.getByRole('button', { name: 'Refresh payment report' }).tap();
      await sitePanel.getByText('SYN-Y · SYN-SOUTH').waitFor();
      await sitePanel.getByText('SYN-X · SYN-NORTH').waitFor();
      assert.doesNotMatch(
        await sitePanel
          .locator('section')
          .allInnerTexts()
          .then((rows) => rows.join(' ')),
        /SYN-A|Unverified site|SYN-IND/,
      );
      await checkPhonePanel(page, panel);
      await comparison.getByLabel('Comparison run').selectOption(baseline);
      await compareSites.locator('summary').tap();
      await compareSites.getByText('SYN-B · SYN-SECOND · SYN-X · SYN-NORTH').waitFor();
      assert.equal(await compareSites.getByText('No approved claims', { exact: true }).count(), 2);
      assert.doesNotMatch(await compareSites.innerText(), /SYN-A|Unverified site/);
      await checkPhonePanel(page, panel);
      const siteRows = await siteExport();
      assert.deepEqual(siteRows.map((r) => [...r.slice(0, 5), r.at(-1)]).sort(), [
        ['SYN-B', 'SYN-B-PLAN', 'synthetic', 'SYN-Y', 'SYN-SOUTH', '40000'],
        ['SYN-B', 'SYN-SECOND', 'synthetic', 'SYN-X', 'SYN-NORTH', '15000'],
      ]);
      assert.equal(
        siteRows.reduce((n, r) => n + Number(r.at(-1)), 0),
        55000,
      );
      console.log(
        'Mobile site comparisons and scoped CSVs passed for unverified and matched sites.',
      );
      const fromInput = panel.getByLabel('First service from'),
        throughInput = panel.getByLabel('First service through');
      await fromInput.fill('2026-01-01');
      await panel.getByText(/Enter both dates/).waitFor();
      assert.equal(await panel.getByRole('button', { name: /CSV/ }).count(), 0);
      await throughInput.fill('2025-12-31');
      await panel.getByText(/Enter both dates/).waitFor();
      await throughInput.fill('2026-12-31');
      await comparison.getByText('Outstanding +$550.00').waitFor();
      await checkPhonePanel(page, panel);
      const [datedFile] = await Promise.all([page.waitForEvent('download'), download.tap()]);
      assert.equal(
        datedFile.suggestedFilename(),
        'registered-SYN-B-' + batch + '-2026-01-01-2026-12-31.csv',
      );
      assert.doesNotMatch(await readFile(await datedFile.path(), 'utf8'), /SYN-A|SYN-OTHER/);
      await fromInput.fill('2025-01-01');
      await throughInput.fill('2025-12-31');
      await panel.getByText('No current match for this group.', { exact: true }).waitFor();
      assert.equal(await panel.getByRole('button', { name: /CSV/ }).count(), 0);
      await panel.getByRole('button', { name: 'Clear dates' }).tap();
      await comparison.getByText('Outstanding +$550.00').waitFor();
      assert.equal(await panel.getByLabel('Registered employer filter').inputValue(), 'SYN-B');
      const onDay = await store.registeredReport(batch, { from: firstDay, through: firstDay });
      assert.equal(onDay.totals.settled, 12500);
      assert.equal(onDay.totals.returned, 12500);
      assert.equal(onDay.ledgerNet, 0);
      console.log(
        'Service cohorts, empty periods, comparison scope, downloads and later returns passed.',
      );
      const multi = await store.registeredReport(batch);
      assert.equal(multi.excluded, 1);
      assert.equal(multi.employers.length, 1);
      assert.equal(multi.employers[0].totals.outstanding, 55000);
      assert.equal(multi.employers[0].totals.claims, 2);
      assert.equal(multi.employers[0].totals.lines, 3);
      assert.deepEqual(
        multi.groups.map((g) => [g.plan, g.sites[0].site.system, g.totals.outstanding]).sort(),
        [
          ['SYN-B-PLAN', 'SYN-Y', 40000],
          ['SYN-SECOND', 'SYN-X', 15000],
        ],
      );
      console.log(
        'Two registered plans and systems reconcile to employer totals. Route-only changes invalidate stale downloads.',
      );
      await page.unrouteAll({ behavior: 'ignoreErrors' });
      await page.close();
      await lab.db.query(
        "UPDATE local_events SET amount=amount+1 WHERE claim_id=$1 AND action='APPROVE'",
        [sample('facility').id],
      );
      assert.equal((await fetch(b)).status, 409);
      assert.equal((await fetch(compareUrl + baseline + emptyPeriod)).status, 409);
      const switchRole = await fetch(api + '/api/session', {
        method: 'POST',
        headers: { 'x-synthetic-run': '1', 'x-synthetic-operator': 'reviewer' },
      });
      assert.equal(
        (
          await fetch(compareUrl + baseline, {
            headers: { cookie: switchRole.headers.get('set-cookie').split(';')[0] },
          })
        ).status,
        403,
      );
      assert.equal(
        (
          await fetch(linesUrl, {
            headers: { cookie: switchRole.headers.get('set-cookie').split(';')[0] },
          })
        ).status,
        403,
      );
      assert.equal(
        (
          await fetch(datesUrl, {
            headers: { cookie: switchRole.headers.get('set-cookie').split(';')[0] },
          })
        ).status,
        403,
      );
      assert.equal(
        (
          await fetch(b, {
            headers: { cookie: switchRole.headers.get('set-cookie').split(';')[0] },
          })
        ).status,
        403,
      );
      console.log(
        'Registered groups, mobile CSV, unresolved claims, reversal, changed coverage, approval mismatch and unauthorized download passed.',
      );
    } finally {
      await browser.close();
      await web?.close();
      server.close();
      server.closeAllConnections();
      await benchmarkStore.close();
      await receipts.close();
    }
  }),
);
