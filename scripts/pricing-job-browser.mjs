import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { chromium } from 'playwright';
import { preview } from 'vite';
import { createApiServer } from '@rez-claims/api';
import { createJobStore, createLocalClaims } from '@rez-claims/db';
import { localRuns } from '../apps/worker/dist/localRuns.js';
import { browserSandbox } from './lab-db.mjs';
import { checkPhonePanel } from './phone-layout.mjs';

await browserSandbox(async ({ db, url, root }) => {
  const batch = randomUUID();
  const store = createLocalClaims(url);
  const jobs = createJobStore(url, {
    maxAttempts: 3,
    staleMs: 60000,
    backoffMs: 1000,
    maxDelayMs: 30000,
  });
  let worker = await localRuns(url, root);
  const api = createApiServer(undefined, undefined, store);
  let browser, web;
  try {
    // Pause only newly enqueued jobs in this disposable database. Leave the
    // application responsible for intake, all job transitions and final holds.
    await db.query(`CREATE FUNCTION defer_pricing() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN NEW.next_attempt_at := now() + interval '1 hour'; RETURN NEW; END; $$;
      CREATE TRIGGER pause_pricing BEFORE INSERT ON claim_jobs
      FOR EACH ROW EXECUTE FUNCTION defer_pricing()`);
    await store.command({ action: 'start', id: batch, trigger: 'SETTLEMENT' });
    for (let i = 0; i < 4; i++) await worker.tick();
    const { rows } = await db.query(
      'SELECT id,job_id,scenario FROM local_claims WHERE batch_id=$1',
      [batch],
    );
    assert.equal(rows.length, 14);
    const exhausted = rows.find((r) => r.scenario === 'facility');
    const recovered = rows.find((r) => r.scenario === 'professional');
    const due = (job) =>
      db.query("UPDATE claim_jobs SET next_attempt_at=now()-interval '10 minutes' WHERE id=$1", [
        job,
      ]);
    const expire = (job) =>
      db.query("UPDATE claim_jobs SET locked_at=now()-interval '10 minutes' WHERE id=$1", [job]);
    const engineering = async () => (await store.alerts({ batch, team: 'Engineering' })).rows;
    await due(recovered.job_id);
    const [waiting] = await engineering();
    assert.equal(waiting.claim, recovered.id);
    assert.deepEqual(waiting.job, {
      attempts: 0,
      limit: 3,
      status: 'READY',
      lastFailure: null,
      deadLetterRecorded: false,
    });
    const abandoned = await jobs.take(randomUUID(), recovered.job_id);
    await expire(recovered.job_id);
    const [stalled] = await engineering();
    assert.equal(stalled.kind, 'Job stalled');
    assert.equal(stalled.job.status, 'RUNNING');
    assert.equal(stalled.job.attempts, 1);
    await worker.tick();
    await assert.rejects(jobs.fail(abandoned), /STALE_LEASE/);
    for (let i = 0; i < 2; i++) {
      await due(exhausted.job_id);
      assert.equal(await jobs.fail(await jobs.take(randomUUID(), exhausted.job_id)), 'READY');
    }
    await due(exhausted.job_id);
    const last = await jobs.take(randomUUID(), exhausted.job_id);
    await expire(exhausted.job_id);
    assert.equal((await engineering())[0].job.lastFailure, 'TRANSIENT');
    assert.equal(await jobs.recoverOne(last.id), 'DEAD');
    await worker.close();
    worker = await localRuns(url, root);
    await db.query(
      "UPDATE claim_jobs SET next_attempt_at=now()-interval '1 second' WHERE status='READY'",
    );
    await worker.tick();
    await worker.tick();
    const alerts = await engineering();
    assert.equal(alerts.length, 1);
    const [dead] = alerts;
    assert.equal(dead.claim, exhausted.id);
    assert.equal(dead.kind, 'Dead letter');
    assert.deepEqual(dead.job, {
      attempts: 3,
      limit: 3,
      status: 'DEAD',
      lastFailure: 'LEASE_EXPIRED',
      deadLetterRecorded: true,
    });
    const pending = await jobs.pendingAlerts();
    assert.equal(pending.length, 1);
    assert.equal(pending[0].job_id, last.id);
    assert.equal(dead.since, pending[0].created_at.toISOString());
    const [run] = await store.list(undefined, batch);
    assert.ok(run.ready);
    const held = run.claims.find((r) => r.id === exhausted.id);
    assert.equal(held.claim, 'HELD');
    assert.deepEqual(held.reasons, ['JOB_EXHAUSTED']);
    assert.equal(held.payment, 'NONE');
    assert.equal(run.claims.find((r) => r.id === recovered.id).claim, 'REVIEW');
    const history = async (claim) =>
      (await store.audit({ search: claim.id })).rows.filter((r) => r.entity === 'claim_job');
    const log = await history(exhausted);
    assert.ok(log.every((event) => event.entity_id === last.id));
    assert.equal(log.filter((event) => event.action === 'JOB_STARTED').length, 3);
    assert.equal(log.filter((event) => event.action === 'JOB_RETRY').length, 2);
    assert.equal(log.filter((event) => event.action === 'JOB_DEAD').length, 1);
    assert.equal(
      (await history(recovered)).filter((event) => event.action === 'JOB_RECOVERED').length,
      1,
    );
    api.listen(0, '127.0.0.1');
    await once(api, 'listening');
    web = await preview({
      configFile: false,
      root: 'apps/web',
      preview: {
        host: '127.0.0.1',
        port: 0,
        proxy: { '/api': 'http://127.0.0.1:' + api.address().port },
      },
    });
    const origin = 'http://127.0.0.1:' + web.httpServer.address().port;
    browser = await chromium.launch();
    const page = await browser.newPage();
    await page.goto(origin + '/operations?alerts=0&alertTeam=Engineering');
    const panel = page.locator('.operational-alerts');
    const alert = panel.getByRole('button', {
      name: /Dead letter.*Attempts used 3 of 3.*Worker lease expired/,
    });
    await alert.waitFor();
    await checkPhonePanel(page, panel);
    await alert.click();
    await page.waitForURL((u) => u.searchParams.get('claim') === exhausted.id);
    await page.goto(origin + '/operations?tab=Audit&claim=' + exhausted.id);
    await page.getByText('Pricing stopped after final attempt', { exact: true }).waitFor();
    assert.equal(await page.getByText('Pricing attempt started', { exact: true }).count(), 3);
    assert.deepEqual(await jobs.pendingAlerts(), pending);
    console.log(
      'Stalls, lease recovery, exhausted pricing, restart, alert timestamp, mobile navigation and claim audit passed.',
    );
  } finally {
    await browser?.close();
    await web?.close();
    api.close();
    api.closeAllConnections();
    await Promise.all([jobs.close(), worker.close(), store.close()]);
  }
});
