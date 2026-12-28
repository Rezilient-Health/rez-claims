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
          const reason = panel.getByLabel('Exception reason');
          await reason.selectOption({ label: 'Zero payment' });
          await panel.getByText(/1 open · 1 overdue for review/).waitFor();
          assert.equal(await panel.locator('.aging-row').count(), 1);
          await panel.getByLabel('Work stage').selectOption('Payment');
          await panel.getByText('No matching work.').waitFor();
          assert.equal(await reason.inputValue(), 'Zero payment');
          await panel.getByLabel('Work stage').selectOption('');
          await checkPhonePanel(page, panel);
          await reason.selectOption('');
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
          const [batch] = await store.list(undefined, hold.batch);
          let version = batch.claims.find((c) => c.id === hold.id).version;
          const update = (role, operation, owner) =>
            store.command(
              {
                action: 'review_update',
                id: hold.id,
                version: version++,
                operation,
                owner,
                ...(operation === 'RETURN' && { confirmedReview: 'CLAIM_EVIDENCE' }),
                note: 'Check the synthetic service date.',
              },
              role,
            );
          await update('reviewer', 'ESCALATE', 'PRICING');
          await update('pricing', 'ASSIGN', 'BENEFITS');
          await update('benefits', 'NOTE', 'BENEFITS');
          const overdueFor = async (team) =>
            (await store.alerts(AlertSettings.parse({ team }))).rows
              .filter((x) => x.kind === 'Review overdue')
              .map((x) => x.claim);
          assert.deepEqual(await overdueFor('Pricing'), []);
          assert.deepEqual(await overdueFor('Benefits'), [hold.id]);
          await page.goto(origin + '/operations?tab=Reports');
          await panel.getByText(/Benefits wait · Under 1 min/).waitFor();
          await panel.getByRole('button', { name: 'Overdue reviews only' }).click();
          await panel.getByLabel('Work stage').selectOption('Escalation');
          await panel.getByLabel('Responsible team').selectOption({ label: 'Benefits · 1' });
          await panel.getByText('Review overdue · 2d 0h').waitFor();
          await checkPhonePanel(page, panel);
          const evidence = panel.locator('.aging-evidence');
          await evidence.locator('summary').click();
          const originalStart = (await lab.db.query(
            'SELECT at FROM local_events WHERE claim_id=$1 AND revision=0', [hold.id],
          )).rows[0].at;
          const stamp = at => at.toISOString().replace('T', ' ').replace('Z', '');
          await evidence.getByText(stamp(originalStart), {exact:true}).waitFor();
          await evidence.getByText(stamp(new Date(originalStart.getTime() + 86400000)), {exact:true}).waitFor();
          // The initial review appears before receipt. Keep the source alert
          // with Benefits but withhold unverified durations and deadlines.
          const shift = at => lab.db.query('UPDATE local_events SET at=$1 WHERE claim_id=$2 AND revision=0',
            [at, hold.id]);
          await shift(new Date(originalStart.getTime() - 120000));
          assert.deepEqual(await overdueFor('Benefits'), [hold.id]);
          await page.reload();
          const gaps = panel.getByRole('button', {name:'Incomplete timing only'});
          await panel.getByText(/0 overdue for review · 1 overdue alert needs verification/).waitFor();
          await gaps.click();
          await panel.getByText(/Review started before receipt/).waitFor();
          await panel.getByText('Benefits wait · Unknown').waitFor();
          assert.equal(await panel.locator('.aging-row').count(), 1);
          await evidence.locator('summary').click();
          assert.equal(await evidence.getByText('Review threshold').count(), 0);
          await panel.getByRole('button', {name:'Overdue reviews only'}).click();
          assert.equal(await panel.getByLabel('Responsible team').locator('[value=benefits]').textContent(), 'Benefits · 1');
          for (const width of [1440,320]) {
            await page.setViewportSize({width,height:880});
            await checkPhonePanel(page,panel);
            if (process.env.QUEUE_SHOTS)
              await panel.screenshot({path:process.env.QUEUE_SHOTS+'disputed-'+width+'.png'});
          }
          await shift(originalStart);
          // An independent intake block must not transfer the overdue
          // review to Operations or hide it from the assigned specialist.
          const original = (await lab.db.query(
            "SELECT id,sha256 FROM local_documents WHERE claim_id=$1 AND kind='999'", [hold.id],
          )).rows[0];
          const change = digest => lab.db.query(
            'UPDATE local_documents SET sha256=$1 WHERE id=$2', [digest, original.id],
          );
          await change('0'.repeat(64));
          assert.deepEqual(await overdueFor('Benefits'), [hold.id]);
          assert.deepEqual(await overdueFor('Operations'), []);
          await page.reload();
          await panel.getByText(/1 overdue for review/).waitFor();
          const team = panel.getByLabel('Responsible team');
          const late = panel.getByRole('button', { name: 'Overdue reviews only' });
          await late.click();
          assert.equal(await team.locator('[value=benefits]').textContent(), 'Benefits · 1');
          assert.equal(await team.locator('[value=admin]').textContent(), 'Operations · 0');
          await team.selectOption('benefits');
          await panel.getByText('Review paused for verification').waitFor();
          await checkPhonePanel(page, panel);
          if (process.env.QUEUE_SHOTS)
            await panel.screenshot({ path: process.env.QUEUE_SHOTS + 'blocked-320.png' });
          await team.selectOption('admin');
          await panel.getByText('No matching work.').waitFor();
          await late.click();
          await panel.getByText('Verify acknowledgment', {exact: true}).waitFor();
          await panel.getByText(/0 overdue for review/).waitFor();
          await change(original.sha256);
          await page.reload();
          await panel.getByText(/Benefits wait · Under 1 min/).waitFor();
          const now = Date.now();
          await page.clock.setFixedTime(now + 90 * 60000);
          await page.evaluate(() => window.dispatchEvent(new Event('focus')));
          await panel.getByText('Review overdue · 2d 1h').waitFor();
          await panel.getByText('Benefits wait · 1h 30m').waitFor();
          await update('benefits', 'RETURN', 'REVIEWER');
          assert.deepEqual(await overdueFor('Benefits'), []);
          assert.deepEqual(await overdueFor('Reviewer'), [hold.id]);
          const returnedAt = async () =>
            (await store.overview()).rows.find(r => r.id === hold.id).reviewerReturnedAt;
          const since = await returnedAt();
          assert.ok(since);
          await page.clock.setFixedTime(Date.parse(since) + 90 * 60000);
          await page.reload();
          await panel.getByText('Review overdue · 2d 1h').waitFor();
          assert.equal(await panel.getByText(/Benefits wait/).count(), 0);
          const handoff = panel.getByText('Reviewer wait since return · 1h 30m');
          await handoff.waitFor();
          await update('reviewer', 'NOTE', 'REVIEWER');
          assert.equal(await returnedAt(), since);
          await page.reload();
          await handoff.waitFor();
          for (const width of [1440, 320]) {
            await page.setViewportSize({width, height:800});
            await checkPhonePanel(page, panel);
            if (process.env.QUEUE_SHOTS)
              await panel.screenshot({path:process.env.QUEUE_SHOTS+'return-'+width+'.png'});
          }
          await update('reviewer', 'ESCALATE', 'BENEFITS');
          // Keep the confirmed return immutable. Model clock skew only on the
          // new referral in the disposable reporting fixture.
          const reopened = (await store.overview()).rows.find(r => r.id === hold.id).escalatedAt;
          assert.ok(reopened);
          const referralTime = async at => lab.db.query(
            "UPDATE local_review_actions SET at=$2 WHERE claim_id=$1 AND action='ESCALATE' AND revision=$3",
            [hold.id, at, version],
          );
          assert.equal((await referralTime(new Date(Date.parse(since) - 1000))).rowCount, 1);
          assert.deepEqual(await overdueFor('Benefits'), [hold.id]);
          await page.reload();
          await panel.getByLabel('Responsible team').selectOption('benefits');
          await panel.getByText('Benefits wait · Unknown').waitFor();
          await panel.getByText('Review overdue · 2d 1h').waitFor();
          await panel.getByText(/with incomplete timing/).waitFor();
          for (const width of [320, 1440]) {
            await page.setViewportSize({width, height:800});
            await checkPhonePanel(page, panel);
            if (process.env.QUEUE_SHOTS)
              await panel.screenshot({path:process.env.QUEUE_SHOTS+'overlap-'+width+'.png'});
          }
          await referralTime(reopened);
          await page.reload();
          await panel.getByText(/Benefits wait · 1h/).waitFor();
          await update('benefits', 'RETURN', 'REVIEWER');
          const approved = rows.find(x => x.scenario === 'professional');
          await store.command({ action: 'approve', id: approved.id, version: approved.version }, 'reviewer');
          await lab.db.query(
            "UPDATE local_events SET at=now()-interval '1 day' WHERE action='APPROVE' AND claim_id=$1",
            [approved.id],
          );
          await page.reload();
          const outcomes = page.getByRole('heading', { name: 'Review outcomes' }).locator('..');
          await outcomes.getByText('Incomplete timing').waitFor();
          for (const width of [320, 1440]) {
            await page.setViewportSize({ width, height: 800 });
            await checkPhonePanel(page, outcomes);
            if (process.env.QUEUE_SHOTS)
              await outcomes.screenshot({ path: process.env.QUEUE_SHOTS + 'approval-' + width + '.png' });
          }
          // An absent initial event must be visible even though the alert
          // clock conservatively falls back to the start of the run.
          await lab.db.query('DELETE FROM local_events WHERE claim_id=$1 AND revision=0', [hold.id]);
          await page.reload();
          await panel.getByLabel('Responsible team').selectOption('reviewer');
          await panel.getByText('Estimated from run start · Review event missing').waitFor();
          await panel.getByText(/with incomplete timing/).waitFor();
          assert.deepEqual(await overdueFor('Reviewer'), []);
        },
        store,
      );
    } finally {
      await intake.close();
    }
  }),
);
