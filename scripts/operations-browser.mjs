import { confirmEvidence } from './investigation-steps.mjs';
import { presentationActions } from './presentation-actions.mjs';
import {
  checkEvidenceLayout,
  checkEvidenceOrder,
  checkResizing,
  checkPhonePanel,
  phoneWidths,
} from './phone-layout.mjs';
import { chromium } from 'playwright';
import { createPreview } from '@rez-claims/api';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
const root = 'http://127.0.0.1:' + Number(process.env.CLAIMS_DRILL_PORT || '4311');
const browser = await chromium.launch();
const api = root;
const newPage = (options) => browser.newPage(options);
const folder = await mkdtemp(join(tmpdir(), 'claims-presentation-'));
operations: try {
  const demo = createPreview(folder);
  const p = await newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  p.setDefaultTimeout(18000);
  const snapshot = async () => (await p.request.get(api + '/api/preview')).json();
  const before = process.env.CI ? await snapshot() : null;
  let intercepted = 0;
  await p.route('**/api/preview', async (route) => {
    const request = route.request();
    if (request.method() === 'POST') {
      const command = request.postDataJSON();
      if (command.id === 'WM-10479') {
        assert.equal(
          command.action,
          [
            'Request updated provider roster',
            'Reject provider match',
            'Request updated provider roster',
            'Confirm provider match',
          ][command.revision - 4],
        );
      } else {
        assert.equal(command.id, 'WM-10481');
        assert.equal(command.revision, intercepted++);
      }
      assert.ok(demo.update(command));
    }
    await route.fulfill({ json: demo.list() });
  });
  const button = (name) => p.getByRole('button', { name, exact: true });
  const tab = async (name) => {
    const nav = p.getByRole('navigation', { name: 'Operations' });
    const label = { Overview: 'Overview', Claims: /^(All claims|Team queue)$/, Benefits: 'Plan rules' }[name] ?? name;
    const link = nav.getByRole('link', { name: label, exact: true });
    await nav.waitFor();
    if (await nav.getByLabel('Operations section').isVisible()) return nav.getByLabel('Operations section').selectOption(name);
    if (await link.count()) return link.click();
    return nav.getByLabel('More sections').selectOption(name);
  };
  const check = async () =>
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), p.url());
  await p.goto(root + '/demo');
  await button('Details for WM-10479').waitFor();
  await checkPhonePanel(p, p.locator('.demo-list'), 7);
  await checkResizing(p, p.locator('.demo-list'));
  const searchDemo = p.getByLabel('Search claims');
  await searchDemo.pressSequentially('DEMO-PT-1002');
  assert.equal(await searchDemo.inputValue(), 'DEMO-PT-1002');
  await button('Details for WM-10481').waitFor();
  await button('Details for WM-10469').waitFor();
  assert.equal(await p.locator('.demo-list tbody tr').count(), 2);
  await button('Details for WM-10481').click();
  const visits = p.getByRole('dialog').locator('.demo-identity');
  await visits.locator('summary').filter({ hasText: 'Other claims' }).click();
  await checkPhonePanel(p, visits);
  await visits.getByRole('link', { name: /WM-10469/ }).click();
  await p.waitForURL(/demo\/flow.*WM-10469/);
  await p.getByRole('dialog').waitFor({ state: 'hidden' });
  await p.locator('.claim-evidence .identity > summary').click();
  await p.locator('.flow-detail .demo-identity').getByText('DEMO-PT-1002').waitFor();
  assert.equal(intercepted, 0);
  await p.reload();
  await p.locator('.flow-picker').getByRole('link', { name: 'Review queue' }).click();
  await searchDemo.waitFor();
  assert.equal(await searchDemo.inputValue(), 'DEMO-PT-1002');
  assert.equal(await p.locator('.demo-list tbody tr').count(), 2);
  await searchDemo.fill('');
  await button('Next page').click();
  await p.locator('.demo-list footer').filter({ hasText: /11–/ }).waitFor();
  const pageTwo = await p.locator('.demo-list tbody tr td a').first().innerText();
  await p.locator('.demo-list tbody tr td a').first().click();
  await p.getByLabel('Choose demo claim').selectOption('WM-10481');
  await p.reload();
  await p
    .getByRole('navigation', { name: 'Demo pages' })
    .getByRole('link', { name: 'Review queue' })
    .click();
  await p.locator('.demo-list tbody tr td a').first().waitFor();
  assert.equal(await p.locator('.demo-list tbody tr td a').first().innerText(), pageTwo);
  await button('Previous page').click();
  await button('Details for WM-10479').click();
  await p.getByRole('dialog').getByText('DEMO-PT-1004').waitFor();
  const plan = p.getByRole('dialog', { name: 'AI investigation' });
  const closePlan = async () => {
    await button('Close investigation').click();
    await plan.waitFor({ state: 'hidden' });
  };
  await button('Review evidence').click();
  await plan.locator('.investigation-note').waitFor();
  await button('Show evidence').click();
  await plan.getByText('Pricing unavailable at this step').first().waitFor();
  assert.equal(await button('Approve suggestion').count(), 0);
  await p.getByText(/Prepared with Codex CLI/).waitFor();
  await closePlan();
  await button('Close').click();
  await p.getByRole('link', { name: 'WM-10479', exact: true }).click();
  await p.getByRole('heading', { name: /^Escalated ·/ }).waitFor();
  const assist = p.getByRole('switch', { name: 'Show AI investigation guidance' });
  const intakeCard = p.locator('.flow-detail .next-step');
  const requestRoster = button('Request updated provider roster');
  await requestRoster.waitFor();
  await intakeCard.getByText('AI recommendation').waitFor();
  await intakeCard.getByText('DEMO-RALEIGH-CAMPUS').waitFor();
  for (const name of [
    'Reopen for review',
    'Investigate with AI',
    'Archive file',
    'Approve claim',
    'Resolve hold',
    'Confirm provider match',
  ])
    assert.equal(await button(name).count(), 0);
  await checkPhonePanel(p, intakeCard);
  await assist.click();
  await p.reload();
  await intakeCard.getByText('What happens next').waitFor();
  await requestRoster.click();
  await intakeCard.getByText('Updated provider roster', { exact: true }).waitFor();
  await checkPhonePanel(p, intakeCard);
  await button('Reject provider match').click();
  await intakeCard.getByText(/proposed match was rejected/).waitFor();
  await assist.click();
  await requestRoster.click();
  await button('Confirm provider match').waitFor();
  const liveResponse = await intakeCard.locator('.resolution-records').innerText();
  assert.equal(liveResponse.split('Rendering · DEMO-CLINICIAN-P').length, 3);
  await button('Confirm provider match').click();
  await button('Price claim').waitFor();
  assert.equal(await button('Approve claim').count(), 0);
  await p.reload();
  await button('Audit trail').click();
  const trail = p.getByRole('dialog', { name: 'Claim audit trail' });
  await trail.getByText('Reject provider match', { exact: true }).waitFor();
  await trail.getByText('Escalated → Line pricing').waitFor();
  for (const [action, revision] of [
    ['Reject provider match', 4],
    ['Confirm provider match', 6],
  ]) {
    const item = trail.locator('li').filter({ hasText: action });
    const details = item.getByText('Evidence at decision', { exact: true });
    await details.click();
    await item.getByText('Demo · Request revision ' + revision + ' · Run 1').waitFor();
    assert.equal(await item.locator('.resolution-records').innerText(), liveResponse);
    if (process.env.AUDIT_SHOTS && revision === 6) {
      const size = p.viewportSize();
      for (const width of [1440, 320]) {
        await p.setViewportSize({ width, height: 860 });
        await item.locator('.resolution-records').screenshot({ path: process.env.AUDIT_SHOTS + width + '.png' });
      }
      await p.setViewportSize(size);
    }
    await trail.evaluate(
      async (node) =>
        await Promise.all(node.getAnimations().map((animation) => animation.finished)),
    );
    await checkPhonePanel(p, trail);
    await details.click();
  }
  assert.equal(await trail.getByText(/Generated Demo step/).count(), 4);
  await trail.getByLabel('Search claim audit trail').fill('reject');
  assert.equal(await trail.locator('li').count(), 1);
  await trail.getByLabel('Search claim audit trail').fill('');
  await trail.getByLabel('Audit order').selectOption('old');
  assert.equal(await trail.locator('li b').first().innerText(), '837 received');
  await trail.evaluate(async (node) => {
    await Promise.all(node.getAnimations().map((animation) => animation.finished));
  });
  await checkPhonePanel(p, trail);
  await button('Close audit trail').click();
  assert.equal(intercepted, 0);
  if (process.argv.includes('--provider-audit')) {
    await p.goto('about:blank');
    assert.deepEqual(errors, []);
    if (before) assert.deepEqual(await snapshot(), before);
    console.log('Submitted and updated clinician evidence matched both provider decisions.');
    break operations;
  }
  await p.goto(root + '/demo');
  await p.getByRole('link', { name: 'WM-10481', exact: true }).click();
  await checkEvidenceLayout(p);
  const identity = p.getByRole('region', { name: 'Synthetic patient and coverage' });
  const verifyPatient = async () => {
    const closed = p.locator('.claim-evidence .identity:not([open]) > summary');
    if (await closed.count()) await closed.click();
    for (const value of ['Sam Example', 'DEMO-PT-1002', 'WM-10481', 'SYN-P', 'MPI not linked'])
      await identity.getByText(value).waitFor();
    // Measure the drawer after its slide-in transition finishes.
    await identity.evaluate(async (node) => {
      const drawer = node.closest('[role="dialog"]');
      if (drawer) await Promise.all(drawer.getAnimations().map((animation) => animation.finished));
    });
    const guidance = identity.getByText('How to check a patient link');
    await guidance.click();
    await identity.getByText(/A shared subscriber ID can cover/).waitFor();
    await guidance.click();
    const related = identity.locator('summary').filter({ hasText: 'Other claims' });
    await related.click();
    await identity.getByRole('link', { name: /WM-10469/ }).waitFor();
    await checkPhonePanel(p, identity);
    await related.click();
  };
  await verifyPatient();
  async function costComparison(isDemo) {
    const panel = p.locator('.claim-cost');
    const summary = panel.locator('summary');
    await summary.click();
    const standard = panel.getByRole('region', { name: 'Standard', exact: true });
    const high = panel.getByRole('region', { name: 'High deductible', exact: true });
    await standard.getByText(isDemo ? 'Member $532.00' : 'Member $125.00').waitFor();
    await high.getByText(isDemo ? 'Member $1,060.00' : 'Member $125.00').waitFor();
    const rate = panel.getByLabel('Preview % of billed');
    await rate.fill('50');
    await standard.getByText(/Preview member/).waitFor();
    if (isDemo) {
      await panel.getByText('Allowed at 50% · $1,060.00 → $756.25').waitFor();
      await standard.getByText('Preview member $471.25').waitFor();
      await standard.getByText('Preview plan $285.00').waitFor();
    }
    await checkResizing(p, panel);
    await checkPhonePanel(p, panel);
    await panel.getByLabel('Example member').selectOption('Dependent');
    if (isDemo) await standard.getByText('Member $772.00').waitFor();
    const progress = panel.getByLabel('Deductible progress');
    await progress.selectOption('met');
    await high.getByText(isDemo ? 'Plan $848.00' : 'Plan $100.00').waitFor();
    await progress.selectOption('missing');
    await panel.getByText(/Opening balance unavailable/).waitFor();
    assert.equal(await panel.locator('.cost-totals').count(), 0);
    await rate.fill('101');
    await panel.getByText(/Enter 0.01 to 100/).waitFor();
    await panel.getByRole('button', { name: 'Clear preview' }).click();
    assert.equal(await rate.inputValue(), '');
    await progress.selectOption('zero');
    await high.getByText('Plan $0.00').waitFor();
    await summary.click();
  }
  for (const action of presentationActions) {
    if (action === 'Approve claim') {
      const saved = structuredClone(demo.list());
      await costComparison(true);
      assert.deepEqual(demo.list(), saved);
    }
    await button(action).click();
  }
  await verifyPatient();
  await p.getByRole('link', { name: 'View payments' }).waitFor();
  assert.equal(demo.list().find((c) => c.id === 'WM-10481').stage, 'complete');
  console.log(
    'Full presentation with hold, resolution, shortfall, simulated bank, 835, 999 and reconciliation passed',
  );
  await p.goto(root + '/demo/pipeline');
  await p.locator('.pipeline input').waitFor();
  await checkResizing(p, p.locator('.pipeline'));
  for (const [view, kind] of [
    ['received', '837'],
    ['payments', '835'],
    ['outbound', '835'],
  ]) {
    await p.goto(root + '/demo/pipeline?view=' + view);
    await p.locator('.pipeline input').fill('Sam Example');
    const row = p.locator('.pipeline li').filter({ hasText: 'WM-10481' });
    await row.getByRole('button', { name: 'Review ' + kind }).click();
    await verifyPatient();
  }
  await p.goto(root + '/operations/intake');
  await p.getByLabel('Search receipt ID').waitFor();
  await checkResizing(p, p.locator('.intake'));
  await p.goto(root + '/operations');
  await tab('Tests');
  await button('Run 14 scenarios').click();
  await p.waitForURL(/run=[0-9a-f-]{36}/);
  const run = new URL(p.url()).searchParams.get('run');
  await p.getByText('14 of 14 passed', { exact: true }).waitFor({ timeout: 65000 });
  const evidence = p.getByRole('region', { name: 'Scenario evidence' });
  await evidence.getByText('0 of 0 approvals reconciled').waitFor();
  assert.equal(await evidence.getByRole('link').count(), 14);
  await checkPhonePanel(p, evidence);
  async function downloadEvidence() {
    const event = p.waitForEvent('download');
    await evidence.getByRole('button', { name: 'Download all scenarios (JSON)' }).click();
    const file = await event;
    assert.equal(file.suggestedFilename(), 'synthetic-pilot-' + run + '.json');
    return JSON.parse(await readFile(await file.path(), 'utf8'));
  }
  await evidence.getByLabel('Scenario evidence filter').selectOption('open');
  const pilotSnapshot = await downloadEvidence();
  assert.equal(pilotSnapshot.run, run);
  assert.equal(pilotSnapshot.scenarios.length, 14);
  assert.ok(pilotSnapshot.scenarios.every((s) => s.baseline === 'Passed' && s.issues.length === 0));
  assert.equal(pilotSnapshot.approvals, 0);
  const reviews = pilotSnapshot.pilotReviews;
  assert.equal(reviews.length, 6);
  assert.deepEqual(
    [...new Set(reviews.flatMap((review) => review.references))].sort(),
    ['1', '10', '11', '2', '3', '4', '5', '6', '7', '8', '9', 'H2.3'],
  );
  const decisions = evidence.getByText('Pilot decisions · 6 reviews pending');
  await decisions.click();
  for (const review of reviews) {
    assert.equal(review.status, 'Pending');
    const row = evidence.getByRole('listitem').filter({ hasText: review.area });
    await row.getByText(review.reviewers, { exact: true }).waitFor();
    await row.getByText(review.evidence, { exact: true }).waitFor();
  }
  await checkPhonePanel(p, evidence);
  await decisions.click();
  const manual = p.getByRole('region', { name: 'Manual 835 review' });
  assert.deepEqual(await manual.locator('section > b').allTextContents(), ['Pending', 'Pending']);
  for (const [type, amount] of [['837P', '$125.00'], ['837I', '$400.00']]) {
    const sample = manual.getByRole('table', { name: type + ' sample comparison' });
    const observed = (label) => sample.getByRole('row').filter({ hasText: label }).locator('td').last();
    assert.equal(await observed('Payable').textContent(), amount);
    assert.equal(await observed('Original settlement').textContent(), 'Pending');
    assert.equal(await observed('835 amount').textContent(), 'Pending');
  }
  await checkPhonePanel(p, manual);
  const pilotViewport = p.viewportSize();
  for (const width of phoneWidths) {
    await p.setViewportSize({ width, height: 760 });
    assert.equal(await manual.getByRole('columnheader', { name: 'Observed' }).count(), 2);
    assert.ok(await manual.locator('table').evaluateAll((tables) =>
      tables.every((table) => {
        const head = table.rows[0].cells[2].getBoundingClientRect();
        return head.width > 0 && Array.from(table.rows).every((row) =>
          Math.abs(row.cells[2].getBoundingClientRect().left - head.left) < 1);
      }),
    ));
  }
  await p.setViewportSize(pilotViewport);
  await manual.locator('summary').click();
  await manual.getByText(/Verify dedicated S3 paths/).waitFor();
  await manual.locator('summary').click();
  assert.deepEqual(
    pilotSnapshot.manualRemittance.cases.map((c) => c.status),
    ['Pending', 'Pending'],
  );
  assert.equal(pilotSnapshot.manualRemittance.partnerAcceptance, 'Pending');
  assert.equal(pilotSnapshot.reviewReadiness.candidates, 5);
  assert.equal(pilotSnapshot.reviewReadiness.pending, 5);
  assert.equal(pilotSnapshot.reviewReadiness.automaticFinalization, false);
  assert.equal(pilotSnapshot.reviewReadiness.outcomes.length, 14);
  assert.ok(
    ['empty', 'failed', 'verified'].includes(pilotSnapshot.independentRecoveryDrill.result.state),
  );
  assert.doesNotMatch(
    JSON.stringify(pilotSnapshot),
    /SYN-|receiptId|submission|memberId|claimReference|sha256/i,
  );
  await evidence.getByLabel('Scenario evidence filter').selectOption('all');
  const rules = p.getByRole('region', { name: 'Review readiness' });
  await rules.getByText('5 of 11 accepted claims pass rule checks').waitFor();
  await rules.getByLabel('Readiness filter').selectOption('Candidates awaiting review');
  assert.equal(await rules.getByRole('link').count(), 5);
  await checkPhonePanel(p, rules);
  await checkResizing(p, rules);
  await rules.getByLabel('Readiness filter').selectOption('Evidence conflicts');
  await rules.getByText('No records match this filter.').waitFor();
  await rules.getByLabel('Readiness filter').selectOption('Rule candidates');
  assert.equal(await rules.getByRole('link').count(), 5);
  await rules.getByLabel('Readiness filter').selectOption('Manual exceptions');
  assert.equal(await rules.getByRole('link').count(), 6);
  const comparison = p.getByRole('region', { name: 'Routing comparison' });
  await comparison.getByText('1 current · 3 proposed schedules').waitFor();
  const snapshotRun = async () =>
    (await (await p.request.get(api + '/api/local-runs?batch=' + run)).json()).map(batch => ({ ...batch, claims: batch.claims.map(({ investigationSteps, ...claim }) => claim) }));
  const original = await snapshotRun();
  const scenarioPage = await newPage();
  scenarioPage.setDefaultTimeout(6000);
  try {
    const card = scenarioPage.locator('.run-detail .next-step');
    const approve = card.getByRole('button', { name: 'Approve as priced' });
    const expectedReview = ['professional', 'facility', 'multi-line', 'multi-unit', 'modifier'];
    const rejected = ['exact-duplicate', 'bad-isa', 'reused-control'];
    for (const c of original[0].claims) {
      const name = c.scenario;
      const review = expectedReview.includes(name);
      const reject = rejected.includes(name);
      assert.equal(c.claim, review ? 'REVIEW' : reject ? 'REJECTED' : 'HELD', name);
      await scenarioPage.goto(root + '/runs?batch=' + run + '&claim=' + c.id);
      await card.waitFor();
      if (review) {
        assert.equal(await card.locator('.ai-launch, .review-path').count(), 0);
      } else if (!reject) {
        if (name !== 'zero-pay') await card.locator('.review-options > summary').click();
        const ai = scenarioPage.locator('button.review-path');
        if ((await ai.innerText()) === 'Use manual workflow') await ai.click();
      }
      if (name === 'zero-pay') {
        await card.getByRole('region', {name: 'Zero payment resolution'}).getByRole('combobox').waitFor();
        assert.equal(await approve.count(), 0);
        continue;
      }
      if (reject) {
        assert.equal(await card.getByRole('button', {name: 'Review manually'}).count(), 0);
        assert.equal(await card.getByRole('link', {name: 'Review exception'}).count(), 0);
      } else if (review && !await card.getByRole('button', { name: 'Review manually' }).count())
        await scenarioPage.locator('.run-detail summary').filter({hasText: 'Review team'}).click();
      else await card.getByRole('button', { name: review ? 'Review manually' : 'Review exception' }).click();
      assert.equal(await approve.count(), Number(review), name);
      assert.equal(await card.getByRole('button', { name: 'Reserve funds' }).count(), 0, name);
      if (!reject)
        await scenarioPage.getByRole('button', { name: 'Escalate to selected specialist' }).waitFor();
      if (name === 'possible-duplicate') {
        assert.ok(
          await card.getByRole('button', { name: 'Confirm separate encounter' }).isDisabled(),
        );
      } else if (!review) {
        if (reject) {
          await card.getByRole('button', {name: 'Review exception', exact:true}).click();
          const panel = scenarioPage.getByRole('dialog', {name:'Review exception'});
          if (name === 'reused-control') {
            await panel.getByRole('button',{name:'Close', exact:true}).click();
            await scenarioPage.evaluate(() => localStorage.setItem('rez-claims:synthetic-guidance','on'));
            await scenarioPage.reload();
            await card.getByRole('button', {name:'Review exception'}).click();
            await panel.getByText('Suggested comparison').waitFor();
            await panel.getByRole('button',{name:'Close', exact:true}).click();
            await scenarioPage.evaluate(() => localStorage.setItem('rez-claims:synthetic-guidance','off'));
            await scenarioPage.reload();
            await card.getByRole('button', {name:'Review exception'}).click();
          }
          await panel.getByText('Check the original submission').waitFor();
          assert.equal(await panel.getByRole('link',{name:'Open exception records'}).count(),0);
          await scenarioPage.goto(new URL('/operations?tab=Exceptions&run='+new URL(scenarioPage.url()).searchParams.get('batch')+'&claim='+c.id,scenarioPage.url()).href);
        } else await card.getByRole('link', { name: 'Open exception records', exact: true }).click();
        await scenarioPage.locator('.exception-step').waitFor();
        const replay = scenarioPage.getByText('Reprocess in a fresh local run');
        if (name === 'exact-duplicate') assert.equal(await replay.count(), 0);
        else {
          await replay.click();
          await scenarioPage
            .getByRole('button', {
              name: reject ? 'Correct envelope and replay' : 'Replay with references',
            })
            .waitFor();
        }
        assert.equal(new URL(scenarioPage.url()).searchParams.get('claim'), c.id);
      }
    }
    assert.deepEqual(await snapshotRun(), original);
    console.log(
      'Verified next actions on all 14 local scenarios and claim-specific exception routes.',
    );
  } finally {
    await scenarioPage.close();
  }
  const changedEvidence = await newPage();
  try {
    const json = structuredClone(original);
    const claim = json[0].claims.find((c) => c.scenario === 'professional');
    claim.referenceIssues = ['SCHEDULE_MISMATCH'];
    await changedEvidence.route('**/api/local-runs?batch=' + run, (route) =>
      route.fulfill({ json }),
    );
    await changedEvidence.goto(p.url());
    const report = changedEvidence.getByRole('region', { name: 'Review readiness' });
    await report.getByText('4 of 11 accepted claims pass rule checks').waitFor();
    await report.getByLabel('Readiness filter').selectOption('Evidence conflicts');
    await report.getByText('Check fee schedule', { exact: true }).waitFor();
    assert.equal(await report.getByRole('link').count(), 1);
    await checkPhonePanel(changedEvidence, report);
    const routes = changedEvidence.getByRole('region', { name: 'Routing comparison' });
    await routes.getByLabel('Proposed hold owner').selectOption('Pricing');
    const stopped = routes.locator('.routing-row').filter({ hasText: 'Professional' });
    await stopped.getByText('Pricing · Fee schedule needs verification').click();
    await stopped.getByText(/Ask Pricing to verify the imported version/).waitFor();
    assert.equal(await stopped.getByText(/Funding SYN-/).count(), 0);
    await checkPhonePanel(changedEvidence, routes);
    await report.getByRole('link').click();
    const detail = changedEvidence.locator('.review-checks');
    await detail.locator('summary').click();
    await detail.getByText('Check fee schedule', { exact: true }).waitFor();
    assert.equal(
      await changedEvidence.getByRole('button', { name: 'Approve as priced' }).count(),
      0,
    );
  } finally {
    await changedEvidence.close();
  }
  const duplicatePage = await newPage();
  try {
    const prior = original[0].claims.find((c) => c.scenario === 'professional');
    for (const scenario of ['exact-duplicate', 'possible-duplicate']) {
      const flagged = original[0].claims.find((c) => c.scenario === scenario);
      const url = root + '/runs?batch=' + run + '&claim=' + flagged.id;
      await duplicatePage.goto(url);
      const panel = duplicatePage.getByRole('region', { name: 'Compare submissions' });
      await panel.waitFor();
      assert.equal(await panel.getByText(/Claim reference/).count(), 2);
      assert.equal(
        await panel.getByRole('link', { name: 'Open earlier 837' }).getAttribute('href'),
        '/operations/intake?receipt=' + prior.receipt,
      );
      assert.equal(
        await panel.getByRole('link', { name: 'Open current 837' }).getAttribute('href'),
        '/operations/intake?receipt=' + flagged.receipt,
      );
      await checkResizing(duplicatePage, panel);
      await checkPhonePanel(duplicatePage, panel);
      const confirm = duplicatePage.getByRole('button', { name: 'Confirm separate encounter' });
      if (scenario === 'exact-duplicate') {
        await panel.getByText(/Same reference/).waitFor();
        assert.equal(await confirm.count(), 0);
        continue;
      }
      await panel.getByText(/Different references/).waitFor();
      assert.ok(await confirm.isDisabled());
      await duplicatePage.getByLabel(/I reviewed both/).check();
      assert.ok(await confirm.isEnabled());
      await checkPhonePanel(duplicatePage, duplicatePage.locator('.encounter-check'));
      await duplicatePage.route('**/api/local-runs?batch=' + run, (route) => {
        const json = structuredClone(original);
        delete json[0].claims.find((c) => c.id === flagged.id).duplicateOf;
        return route.fulfill({ json });
      });
      await duplicatePage.reload();
      await duplicatePage.getByText(/Comparison unavailable/).waitFor();
      await duplicatePage.getByText('Check duplicate evidence', { exact: true }).waitFor();
      assert.equal(await confirm.count(), 0);
    }
  } finally {
    await duplicatePage.close();
  }
  const stopped = await newPage();
  try {
    await stopped.setViewportSize({ width: 390, height: 850 });
    await stopped.route('**/api/local-runs?batch=' + run, (route) =>
      route.fulfill({
        json: [
          {
            ...original[0],
            ready: false,
            claims: original[0].claims.slice(0, 2),
            problem: 'WORKER_FAILED',
            failureStage: 'LINK_CLAIM',
          },
        ],
      }),
    );
    await stopped.goto(root + '/runs?batch=' + run);
    await stopped.getByText(/stopped while linking a receipt/).waitFor();
    await stopped.getByText(/2 of 14 submissions linked/).waitFor();
    assert.ok(await stopped.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  } finally {
    await stopped.unrouteAll({ behavior: 'wait' });
    await stopped.close();
  }

  const queue = await newPage({
    isMobile: true,
    hasTouch: true,
    viewport: { width: 390, height: 844 },
  });
  try {
    const invalid = original[0].claims.find((c) => c.scenario === 'bad-isa');
    let failure = 503;
    await queue.route('**/api/operations', (route) =>
      failure ? route.fulfill({ status: failure, json: {} }) : route.continue(),
    );
    await queue.goto(root + '/review');
    const retryQueue = () => queue.getByRole('button', { name: 'Retry', exact: true }).tap();
    await queue.getByText(/Unable to refresh claims/).waitFor();
    assert.equal(await queue.locator('tbody tr').count(), 0);
    failure = 0;
    await retryQueue();
    await queue.locator('tbody tr').first().waitFor();
    failure = 503;
    await queue.getByText(/Refresh delayed/).waitFor({ timeout: 18000 });
    assert.equal(await queue.locator('tbody tr').count(), 10);
    failure = 403;
    await retryQueue();
    await queue.getByText(/Could not verify queue access/).waitFor();
    assert.equal(await queue.locator('tbody tr').count(), 0);
    // A transport failure after denied access must never revive the old rows.
    failure = 503;
    const retryResponse = queue.waitForResponse(
      (r) => r.url().endsWith('/api/operations') && r.status() === 503,
    );
    await retryQueue();
    await retryResponse;
    await queue.getByRole('button', { name: 'Retry', exact: true }).waitFor();
    await queue.getByText(/Could not verify queue access/).waitFor();
    assert.equal(await queue.locator('tbody tr').count(), 0);
    failure = 200;
    await retryQueue();
    await queue.getByText(/Could not verify the queue records/).waitFor();
    assert.equal(await queue.locator('tbody tr').count(), 0);
    failure = 0;
    await queue.locator('tbody tr').first().waitFor({ timeout: 18000 });
    await queue.unroute('**/api/operations');
    assert.equal(await queue.locator('.task-filter').count(), 0);
    assert.equal(await queue.getByText('Work by role').count(), 0);
    assert.equal(await queue.locator('.review-home > .cards > button').count(), 4);
    assert.equal(await queue.locator('.queue-roles').count(), 0);
    const teams = queue.getByRole('combobox', { name: 'Filter by Team' });
    assert.equal(await teams.locator('option').count(), 7);
    assert.equal(await teams.inputValue(), '');
    await teams.selectOption('admin');
    const count = (await teams.locator('option:checked').innerText()).split(' · ')[1];
    await queue.getByRole('heading', { name: 'Operations ' + count, exact: true }).waitFor();
    await teams.selectOption('');
    await queue.goto(root + '/?team=admin&stage=Intake');
    await queue.getByRole('heading', { name: /Operations · Intake/ }).waitFor();
    const liveSearch = queue.getByLabel('Search claims');
    await liveSearch.pressSequentially(invalid.receipt);
    assert.equal(await liveSearch.inputValue(), invalid.receipt);
    await queue.getByLabel('Employer coverage').selectOption('Missing identity');
    await queue.locator('tbody tr').getByText('Missing identity', { exact: true }).waitFor();
    await queue.reload();
    await queue.getByLabel('Employer coverage').waitFor();
    assert.equal(await queue.getByLabel('Employer coverage').inputValue(), 'Missing identity');
    assert.equal(await queue.locator('tbody tr').count(), 1);
    assert.ok(await queue.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await checkPhonePanel(queue, queue.locator('.live-list'), 6);
    await queue.locator('tbody tr td a').first().tap();
    await queue.locator('.claim-evidence .identity > summary').waitFor();
    await queue
      .getByRole('region', { name: 'Claim responsibilities' })
      .getByText('Review rejection')
      .waitFor();
    await queue.locator('summary').filter({ hasText: 'Submissions' }).click();
    await queue.getByLabel('Employer coverage').selectOption('Missing identity');
    await queue.getByText('Submissions · 1', { exact: true }).waitFor();
    await queue.reload();
    await queue.locator('main.runs').getByRole('link', { name: 'Review queue' }).tap();
    await queue.getByLabel('Employer coverage').waitFor();
    assert.equal(await queue.getByLabel('Employer coverage').inputValue(), 'Missing identity');
    assert.equal(await queue.getByLabel('Search claims').inputValue(), invalid.receipt);
    assert.equal(await teams.inputValue(), 'admin');
    assert.equal(new URL(queue.url()).searchParams.get('stage'), 'Intake');
    await queue.getByRole('button', { name: 'Clear filters' }).tap();
    await queue.getByRole('button', { name: 'Next page' }).tap();
    await queue.locator('.live-list footer').filter({ hasText: /11–/ }).waitFor();
    const id = await queue.locator('tbody tr td a').first().innerText();
    await queue.locator('tbody tr').first().locator('td').nth(1).tap();
    await queue.locator('.flow-detail').waitFor();
    await queue
      .getByRole('navigation', { name: 'Main' })
      .getByRole('link', { name: 'Review', exact: true })
      .tap();
    const views = queue.getByRole('navigation', { name: 'Review views' });
    await views.getByRole('link', { name: 'Activity' }).tap();
    await queue.getByRole('heading', { name: 'Recent claim activity' }).waitFor();
    await views.getByRole('link', { name: 'Review queue' }).tap();
    await queue.locator('tbody tr td a').first().waitFor();
    assert.equal(await queue.locator('tbody tr td a').first().innerText(), id);
    assert.equal(new URL(queue.url()).searchParams.get('page'), '1');
  } finally {
    await queue.unrouteAll({ behavior: 'wait' });
    await queue.close();
  }
  const mode = comparison.getByLabel('Routing scenario');
  await mode.selectOption('Missing individual ID');
  await comparison.getByLabel('Proposed hold owner').selectOption('Benefits');
  const family = comparison
    .locator('details.routing-row')
    .filter({ hasText: 'Professional' })
    .first();
  await family.locator('summary').click();
  await family.getByText(/Roster matches 2 · Individual matches 0/).waitFor();
  await mode.selectOption('Overlapping contracts');
  await comparison.getByLabel('Proposed hold owner').selectOption('Pricing');
  await family.getByText(/Confirm which contract/).waitFor();
  await mode.selectOption('Mixed employers');
  await family.getByText(/Funding SYN-FA/).waitFor();
  await p.setViewportSize({ width: 390, height: 844 });
  await check();
  await p.setViewportSize({ width: 1280, height: 800 });
  assert.deepEqual(await snapshotRun(), original);
  await evidence.getByRole('link', { name: 'Professional', exact: true }).click();
  await p.locator('.op-detail').getByRole('button', { name: 'View 837', exact: true }).click();
  await p.getByText('Service lines', { exact: true }).waitFor();
  await p
    .getByRole('dialog')
    .getByRole('link', { name: 'View patient history across runs' })
    .click();
  await p.getByText('Selected claim', { exact: true }).waitFor();
  assert.equal(await p.getByRole('dialog').count(), 0);
  await p.goBack();
  await p.locator('.op-detail').getByRole('button', { name: 'View 837', exact: true }).waitFor();
  await p.getByRole('link', { name: 'Open claim', exact: true }).click();
  const claimId = new URL(p.url()).searchParams.get('claim');
  const brokenLink = await newPage();
  try {
    const json = structuredClone(original);
    const affected = json[0].claims.find((c) => c.id === claimId);
    affected.referenceIssues = ['PATIENT_LINK_MISMATCH'];
    affected.personId = null;
    delete affected.coverageLabel;
    await brokenLink.route('**/api/local-runs?batch=' + run, (route) => route.fulfill({ json }));
    await brokenLink.goto(p.url());
    await brokenLink.getByText('Check patient link', { exact: true }).first().waitFor();
    await brokenLink.locator('[data-evidence=identity] summary').filter({ hasText: 'Check patient link' }).click();
    await brokenLink.getByText(/Patient details are hidden/).waitFor();
    assert.equal(await brokenLink.locator('.claim-cost').count(), 0);
    for (const width of phoneWidths) {
      await brokenLink.setViewportSize({ width, height: 820 });
      assert.ok(
        await brokenLink.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      );
      assert.equal(
        await brokenLink
          .getByText(/Approve as priced|Propose a line change|View patient history across runs/)
          .count(),
        0,
      );
    }
  } finally {
    await brokenLink.close();
  }
  await p.setViewportSize({ width: 390, height: 850 });
  const checks = p.locator('.review-checks');
  await checks.locator('summary').click();
  await checks.getByText('Rule checks passed').waitFor();
  await checks.getByText('Eligibility and pricing', { exact: true }).click();
  const details = p.getByRole('region', { name: 'Review check details' });
  await details.getByText(/Recorded total/).waitFor();
  await details.getByText('Submitted 837').first().waitFor();
  await details.getByText('Fee schedule').first().waitFor();
  assert.equal(await details.evaluate((el) => el.closest('.next-step') === null), true);
  await button('Close claim actions').click();
  await p.locator('.local-drawer').waitFor({ state: 'detached' });
  assert.ok(await checks.evaluate((el) => el.open));
  await checkPhonePanel(p, checks);
  await checkResizing(p, checks);
  await checks.locator('summary').click();
  await costComparison(false);
  assert.deepEqual(await snapshotRun(), original);
  await p.getByText('Propose a line change', { exact: true }).click();
  const amount = p.getByLabel('Proposed payable ($)');
  await amount.fill('120.001');
  assert.ok(await button('Send to Pricing').isDisabled());
  await amount.fill('120.01');
  await p.getByText('Claim total $125.00 → $120.01').waitFor();
  assert.ok(await button('Send to Pricing').isDisabled());
  await p.getByLabel('Reason for Pricing').fill('Check the visit rate.');
  await check();
  await button('Send to Pricing').click();
  await button('Claim actions').click();
  await p.locator('.escalation-case').getByText('Payable $125.00 → $120.01').waitFor();
  assert.equal(await button('Approve as priced').count(), 0);
  await p.reload();
  await button('Claim actions').click();
  await p.getByLabel('Specialist note').fill('Keep the original visit rate.');
  await p.getByLabel(/I reviewed the claim evidence/).check();
  await button('Resolve and return to review').click();
  await p.locator('.local-drawer').waitFor({ state: 'detached' });
  await button('Claim actions').click();
  await p.locator('.case-resolution').getByText('Claim total $125.00 → $120.01').waitFor();
  await check();
  await p.setViewportSize({ width: 1280, height: 800 });
  const setAccess = async (revoked) => {
    const response = await p.request.post(api + '/api/operations', {
      headers: { 'x-synthetic-run': '1' },
      data: { action: 'access', batch: run, role: 'reviewer', revoked },
    });
    assert.equal(response.status(), 200);
  };
  await button('Approve as priced').waitFor();
  await setAccess(true);
  try {
    await button('Approve as priced').click();
    await p.getByText(/Ask an administrator to check access/).waitFor();
  } finally {
    await setAccess(false);
  }
  await p.reload();
  const writes = [];
  const countWrites = (request) => {
    if (request.method() === 'POST' && /\/api\/(local-runs|operations)$/.test(request.url()))
      writes.push(request.postDataJSON().action);
  };
  p.on('request', countWrites);
  await button('Approve as priced').waitFor();
  await p.context().setOffline(true);
  await button('Approve as priced').click();
  await p.getByText(/No request was sent/).waitFor();
  await p.context().setOffline(false);
  await p.waitForResponse((r) => r.url().includes('/api/local-runs?') && r.ok());
  assert.deepEqual(writes, []);
  await button('Approve as priced').click();
  await button('Reserve funds').waitFor();
  assert.equal(writes.length, 1);
  await p.goto(root + '/operations?tab=Payments&run=' + run);
  const reserveBatch = button('Approve and reserve batch');
  await p
    .getByText(/Ready for reservation/)
    .first()
    .waitFor();
  const failRead = (route) => route.fulfill({ status: 503 });
  await p.route('**/api/operations', failRead);
  await button('Refresh').first().click();
  await p.getByText(/Actions are paused/).waitFor();
  assert.equal(await reserveBatch.isDisabled(), true);
  await p.unroute('**/api/operations', failRead);
  await button('Refresh').first().click();
  await p.getByText(/Actions are paused/).waitFor({ state: 'hidden' });
  const loseReply = async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    const result = await route.fetch();
    assert.equal(result.status(), 200);
    await route.abort('failed');
  };
  await p.route('**/api/operations', loseReply);
  p.once('dialog', (d) => d.accept());
  await reserveBatch.click();
  await p.getByText('Result unconfirmed').waitFor();
  await p.unroute('**/api/operations', loseReply);
  assert.deepEqual(writes.slice(1), ['group']);
  p.off('request', countWrites);
  await p
    .getByText(/Reservation matched/)
    .first()
    .waitFor();
  const reservedRow = p.locator('.finance-row').filter({ has: p.locator('a[href*="' + claimId + '"]') });
  await reservedRow.getByText(/Reservation matched.*Batch [a-f0-9]{8}/i).waitFor();
  await reservedRow.locator('.finance-fields').getByText(/^Payment\s*Reserved$/).waitFor();
  await p.goto(root + '/runs?batch=' + run + '&claim=' + claimId);
  await p.locator('.claim-evidence .identity > summary').click();
  await p.getByText('Organization unassigned · MPI not linked').waitFor();
  const historyLink = p.getByRole('link', { name: 'View patient history across runs' });
  await historyLink.click();
  const selectedVisit = p.locator('.patient-registry article').first();
  await selectedVisit.getByText('Selected claim').waitFor();
  assert.ok((await selectedVisit.innerText()).includes(claimId));
  await checkPhonePanel(p, p.locator('.patient-registry'));
  const historyUrl = p.url();
  await p.goto(historyUrl.replace(claimId, claimId.slice(0, 8)));
  await p.getByText('Cannot identify a single patient for this claim.').waitFor();
  assert.equal(await p.locator('.registry-profile').count(), 0);
  await p.goto(historyUrl);
  await selectedVisit.getByRole('link', { name: 'Review claim' }).click();
  await p.waitForURL(root + '/runs?batch=' + run + '&claim=' + claimId);
  const [initiation] = await Promise.all([
    p.waitForResponse(
      (r) =>
        r.url() === root + '/api/local-runs' &&
        r.request().method() === 'POST' &&
        r.request().postDataJSON().action === 'initiate',
    ),
    button('Initiate payout').click(),
  ]);
  assert.equal(initiation.status(), 200, 'Synthetic payout initiation failed');
  await button('Record settlement').waitFor();
  const work = p.getByRole('region', { name: 'Claim responsibilities' });
  await work.getByText('Verify settlement', { exact: true }).waitFor();
  // An initiation-triggered 835 publication advances the claim revision.
  if (original[0].trigger === 'INITIATION')
    await button('Simulate matching 999').waitFor({ timeout: 45000 });
  if (original[0].trigger === 'INITIATION') {
    await work.getByText('Match 835 response', { exact: true }).waitFor();
    await p.goto(root + '/?search=' + claimId + '&team=finance&stage=Payment');
    await p.locator('tbody tr').getByText('Finance · Verify settlement').waitFor();
    await p.goto(root + '/?search=' + claimId + '&team=finance&stage=Remittance');
    await p.getByText('No matching claims.').waitFor();
    assert.equal(await p.locator('tbody tr').count(), 0);
    await p.getByLabel('Filter by Team').selectOption('admin');
    await p.locator('tbody tr').getByText('Operations · Match 835 response').waitFor();
  }
  await p.goto(root + '/operations?tab=Payments&run=' + run);
  const duplicate = crypto.randomUUID();
  const statement = [
    'trace,bankReference,amountCents',
    claimId + ',' + duplicate + ',12500',
    crypto.randomUUID() + ',' + duplicate.toUpperCase() + ',12500',
  ].join('\n');
  await p.getByLabel('Import synthetic settlement CSV').setInputFiles({
    name: 'duplicates.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(statement),
  });
  await p.getByText('Repeated reference', { exact: true }).nth(1).waitFor();
  assert.equal(await button('Record settlement').count(), 0);
  await button('Clear statement').click();
  const importRow = (trace) =>
    p.getByLabel('Import synthetic settlement CSV').setInputFiles({
      name: 'late.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(
        'trace,bankReference,amountCents\n' + trace + ',' + crypto.randomUUID() + ',12500',
      ),
    });
  await importRow(crypto.randomUUID());
  await p
    .getByText(/Keep funds reserved. Ask Finance/)
    .first()
    .waitFor();
  assert.equal(await button('Record settlement').count(), 0);
  await button('Clear statement').click();
  await button('Generate sample statement').click();
  await p.getByText('Matched', { exact: true }).waitFor();
  p.once('dialog', (d) => d.accept());
  const [settlement] = await Promise.all([
    p.waitForResponse(
      (r) =>
        r.url() === root + '/api/local-runs' &&
        r.request().method() === 'POST' &&
        r.request().postDataJSON().action === 'settle',
    ),
    button('Record settlement').click(),
  ]);
  assert.ok(settlement.ok(), 'Settlement request failed with HTTP ' + settlement.status());
  await p.getByText('Already posted', { exact: true }).waitFor();
  await importRow(claimId);
  await p.getByText('Conflicting settlement', { exact: true }).waitFor();
  assert.equal(await button('Record settlement').count(), 0);
  const pilotUrl = root + '/operations?tab=Tests&run=' + run;
  await p.goto(pilotUrl);
  await evidence.getByText('Await 835 response', { exact: true }).waitFor({ timeout: 65000 });
  const paidReport = await downloadEvidence();
  const paid = paidReport.scenarios.find((s) => s.scenario === 'professional');
  assert.equal(paidReport.approvals, 1);
  assert.equal(paidReport.reconciled, 0);
  assert.equal(paid.payableCents, 12500);
  assert.equal(paid.payment, 'SETTLED');
  assert.equal(paid.remittance, 'SENT');
  assert.equal(paid.next, 'Await 835 response');
  // The specialist retained the original price, but this is no longer a clean baseline.
  assert.deepEqual(paidReport.pilotReviews, reviews);
  assert.equal(paidReport.manualRemittance.cases[0].status, 'Check evidence');
  await manual.getByText(/Escalation history/).waitFor();
  assert.deepEqual(paidReport.manualRemittance.cases[0].comparison.map((row) => row.observedCents),
    [30000, 17500, 12500, 12500, 12500]);
  await p.goto(root + '/runs?batch=' + run + '&claim=' + claimId);
  await p.locator('summary').filter({ hasText: 'Files and history' }).first().click();
  await p.locator('summary').filter({ hasText: 'Review 835' }).first().click();
  const match = p.getByRole('region', { name: 'Claim and remittance match' });
  const linkedClaim = original[0].claims.find((c) => c.id === claimId);
  await match.getByText('Claims patient ID · ' + linkedClaim.personId).waitFor();
  await match.getByText('Claim ID and 835 trace · ' + claimId).waitFor();
  assert.equal(
    await match
      .getByRole('link', { name: 'View patient history across runs' })
      .getAttribute('href'),
    '/operations?tab=Patients&fromClaim=' + claimId,
  );
  await checkPhonePanel(p, match);
  await match.getByRole('link', { name: 'Open original 837' }).click();
  const receiptDialog = p.getByRole('dialog');
  await receiptDialog.getByText(claimId, { exact: true }).waitFor();
  await receiptDialog.getByText(linkedClaim.personId, { exact: true }).waitFor();
  await p.keyboard.press('Escape');
  await p.goto(pilotUrl);
  const detailPath = '**/api/local-runs?batch=' + run;
  // Change only the browser response. Preserve durable settlement and remittance evidence.
  const replyReceipt = crypto.randomUUID();
  await p.route(detailPath, async (route) => {
    const response = await route.fetch();
    const json = await response.json();
    const claim = json[0].claims.find((c) => c.id === claimId);
    claim.pendingReply = {
      documentId: claim.documents.find((d) => d.kind === '835').id,
      response: '999_REJECTED', receiptId: replyReceipt,
    };
    await route.fulfill({ response, json });
  });
  try {
    await p.reload();
    const next = 'Operations · Confirm archived 999 rejection';
    await evidence.getByText(next, { exact: true }).waitFor();
    const pending = await downloadEvidence();
    assert.equal(pending.scenarios.find((s) => s.scenario === 'professional').next, next);
    assert.equal(pending.reconciled, 0);
    assert.ok(!JSON.stringify(pending).includes(replyReceipt));
    await checkPhonePanel(p, evidence);
  } finally {
    await p.unroute(detailPath);
  }
  await p.route(detailPath, async (route) => {
    assert.equal(route.request().method(), 'GET');
    const response = await route.fetch();
    const json = await response.json();
    const claim = json[0].claims.find((c) => c.id === claimId);
    claim.bankIssue = true;
    claim.responseIssue = true;
    await route.fulfill({ response, json });
  });
  try {
    await p.reload();
    await evidence.getByText('Check bank evidence · Verify the 835 response').waitFor();
    const exception = (await downloadEvidence()).scenarios.find(
      (s) => s.scenario === 'professional',
    );
    assert.equal(exception.baseline, 'Passed');
    assert.deepEqual(exception.issues, ['Check bank evidence', 'Verify the 835 response']);
    assert.equal(exception.next, exception.issues.join(' · '));
  } finally {
    await p.unroute(detailPath);
  }
  await p.reload();
  await evidence.getByText('Await 835 response', { exact: true }).waitFor();
  assert.deepEqual((await downloadEvidence()).scenarios, paidReport.scenarios);
  console.log(
    'Pilot handoff verified settlement, outstanding 835 response and isolated evidence errors.',
  );
  await tab('Exceptions');
  await p.getByRole('button', { name: /^Reviewer ·/ }).click();
  assert.equal(new URL(p.url()).searchParams.get('team'), 'Reviewer');
  await tab('Files');
  const mixed = p.getByRole('region', { name: 'Mixed 837 rehearsal' });
  const beforeMixed = await snapshotRun();
  await mixed.getByText('Explore a mixed 837 file', { exact: false }).click();
  const counts = mixed.getByRole('status');
  await counts.getByText('1 routed · 2 held').waitFor();
  for (const name of ['Claim A', 'Claim B', 'Claim C'])
    await mixed.getByText(name, { exact: false }).first().click();
  await mixed.getByText('Line 2 · LAB', { exact: false }).waitFor();
  await checkPhonePanel(p, mixed);
  const desktop = p.viewportSize();
  for (const width of phoneWidths) {
    await p.setViewportSize({ width, height: 760 });
    const benefits = mixed.getByRole('region', { name: 'Benefits evidence' });
    const pricing = mixed.getByRole('region', { name: 'Pricing evidence' });
    const enrollment = benefits.getByLabel('Sample enrollment');
    const contract = pricing.getByLabel('Sample contract');
    assert.equal(await enrollment.inputValue(), '');
    assert.equal(await contract.inputValue(), '');
    for (const sample of ['expired', 'overlap']) {
      await enrollment.selectOption(sample);
      await contract.selectOption(sample);
      await benefits.getByText(sample === 'expired' ? /No individual match/ : /Two enrollments/).waitFor();
      await pricing.getByText(sample === 'expired' ? /No contract covers/ : /Two contracts/).waitFor();
      assert.equal(await mixed.getByRole('button', { name: /^Confirm/ }).count(), 0);
      await counts.getByText(/\$900\.00 on hold/).waitFor();
    }
    await enrollment.selectOption('verified');
    await benefits.getByText(/SYN-C0 · SYN-V0/).waitFor();
    await counts.getByText('1 routed · 2 held').waitFor();
    await benefits.getByRole('button', { name: 'Confirm individual match' }).click();
    await counts.getByText('2 routed · 1 held').waitFor();
    await counts.getByText(/\$600\.00 on hold/).waitFor();
    await pricing.getByText(/Two contracts/).waitFor();
    await contract.selectOption('verified');
    await pricing.getByText(/SYN-C2 · SYN-V2/).waitFor();
    await counts.getByText('2 routed · 1 held').waitFor();
    await checkPhonePanel(p, mixed);
    await pricing.getByRole('button', { name: 'Confirm location contract' }).click();
    await counts.getByText('3 routed · 0 held').waitFor();
    await mixed.getByText(/Benefits verified the individual ID/).waitFor();
    await mixed.getByText(/Pricing verified the location/).waitFor();
    assert.equal(await mixed.getByText(/Routed · SYN-V/).count(), 3);
    await mixed.getByRole('button', { name: 'Restore hold' }).first().click();
    await mixed.getByRole('button', { name: 'Restore hold' }).click();
    await counts.getByText('1 routed · 2 held').waitFor();
  }
  await p.setViewportSize(desktop);
  assert.deepEqual(await snapshotRun(), beforeMixed);
  await mixed.getByText('Explore a mixed 837 file', { exact: false }).click();

  await p.getByLabel('Search across runs').fill(claimId);
  await p
    .getByRole('button', { name: /professional ·/ })
    .first()
    .click();
  await p.getByText('Archive and outbound files', { exact: true }).waitFor();
  await p.locator('summary').filter({ hasText: '277CA' }).first().click();
  const intakeResponses = p.getByRole('region', { name: 'Intake responses' });
  await intakeResponses
    .getByText('The claim entered processing. Payment still requires approval.')
    .waitFor();
  await intakeResponses.locator('details[open]').getByText('SHA-256', { exact: true }).waitFor();
  assert.equal(await intakeResponses.locator('pre').count(), 0);
  await check();
  await tab('Claims');
  for (const [code, title, phrase] of [
    ['EXACT_DUPLICATE', 'Duplicate', 'exact duplicate'],
    ['REUSED_CONTROL', 'Control number reused', 'ISA13'],
    ['POTENTIAL_DUPLICATE', 'Possible duplicate', 'separate'],
  ]) {
    await p.getByLabel('Search across runs').fill(code);
    const badge = p.getByRole('button', { name: title, exact: true }).first();
    await badge.waitFor();
    assert.equal(
      await badge.evaluate((el) => el.classList.contains('critical')),
      code !== 'POTENTIAL_DUPLICATE',
    );
    await badge.click();
    const dialog = p.getByRole('dialog', { name: 'Review reason' });
    assert.ok((await dialog.innerText()).includes(phrase));
    assert.equal(await dialog.locator('code').first().innerText(), code);
    await button('Close').click();
  }
  await tab('Employers');
  const groupCode = 'SYN-LAB-' + run.slice(0, 8).toUpperCase();
  const field = p.getByLabel('Group code', { exact: true });
  await p.getByText('Register a group', { exact: true }).waitFor();
  if (!(await field.isVisible())) await p.getByText('Register a group', { exact: true }).click();
  const checkOfflineSave = async (label, path) => {
    const posts = [];
    const count = (req) => {
      if (req.method() === 'POST' && req.url().endsWith(path)) posts.push(req.url());
    };
    p.on('request', count);
    try {
      await p.context().setOffline(true);
      await p.waitForFunction(() => !navigator.onLine);
      await button(label).click();
      await p.getByText(/No request was sent/).waitFor({ timeout: 5000 });
      await p.context().setOffline(false);
      await p.waitForFunction(() => navigator.onLine);
      assert.ok(await p.evaluate(async () => (await fetch('/api/operator')).ok));
      assert.deepEqual(posts, []);
      const [saved] = await Promise.all([
        p.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith(path)),
        button(label).click(),
      ]);
      assert.equal(saved.status(), 200);
      assert.equal(posts.length, 1);
    } finally {
      p.off('request', count);
      await p.context().setOffline(false);
    }
  };
  await field.fill(groupCode);
  await checkOfflineSave('Register employer', '/api/operations');
  await p.getByRole('heading', { name: 'Group history · ' + groupCode }).waitFor();
  const setup = p.getByRole('region', { name: 'Employer setup check' });
  const proposed = setup.getByLabel('Proposed reporting group');
  await setup.getByText('Add a plan route covering this date.').waitFor();
  await proposed.selectOption(groupCode);
  await button('Add route').click();
  await button('Add coverage').waitFor();
  await setup
    .getByRole('status')
    .getByText('Add member coverage for each active plan.', { exact: true })
    .waitFor();
  const employerSetupUrl = p.url();
  await p.goto(root + '/operations?tab=Patients&fromClaim=' + claimId);
  const guide = p.getByRole('region', { name: 'Patient setup' });
  await button('Setup guide').click();
  await guide.getByLabel('Employer group').selectOption(groupCode);
  await guide.getByRole('combobox', { name: 'Plan', exact: true }).selectOption('SYN-BASIC');
  await guide.getByLabel('Eligibility ID').fill('SYN-FAMILY');
  await guide.getByLabel('Individual ID').fill('SYN-IND-0');
  await guide.getByLabel('Effective from').fill('2026-01-01');
  await guide.getByLabel('Effective through').fill('2027-01-01');
  await button('Check plan and dates').click();
  await guide.getByText(/No continuous route/).waitFor();
  await guide.getByLabel('Effective through').fill('2026-12-31');
  await button('Check plan and dates').click();
  await guide.getByRole('checkbox').waitFor();
  assert.ok(await button('Save enrollment').isDisabled());
  await guide.getByRole('checkbox').check();
  await guide.getByRole('button', { name: 'Back' }).click();
  await p.setViewportSize({ width: 390, height: 844 });
  await check();
  await button('Check plan and dates').click();
  assert.ok(await button('Save enrollment').isDisabled());
  await guide.getByRole('checkbox').check();
  await button('Save enrollment').click();
  await p.getByText(groupCode + ' · SYN-BASIC', { exact: true }).waitFor();
  assert.equal(await button('Setup guide').count(), 0);
  await p.setViewportSize({ width: 1280, height: 800 });
  await p.goto(employerSetupUrl);
  await p.getByLabel('Selected employer').selectOption(groupCode);
  await proposed.selectOption(groupCode);
  await p.getByLabel('Claims person').selectOption(original[0].claims.find((c) => c.id === claimId).personId);
  await p.getByText('Coverage added', { exact: true }).waitFor();
  await setup.getByText('Sample setup checks passed').waitFor();
  await setup.getByLabel('Required plan and site').selectOption('SYN-BASIC · SYN-X · SYN-NORTH');
  const requiredForm = setup.getByLabel('Required claim type');
  await requiredForm.selectOption('HB_OUTPATIENT');
  await setup.getByText(/Claim comparison is off/).waitFor();
  assert.equal(await setup.getByText('Sample setup checks passed').count(), 0);
  await checkPhonePanel(p, setup);
  await requiredForm.selectOption('');
  await setup.getByText('Sample setup checks passed').waitFor();
  const through = setup.getByLabel('Check through');
  await through.fill('2027-01-03');
  await setup.getByText('2027-01-01 through 2027-01-03', { exact: true }).waitFor();
  await setup.getByText('Add a dated route for the required plan and site.').waitFor();
  await checkPhonePanel(p, setup);
  await through.fill('2025-12-31');
  await setup.getByRole('alert').waitFor();
  assert.equal(await setup.getByRole('status').count(), 0);
  await through.fill('');
  await setup.getByLabel('Setup service date').fill('2027-01-01');
  await setup.getByText('Add a plan route covering this date.').waitFor();
  await checkPhonePanel(p, setup);
  await button('Add coverage').click();
  await p.getByText(/Save conflict/).waitFor();
  await p.reload();
  await p.getByLabel('Selected employer').selectOption(groupCode);
  await p.getByText('Coverage added', { exact: true }).waitFor();
  assert.equal(await p.getByText('Coverage added', { exact: true }).count(), 1);
  const enrollment = p.getByRole('region', { name: 'Enrollment history' });
  const memberId = original[0].claims.find((c) => c.id === claimId).personId;
  await enrollment.getByLabel('Enrollment member').selectOption(memberId);
  await enrollment.getByLabel('First service date').fill('2026-12-31');
  await enrollment.getByLabel('Second service date').fill('2027-01-01');
  const attribution = enrollment.getByRole('status');
  await attribution.getByText('Combined claim · No coverage').waitFor();
  const laterGroup = groupCode + '-NEXT';
  if (!(await field.isVisible())) await p.getByText('Register a group', { exact: true }).click();
  await field.fill(laterGroup);
  await button('Register employer').click();
  await p.getByRole('heading', { name: 'Group history · ' + laterGroup }).waitFor();
  for (const action of ['Add route', 'Add coverage']) {
    const form = p.locator('form').filter({ has: button(action) });
    await form.getByLabel('Effective from').fill('2027-01-01');
    await form.getByLabel('Effective through').fill('2027-12-31');
    if (action === 'Add coverage') await form.getByLabel('Claims person').selectOption(memberId);
    else {
      await form.getByLabel('Claim comparison').selectOption('PB');
      await form.getByLabel('Provider network version').fill('SYN-NET');
      await form.getByRole('checkbox').check();
    }
    await button(action).click();
  }
  await attribution.getByText('Combined claim · Group or plan changed').waitFor();
  assert.equal(await proposed.inputValue(), '');
  await setup.getByLabel('Setup service date').fill('2027-01-01');
  await proposed.selectOption(groupCode);
  await setup.getByText('Match the proposed reporting group to this employer.').waitFor();
  await proposed.selectOption(laterGroup);
  await setup.getByText('Sample setup checks passed').waitFor();
  await setup.getByLabel('Required plan and site').selectOption('SYN-BASIC · SYN-X · SYN-NORTH');
  await requiredForm.selectOption('HB_OUTPATIENT');
  await setup.getByLabel('Required provider network').selectOption('SYN-NET');
  await setup.getByText(/This site excludes/).waitFor();
  await checkPhonePanel(p, setup);
  await requiredForm.selectOption('PB');
  await setup.getByText('Claim comparison setup verified').waitFor();
  await attribution.getByText(groupCode + ' · SYN-BASIC', { exact: true }).waitFor();
  await attribution.getByText(laterGroup + ' · SYN-BASIC', { exact: true }).waitFor();
  await checkPhonePanel(p, enrollment);
  await p.getByLabel('Selected employer').selectOption(groupCode);
  // Wait for the worker's asynchronous 835 before checking read-only routing.
  const deadline = Date.now() + 60000;
  let beforeRoute = await snapshotRun();
  while (beforeRoute[0].claims.find((c) => c.id === claimId)?.remit !== 'SENT') {
    assert.ok(Date.now() < deadline, 'Expected synthetic 835 publication before comparison');
    await new Promise((resolve) => setTimeout(resolve, 500));
    beforeRoute = await snapshotRun();
  }
  await p.getByLabel('Select run', { exact: true }).selectOption(run);
  await p.getByLabel('Recorded submission').selectOption(claimId);
  await p.getByLabel('Test service location').selectOption('SYN-X · SYN-NORTH');
  await p.getByText('Proposed schedule SYN-V1 · Funding SYN-FA').waitFor();
  const disputed = await newPage();
  try {
    const json = structuredClone(beforeRoute);
    json[0].claims.find((c) => c.id === claimId).referenceIssues = ['PATIENT_LINK_MISMATCH'];
    await disputed.route(detailPath, (route) => route.fulfill({ json }));
    await disputed.goto(root + '/operations?tab=Employers&run=' + run);
    await disputed.getByLabel('Selected employer').selectOption(groupCode);
    await disputed.getByLabel('Recorded submission').selectOption(claimId);
    await disputed.getByLabel('Test service location').selectOption('SYN-X · SYN-NORTH');
    await disputed.getByText('Operations review · Check patient link').waitFor();
    assert.equal(await disputed.getByText(/Proposed schedule SYN-V1/).count(), 0);
    await checkPhonePanel(disputed, disputed.locator('.panel').filter({
      has: disputed.getByRole('heading', { name: 'Check a recorded claim' }),
    }));
  } finally {
    await disputed.close();
  }
  await p
    .getByLabel('Recorded submission')
    .selectOption(original[0].claims.find((c) => c.scenario === 'facility').id);
  await p.getByText('Benefits review · No active enrollment').waitFor();
  assert.equal(await p.getByText('Proposed schedule SYN-V1 · Funding SYN-FA').count(), 0);
  await p.getByLabel('Selected employer').selectOption(laterGroup);
  await p.getByLabel('Recorded submission').selectOption(claimId);
  await p.getByLabel('Test service location').selectOption('SYN-X · SYN-NORTH');
  await p.getByText('Benefits review · Different employer').waitFor();
  assert.deepEqual(await snapshotRun(), beforeRoute);
  const routePanel = p
    .locator('section.panel')
    .filter({ has: p.getByRole('heading', { name: 'Check a recorded claim' }) });
  await checkPhonePanel(p, routePanel);
  assert.equal(await p.getByText(/Proposed schedule/).count(), 0);
  const addVersion = async (start, end, schedule, count) => {
    const form = p.locator('form').filter({ has: button('Add route') });
    await form.getByLabel('Effective from').fill(start);
    await form.getByLabel('Effective through').fill(end);
    await form.getByLabel('Schedule version').fill(schedule);
    await form.getByLabel('Claim comparison').selectOption('PB');
    await form.getByLabel('Provider network version').fill('SYN-NET');
    await form.getByRole('checkbox').check();
    await button('Add route').click();
    await p
      .getByText('Route added', { exact: true })
      .nth(count - 1)
      .waitFor();
  };
  await addVersion('2026-01-01', '2026-06-30', 'SYN-V1', 2);
  await addVersion('2026-07-02', '2026-12-31', 'SYN-V2', 3);
  const enrollmentForm = p.locator('form').filter({ has: button('Add coverage') });
  await enrollmentForm.getByLabel('Effective from').fill('2026-01-01');
  await enrollmentForm.getByLabel('Effective through').fill('2026-12-31');
  await enrollmentForm.getByLabel('Claims person').selectOption(memberId);
  await button('Add coverage').click();
  await p.getByText(/Check the plan and location on 2026-07-01/).waitFor();
  const incomplete = await p.request.post(root + '/api/operations', {
    headers: { 'x-synthetic-run': '1' },
    data: {
      action: 'add_coverage',
      group: laterGroup,
      revision: 5,
      plan: 'SYN-BASIC',
      personId: memberId,
      individual: 'SYN-IND-0',
      eligibilityId: 'SYN-FAMILY',
      start: '2026-01-01',
      end: '2026-12-31',
    },
  });
  assert.equal(incomplete.status(), 409);
  assert.equal(await p.getByText('Coverage added', { exact: true }).count(), 1);
  await addVersion('2026-07-01', '2026-07-01', 'SYN-V1', 4);
  await button('Add coverage').click();
  await p.getByText('Coverage added', { exact: true }).nth(1).waitFor();
  await p.getByText('Benefits review · Overlapping coverage').waitFor();
  await setup.getByLabel('Setup service date').fill('2026-07-01');
  await through.fill('2026-07-02');
  await proposed.selectOption(laterGroup);
  await setup.getByLabel('Required plan and site').selectOption('SYN-BASIC · SYN-X · SYN-NORTH');
  await requiredForm.selectOption('PB');
  const changedSchedule = setup.getByText(/The fee schedule changed/);
  await changedSchedule.waitFor();
  await changedSchedule.getByText('SYN-V1 → SYN-V2').waitFor();
  await checkPhonePanel(p, setup);
  if (process.env.SETUP_SHOTS) {
    const prior = p.viewportSize();
    for (const width of [390, 1440]) {
      await p.setViewportSize({ width, height: 900 });
      await setup.screenshot({ path: process.env.SETUP_SHOTS + width + '.png' });
    }
    await p.setViewportSize(prior);
  }
  await setup.getByLabel('Setup service date').fill('2026-07-02');
  await changedSchedule.waitFor({ state: 'hidden' });
  await p.getByLabel('Selected employer').selectOption(groupCode);
  await p.getByLabel('Recorded submission').selectOption(claimId);
  await p.getByLabel('Test service location').selectOption('SYN-X · SYN-NORTH');
  await p.getByText('Benefits review · Overlapping coverage').waitFor();
  assert.equal(await p.getByText(/Proposed schedule/).count(), 0);
  await checkPhonePanel(p, routePanel);
  await setup
    .getByRole('status')
    .getByText('Review overlapping terms in Enrollment history.', { exact: true })
    .waitFor();
  // The new coverage changes only the derived label for this person.
  const expectedOverlap = structuredClone(beforeRoute);
  for (const c of expectedOverlap[0].claims) {
    if (c.personId === memberId && c.coverageLabel === groupCode)
      c.coverageLabel = 'Overlapping coverage';
  }
  assert.equal(
    expectedOverlap[0].claims.find((c) => c.id === claimId).coverageLabel,
    'Overlapping coverage',
  );
  assert.deepEqual(await snapshotRun(), expectedOverlap);
  await tab('Patients');
  const registryPanel = p.getByRole('region', { name: 'Claims patient registry' });
  await registryPanel.getByLabel('Find a patient or claim').fill(claimId);
  await registryPanel.getByText(memberId, { exact: true }).waitFor();
  await registryPanel
    .getByText(groupCode + ' · SYN-BASIC', { exact: true })
    .first()
    .waitFor();
  const target = registryPanel.getByRole('link', { name: 'Review claim' });
  await target.waitFor();
  assert.equal(await target.getAttribute('href'), '/runs?batch=' + run + '&claim=' + claimId);
  await checkPhonePanel(p, registryPanel);
  await p.setViewportSize({ width: 390, height: 844 });
  await check();
  await p.setViewportSize({ width: 1280, height: 800 });
  await tab('Reports');
  await p.getByRole('button', { name: 'Download daily CSV' }).waitFor();
  const filters = p.locator('.daily-filters');
  await filters.getByLabel('Claim form').selectOption('837P');
  await filters.getByLabel('Date basis').selectOption('service');
  const [pdf] = await Promise.all([
    p.waitForEvent('download'),
    p.getByRole('button',{name:'Download daily PDF'}).click(),
  ]);
  assert.equal((await readFile(await pdf.path())).subarray(0,5).toString(),'%PDF-');
  for (const width of [1280,320]) {
    await p.setViewportSize({width,height:800});
    await checkPhonePanel(p, filters);
    if (process.env.REPORT_SHOTS) await filters.locator('..').screenshot({path:'/private/tmp/daily-'+width+'.png'});
  }
  await p.setViewportSize({width:1280,height:800});
  await filters.getByLabel('Claim form').selectOption('');
  await filters.getByLabel('Date basis').selectOption('');
  const recorded = p.getByRole('region', { name: 'Registered group payments' });
  await recorded.getByLabel('Payment report run').selectOption(run);
  await recorded.getByText('Payment events verified · $125.00 net').waitFor();
  await p.getByLabel('Received from').fill('2099-01-01');
  await p.getByText('No matching receipts.', { exact: true }).waitFor();
  await tab('Audit');
  await p.getByLabel('Search audit history').fill(claimId);
  await button('Search events').click();
  await p
    .getByRole('link', { name: 'Claim ' + claimId.slice(0, 8) })
    .first()
    .waitFor();
  await tab('Reference data');
  await p.getByText(/Proposed fee schedules/).click();
  await p.getByLabel('Open private schedule').setInputFiles({
    name: 'test.json',
    mimeType: 'application/json',
    buffer: Buffer.from(
      JSON.stringify({
        format: 'schedule-review-v1',
        sources: ['0'.repeat(64), '1'.repeat(64)],
        rows: [
          {
            section: 'Professional',
            sheet: 'Sample',
            row: 2,
            fields: ['00123', 'TC', 'Synthetic service', '10.005', '15.25'],
            flags: ['Rounding policy needed'],
          },
          {
            section: 'ASP',
            sheet: 'ASP',
            row: 8,
            fields: ['TEST1', 'Synthetic error', '#VALUE!'],
            flags: ['Excel error'],
          },
        ],
      }),
    ),
  });
  await p.getByText('Compare with an earlier proposal').click();
  await p.getByLabel('Open earlier schedule').setInputFiles({
    name: 'earlier.json',
    mimeType: 'application/json',
    buffer: Buffer.from(
      JSON.stringify({
        format: 'schedule-review-v1',
        sources: ['2'.repeat(64), '3'.repeat(64)],
        rows: [
          {
            section: 'Professional',
            sheet: 'Earlier',
            row: 25,
            fields: ['00123', 'TC', 'Earlier service', '10', '15'],
            flags: [],
          },
        ],
      }),
    ),
  });
  await p.getByLabel('Schedule change type').selectOption('Changed');
  await p.getByText(/Earlier service/).waitFor();
  await button('Test proposed row 2').click();
  const simulator = p.getByRole('region', { name: 'Private rate simulator' });
  await simulator.getByLabel('Sample units').fill('3');
  await simulator.getByText('$30.03', { exact: true }).waitFor();
  await simulator.getByText('$30.02', { exact: true }).waitFor();
  await simulator.getByLabel(/Expected allowance/).fill('30.02');
  await simulator.getByText(/Matches only when rounding the line total/).waitFor();
  await simulator.getByLabel('Rate column').selectOption('Facility');
  await simulator.getByText(/Expected amount differs/).waitFor();
  await button('Clear comparison').click();
  assert.equal(await p.getByText(/Earlier service/).count(), 0);
  assert.equal(await simulator.getByText('$45.75', { exact: true }).count(), 2);
  await simulator.getByLabel('Procedure modifier').fill('');
  await simulator.getByText(/No fallback rate/).waitFor();
  await p.getByLabel('Filter schedule').selectOption('Excel error');
  await p.getByText(/Synthetic error/).waitFor();
  await button('Test row 8').click();
  await simulator.getByText(/Review required.*Excel error/).waitFor();
  await button('Clear schedule').click();
  assert.equal(await simulator.count(), 0);
  assert.equal(await p.getByText(/Synthetic error/).count(), 0);
  await p.getByLabel('Draft version').fill(groupCode);
  await checkOfflineSave('Save test version', '/api/local-references');
  await p.getByText('Saved. Use Run saved version to test it.').waitFor();
  console.log('Employer and reference drafts required a fresh save after reconnect.');
  await p.getByLabel('Find a record').fill('VISIT');
  assert.equal(await p.locator('.ops tbody tr').count(), 2);
  await p.getByRole('button', { name: /Members ·/ }).click();
  await p.getByLabel('Find a record').fill('SYN-M0');
  await p.getByLabel('Service date', { exact: true }).fill('2027-01-01');
  await p.getByText('Outside period', { exact: true }).waitFor();
  await p
    .getByLabel('Import Members CSV')
    .setInputFiles({ name: 'bad.csv', mimeType: 'text/csv', buffer: Buffer.from('invalid') });
  await p.getByText(/draft was not changed/).waitFor();
  await tab('Settings');
  await button('Integration routes').click();
  await p.getByRole('button', { name: /837 claims/ }).click();
  await p.getByLabel('Connection type').selectOption('SFTP');
  await p.getByLabel('Directory', { exact: true }).fill('rez-claims-demo/../');
  assert.ok(await button('Save profile').isDisabled());
  await p.getByLabel('Directory', { exact: true }).fill('rez-claims-demo/demo/inbound/');
  assert.ok(await button('Save profile').isEnabled());
  assert.equal(
    (
      await Promise.all([
        p.waitForResponse((r) => r.url() === root + '/api/route-check'),
        button('Test synthetic route').click(),
      ])
    )[0].status(),
    200,
    'Synthetic route check failed',
  );
  await p.getByText(/Verified temporary SSH keys/).waitFor();
  await p.getByRole('button', { name: /ACH instructions/ }).click();
  assert.equal(
    (
      await Promise.all([
        p.waitForResponse((r) => r.url() === root + '/api/route-check'),
        button('Test synthetic route').click(),
      ])
    )[0].status(),
    200,
    'Synthetic route check failed',
  );
  await p.getByText(/Confirmed a simulated/).waitFor();
  assert.equal(await p.getByLabel('Connection type').inputValue(), 'Bank API');
  await button('Reset changes').click();
  await tab('Benefits');
  await button('Benefit comparison').click();
  const standard = p.getByRole('region', { name: 'Standard example' });
  const high = p.getByRole('region', { name: 'High deductible example' });
  await standard.getByText('Member $960.00', { exact: true }).waitFor();
  await high.getByText('Member $2,000.00', { exact: true }).waitFor();
  await button('Try same-day services').click();
  const sameDay = standard.getByRole('region', { name: 'Same-day comparison' });
  await sameDay.getByText('$520.00 → $200.00', { exact: true }).waitFor();
  await sameDay.getByText('$440.00 → $760.00', { exact: true }).waitFor();
  await standard.getByText('Member $960.00', { exact: true }).waitFor();
  await checkPhonePanel(p, standard);
  await button('Replay SYN-2').click();
  assert.equal(await sameDay.locator('.same-day-service').count(), 2);
  await button('Reverse SYN-2').click();
  assert.equal(await sameDay.count(), 0);
  await button('Reset examples').click();
  await button('Try year rollover').click();
  const opening = p.getByLabel('Opening balances');
  await standard.getByRole('alert').getByText('2027 · SYN-3', { exact: true }).waitFor();
  await checkPhonePanel(p, standard);
  await opening.selectOption('Missing 2026');
  await high.getByRole('alert').getByText('2026 · SYN-1, SYN-2', { exact: true }).waitFor();
  assert.equal(await standard.locator('progress').count(), 0);
  await opening.selectOption('Available');
  await standard.getByText('Member $1,460.00', { exact: true }).waitFor();
  await high.getByText('Member $2,500.00', { exact: true }).waitFor();
  await button('Reset examples').click();
  await p.getByText('Adjust opening balances', { exact: true }).click();
  const credit = p.getByLabel('2026 Subscriber credit ($)');
  const changed = standard.getByRole('region', { name: 'Opening balance comparison' });
  await credit.fill('800.00');
  await changed.getByText('Member −$160.00 · Plan +$160.00').waitFor();
  await changed.getByText('Member $520.00 → $360.00').waitFor();
  await high.getByText('Service amounts are unchanged.').waitFor();
  await checkPhonePanel(p, standard);
  await credit.fill('1000.01');
  await standard.getByRole('alert').waitFor();
  assert.equal(await changed.count(), 0);
  await high.getByText('Service amounts are unchanged.').waitFor();
  await credit.fill('');
  await high.getByRole('alert').waitFor();
  await button('Restore sample credits').click();
  await standard.getByText('Member $960.00', { exact: true }).waitFor();
  await p.getByText('Adjust opening balances', { exact: true }).click();
  const baseHigh = await high.innerText();
  await p.getByLabel('High deductible HSA indicator').selectOption('Absent');
  assert.equal(await high.innerText(), baseHigh);
  const impact = standard.getByRole('region', { name: 'Latest benefit change' });
  await button('Add sample service').click();
  await impact.getByText('Member +$100.00 · Plan +$400.00').waitFor();
  await impact.getByText('Member $520.00 → $200.00').waitFor();
  await impact.getByText('SYN-1 · Subscriber · Recalculated').waitFor();
  await high.getByText('Member +$500.00 · Plan $0.00').waitFor();
  await checkPhonePanel(p, standard);
  await button('Reverse SYN-3').click();
  await impact.getByText('Member −$100.00 · Plan −$400.00').waitFor();
  await impact.getByText('Member $200.00 → $520.00').waitFor();
  await checkPhonePanel(p, standard);
  await button('Reset examples').click();
  assert.equal(await impact.count(), 0);
  await button('Replay SYN-1').click();
  await impact.getByText(/Replay ignored/).waitFor();
  await standard.getByText(/Replays ignored · 1/).waitFor();
  await button('Reverse SYN-1').click();
  await standard.getByText('Member $760.00', { exact: true }).waitFor();
  await impact.getByText('Subscriber $1,000.00 → $600.00').waitFor();
  await impact.getByText('Dependent $500.00 → $900.00').waitFor();
  await impact.getByText('Family $1,500.00 → $1,500.00').waitFor();
  await checkPhonePanel(p, standard);
  if (process.env.BENEFIT_SHOTS)
    for (const width of [1440, 390]) {
      await p.setViewportSize({width, height:900});
      await impact.screenshot({path: process.env.BENEFIT_SHOTS + width + '.png'});
    }
  await p.getByLabel('Benefit service date').fill('2027-01-01');
  await button('Add sample service').click();
  await standard.getByText('Member $1,260.00', { exact: true }).waitFor();
  await impact.getByText('2027 closing deductible credits').waitFor();
  assert.equal(await impact.getByText('2026 closing deductible credits').count(), 0);
  await p.getByLabel('Opening balances').selectOption('Missing');
  await standard.getByRole('alert').waitFor();
  assert.equal(await standard.locator('progress').count(), 0);
  assert.equal(await impact.count(), 0);
  await button('Reset examples').click();
  await standard.getByText('Member $960.00', { exact: true }).waitFor();
  for (const width of [1280, ...phoneWidths]) {
    await p.setViewportSize({ width, height: 850 });
    for (const name of [
      'Overview',
      'Claims',
      'Patients',
      'Files',
      'Exceptions',
      'Payments',
      'Reports',
      'Audit',
      'Reference data',
      'Access',
      'Tests',
      'Benefits',
      'Employers',
      'Settings',
    ]) {
      await tab(name);
      await p.locator('.ops .panel').first().waitFor();
      if (name === 'Reports')
        await p
          .getByText(/Payment events verified/)
          .first()
          .waitFor();
      if (width <= 740) {
        const picker = p.getByLabel('Operations section');
        assert.equal(await picker.inputValue(), name);
        assert.ok(
          await picker.evaluate(
            (el) =>
              el.getBoundingClientRect().height >= 44 &&
              el.getBoundingClientRect().right <= innerWidth,
          ),
        );
      }
      await check();
    }
  }
  for (const [scenario, expected] of [
    ['unknown-provider', 'Provider'],
    ['below-rate', '$125.00 per unit'],
    ['zero-pay', '$0.00 calculated'],
    ['multi-line', 'Line 2'],
  ]) {
    const row = original[0].claims.find((c) => c.scenario === scenario);
    await p.goto(root + '/runs?batch=' + run + '&claim=' + row.id);
    // Clean claims expose the same line evidence directly without an investigation.
    const clean = scenario === 'multi-line';
    const evidence = clean ? p.locator('.claim-evidence .rates') : plan.locator('.ai-evidence');
    if (clean) {
      await evidence.locator('> summary').click();
    } else {
      await button('Claim actions').click();
      await p.locator('.ai-launch').click();
      await button('Show evidence').click();
    }
    await evidence.getByText(expected, { exact: false }).first().waitFor();
    if (scenario === 'unknown-provider') {
      await evidence
        .locator('dl > div')
        .filter({ hasText: 'Provider' })
        .getByText('Failed')
        .waitFor();
      await evidence.getByText(/cannot establish eligibility/).waitFor();
    }
    assert.equal(await evidence.locator('.evidence-service').count(), row.submission.lines.length);
    if (scenario === 'multi-line') {
      await evidence.getByText('View line 2 in 837').click();
      const source = p.getByRole('dialog', { name: 'Received 837' });
      await source.getByText('6 · LX · Service line').waitFor();
      await source.getByText(/Recorded service matches/).waitFor();
      await p.keyboard.press('Escape');
      await p.locator('dialog.edi-evidence').waitFor({ state: 'detached' });
      await evidence.getByText('View line 2 in 837').waitFor();
    }
    if (!clean) await closePlan();
  }
  await p.setViewportSize({ width: 1280, height: 800 });
  const heldClaim = original[0].claims.find((c) => c.scenario === 'unlisted');
  await p.goto(root + '/operations?tab=Exceptions&claim=' + heldClaim.id);
  const exceptionCase = p.locator('.exception-case');
  await exceptionCase.getByRole('heading', { name: 'Rate missing' }).waitFor();
  await exceptionCase.getByText('Reprocess in a fresh local run').waitFor();
  assert.equal(await exceptionCase.getByText(/Archive SHA-256/).isVisible(), false);
  await checkResizing(p, exceptionCase);
  await exceptionCase.getByRole('link', { name: 'Review claim and evidence' }).click();
  await p.waitForURL(root + '/runs?batch=' + run + '&claim=' + heldClaim.id);
  const savedPlan = await snapshotRun();
  await button('Review exception').click();
  await button('Show evidence').click();
  const proof = plan.locator('.ai-evidence');
  await proof.getByText('ABSENT × 1').waitFor();
  await proof.getByText('No recorded rate').waitFor();
  await proof.getByText('Payable pending').waitFor();
  assert.equal(await plan.getByText('How to decide').count(), 0);
  assert.equal(await proof.locator('.check-pass').count(), 5);
  await proof.locator('summary').filter({ hasText: 'Source references' }).click();
  for (const ref of [
    heldClaim.submission.source.sha256,
    heldClaim.review.roster,
    heldClaim.review.schedule,
  ])
    await proof.getByText(ref, { exact: false }).waitFor();
  assert.deepEqual(await snapshotRun(), savedPlan);
  // Measure the drawer once its slide-in transition has finished.
  await plan.evaluate((el) =>
    Promise.all(el.getAnimations().map((animation) => animation.finished)),
  );
  await checkPhonePanel(p, plan);
  await checkResizing(p, plan);
  await confirmEvidence(plan, true);
  await plan.getByText('Escalate to Pricing.').waitFor();
  await plan.getByText('How to decide').click();
  await plan.getByText(/if you can identify a matching rate/).waitFor();
  await button('Decline suggestion').click();
  await plan.getByText(/Suggestion declined/).waitFor();
  await button('Review suggestion again').click();
  await confirmEvidence(plan);
  await button('Approve suggestion').click();
  await button('Send escalation to Pricing').waitFor();
  const runPath = '**/api/local-runs?batch=' + run;
  const incompleteReview = structuredClone(savedPlan);
  incompleteReview[0].claims.find((claim) => claim.id === heldClaim.id).review.evidence = [];
  const alteredSnapshot = (route) => route.fulfill({ json: incompleteReview });
  await p.route(runPath, alteredSnapshot);
  await p.locator('.ai-next').getByText(/Unable to resolve from the available evidence/).waitFor();
  await button('Review exception').click();
  await plan.getByText(/Assisted updates paused/).waitFor();
  await plan.getByText(/Verify the dated roster with Benefits/).waitFor();
  assert.equal(await plan.getByLabel('Specialist note draft').count(), 0);
  await button('Show evidence').click();
  await proof.getByText('No matching dated check').waitFor();
  assert.equal(await button('Approve suggestion').count(), 0);
  assert.equal(await button('Send escalation to Pricing').count(), 0);
  await p.unroute(runPath, alteredSnapshot);
  await p.locator('.ai-next').getByText('Escalate to Pricing.', {exact:true}).waitFor();
  await button('Review exception').click();
  await confirmEvidence(plan);
  await button('Approve suggestion').click();
  await closePlan();
  assert.equal(await assist.count(), 0);
  const headerSize = () =>
    p.locator('.claim-summary').evaluate((el) => [el.offsetWidth, el.offsetHeight]);
  const enabledSize = await headerSize();
  await p.locator('.review-options > summary').click();
  await button('Use manual workflow').click();
  const nextCard = p.locator('.flow-detail .next-step');
  await nextCard.getByText('What happens next').waitFor();
  await checkEvidenceOrder(p);
  await button('Review exception').click();
  await nextCard.getByLabel('Assign to role').selectOption('PRICING');
  await nextCard.getByLabel('Internal note').fill('Verify the service rate');
  assert.equal(p.url(), root + '/runs?batch=' + run + '&claim=' + heldClaim.id);
  await checkResizing(p, nextCard);
  assert.equal(await nextCard.getByLabel('Internal note').inputValue(), 'Verify the service rate');
  assert.equal(await nextCard.getByLabel('Assign to role').inputValue(), 'PRICING');
  await button('Close manual review').click();
  await checkEvidenceLayout(p);
  const rates = p.locator('.claim-evidence .rates');
  await rates.locator('> summary').click();
  await rates.getByText('ABSENT × 1').waitFor();
  await rates.getByText('Payable pending').waitFor();
  await checkPhonePanel(p, rates);
  await checkResizing(p, rates);
  await rates.locator('> summary').click();
  assert.equal(await p.locator('.ai-launch').count(), 0);
  assert.equal(await nextCard.getByText('AI recommendation').count(), 0);
  assert.deepEqual(await headerSize(), enabledSize);
  await button('Back to guidance').click();
  await nextCard.getByText('AI recommendation').waitFor();
  await checkEvidenceOrder(p);
  await nextCard.getByText('Escalate to Pricing.', { exact: true }).waitFor();
  assert.equal(await nextCard.getByText('What happens next').count(), 0);
  await checkPhonePanel(p, nextCard);
  await p
    .locator('.claim-summary + .local-launch[aria-expanded=false]')
    .waitFor({ state: 'attached' });
  await p.locator('section.run-detail .next-step').waitFor();
  await p.setViewportSize({ width: 390, height: 820 });
  await button('Claim actions').click();
  await nextCard.getByRole('button', { name: 'Review exception' }).click();
  assert.equal(await button('Send escalation to Pricing').count(), 0);
  await confirmEvidence(plan);
  await button('Approve suggestion').click();
  assert.deepEqual(await snapshotRun(), savedPlan);
  await button('Send escalation to Pricing').click();
  await p.getByRole('dialog', { name: 'Claim actions' }).waitFor({ state: 'detached' });
  await button('Claim actions').click();
  await p
    .locator('.escalation-reason')
    .filter({ hasText: /Investigation plan accepted/ })
    .waitFor();
  const specialistField = p.getByLabel('Specialist note', { exact: true });
  const beforeFinding = await snapshotRun();
  // A second phone can open the same escalation without sharing the first
  // reviewer's cookies. Replace its Pricing session without a broadcast.
  const phoneReview = await newPage({ viewport: { width: 390, height: 820 }, hasTouch: true });
  phoneReview.setDefaultTimeout(9000);
  try {
    const signInPricing = async () => {
      const response = await phoneReview.request.post(root + '/api/session', {
        headers: { 'x-synthetic-operator': 'pricing', 'x-synthetic-run': '1' },
      });
      assert.equal(response.status(), 200);
    };
    const openActions = phoneReview.getByRole('button', { name: 'Claim actions', exact: true });
    const field = phoneReview.getByLabel('Specialist note', { exact: true });
    const addNote = phoneReview.getByRole('button', { name: 'Add note and keep escalated' });
    await signInPricing();
    await phoneReview.goto(p.url());
    await openActions.tap();
    await field.fill('Unsent pricing finding.');
    await phoneReview.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true })));
    await signInPricing();
    await phoneReview.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
    await field.waitFor({ state: 'detached' });
    await openActions.tap();
    await field.waitFor();
    assert.equal(await field.inputValue(), '');
    // A session can also change after restore and just before a save.
    await field.fill('Another unsent finding.');
    await phoneReview.locator('.specialist-outcome select').selectOption('NOTE');
    // Finish drawer motion and scrolling before replacing the session. The
    // next tap exercises the command guard before background revalidation.
    await addNote.tap({ trial: true });
    await signInPricing();
    await addNote.tap();
    await phoneReview.getByText(/Access changed.*action was declined/).waitFor();
    await openActions.tap();
    await field.waitFor();
    assert.equal(await field.inputValue(), '');
    assert.deepEqual(await snapshotRun(), beforeFinding);
  } finally {
    await phoneReview.close();
  }
  await specialistField.fill('Checking service dates.');
  // A restored tab must keep the same specialist's draft without submitting it.
  await p.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true })));
  assert.equal(await specialistField.isVisible(), false);
  await p.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
  await specialistField.waitFor();
  assert.equal(await specialistField.inputValue(), 'Checking service dates.');
  assert.deepEqual(await snapshotRun(), beforeFinding);
  await button('Review exception').click();
  await plan.getByText(/draft has been preserved/).waitFor();
  assert.equal(await plan.getByRole('button', { name: 'Approve suggestion' }).count(), 0);
  const openSpecialist = async (name) => {
    await plan.getByRole('button', { name }).click();
    await plan.waitFor({ state: 'hidden' });
    await p.waitForFunction(() => document.activeElement?.id === 'specialist-response');
    assert.ok(await specialistField.isEditable());
  };
  await openSpecialist('Continue specialist note');
  assert.equal(await specialistField.inputValue(), 'Checking service dates.');
  await specialistField.fill('');
  await button('Review exception').click();
  await confirmEvidence(plan);
  await plan.getByText(/Unresolved · Pricing/).waitFor();
  const previewNote = plan.getByLabel('Specialist note draft');
  const proposedNote = await previewNote.inputValue();
  assert.doesNotMatch(proposedNote, /plan accepted/i);
  assert.equal(await previewNote.isEditable(), false);
  assert.deepEqual(await snapshotRun(), beforeFinding);
  await plan.evaluate((el) =>
    Promise.all(el.getAnimations().map((animation) => animation.finished)),
  );
  await checkPhonePanel(p, plan);
  assert.match(proposedNote, /No applicable rate was found/);
  await button('Decline suggestion').click();
  await openSpecialist('Open specialist review');
  assert.equal(await specialistField.inputValue(), '');
  await button('Review exception').click();
  await confirmEvidence(plan);
  await button('Approve suggestion').click();
  await plan.getByText(/Specialist note filled in/).waitFor();
  const finding = await previewNote.inputValue();
  assert.equal(finding, 'Investigation plan accepted. ' + proposedNote);
  await closePlan();
  assert.equal(await specialistField.inputValue(), finding);
  assert.equal(await specialistField.isEditable(), false);
  assert.equal(await button('Resolve and return to review').count(), 0);
  await button('Discard draft and write my own').click();
  assert.equal(await specialistField.inputValue(), '');
  await specialistField.fill('');
  await button('Review exception').click();
  await confirmEvidence(plan);
  await button('Approve suggestion').click();
  await button('Reconsider').click();
  await closePlan();
  assert.equal(await specialistField.inputValue(), '');
  assert.deepEqual(await snapshotRun(), beforeFinding);
  await button('Review exception').click();
  await confirmEvidence(plan);
  await button('Approve suggestion').click();
  await p.route('**/api/local-runs', async (route) => {
    assert.equal(route.request().postDataJSON().operation, 'NOTE');
    await route.fulfill({ status: 503, json: {} });
  }, { times: 1 });
  await plan.getByRole('button', { name: 'Save specialist note' }).click();
  const drawer = p.getByRole('dialog', { name: 'Claim actions' });
  await drawer.getByText('Result unconfirmed').waitFor();
  await drawer.getByText(/Check the latest review history/).waitFor();
  assert.equal(await specialistField.inputValue(), finding);
  assert.equal(await specialistField.isEditable(), false);
  assert.deepEqual(await snapshotRun(), beforeFinding);
  await drawer.getByRole('button', { name: 'Save specialist note' }).click();
  await p.getByRole('dialog', { name: 'Claim actions' }).waitFor({ state: 'detached' });
  await p.setViewportSize({ width: 1280, height: 800 });
  await p.locator('.escalation-case').getByText('Follow-up recorded').waitFor();
  await p.reload();
  await specialistField.waitFor();
  assert.equal(await specialistField.inputValue(), finding);
  await button('Review exception').click();
  await plan.getByText(/Specialist note saved/).waitFor();
  assert.equal(await plan.getByRole('button', { name: 'Save specialist note' }).count(), 0);
  assert.equal(
    await plan.getByRole('link', { name: 'Open exception records' }).getAttribute('href'),
    '/operations?tab=Exceptions&run=' + run + '&claim=' + heldClaim.id,
  );
  await closePlan();
  assert.equal(
    await p
      .locator('.escalation-reason')
      .first()
      .evaluate((el) => getComputedStyle(el).borderLeftWidth),
    '0px',
  );
  const afterPlan = (await snapshotRun())[0].claims.find((c) => c.id === heldClaim.id);
  await p
    .locator('summary')
    .filter({ hasText: /Review team ·/ })
    .click();
  for (const kind of ['referral', 'note']) {
    const summary = p.getByText('AI-assisted ' + kind + ' · Evidence at confirmation', {
      exact: true,
    });
    await summary.click();
    const evidence = summary.locator('..');
    for (const ref of [
      afterPlan.submission.source.sha256,
      afterPlan.review.roster,
      afterPlan.review.schedule,
    ])
      await evidence.getByText(ref, { exact: false }).waitFor();
    await checkPhonePanel(p, evidence);
  }
  assert.equal(afterPlan.owner, 'PRICING');
  assert.equal(afterPlan.escalated, true);
  assert.equal(afterPlan.claim, 'HELD');
  assert.deepEqual(
    afterPlan.updates.slice(-2).map((u) => u.action),
    ['ESCALATE', 'NOTE'],
  );
  assert.equal(afterPlan.payment, 'NONE');
  await button('Audit trail').click();
  await trail.getByText('Escalated to Pricing', { exact: true }).waitFor();
  await trail.getByText('Note for Pricing', { exact: true }).waitFor();
  await trail.getByText('AI-assisted referral · Evidence at confirmation').click();
  await trail
    .locator('details[open]')
    .getByText(afterPlan.submission.source.sha256, { exact: false })
    .waitFor();
  await trail.evaluate(async (node) => {
    await Promise.all(node.getAnimations().map((animation) => animation.finished));
  });
  await checkPhonePanel(p, trail);
  await trail.getByRole('link', { name: 'View signed and service audit records' }).click();
  await p.getByLabel('Search audit history').waitFor();
  assert.equal(await p.getByLabel('Search audit history').inputValue(), heldClaim.id);
  await p.getByText('Review escalate', { exact: true }).first().waitFor();
  await p.goto(root + '/operations?tab=Exceptions&claim=' + heldClaim.id);
  await exceptionCase.getByRole('heading', { name: 'Rate missing' }).waitFor();
  await exceptionCase.locator('.badge').filter({ hasText: 'Escalated' }).waitFor();
  await exceptionCase.getByRole('link', { name: 'Review claim and evidence' }).click();
  await p.waitForURL(root + '/runs?batch=' + run + '&claim=' + heldClaim.id);
  await p.route('**/api/operator', (route) => route.fulfill({ json: { role: 'benefits' } }));
  await p.reload();
  await p.getByRole('group', { name: 'Viewing as Benefits', exact: true }).waitFor();
  await p.getByText(/Waiting for Pricing/).first().waitFor();
  assert.equal(await p.locator('.ai-launch').count(), 0);
  assert.equal(await p.getByLabel('Specialist note', {exact:true}).count(), 0);
  assert.equal(await button('Approve suggestion').count(), 0);
  assert.equal(await button('Save specialist note').count(), 0);
  await p.unroute('**/api/operator');
  const timedQueue = root + '/?status=Escalated&owner=PRICING&search=' + heldClaim.id;
  const overview = await (await p.request.get(root + '/api/operations')).json();
  const timed = overview.rows.find((r) => r.id === heldClaim.id);
  assert.equal(timed.teamSince, afterPlan.updates.at(-2).at);
  const ago = (hours) => new Date(Date.now() - hours * 3600000).toISOString();
  timed.at = ago(100);
  timed.escalatedAt = ago(30);
  timed.teamSince = ago(2);
  await p.route('**/api/operations', (route) => route.fulfill({ json: overview }));
  await p.goto(timedQueue);
  await p.getByText(/Escalated · 30 hr/).waitFor();
  await p.getByText(/Pricing wait · 2 hr/).waitFor();
  await p.getByLabel('Escalation age').selectOption('24');
  await p.getByRole('link', { name: /Review escalation/ }).waitFor();
  await p.getByLabel('Measure wait from').selectOption('team');
  await p.getByText('No matching claims.').waitFor();
  await p.getByLabel('Current team wait', { exact: true }).selectOption('1');
  await p.getByRole('link', { name: /Review escalation/ }).waitFor();
  timed.teamSince = null;
  await p.reload();
  await p.getByText('No matching claims.').waitFor();
  await p.getByLabel('Current team wait', { exact: true }).selectOption('unknown');
  await p.getByText('Pricing wait · Time unavailable').waitFor();
  await p.getByLabel('Current team wait', { exact: true }).selectOption('');
  await p.unroute('**/api/operations');
  await p.getByRole('link', { name: /Review escalation/ }).click();
  await p.reload();
  await button('Write follow-up').click();
  const followUpText = 'Schedule requested. Waiting for dated evidence.';
  await specialistField.fill(followUpText);
  await button('Add note and keep escalated').click();
  const escalationCase = p.locator('.escalation-case');
  await escalationCase.getByText(/Later updates appear above/).waitFor();
  await p.reload();
  await escalationCase.getByText(followUpText, { exact: false }).waitFor();
  assert.equal(await specialistField.inputValue(), finding);
  await button('Review exception').click();
  await plan.getByText(/Specialist note saved/).waitFor();
  assert.equal(await previewNote.count(), 0);
  assert.equal(await button('Approve suggestion').count(), 0);
  const beforeFollowUp = await snapshotRun();
  await openSpecialist('Write specialist follow-up');
  assert.equal(await specialistField.inputValue(), '');
  assert.deepEqual(await snapshotRun(), beforeFollowUp);
  await p.getByLabel('Specialist note').fill('Rate missing. Keep on hold for review.');
  await p.getByLabel(/I reviewed the claim evidence/).check();
  await button('Resolve and return to review').click();
  await p.getByText(/The escalation is closed/).waitFor();
  await p.locator('main.runs').getByRole('link', { name: 'Review queue' }).click();
  await p.getByText('No matching claims.').waitFor();
  assert.equal(await p.getByLabel('Assigned role').inputValue(), 'PRICING');
  assert.equal(await p.getByLabel('Measure wait from').inputValue(), 'team');
  assert.equal(await p.getByLabel('Search claims').inputValue(), heldClaim.id);
  const resolved = (await snapshotRun())[0].claims.find((c) => c.id === heldClaim.id);
  assert.equal(resolved.claim, 'HELD');
  assert.equal(resolved.escalated, false);
  assert.equal(resolved.payment, 'NONE');
  await p.goto(root + '/operations?tab=Payments&run=' + run);
  const paidRow = p
    .locator('.op-line')
    .filter({ has: p.locator('a[href*="' + claimId + '"]') })
    .filter({ hasText: 'Record bank return' });
  p.once('dialog', (d) => d.accept());
  await paidRow.getByRole('button', { name: 'Record bank return', exact: true }).click();
  const reviewReturn = p.getByRole('region', { name: 'Bank return review' });
  const record = reviewReturn.getByRole('button', { name: 'Record return review' });
  await record.waitFor();
  assert.ok(await record.isDisabled());
  await checkPhonePanel(p, reviewReturn);
  const returnedClaim = async () => (await snapshotRun())[0].claims.find((c) => c.id === claimId);
  const returnedBefore = await returnedClaim();
  await reviewReturn
    .getByText(returnedBefore.events.find((e) => e.action === 'SETTLE').bank_reference)
    .waitFor();
  await reviewReturn
    .getByText(returnedBefore.events.find((e) => e.action === 'PAYMENT_RETURNED').evidence_ref)
    .waitFor();
  const claimPayment = p.getByRole('region', { name: 'Claim payment', exact: true });
  const opened = root + '/operations?tab=Payments&run=' + run + '&claim=' + claimId;
  await p.goto(root + '/runs?batch=' + run + '&claim=' + claimId);
  await p.locator('.run-detail').getByRole('link', { name: 'View payments' }).click();
  await claimPayment.getByText('Payment trace · ' + claimId).waitFor();
  assert.equal(new URL(p.url()).searchParams.get('claim'), claimId);
  await claimPayment.getByText('835 response · Awaiting gateway reply').waitFor();
  assert.equal(await button('Approve and reserve batch').count(), 0);
  await checkPhonePanel(p, claimPayment);
  for (const link of [
    opened.replace('run=' + run, 'run=' + crypto.randomUUID()),
    opened.replace('claim=' + claimId, 'claim=' + crypto.randomUUID()),
    opened.replace('claim=' + claimId, 'claim=' + heldClaim.id),
    opened + '&claim=' + claimId,
    opened + '&run=' + run,
  ]) {
    await p.goto(link);
    await claimPayment.getByText('Payment unavailable').waitFor();
    assert.equal(await record.count(), 0);
    assert.equal(await button('Approve and reserve batch').count(), 0);
  }
  const staleOverview = async (route) => {
    const response = await route.fetch();
    const data = await response.json();
    data.rows.find((r) => r.id === claimId).returnReference = crypto.randomUUID();
    await route.fulfill({ json: data });
  };
  await p.route('**/api/operations', staleOverview);
  await p.goto(opened);
  await claimPayment.getByText('Payment unavailable').waitFor();
  assert.equal(await record.count(), 0);
  await p.unroute('**/api/operations', staleOverview);
  assert.deepEqual(await returnedClaim(), returnedBefore);
  await p.goto(root + '/operations?tab=Exceptions&run=' + run + '&claim=' + claimId);
  await p.locator('.exception-step').getByRole('link', { name: 'Review payment' }).click();
  await claimPayment.getByText('Payment trace · ' + claimId).waitFor();
  await reviewReturn.getByRole('checkbox').check();
  await record.click();
  await reviewReturn.getByText('Return reviewed', { exact: true }).waitFor();
  await p.reload();
  await reviewReturn.getByText(/Recorded by Finance/).waitFor();
  assert.equal(await record.count(), 0);
  const reviewedClaim = await returnedClaim();
  assert.equal(reviewedClaim.events.filter((e) => e.action === 'RETURN_REVIEWED').length, 1);
  assert.deepEqual(reviewedClaim.documents, returnedBefore.documents);
  await claimPayment.getByRole('heading', { name: 'Return reviewed · Unpaid' }).waitFor();
  await claimPayment.getByRole('link', { name: 'View payment batch' }).click();
  await p.getByRole('heading', { name: 'Payment batches' }).waitFor();
  await p
    .locator('a[href*="' + claimId + '"]')
    .filter({ hasText: 'View payment' })
    .click();
  await claimPayment.waitFor();
  assert.equal(await p.getByRole('heading', { name: 'Settlement review' }).count(), 0);
  assert.equal(await p.getByRole('region', { name: 'Funding simulation' }).count(), 0);
  assert.equal(await p.locator('.finance-tools').count(), 0);
  await claimPayment.getByRole('link', { name: 'Open claim' }).click();
  assert.equal(new URL(p.url()).searchParams.get('claim'), claimId);
  await p
    .locator('.run-detail .next-step')
    .getByText(/Return reviewed · Unpaid/)
    .waitFor();
  await button('Audit trail').click();
  await p
    .getByRole('dialog', { name: 'Claim audit trail' })
    .getByText('Return reviewed', { exact: true })
    .waitFor();
  console.log(
    'Return review preserved the original 835, reference pair and unpaid status after reload.',
  );

  if (process.env.CLAIMS_DRILL_PORT) {
    const rejected = async () =>
      (await snapshotRun())[0].claims.find((c) => c.scenario === 'multi-unit');
    for (const action of ['approve', 'reserve', 'initiate']) {
      const item = await rejected();
      const result = await p.request.post(api + '/api/local-runs', {
        headers: { 'x-synthetic-run': '1' },
        data: { action, id: item.id, version: item.version },
      });
      assert.equal(result.status(), 200, action);
    }
    const item = await rejected();
    await p.goto(root + '/runs?batch=' + run + '&claim=' + item.id);
    if (original[0].trigger === 'INITIATION') await button('Reject with 999').waitFor();
    await button('Record settlement').click();
    await p.locator('.claim-tasks').getByText('Verify settlement').waitFor({ state: 'hidden' });
    await button('Reject with 999').waitFor();
    p.once('dialog', (d) => d.accept());
    await button('Reject with 999').click();
    await p.getByRole('link', { name: 'Review 835 rejection' }).click();
    const panel = p.getByRole('region', { name: '835 rejection investigation' });
    await panel.getByText('999 · Rejected').waitFor();
    await panel.getByText('Settled', { exact: true }).waitFor();
    // A return can arrive while a rejected 835 is still being investigated.
    const originalDocs = (await rejected()).documents;
    await p.goto(root + '/operations?tab=Payments&run=' + run);
    const returnRow = p.locator('.op-line').filter({
      has: p.locator('a[href*="' + item.id + '"]'),
    });
    p.once('dialog', (d) => d.accept());
    await returnRow.getByRole('button', { name: 'Record bank return' }).click();
    await returnRow.getByRole('region', { name: 'Bank return review' }).waitFor();
    await p.setViewportSize({ width: 320, height: 900 });
    for (const filter of ['admin&stage=Remittance', 'finance&stage=Reconciliation']) {
      await p.goto(root + '/?search=' + item.id + '&team=' + filter);
      const row = p.locator('tbody tr').filter({ hasText: item.id.slice(0, 8).toUpperCase() });
      await row.getByText('Operations · Investigate rejected 835').waitFor();
      await row.getByText('Finance · Follow up on return').waitFor();
      await check();
    }
    await p.goto(root + '/operations?tab=Exceptions&run=' + run + '&claim=' + item.id);
    await panel.getByText('Returned · Unpaid').waitFor();
    await panel.getByText('Net paid · $0.00').waitFor();
    await check();
    await p.goto(root + '/runs?batch=' + run + '&claim=' + item.id);
    await p.getByRole('heading', { name: 'Payment returned · 835 rejected' }).waitFor();
    await p.goto(root + '/operations?tab=Exceptions&run=' + run + '&claim=' + item.id);
    await panel.getByText('Returned · Unpaid').waitFor();
    await p.getByRole('link', { name: 'Review bank return', exact: true }).click();
    await reviewReturn.getByRole('checkbox').check();
    await record.click();
    await reviewReturn.getByText(/Recorded by Finance/).waitFor();
    await p.getByRole('link', { name: 'Review 835 rejection', exact: true }).click();
    await panel.getByText('Returned · Unpaid').waitFor();
    const recordReview = panel.getByRole('button', { name: 'Record rejection review' });
    assert.ok(await recordReview.isDisabled());
    await p.setViewportSize({ width: 320, height: 900 });
    await panel.getByText('Delivery and payment references').click();
    await panel.getByText('Claim and trace · ' + item.id).waitFor();
    await check();
    await panel.getByRole('checkbox').check();
    await recordReview.click();
    await panel.getByText(/Awaiting correction instructions/).waitFor();
    await p.reload();
    await panel.getByText(/Awaiting correction instructions/).waitFor();
    assert.equal(await recordReview.count(), 0);
    const after = await rejected();
    assert.equal(after.remit, 'REJECTED');
    assert.equal(after.payment, 'SETTLED');
    assert.deepEqual(after.documents, originalDocs);
    assert.equal(after.events.filter((e) => e.action === 'RETURN_REVIEWED').length, 1);
    await p.goto(root + '/?search=' + item.id + '&team=admin&stage=Remittance');
    await p.getByText('Operations · Await corrected 835 instructions').waitFor();
    await p.getByText('Finance · Follow up on return').waitFor();
    for (const action of ['INITIATE', 'SETTLE', 'REMITTANCE_SENT', '999_REJECTION_REVIEWED'])
      assert.equal(after.events.filter((e) => e.action === action).length, 1, action);
    await p.goto(pilotUrl);
    const entry = evidence.locator('article').filter({ has: p.locator('a[href*="' + item.id + '"]') });
    const investigation = entry.getByRole('link', { name: 'Operations · 835 rejection' });
    await investigation.waitFor();
    await checkPhonePanel(p, entry);
    await entry.getByRole('link', { name: 'Finance · Bank return' }).click();
    await p.getByRole('region', { name: 'Bank return review' }).waitFor();
    assert.equal(new URL(p.url()).searchParams.get('claim'), item.id);
    await p.goBack();
    await investigation.click();
    await panel.getByText('Operations · Review recorded').waitFor();
    assert.equal(new URL(p.url()).searchParams.get('claim'), item.id);
    assert.deepEqual(await rejected(), after);
    console.log('Rejected 835 review persisted without a second transfer or resend.');
  }
  await p.goto('about:blank');
  assert.deepEqual(errors, []);
  assert.equal(intercepted, 18);
  if (before) assert.deepEqual(await snapshot(), before);
  console.log(
    'Console, receipt, claim link, batch, files and all Operations tabs passed on desktop and mobile.',
  );
} finally {
  // Finish any in-flight polling requests before disposing the request context.
  for (const page of browser.contexts().flatMap((context) => context.pages()))
    await page.unrouteAll({ behavior: 'wait' });
  await browser.close();
  await rm(folder, { recursive: true, force: true });
}
