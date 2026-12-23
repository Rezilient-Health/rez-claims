import { confirmEvidence } from './investigation-steps.mjs';
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPreview } from '@rez-claims/api';
import { presentationActions } from './presentation-actions.mjs';
import { checkEvidenceOrder, phoneWidths } from './phone-layout.mjs';

const browser = await chromium.launch();
const root = 'http://127.0.0.1:' + Number(process.env.CLAIMS_DRILL_PORT ?? 4311) + '/demo';
try {
  // Each width has its own preview directory, intercepted API and browser context.
  // Wait for all cleanups and report every failed width.
  const results = await Promise.allSettled(phoneWidths.map(async (width) => {
    const dir = await mkdtemp(join(tmpdir(), 'claims-phone-'));
    const context = await browser.newContext({
      viewport: { width, height: 740 },
      hasTouch: true,
      isMobile: true,
    });
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    try {
      const demo = createPreview(dir);
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await context.route('**/api/preview', async (route) => {
        const req = route.request();
        if (req.method() === 'POST') assert.ok(demo.update(req.postDataJSON()));
        await route.fulfill({ json: demo.list() });
      });
      const tap = async (target, label) => {
        await target.waitFor();
        // The content can be visible while the drawer is still sliding into view.
        await target.evaluate(async (el) => {
          const dialog = el.closest('[role="dialog"]');
          if (dialog) await Promise.all(dialog.getAnimations().map((a) => a.finished));
        });
        await target.scrollIntoViewIfNeeded();
        const issues = await target.evaluate((el) => {
          const rect = el.getBoundingClientRect();
          return [
            ...(document.documentElement.scrollWidth > innerWidth ? ['page overflow'] : []),
            ...(rect.height < 44 || rect.width < 44
              ? ['small control ' + rect.width + 'x' + rect.height]
              : []),
            ...(rect.left < 0 || rect.right > innerWidth ? ['clipped control'] : []),
            ...[
              ...document.querySelectorAll(
                '.flow-detail,.next-step,.bank,.flow-lines>div,.pipe-grid,.pipe-detail,[role=dialog],dialog[open]',
              ),
            ]
              .filter((n) => n.clientWidth && n.scrollWidth > n.clientWidth + 1)
              .map((n) => 'overflow ' + n.className),
          ];
        });
        assert.deepEqual(issues, [], width + 'px ' + label + ' ' + issues.join(', '));
        await target.tap();
      };

      const actions = page.getByRole('dialog', { name: 'Claim actions' });
      async function openActions() {
        await tap(
          page.getByRole('button', { name: 'Claim actions', exact: true }),
          'Open claim actions',
        );
        await waitForActions();
      }
      async function waitForActions() {
        await actions.waitFor();
        await actions.evaluate(async (el) => {
          await Promise.all(el.getAnimations().map((a) => a.finished));
        });
      }
      async function nextStep() {
        await actions.waitFor({ state: 'detached' });
        await openActions();
      }
      async function closeActions() {
        // Evidence rows can open the drawer without going through openActions.
        // Measure the close target at rest, after the same slide-in transition.
        await waitForActions();
        await tap(
          actions.getByRole('button', { name: 'Close claim actions' }),
          'Close claim actions',
        );
        await actions.waitFor({ state: 'detached' });
      }
      await page.goto(root + '/queue');
      await tap(page.getByRole('link', { name: 'WM-10481', exact: true }), 'Open claim');
      await tap(page.getByRole('button', { name: /View steps/ }), 'View stages');
      assert.equal(await page.locator('#flow-stages li:visible').count(), 14);
      await page.locator('#flow-stages li.current').getByText('Automation').waitFor();
      await page.locator('#flow-stages').getByText('Finance · Approver').first().waitFor();
      await tap(page.getByRole('button', { name: /Hide steps/ }), 'Hide stages');
      await openActions();
      for (const action of presentationActions) {
        if (action === 'Escalate review') {
          const launch = page.getByRole('button', { name: 'Escalate with AI' });
          await launch.waitFor();
          const size = () =>
            page
              .locator('.ai-controls, .investigation-heading, .ai-track')
              .evaluateAll((els) =>
                els.map((el) => [el.offsetLeft, el.offsetWidth, el.offsetHeight]),
              );
          const initial = await size();
          assert.equal(initial.length, 3);
          const saved = structuredClone(demo.list());
          const planStep = (name) => tap(page.getByRole('button', { name, exact: true }), name);
          const toggle = page.getByRole('switch', { name: 'Show AI investigation guidance' });
          await closeActions();
          await tap(toggle, 'Disable AI assistance');
          await openActions();
          const nextCard = page.locator('.flow-detail .next-step');
          await nextCard.getByText('What happens next').waitFor();
          await checkEvidenceOrder(page);
          assert.equal(await launch.count(), 0);
          assert.equal(await nextCard.getByText('AI recommendation').count(), 0);
          assert.deepEqual(await size(), initial);
          const demoUrl = page.url();
          await planStep('Review manually');
          await nextCard.getByRole('button', { name: 'Escalate review' }).waitFor();
          assert.equal(page.url(), demoUrl);
          assert.equal(new URL(page.url()).pathname, '/demo/flow');
          await planStep('Close manual review');
          assert.deepEqual(demo.list(), saved);
          await closeActions();
          await tap(toggle, 'Enable AI assistance');
          await openActions();
          assert.deepEqual(await size(), initial);
          assert.equal(
            await page.locator('.investigation-heading').textContent(),
            'AI assistanceOn',
          );
          assert.equal(await page.locator('.investigation-note').count(), 0);
          await nextCard.getByText('AI recommendation').waitFor();
          await checkEvidenceOrder(page);
          await nextCard.getByText('Ask a specialist to review this claim.').waitFor();
          assert.equal(await nextCard.getByText('What happens next').count(), 0);
          assert.deepEqual(demo.list(), saved);
          await tap(nextCard.getByRole('button', { name: 'Escalate with AI' }), 'Escalate with AI');
          await page.getByText(/Scripted claim evidence/).waitFor();
          await planStep('Show evidence');
          const evidence = page.locator('.ai-evidence');
          await evidence.getByText('Line 1 · Facility visit').waitFor();
          await evidence.getByText('$840.00 allowed').waitFor();
          await evidence.getByText('$220.00 allowed').waitFor();
          await tap(evidence.getByText('View line 2 in 837'), 'Inspect second service');
          const source = page.getByRole('dialog', { name: 'Demo 837' });
          await source.getByText(/· LX · Service line/).waitFor();
          await source.locator('.x12-detail').getByText('2', { exact: true }).waitFor();
          await tap(source.getByText('Close analysis'), 'Return to investigation');
          await page.locator('dialog.edi-evidence').waitFor({ state: 'detached' });
          await evidence.getByText('Line 1 · Facility visit').waitFor();
          assert.equal(await evidence.getByText(/if all lines reconcile/).count(), 0);
          assert.deepEqual(demo.list(), saved);
          await planStep('Hide evidence');
          await confirmEvidence(page.getByRole('dialog', { name: 'AI investigation' }), true);
          await tap(page.getByText('How to decide'), 'Check decision criteria');
          await page.getByText(/if all lines reconcile/).waitFor();
          await planStep('Decline suggestion');
          await page.getByText(/Suggestion declined/).waitFor();
          const declinedPlan = page.getByRole('dialog', { name: 'AI investigation' });
          await declinedPlan.getByRole('button', { name: 'Approve claim', exact: true }).waitFor();
          assert.equal(
            await declinedPlan.getByRole('button', { name: 'Send demo escalation' }).count(),
            0,
          );
          assert.deepEqual(demo.list(), saved);
          await planStep('Review suggestion again');
          await planStep('Approve suggestion');
          assert.deepEqual(demo.list(), saved);
          await planStep('Send demo escalation');
          await nextStep();
          await page.getByText('AI-assisted referral · Confirmed in Demo').waitFor();
          await nextCard.getByText(/Sample finding ·/).waitFor();
          await nextCard.getByRole('button', { name: 'Investigate with AI' }).waitFor();
          await page
            .getByRole('heading', { includeHidden: true, name: /Escalated · Manual review/ })
            .waitFor();
          assert.equal(await page.getByRole('button', { name: 'Approve claim' }).count(), 0);
          continue;
        }
        if (action === 'Resolve hold') {
          await tap(page.getByRole('button', { name: 'Investigate with AI' }), 'Investigate');
          const dialog = page.getByRole('dialog', { name: 'AI investigation' });
          await confirmEvidence(dialog);
          for (const name of ['Approve suggestion', 'Resolve hold'])
            await tap(dialog.getByRole('button', { name, exact: true }), name);
          await nextStep();
          continue;
        }
        if (action === 'Approve claim') {
          await closeActions();
          const command = (name) => tap(page.getByRole('button', { name, exact: true }), name);
          const checks = page.locator('.review-checks');
          await tap(checks.locator('summary'), 'Open review checks');
          await checks.getByText('Reviewer approval · Pending').waitFor();
          await checks.getByText('Exception history requires manual review').waitFor();
          await tap(
            checks.getByRole('button', { name: /Sample pricing/ }),
            'Inspect pricing check',
          );
          const checkDetail = actions.getByRole('region', { name: 'Review check details' });
          await checkDetail.getByText(/Total allowed/).waitFor();
          assert.equal(await checkDetail.evaluate((el) => el.closest('.next-step') === null), true);
          await closeActions();
          assert.ok(await checks.evaluate((el) => el.open));
          await tap(checks.locator('summary'), 'Close review checks');
          // Keep raw CDP gestures on a separate target from Playwright's touchscreen.
          // Reload that target to check the new order was saved for this browser.
          const dragPage = await context.newPage();
          dragPage.on('pageerror', error => errors.push(error.message));
          dragPage.setDefaultTimeout(8000);
          try {
            await dragPage.goto(page.url());
            const grid = dragPage.locator('.evidence-grid');
            await grid.evaluate((el) => el.scrollIntoView({ block: 'center' }));
            const touch = await context.newCDPSession(dragPage);
            try {
              const point = (selector) =>
                grid.locator(selector).evaluate((el) => {
                  const box = el.getBoundingClientRect();
                  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
                });
              const from = await point('.review-checks .evidence-icon');
              const to = await point('.rates .evidence-icon');
              for (const [type, touchPoints] of [
                ['touchStart', [from]],
                ['touchMove', [to]],
                ['touchEnd', []],
              ])
                await touch.send('Input.dispatchTouchEvent', { type, touchPoints });
              await grid.locator('.review-checks:last-child').waitFor();
              assert.equal(await grid.locator('details[open]').count(), 0);
            } finally {
              await touch.detach();
            }
            await dragPage.reload();
            await grid.locator('.review-checks:last-child').waitFor();
          } finally {
            await dragPage.close();
          }
          await page.bringToFront();
          const summary = page.locator('.claim-cost summary');
          // After a touch reorder, center the disclosure away from the sticky action bar.
          await summary.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
          await tap(summary, 'Compare cost sharing');
          await page.locator('.claim-cost[open]').waitFor();
          await page.getByText('Member $532.00', { exact: true }).waitFor();
          const design = page.getByRole('combobox', { name: 'Family deductible', exact: true });
          await design.selectOption('AGGREGATE');
          await page.getByText('Member $772.00', { exact: true }).waitFor();
          await design.selectOption('EMBEDDED');
          await page.getByLabel('Preview % of billed').fill('50');
          await page.getByText('Preview member $471.25').waitFor();
          await tap(
            page.getByRole('button', { name: 'Clear preview' }),
            'Restore recorded allowance',
          );
          await page.getByLabel('Deductible progress').selectOption('missing');
          await page.getByText(/Opening balance unavailable/).waitFor();
          await tap(summary, 'Close cost sharing');
          await openActions();
          await command('Simulate patient mismatch');
          await page.locator('h2').getByText('Escalated · Check patient link').waitFor();
          assert.equal(await page.locator('.claim-cost').count(), 0);
          await page.goto(root + '/queue');
          await page.getByText('Operations · Verify original 837').waitFor();
          await tap(page.getByRole('link', { name: 'WM-10481', exact: true }), 'Reopen mismatch');
          await openActions();
          await command('Compare 837 and registry');
          await nextStep();
          await page
            .locator('.link-comparison')
            .getByText(/Other visit · WM-10469/)
            .waitFor();
          assert.equal(await page.getByRole('button', { name: 'Approve claim' }).count(), 0);
          await command('Confirm original patient link');
          await nextStep();
          await page.getByText(/Operations verified the original patient link/).waitFor();
        }
        if (action === 'Match 999 response') {
          await tap(page.getByRole('button', { name: 'Simulate unmatched 999' }), 'Flag reply');
          await page.getByRole('heading', { includeHidden: true, name: '999 mismatch' }).waitFor();
          await page.goto(root + '/pipeline?view=outbound');
          const search = page.getByRole('searchbox', { name: /Search outbound/ });
          await search.fill('835-WM-10481-3');
          await page.locator('.pipeline li').first().waitFor({ state: 'detached' });
          await search.fill('835-WM-10481-1');
          await page.locator('.pipeline li').getByText('Unmatched 999').waitFor();
          await search.fill('835-WM-10481-2');
          const held = page.locator('.pipeline li').filter({ hasText: 'Unmatched 999' });
          await tap(held.getByRole('button', { name: 'Review 835' }), 'Inspect disputed 835');
          await page.getByText(/Operations must verify the replacement/).waitFor();
          await page.goto(root + '/queue');
          await page.getByText('Operations · Match 835 delivery').waitFor();
          await tap(page.getByRole('link', { name: 'WM-10481', exact: true }), 'Open reply hold');
          await openActions();
          const choice = page.getByLabel('Inbound 999 reference');
          const confirm = page.getByRole('button', { name: 'Verify replacement 999' });
          await choice.selectOption('835-WM-10481-2');
          await page.getByText(/Different delivery/).waitFor();
          assert.ok(await confirm.isDisabled());
          await choice.selectOption('835-WM-10481-1');
          await tap(confirm, 'Verify the replacement 999');
          await nextStep();
          continue;
        }
        if (action === 'Simulate bank settlement') {
          const command = (name) => tap(page.getByRole('button', { name, exact: true }), name);
          await command('Simulate bank mismatch');
          const comparison = page.getByRole('region', { name: 'Settlement comparison' });
          await actions.waitFor({ state: 'detached' });
          await comparison.getByText('$1,050.00').waitFor();
          await page.goto(root + '/pipeline?view=payments');
          await page
            .locator('.pipeline li')
            .filter({ hasText: 'WM-10481' })
            .getByText('Finance hold')
            .waitFor();
          await page.goto(root + '/queue');
          await tap(
            page.locator('.cards button').filter({ hasText: 'Escalated' }),
            'Filter escalations',
          );
          await page.getByLabel('Payment hold', { exact: true }).selectOption('Bank settlement');
          await page.getByText('Finance · Verify settlement').waitFor();
          await tap(
            page.getByRole('link', { name: 'WM-10481', exact: true }),
            'Reopen bank mismatch',
          );
          await openActions();
          await command('Request corrected confirmation');
          await actions.waitFor({ state: 'detached' });
          await comparison.getByText('Corrected notice').waitFor();
          await tap(page.getByRole('button', { name: 'Analyze 835' }), 'Open claim remittance');
          const currentAdvice = page.getByRole('dialog', { name: 'Demo 835' });
          await currentAdvice.locator('.x12-detail').getByText('WM-10481', { exact: true }).waitFor();
          await tap(currentAdvice.getByText('Close analysis'), 'Close claim remittance');
          await currentAdvice.waitFor({ state: 'detached' });
          assert.equal(await comparison.getByText('$1,060.00').count(), 2);
          assert.equal(await comparison.getByText('DEMO-WM-10481-1').count(), 2);
          await page
            .locator('.bank-balances div')
            .filter({ hasText: 'Reserved' })
            .getByText('$1,060.00')
            .waitFor();
          await openActions();
          await command('Confirm corrected settlement');
          await nextStep();
          continue;
        }
        await tap(page.getByRole('button', { name: action, exact: true }), action);
        await nextStep();
      }
      const paymentAction = page.getByRole('link', { name: 'View payments' });
      await paymentAction.waitFor();
      await page.locator('.demo-transfer').getByText('Example Community Hospital').waitFor();
      assert.ok(await paymentAction.evaluate((el) => el.offsetHeight >= 44));
      await closeActions();
      for (const action of [
        page.getByRole('button', { name: 'Audit trail', exact: true }),
        page.getByRole('link', { name: 'Review 837', exact: true }),
      ])
        assert.ok(
          await action.evaluate(
            (el) =>
              getComputedStyle(el).borderTopStyle === 'solid' &&
              el.getBoundingClientRect().height >= 44,
          ),
        );
      await tap(page.locator('.review-checks summary'), 'Verify reviewer approval');
      await page.getByText('Reviewer approval · Recorded').waitFor();
      await openActions();
      await tap(page.getByRole('link', { name: 'View payments' }), 'View payments');
      assert.equal(demo.list().find((c) => c.id === 'WM-10481').stage, 'complete');
      const row = page.locator('.pipeline li').filter({ hasText: 'WM-10481' });
      await tap(row.getByRole('button', { name: 'Review 835' }), 'Review 835');
      const dialog = page.getByRole('dialog');
      await dialog
        .getByText(/WM-10481/)
        .first()
        .waitFor();
      await dialog.getByText(/Rezilient → S3 → FinThrive/).waitFor();
      await dialog.getByText('Example Community Hospital', { exact: true }).first().waitFor();
      await dialog.getByText(/Unmatched 999 · 835-WM-10481-2/).waitFor();
      await dialog.getByText(/Verified replacement · 835-WM-10481-1/).waitFor();
      const paidClaim = demo.list().find(c => c.id === 'WM-10481');
      const inspectField = async (modal, query, value) => {
        await modal.getByRole('searchbox').fill(query);
        await modal.locator('.x12-list button').first().tap();
        await modal.locator('.x12-detail').getByText(value, { exact: true }).waitFor();
      };
      await tap(dialog.getByRole('button', { name: 'Analyze 835' }), 'Open remittance fields');
      const advice = page.getByRole('dialog', { name: 'Demo 835' });
      await advice.locator('.x12-detail').getByText(paidClaim.id, { exact: true }).waitFor();
      await inspectField(advice, 'TRN02', 'DEMO-WM-10481-1');
      await inspectField(advice, 'N102', 'Example Community Hospital');
      await inspectField(advice, 'BPR02', (paidClaim.pricedLines.reduce((sum,l) => sum + l.allowed, 0) / 100).toFixed(2));
      await inspectField(advice, 'SVC03', (paidClaim.pricedLines[0].allowed / 100).toFixed(2));
      await tap(advice.getByText('Close analysis'), 'Close remittance fields');
      await advice.waitFor({ state: 'detached' });
      assert.deepEqual(demo.list().find(c => c.id === paidClaim.id), paidClaim);
      await tap(dialog.getByRole('button', { name: 'Close' }), 'Close 835');
      await page.goto(root + '/pipeline');
      await tap(row.getByRole('button', { name: 'Review 837' }), 'Review 837');
      await dialog.getByText(/FinThrive → S3 → Rezilient/).waitFor();
      await dialog
        .getByText(/WM-10481/)
        .first()
        .waitFor();
      await tap(dialog.getByRole('button', { name: 'View line 1 in 837' }), 'Open service line');
      const service = page.getByRole('dialog', { name: 'Demo 837' });
      await service.getByText(/· LX · Service line/).waitFor();
      await service.locator('.x12-detail').getByText('1', { exact: true }).waitFor();
      await service.getByText('LX01 · Line number').waitFor();
      await inspectField(service, 'SV203', (paidClaim.lines[0].billed / 100).toFixed(2));
      await inspectField(service, paidClaim.member, paidClaim.member);
      await inspectField(service, paidClaim.submittedPayerId, paidClaim.submittedPayerId);
      await tap(service.getByText('Close analysis'), 'Close service line');
      await page.locator('dialog.edi-evidence').waitFor({ state: 'detached' });
      await tap(page.getByRole('dialog', { name: 'Incoming 837' }).getByRole('button', { name: 'Close', exact: true }), 'Close 837');
      await page.goto(root + '/flow?claim=WM-10481');
      await openActions();
      await tap(
        page.getByRole('button', { name: 'Simulate bank return' }),
        'Return the full payment',
      );
      await actions.waitFor({ state: 'detached' });
      const returned = page.getByRole('region', { name: 'Bank return history' });
      await returned.getByText('Previously reconciled').waitFor();
      await returned.getByText('$1,060.00').waitFor();
      const balances = page.locator('.bank-balances');
      await balances.getByText('$5,000.00').waitFor();
      assert.equal(await balances.getByText('$0.00').count(), 2);
      await page.goto(root + '/queue');
      await tap(page.locator('.cards button').filter({ hasText: 'Escalated' }), 'Filter returns');
      await page.getByLabel('Payment hold', { exact: true }).selectOption('Bank return');
      await page.getByText('Finance · Check returned funds').waitFor();
      await tap(
        page.getByRole('link', { name: 'WM-10481', exact: true }),
        'Inspect returned payment',
      );
      await openActions();
      await tap(
        page.getByRole('button', { name: 'Record return review' }),
        'Record Finance review',
      );
      await actions.waitFor({ state: 'detached' });
      await returned.getByText('Review recorded').waitFor();
      await page.reload();
      await openActions();
      await tap(page.getByRole('button', { name: 'Resolve bank return' }), 'Resolve bank return');
      await actions.waitFor({ state: 'detached' });
      await page.getByText('Resolved · Unpaid').waitFor();
      await returned.getByText('Return resolved').waitFor();
      await openActions();
      await page.getByRole('link', { name: 'Back to review queue' }).waitFor();
      await closeActions();
      page.once('dialog', (d) => d.accept());
      await tap(page.getByRole('button', { name: 'Restart demo' }), 'Start a fresh walkthrough');
      await openActions();
      await page.getByRole('button', { name: 'Archive file' }).waitFor();
      const restartedSwitch = page.getByRole('switch', {
        includeHidden: true,
        name: 'Show AI investigation guidance',
      });
      const guidance = page.locator('.next-step');
      await guidance.getByText('AI recommendation').waitFor();
      await guidance.getByText(/Archive the original 837I/).waitFor();
      await actions.getByText(/Run 2/).waitFor();
      assert.equal(await restartedSwitch.getAttribute('aria-checked'), 'true');
      assert.equal(await guidance.getByRole('button', { name: 'Escalate with AI' }).count(), 0);
      await closeActions();
      await tap(restartedSwitch, 'Disable after restart');
      await openActions();
      await guidance.getByText('What happens next').waitFor();
      await closeActions();
      await page.reload();
      await openActions();
      await guidance.getByText('What happens next').waitFor();
      await closeActions();
      assert.equal(await restartedSwitch.getAttribute('aria-checked'), 'false');
      await tap(restartedSwitch, 'Restore after restart');
      await openActions();
      await guidance.getByText('AI recommendation').waitFor();
      await closeActions();
      await tap(
        page.getByRole('button', { name: 'Audit trail', exact: true }),
        'Open claim history',
      );
      const audit = page.getByRole('dialog', { name: 'Claim audit trail' });
      await audit.getByLabel('Audit run').selectOption('1');
      await audit.getByText('Record return review', { exact: true }).waitFor();
      await audit.getByText('Resolve bank return', { exact: true }).waitFor();
      await audit.getByText(/Full return matched/).waitFor();
      await audit.getByText('Claims reviewer · AI-assisted referral', { exact: false }).waitFor();
      await audit
        .getByText(/Demo · Finance · Preparer/)
        .first()
        .waitFor();
      await audit
        .getByText(/Demo · Automation/)
        .first()
        .waitFor();
      await audit.getByLabel('Audit run').selectOption('2');
      await audit.getByText('Restart demo', { exact: true }).waitFor();
      assert.equal(await audit.getByText('Record return review', { exact: true }).count(), 0);
      await tap(audit.getByRole('button', { name: 'Close audit trail' }), 'Close claim history');
      await page.goto(root + '/pipeline?view=payments');
      const paymentSearch = page.getByRole('searchbox', { name: 'Search payments' });
      await paymentSearch.fill('RETURN-WM-10481-2');
      await page.getByText('No results for this search.').waitFor();
      await paymentSearch.fill('SIM-WM-10481-1');
      await row.getByText('Returned', { exact: true }).waitFor();
      await paymentSearch.fill('RETURN-WM-10481-1');
      await row.getByText('Original payment').waitFor();
      assert.equal(await row.count(), 1);
      await tap(row.getByRole('button', { name: /DEMO-WM-10481-1/ }), 'Review prior return');
      await returned.getByText('RETURN-WM-10481-1').waitFor();
      await dialog.getByText('SIM-WM-10481-1').waitFor();
      await tap(dialog.getByRole('button', { name: 'Close' }), 'Close return');
      await tap(row.getByRole('button', { name: 'Review 835' }), 'Review original remittance');
      await dialog.getByText(/Payment returned · Net paid/).waitFor();
      await dialog.getByText(/Inbound 999 matched/).waitFor();
      await page.goto(root + '/flow?claim=WM-10478');
      await openActions();
      for (const name of [
        ...presentationActions.slice(0, 2),
        'Reject exact duplicate',
        'Close confirmed duplicate',
      ]) {
        await tap(page.getByRole('button', { name, exact: true }), name);
        await nextStep();
      }
      await closeActions();
      await page.getByText('Closed · Duplicate').waitFor();
      assert.equal(await page.getByRole('button', { name: 'Approve claim' }).count(), 0);
      await openActions();
      await tap(page.getByRole('link', { name: 'Back to review queue' }), 'Return after duplicate');
      await page.goto(root + '/flow?claim=WM-10482');
      await openActions();
      const command = (name) => tap(page.getByRole('button', { name, exact: true }), name);
      for (const step of presentationActions.slice(0, 2)) {
        await command(step);
        await nextStep();
      }
      await command('Reject exact duplicate');
      await nextStep();
      await page.getByText(/Same reference/).waitFor();
      assert.equal(await page.locator('.encounter-check').count(), 0);
      await command('Submit corrected 837');
      await nextStep();
      for (const step of presentationActions.slice(0, 6)) {
        await command(step);
        await nextStep();
      }
      await page
        .getByRole('heading', { includeHidden: true, name: 'Escalated · Potential duplicate' })
        .waitFor();
      await command('Simulate missing 837');
      await nextStep();
      await page
        .getByRole('heading', { includeHidden: true, name: 'Escalated · Check duplicate evidence' })
        .waitFor();
      await page.goto(root + '/queue');
      await page.getByText('Operations · Restore earlier 837').waitFor();
      await tap(page.getByRole('link', { name: 'WM-10482', exact: true }), 'Open missing evidence');
      await openActions();
      assert.equal(await page.locator('.encounter-check').count(), 0);
      await command('Restore earlier 837');
      await nextStep();
      await page.getByText(/Different references/).waitFor();
      assert.ok(
        await page.getByRole('button', { name: 'Confirm separate encounter' }).isDisabled(),
      );
      const actionSizes = await page
        .locator('.next-step .actions button:visible, .next-step .ai-launch:visible')
        .evaluateAll((els) => els.map((el) => [el.offsetWidth, el.offsetHeight]));
      assert.ok(actionSizes.length >= 2);
      assert.ok(actionSizes.every(([w, h]) => w === actionSizes[0][0] && h >= 44));
      const manualUrl = page.url();
      await closeActions();
      await tap(page.getByRole('switch', { name: 'Show AI investigation guidance' }), 'Disable AI');
      await openActions();
      await command('Review manually');
      await tap(page.locator('.encounter-check label'), 'Verify separate visit');
      await command('Confirm separate encounter');
      await nextStep();
      await page.locator('.manual-review > button[aria-expanded="false"]').waitFor();
      await command('Review manually');
      assert.equal(page.url(), manualUrl);
      await page.getByRole('button', { name: 'Approve claim' }).waitFor();
      assert.equal(demo.list().find((c) => c.id === 'WM-10482').stage, 'review');
      assert.deepEqual(errors, []);
      console.log(
        width +
          'px touch workflow passed for 999 recovery, payment correction and return, patient recovery, both documents and duplicate review',
      );
    } finally {
      await context.close();
      await rm(dir, { recursive: true, force: true });
    }
  }));
  const failures = results.flatMap((result, i) => result.status === 'rejected'
    ? [new Error(phoneWidths[i] + 'px touch workflow', { cause: result.reason })]
    : []);
  if (failures.length) throw new AggregateError(failures, 'Phone regression failed');
} finally {
  await browser.close();
}
