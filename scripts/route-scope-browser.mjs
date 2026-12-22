import assert from 'node:assert/strict';
import { createLocalClaims, createReceiptStore } from '@rez-claims/db';
import { browserSandbox } from './lab-db.mjs';
import { withControlBrowser } from './control-browser.mjs';

await browserSandbox(async ({ root, url }) => {
  const store = createLocalClaims(url),
    receipts = createReceiptStore(url);
  try {
    await withControlBrowser(
      root,
      receipts,
      async (page, origin) => {
        const session = await page.request.post(origin + '/api/session', {
          headers: { 'x-synthetic-run': '1', 'x-synthetic-operator': 'admin' },
        });
        assert.ok(session.ok());
        await page.goto(origin + '/operations?tab=Employers');
        await page.getByRole('button', { name: 'Register employer', exact: true }).click();
        const select = page.getByRole('combobox', { name: 'Claim comparison', exact: true });
        await select.waitFor();
        assert.equal(await select.inputValue(), '');
        await select.selectOption('PB');
        await page.getByLabel('Provider network version').fill('SYN-NET-A');
        const save = page.getByRole('button', { name: 'Add route', exact: true });
        const check = page.getByRole('checkbox', { name: /verified the network/ });
        assert.equal(await check.isChecked(), false);
        assert.ok(await check.evaluate((el) => el.validity.valueMissing));
        await check.check();
        await page.getByLabel('Provider network version').fill('SYN-NET-B');
        assert.equal(await check.isChecked(), false);
        await page.getByLabel('Provider network version').fill('SYN-NET-A');
        await check.check();
        await store.operate({
          action: 'add_route', revision: 1, group: 'SYN-A', plan: 'SYN-BASIC',
          system: 'SYN-X', location: 'SYN-OTHER', contract: 'SYN-AX',
          schedule: 'SYN-V2', funding: 'SYN-FB', start: '2026-01-01', end: '2026-12-31',
        });
        await page.getByRole('button', { name: 'Refresh', exact: true }).click();
        await page.getByText(/SYN-OTHER .*SYN-FB/).last().waitFor();
        assert.equal(await check.isChecked(), false, 'new group revision requires fresh confirmation');
        assert.equal(await select.inputValue(), 'PB');
        assert.equal(await page.getByLabel('Provider network version').inputValue(), 'SYN-NET-A');
        const panel = page.getByRole('heading', { name: 'Plan routes' }).locator('../..');
        for (const width of [1440, 768, 320]) {
          await page.setViewportSize({ width, height: 860 });
          assert.ok(
            await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
          );
          const box = await check.boundingBox();
          const label = await panel.getByText(/I verified the network/).boundingBox();
          assert.ok(box.x + box.width < label.x && Math.abs(box.y - label.y) < 5);
          if (process.env.FLOW_SHOTS)
            await panel.screenshot({ path: process.env.FLOW_SHOTS + width + '.png' });
        }
        await check.check();
        await save.click();
        await page.getByText('Route added', { exact: true }).nth(1).waitFor();
        await page.reload();
        await page.getByText('SYN-NET-A · Professional comparison', { exact: true }).waitFor();
        assert.equal(await select.inputValue(), '');
        console.log(
          'Admin route starts off, requires confirmation after a revision change, persists after reload and fits all three widths.',
        );
      },
      store,
    );
  } finally {
    await receipts.close();
    await store.close();
  }
});
