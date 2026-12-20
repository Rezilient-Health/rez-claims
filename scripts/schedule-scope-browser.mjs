import { browserSandbox } from './lab-db.mjs';
import { createReceiptStore, createLocalClaims } from '@rez-claims/db';
import { withControlBrowser } from './control-browser.mjs';
import assert from 'node:assert/strict';

await browserSandbox(async ({ url, root }) => {
  const receipts = createReceiptStore(url),
    store = createLocalClaims(url);
  try {
    await withControlBrowser(
      root,
      receipts,
      async (page, origin) => {
        await page.goto(origin + '/operations?tab=Reference%20data');
        await page.getByText(/Proposed fee schedules/).click();
        const rows = ['Professional', 'ASP', 'IP', 'OP'].flatMap((section, i) =>
          Array.from({ length: 20 + i }, (_, j) => ({
            section,
            sheet: 'Test',
            row: j + 1,
            fields: ['TEST1', '', section],
            flags: j % 4 === 0 ? ['Check'] : [],
          })),
        );
        await page
          .getByLabel('Open private schedule')
          .setInputFiles({
            name: 'test.json',
            mimeType: 'application/json',
            buffer: Buffer.from(
              JSON.stringify({
                format: 'schedule-review-v1',
                sources: ['a'.repeat(64), 'b'.repeat(64)],
                rows,
              }),
            ),
          });
        const scope = page.getByRole('region', { name: 'Schedule coverage' });
        await scope.getByRole('button', { name: /Professional.*20 rows.*5 flagged/ }).click();
        assert.equal(await page.getByLabel('Filter schedule').inputValue(), 'Professional');
        for (const width of [1440, 768, 320]) {
          await page.setViewportSize({ width, height: 900 });
          assert.equal(await scope.locator('button[aria-pressed=true]').count(), 1);
          assert.ok(await scope.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
          if (process.env.SCOPE_SHOTS)
            await scope.screenshot({ path: process.env.SCOPE_SHOTS + width + '.png' });
        }
        await scope.getByRole('button', { name: /Outpatient/ }).click();
        assert.equal(await page.getByLabel('Filter schedule').inputValue(), 'OP');
        await scope.getByRole('button', { name: /Outpatient/ }).click();
        assert.equal(await page.getByLabel('Filter schedule').inputValue(), '');
        await page.getByRole('button', { name: 'Clear schedule' }).click();
        assert.equal(await scope.count(), 0);
        console.log('Schedule coverage filters and layout verified at 320, 768 and 1440 pixels.');
      },
      store,
    );
  } finally {
    await Promise.all([receipts.close(), store.close()]);
  }
});
