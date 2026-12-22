import assert from 'node:assert/strict';
import { createReceiptStore } from '@rez-claims/db';
import { browserSandbox } from './lab-db.mjs';
import { stage } from './contention.mjs';
import { withControlBrowser } from './control-browser.mjs';
import { checkPhonePanel } from './phone-layout.mjs';

await browserSandbox((lab) =>
  stage(lab, 1, async ({ store, rows: [claim], ids: [batch] }) => {
    const receipts = createReceiptStore(lab.url);
    const run = () => store.list(undefined, batch);
    const before = await run();
    try {
      await withControlBrowser(
        lab.root,
        receipts,
        async (page, origin) => {
          const button = (name) => page.getByRole('button', { name, exact: true });
          const design = page.getByRole('combobox', { name: 'Family deductible', exact: true });
          async function inspect(panel, name) {
            await checkPhonePanel(page, panel);
            for (const width of [320, 1440]) {
              await page.setViewportSize({ width, height: 900 });
              if (process.env.BENEFIT_SHOTS)
                await panel.screenshot({
                  path: process.env.BENEFIT_SHOTS + name + '-' + width + '.png',
                });
            }
          }
          await page.goto(origin + '/operations?tab=Benefits');
          await button('Benefit comparison').click();
          const standard = page.getByRole('region', { name: 'Standard example' });
          await standard
            .getByText(/Individual remaining/)
            .first()
            .waitFor();
          await design.selectOption('AGGREGATE');
          await standard.getByText('Member $760.00 · Plan $240.00', { exact: true }).waitFor();
          assert.equal(await standard.getByText(/Individual remaining/).count(), 0);
          await inspect(page.locator('section').filter({ has: design }).last(), 'controls');
          await button('Add sample service').click();
          await standard.getByText('Member $760.00 → $360.00', { exact: true }).waitFor();
          await inspect(standard, 'late');
          await button('Reverse SYN-3').click();
          await standard.getByText('Member $360.00 → $760.00', { exact: true }).waitFor();
          await button('Reset examples').click();
          assert.equal(await design.inputValue(), 'EMBEDDED');
          await page.goto(origin + '/runs?batch=' + batch + '&claim=' + claim.id);
          const panel = page.locator('.claim-cost');
          await panel.locator('summary').click();
          await design.selectOption('AGGREGATE');
          await page.getByLabel('Deductible progress').selectOption('met');
          const example = panel.getByRole('region', { name: 'Standard', exact: true });
          await example.getByText('Member $25.00', { exact: true }).waitFor();
          await inspect(panel, 'claim');
          await design.selectOption('EMBEDDED');
          assert.equal(await page.getByLabel('Deductible progress').inputValue(), 'sample');
          await example.getByText('Member $125.00', { exact: true }).waitFor();
        },
        store,
      );
      assert.deepEqual(await run(), before);
      console.log(
        'Verified family allocation, late service, reversal, reset and read-only claim comparison.',
      );
    } finally {
      await receipts.close();
    }
  }),
);
