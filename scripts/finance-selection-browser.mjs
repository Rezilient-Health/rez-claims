import assert from 'node:assert/strict';
import { browserSandbox } from './lab-db.mjs';
import { stage } from './contention.mjs';
import { withControlBrowser } from './control-browser.mjs';
import { checkPhonePanel } from './phone-layout.mjs';
import { createReceiptStore } from '@rez-claims/db';

await browserSandbox((lab) =>
  stage(lab, 1, async ({ store, ids: [batch] }) => {
    const receipts = createReceiptStore(lab.url);
    try {
      const read = async () => (await store.list(undefined, batch))[0];
      for (const { id, version } of (await read()).claims.filter((c) => c.claim === 'REVIEW'))
        await store.command({ action: 'approve', id, version }, 'reviewer');
      await withControlBrowser(
        lab.root,
        receipts,
        async (page, origin) => {
          page.on('pageerror', (e) => console.log(e.message));
          await page.goto(origin + '/operations?tab=Payments&view=Finance');
          const panel = page.getByRole('region', { name: 'Finance runs' });
          const button = (name) => panel.getByRole('button', { name, exact: true });
          async function shot(stage) {
            await checkPhonePanel(page, panel);
            if (process.env.PLAN_SHOTS)
              for (const width of [1440, 768, 390]) {
                await page.setViewportSize({ width, height: 900 });
                await panel.screenshot({
                  path: process.env.PLAN_SHOTS + 'selection-' + stage + width + '.png',
                });
              }
          }
          try {
            await button('Select claims').click();
            const choices = panel.getByRole('checkbox');
            assert.equal(await choices.count(), 5);
            for (const c of await choices.all()) await c.check();
            await button('Review selection').click();
            await panel.getByText(/Reserve \$1,075.00 for 5 claims/).waitFor();
            await shot('review');
            await button('Confirm reservation').click();
            await button('Review release').waitFor();
            await panel.getByRole('link').first().click();
            await page.setViewportSize({ width: 1440, height: 900 });
            await page.getByRole('link', { name: 'Review reserved run' }).click();
            await button('Review release').click();
            await shot('release');
            await button('Authorize release').click();
            await panel.getByText(/Release authorized/).waitFor();
            await page.reload();
            await panel.getByText(/Release authorized/).waitFor();
            await shot('released');
            assert.equal((await read()).claims.filter((c) => c.payment === 'RESERVED').length, 5);
            await panel.getByRole('link').first().click();
            await page.setViewportSize({width:1440,height:900});
            await page.waitForURL(
              (url) => url.pathname === '/runs' && url.searchParams.get('batch') === batch,
            );
            await page.getByRole('button',{name:'Initiate payout',exact:true}).waitFor();
            await page.waitForLoadState('networkidle');
          } catch (e) {
            console.log((await page.locator('body').innerText()).slice(0, 860));
            throw e;
          }
        },
        store,
        process.env.CLAIMS_TEST_DIST ?? 'dist',
      );
    } finally {
      await receipts.close();
    }
  }),
);
