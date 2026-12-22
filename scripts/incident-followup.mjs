import assert from 'node:assert/strict';
import { createReceiptStore, createServiceDesk, serviceMonitor } from '@rez-claims/db';
import { serviceFixture } from './service-clock-drill.mjs';
import { withControlBrowser } from './control-browser.mjs';
import { checkPhonePanel } from './phone-layout.mjs';

// The test host, never the browser, supplies one authorized incident.
export function followup({ url, root }, store, incident) {
  const funding = incident.reason === 'Funding wait';
  const { primary, backup, policy } = serviceFixture();
  const grant = funding
    ? {
        ...primary,
        team: 'Finance',
        employee: { ...primary.employee, role: 'finance' },
      }
    : backup;
  const team = grant.team;
  policy.owners[funding ? 'Payment discrepancy' : 'Engineering'] = {
    primary: team,
    backup: 'Operations',
  };
  const desk = createServiceDesk(url, async () => grant);
  const scope = { ...incident, employer: grant.employer };
  const observe = () => store.incidentRecovery(scope);
  const monitor = serviceMonitor(desk, grant, policy, async () => [await observe()]);
  const current = async () => (await monitor())[0];
  const decide = (row, step) =>
    monitor({
      key: row.key,
      employer: grant.employer,
      revision: row.revision,
      base: row.history.length,
      step,
      confirmed: true,
      evidence: 'SYN-INCIDENT',
      alertDigest: row.alert.digest,
    });
  return {
    scope,
    current,
    decide,
    close: () => desk.close(),
    async start() {
      const open = await current();
      assert.equal(open.clock.primary, team);
      assert.equal(open.resolved, false);
      assert.equal(open.alert.recovery, funding ? 'SHORTFALL' : 'EXHAUSTED');
      await decide(open, 'acknowledge');
      const signed = await current();
      await assert.rejects(decide(signed, 'close'), /SERVICE_CHANGED/);
      return signed;
    },
    async finish(stale) {
      const ready = await current();
      assert.equal(ready.key, stale.key);
      assert.equal(ready.resolved, true);
      assert.equal(ready.alert.recovery, funding ? 'RESERVED' : 'REPLAYED');
      assert.notEqual(ready.alert.digest, stale.alert.digest);
      await assert.rejects(decide(stale, 'close'), /SERVICE_CHANGED/);
      assert.doesNotMatch(
        JSON.stringify(ready),
        /SYN-M[0-9]|amount_cents|receipt_id|claimReference/,
      );
      const receipts = createReceiptStore(url);
      try {
        await withControlBrowser(
          root,
          receipts,
          async (page, origin) => {
            await page.goto(origin + '/operations');
            const panel = page.getByRole('region', { name: 'Service follow-up' });
            await panel
              .getByText(
                funding ? /Reservation verified against/ : /Pricing completed in a verified replay/,
              )
              .waitFor();
            await checkPhonePanel(page, panel);
            const button = panel.getByRole('button', { name: 'Close alert', exact: true });
            assert.ok(await button.isDisabled());
            await panel.getByLabel('Evidence reference').fill('SYN-CHECKED');
            await panel.getByRole('checkbox').check();
            for (const width of [1440, 320]) {
              await page.setViewportSize({ width, height: 850 });
              if (process.env.INCIDENT_SHOTS)
                await panel.screenshot({
                  path: process.env.INCIDENT_SHOTS + team + width + '.png',
                });
            }
            await button.click();
            await panel.getByText('Closed by ' + team).waitFor();
          },
          store,
          'dist',
          { access: async () => grant.employee, monitor: () => monitor },
        );
      } finally {
        await receipts.close();
      }
      const closed = await current();
      assert.deepEqual(
        closed.history.map((e) => e.step),
        ['acknowledge', 'close'],
      );
      assert.equal(closed.history[1].alertDigest, ready.alert.digest);
      await assert.rejects(decide(ready, 'close'), /SERVICE_CHANGED/);
    },
  };
}
