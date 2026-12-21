import assert from 'node:assert/strict';
import { AlertSettings } from '@rez-claims/contracts';
import { createReceiptStore } from '@rez-claims/db';
import { browserSandbox } from './lab-db.mjs';
import { withControlBrowser } from './control-browser.mjs';
import { stage } from './contention.mjs';
import { checkPhonePanel } from './phone-layout.mjs';
await browserSandbox((lab) =>
  stage(lab, 1, async ({ store }) => {
    const intake = createReceiptStore(lab.url);
    try {
      const { rows } = await store.overview();
      const hold =
        rows.find((x) => x.scenario === 'zero-pay') ?? rows.find((x) => x.claim === 'HELD');
      await lab.db.query(
        "UPDATE local_events SET at=now()-interval '2 days' WHERE revision=0 AND claim_id=$1",
        [hold.id],
      );
      await lab.db.query(
        "UPDATE inbound_files SET received_at=now()-interval '2 days 1 minute' WHERE receipt_id=$1",
        [hold.receipt],
      );
      const alerts = await store.alerts(AlertSettings.parse({}));
      assert.deepEqual(
        alerts.rows.filter((x) => x.kind === 'Review overdue').map((x) => x.claim),
        [hold.id],
      );
      await withControlBrowser(
        lab.root,
        intake,
        async (page, origin) => {
          await page.goto(origin + '/operations?tab=Reports');
          const panel = page.getByRole('region', { name: 'Queue aging' });
          await panel.getByText(/1 overdue for review/).waitFor();
          for (const width of [1440, 320]) {
            await page.setViewportSize({ width, height: 800 });
            if (process.env.QUEUE_SHOTS)
              await panel.screenshot({ path: process.env.QUEUE_SHOTS + width + '.png' });
          }
          await checkPhonePanel(page, panel);
          await panel.getByRole('button', { name: 'Overdue reviews only' }).click();
          assert.equal(await panel.locator('.aging-row').count(), 1);
          assert.equal(
            await panel.getByRole('link').getAttribute('href'),
            '/runs?batch=' + hold.batch + '&claim=' + hold.id,
          );
          await panel.getByLabel('Responsible team').selectOption('finance');
          await panel.getByText('No matching work.').waitFor();
          await panel.getByLabel('Responsible team').selectOption('reviewer');
          await panel.getByLabel('Work stage').selectOption('Review');
          await panel.getByText(/Review overdue ·/).waitFor();
          await page.getByLabel('Exchange source').selectOption('s3');
          await panel.getByText('No matching work.').waitFor();
        },
        store,
      );
    } finally {
      await intake.close();
    }
  }),
);
