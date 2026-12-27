import assert from 'node:assert/strict';
import { serviceDigest } from './service-clock-backup.mjs';
import { archiveDatabase, sandbox } from './recovery-lab.mjs';
import {
  createLocalClaims,
  createReceiptStore,
  createServiceDesk,
  serviceMonitor,
} from '@rez-claims/db';
import { serviceFixture } from './service-clock-drill.mjs';
import { withControlBrowser } from './control-browser.mjs';
import { checkPhonePanel } from './phone-layout.mjs';

// The test host, never the browser, supplies one authorized incident.
export function followup({ url, root, db, name }, store, incident, originalPolicy) {
  const funding = incident.reason === 'Funding wait';
  const match = incident.reason === 'Reconciliation overdue';
  const response = incident.reason === 'Response overdue';
  const { primary, backup, policy: defaults } = serviceFixture();
  const policy = originalPolicy ?? defaults;
  const grant = funding || match
    ? {
        ...primary,
        team: 'Finance',
        employee: { ...primary.employee, role: 'finance' },
      }
    : response ? primary : backup;
  const team = grant.team;
  if (!originalPolicy) {
    const queue = funding || match ? 'Payment discrepancy' : response ? 'External follow-up' : 'Engineering';
    policy.owners[queue] = { primary: team, backup: response ? 'Engineering' : 'Operations' };
  }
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
    policy,
    current,
    decide,
    close: () => desk.close(),
    async start() {
      const open = await current();
      assert.equal(open.clock.primary, team);
      assert.equal(open.resolved, false);
      assert.equal(open.alert.recovery, response ? 'WAITING_REPLY' : match ? 'MATCH_REQUIRED' : funding ? 'SHORTFALL' : 'EXHAUSTED');
      await decide(open, 'acknowledge');
      const signed = await current();
      await assert.rejects(decide(signed, 'close'), /SERVICE_CHANGED/);
      return signed;
    },
    async finish(stale) {
      const ready = await current();
      assert.equal(ready.key, stale.key);
      assert.equal(ready.resolved, true);
      assert.equal(ready.alert.recovery, response ? 'REPLY_ACCEPTED' : match ? 'MATCH_VERIFIED' : funding ? 'RESERVED' : 'REPLAYED');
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
                response ? /999 acceptance verified/ : match ? /Finance reconciliation verified/ : funding ? /Reservation verified against/ : /Pricing completed in a verified replay/,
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
      if (!match && !response && process.argv.includes('--restore')) {
        const fingerprint = await serviceDigest(db);
        const dump = archiveDatabase('pg_dump', name, ['-Fc', '--no-owner', '--no-acl']);
        await sandbox(
          async (target) => {
            archiveDatabase(
              'pg_restore',
              target.name,
              ['--exit-on-error', '--single-transaction', '--no-owner', '--no-acl'],
              dump,
            );
            const copy = createLocalClaims(target.url);
            const restored = createServiceDesk(target.url, async () => grant);
            try {
              const inspect = serviceMonitor(restored, grant, policy, async () => [
                await copy.incidentRecovery(scope),
              ]);
              assert.equal(await serviceDigest(target.db), fingerprint);
              const [row] = await inspect();
              assert.deepEqual(row, closed);
              await assert.rejects(
                inspect({
                  key: row.key,
                  employer: grant.employer,
                  revision: row.revision,
                  base: 1,
                  step: 'close',
                  confirmed: true,
                  evidence: 'SYN-CHECKED',
                  alertDigest: ready.alert.digest,
                }),
                /SERVICE_CHANGED/,
              );
              // Corrupt only the disposable restored copy. The service signature alone is insufficient.
              const claim = funding
                ? scope.claim
                : (
                    await target.db.query(
                      'SELECT id FROM local_claims WHERE batch_id=$1 AND scenario=(SELECT scenario FROM local_claims WHERE id=$2)',
                      [scope.replay, scope.claim],
                    )
                  ).rows[0].id;
              if (!funding) {
                for (const [id, action] of [[scope.claim, 'JOB_RETRY'], [claim, 'JOB_STARTED']]) {
                  const altered = await target.db.query(
                    `UPDATE audit_events SET action='MISSING_TEST_EVENT'
                     WHERE id=(SELECT id FROM audit_events WHERE entity='claim_job'
                       AND entity_id=(SELECT job_id FROM local_claims WHERE id=$1)
                       AND action=$2 LIMIT 1) RETURNING id`,
                    [id, action],
                  );
                  assert.equal(altered.rowCount, 1);
                  await assert.rejects(inspect(), /INCIDENT_HISTORY_CHANGED/);
                  await target.db.query('UPDATE audit_events SET action=$1 WHERE id=$2', [
                    action, altered.rows[0].id,
                  ]);
                  assert.deepEqual((await inspect())[0], closed);
                }
              }
              const {
                rows: [{ review }],
              } = await target.db.query('SELECT review FROM local_claims WHERE id=$1', [claim]);
              const replace = (value) =>
                target.db.query('UPDATE local_claims SET review=$2 WHERE id=$1', [claim, value]);
              await replace({ ...review, total: review.total + 1 });
              await assert.rejects(inspect(), /INCIDENT_PRICING_CHANGED/);
              await replace(review);
              assert.deepEqual((await inspect())[0], closed);
              const changed = funding
                ? await target.db.query(
                    "DELETE FROM audit_events WHERE entity='local_claim' AND entity_id=$1 AND action='RESERVE'",
                    [scope.claim],
                  )
                : await target.db.query(
                    "UPDATE local_claims SET review=jsonb_set(review,'{schedule}',to_jsonb(gen_random_uuid())) WHERE batch_id=$1 AND scenario=(SELECT scenario FROM local_claims WHERE id=$2)",
                    [scope.replay, scope.claim],
                  );
              assert.equal(changed.rowCount, 1);
              assert.equal(await serviceDigest(target.db), fingerprint);
              await assert.rejects(
                inspect(),
                funding ? /INCIDENT_HISTORY_CHANGED|LEDGER_CONFLICT/ : /SCHEDULE_CHANGED/,
              );
            } finally {
              await restored.close();
              await copy.close();
            }
          },
          { migrate: false },
        );
        assert.deepEqual(await current(), closed);
        console.log(
          team + ' closure restored. Duplicate closure and altered recovery evidence rejected.',
        );
      }
      await assert.rejects(decide(ready, 'close'), /SERVICE_CHANGED/);
    },
  };
}
