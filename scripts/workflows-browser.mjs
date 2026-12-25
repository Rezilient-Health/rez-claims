import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { createLocalClaims, createReceiptStore } from '@rez-claims/db';
import { browserSandbox } from './lab-db.mjs';
import { withControlBrowser } from './control-browser.mjs';

// Render the same graph and guide components without rewriting the reviewed files.
execFileSync(process.execPath, ['scripts/workflow-guide/export.mjs', '--check'], { stdio: 'inherit' });

await browserSandbox(async ({ root, url }) => {
  const store = createLocalClaims(url),
    receipts = createReceiptStore(url);
  try {
    await withControlBrowser(
      root,
      receipts,
      async (page, origin) => {
        const session = async (role) => {
          const r = await page.request.post(origin + '/api/session', {
            headers: { 'x-synthetic-run': '1', 'x-synthetic-operator': role },
          });
          assert.ok(r.ok());
        };
        const url = origin + '/operations?tab=Settings&section=workflows';
        for (const role of ['reviewer', 'observer', 'benefits', 'finance', 'pricing']) {
          await session(role);
          assert.equal((await page.request.get(origin + '/api/workflows')).status(), 403);
        }
        await page.goto(url);
        await page.getByRole('navigation', { name: 'Settings sections' }).waitFor();
        assert.equal(await page.getByText('Workflow diagrams').count(), 0);
        await session('admin');
        await page.goto(url);
        const panel = page.getByRole('region', { name: 'Workflow diagrams' });
        const filter = panel.getByLabel('Approval status');
        await filter.selectOption('approved');
        const library = await (await page.request.get(origin + '/api/workflows')).json();
        assert.equal(
          await panel.locator('select[aria-label=Workflow] option').count(),
          library.filter((i) => i.approval).length,
        );
        await filter.selectOption('all');
        for (const { id } of library) {
          await panel.getByLabel('Workflow', { exact: true }).selectOption(id);

          await page
            .waitForFunction(
              (id) => {
                const image = document.querySelector('.workflow-frame img');
                return (
                  image?.naturalWidth > 0 &&
                  document.querySelector('.workflow a[download]')?.download.startsWith(id + '-')
                );
              },
              id,
              { timeout: 10000 },
            )
            .catch(async (e) => {
              console.log(
                page.url(),
                (await panel.innerText()).slice(0, 230),
                await panel
                  .locator('img')
                  .evaluateAll((imgs) => imgs.map((i) => [i.naturalWidth, i.src.length])),
              );
              throw e;
            });
          const guide = panel.locator('.flow-guide');
          assert.equal(await guide.locator('.fg-step').count(), 3);
          assert.equal(await guide.locator('.fg-answers>div').count(), 2);
          const detail = panel.locator('.workflow-detail');
          assert.equal(await detail.evaluate((el) => el.open), false);
          for (const width of [1440, 768, 320]) {
            await page.setViewportSize({ width, height: 860 });
            assert.ok(await guide.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
            if (process.env.FLOW_SHOTS && id === (process.env.FLOW_ID ?? 'plans'))
              await panel.screenshot({ path: process.env.FLOW_SHOTS + 'guide-' + width + '.png' });
          }
          await detail.locator('summary').click();
          const steps = panel.getByRole('region', { name: 'Workflow steps' });
          const reading = panel.locator('.workflow-reading');
          assert.equal(await reading.count(), 1, id + ' requires a readable graph');
          if (!(await reading.evaluate((el) => el.open))) await reading.locator('summary').click();
          const jump = steps.getByLabel('Jump to a step');
          assert.ok((await jump.locator('option').count()) > 1, id);
          const title = steps.getByRole('heading');
          if (id === 'service-clock') {
            const first = 'Session employee matches monitor and employer grant?';
            assert.equal(await title.innerText(), first);
            await steps.getByRole('button', { name: /No.*Deny access/ }).press('Enter');
            await steps.getByText('End of this path').waitFor();
            assert.equal(await title.innerText(), 'Deny access');
            await page.waitForFunction(() =>
              document.activeElement?.matches('.workflow-reader h4'),
            );
            await steps.getByRole('button', { name: 'Back' }).press('Enter');
            await steps.getByRole('heading', { name: first }).waitFor();
            await page.waitForFunction(() =>
              document.activeElement?.matches('.workflow-reader h4'),
            );
            await page.setViewportSize({ width: 320, height: 800 });
            await steps.getByRole('button', { name: /Yes.*Check expected feed/ }).tap();
            await steps
              .getByText('Check expected feed or operational alert', { exact: true })
              .and(title)
              .waitFor();
            await page.waitForFunction(() =>
              document.activeElement?.matches('.workflow-reader h4'),
            );
            await page.setViewportSize({ width: 1440, height: 860 });
            await panel.getByText('100%').click();
            assert.ok(await steps.isVisible());
            assert.equal(await title.innerText(), 'Check expected feed or operational alert');
            await page.setViewportSize({ width: 320, height: 800 });
            await steps.getByRole('button', { name: 'Back' }).tap();
            assert.equal(await title.innerText(), first);
          }
          for (const width of [1440, 768, 320]) {
            await page.setViewportSize({ width, height: 860 });
            if (width === 320)
              await panel
                .getByRole('heading', { name: library.find((d) => d.id === id).title, exact: true })
                .waitFor({ timeout: 3000 });
            assert.ok(
              await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
            );
            assert.ok(await steps.isVisible(), id);
            assert.ok(await steps.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), id);
            if (process.env.FLOW_SHOTS && id === (process.env.FLOW_ID ?? 'plans'))
              await panel.screenshot({ path: process.env.FLOW_SHOTS + width + '.png' });
            await panel.getByText('Fit width').click();
            await panel.getByText('100%').click();
          }
        }
        // An isolated response exercises the approved view without recording a decision.
        const sample = library.map((item, i) => ({
          ...item,
          approval: i === 1 ? { decision: 'RP-0', date: '2026-01-01' } : null,
        }));
        await page.route('**/api/workflows', (route) => route.fulfill({ json: sample }));
        await page.goto(url + '&status=approved');
        await panel.getByRole('link', { name: 'RP-0' }).waitFor();
        assert.equal(
          await panel.getByLabel('Workflow', { exact: true }).inputValue(),
          library[1].id,
        );
        assert.equal(await panel.locator('select[aria-label=Workflow] option').count(), 1);
        await filter.selectOption('pending');
        assert.equal(
          await panel.locator('select[aria-label=Workflow] option').count(),
          library.length - 1,
        );
        console.log(
          'All catalog diagrams rendered at phone, tablet and desktop widths. Restricted roles denied.',
        );
      },
      store,
    );
  } finally {
    await receipts.close();
    await store.close();
  }
});
