import { followup } from './incident-followup.mjs';
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { chromium } from "playwright";
import { preview } from "vite";
import { createApiServer } from "@rez-claims/api";
import { createJobStore, createLocalClaims } from "@rez-claims/db";
import { localRuns } from "../apps/worker/dist/localRuns.js";
import { browserSandbox } from "./lab-db.mjs";
import { checkPhonePanel } from "./phone-layout.mjs";

await browserSandbox(async ({ db, url, root, name }) => {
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
  let browser, web, incident;
  try {
    // Pause only newly enqueued jobs in this disposable database. Leave the
    // application responsible for intake, all job transitions and final holds.
    await db.query(`CREATE FUNCTION defer_pricing() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN NEW.next_attempt_at := now() + interval '1 hour'; RETURN NEW; END; $$;
      CREATE TRIGGER pause_pricing BEFORE INSERT ON claim_jobs
      FOR EACH ROW EXECUTE FUNCTION defer_pricing()`);
    await store.command({ action: "start", id: batch, trigger: "SETTLEMENT" });
    for (let i = 0; i < 4; i++) await worker.tick();
    const { rows } = await db.query(
      "SELECT id,job_id,scenario FROM local_claims WHERE batch_id=$1",
      [batch],
    );
    assert.equal(rows.length, 14);
    const exhausted = rows.find((r) => r.scenario === "facility");
    const recovered = rows.find((r) => r.scenario === "professional");
    const due = (job) =>
      db.query(
        "UPDATE claim_jobs SET next_attempt_at=now()-interval '10 minutes' WHERE id=$1",
        [job],
      );
    const expire = (job) =>
      db.query(
        "UPDATE claim_jobs SET locked_at=now()-interval '10 minutes' WHERE id=$1",
        [job],
      );
    const engineering = async () =>
      (await store.alerts({ batch, team: "Engineering" })).rows;
    await due(recovered.job_id);
    const [waiting] = await engineering();
    assert.equal(waiting.claim, recovered.id);
    assert.deepEqual(waiting.job, {
      attempts: 0,
      limit: 3,
      status: "READY",
      lastFailure: null,
      deadLetterRecorded: false,
    });
    for (const missing of [null, undefined]) {
      await assert.rejects(jobs.take(randomUUID(), missing), /INVALID_JOB_ID/);
      await assert.rejects(jobs.recoverOne(missing), /INVALID_JOB_ID/);
    }
    const abandoned = await jobs.take(randomUUID(), recovered.job_id);
    // A restart may have a job ID without its lease. Never let an omitted
    // Prisma filter settle the current worker's job or run its side effects.
    let effects = 0;
    const persist = async () => { effects++; };
    for (const partial of [{ id: abandoned.id }, { lease: abandoned.lease }, {}]) {
      await assert.rejects(jobs.complete(partial, persist), /STALE_LEASE/);
      await assert.rejects(jobs.fail(partial), /STALE_LEASE/);
    }
    assert.equal(effects, 0);
    // Expiry must fence a callback even before a replacement worker starts.
    // Move the timestamp in the same transaction to model expiry during persistence.
    await assert.rejects(jobs.complete(abandoned, async tx => {
      await tx.$executeRaw`UPDATE claim_jobs SET locked_at=now()-interval '1 hour'
        WHERE id=${abandoned.id}::uuid`;
      await tx.audit_events.create({ data: { entity: 'claim_job', entity_id: abandoned.id,
        action: 'STALE_TEST_WRITE', actor: 'system' } });
    }), /STALE_LEASE/);
    assert.equal((await db.query("SELECT id FROM audit_events WHERE entity_id=$1 AND action='STALE_TEST_WRITE'", [abandoned.id])).rowCount, 0);
    // Model time passing during a blocked audit insert, without wall-clock sleeps.
    // Both the retry and final attempt must leave the original lease intact.
    async function expireDuringFailure(job) {
      await db.query(`CREATE FUNCTION delay_failure() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
          UPDATE claim_jobs SET locked_at=now()-interval '1 hour'
          WHERE id=NEW.entity_id AND status='RUNNING';
          RETURN NEW;
        END; $$;
        CREATE TRIGGER delay_failure AFTER INSERT ON audit_events
        FOR EACH ROW WHEN (NEW.entity='claim_job' AND NEW.action IN ('JOB_RETRY','JOB_DEAD'))
        EXECUTE FUNCTION delay_failure()`);
      try {
        const snapshot = async () => (await db.query(`
          SELECT j.*, (SELECT count(*) FROM dead_letters WHERE job_id=j.id) AS letters,
            (SELECT count(*) FROM audit_events WHERE entity_id=j.id) AS events
          FROM claim_jobs j WHERE j.id=$1`, [job.id])).rows;
        const original = await snapshot();
        assert.equal(original[0].lease, job.lease);
        await assert.rejects(jobs.fail(job), /STALE_LEASE/);
        assert.deepEqual(await snapshot(), original);
      } finally {
        await db.query('DROP TRIGGER delay_failure ON audit_events; DROP FUNCTION delay_failure()');
      }
    }
    await expireDuringFailure(abandoned);
    await expire(recovered.job_id);
    await assert.rejects(jobs.complete(abandoned, persist), /STALE_LEASE/);
    await assert.rejects(jobs.fail(abandoned), /STALE_LEASE/);
    assert.equal(effects, 0);
    const [stalled] = await engineering();
    assert.equal(stalled.kind, "Job stalled");
    assert.equal(stalled.job.status, "RUNNING");
    assert.equal(stalled.job.attempts, 1);
    await worker.tick();
    await assert.rejects(jobs.fail(abandoned), /STALE_LEASE/);
    await assert.rejects(jobs.complete(abandoned, persist), /STALE_LEASE/);
    assert.equal(effects, 0);
    for (let i = 0; i < 2; i++) {
      await due(exhausted.job_id);
      assert.equal(
        await jobs.fail(await jobs.take(randomUUID(), exhausted.job_id)),
        "READY",
      );
    }
    await due(exhausted.job_id);
    const last = await jobs.take(randomUUID(), exhausted.job_id);
    await expireDuringFailure(last);
    await expire(exhausted.job_id);
    await assert.rejects(jobs.fail(last), /STALE_LEASE/);
    await assert.rejects(jobs.complete(last, persist), /STALE_LEASE/);
    assert.equal((await engineering())[0].job.lastFailure, "TRANSIENT");
    // Multiple restarted workers may observe the same expired final attempt.
    // Only one may settle it. Neither stale callback can create another event.
    const recoveries = await Promise.all(Array.from({ length: 6 }, () => jobs.recoverOne(last.id)));
    assert.equal(recoveries.filter(result => result === "DEAD").length, 1);
    assert.equal(recoveries.filter(result => result === null).length, 5);
    await assert.rejects(jobs.fail(last), /STALE_LEASE/);
    await assert.rejects(jobs.complete(last, persist), /STALE_LEASE/);
    assert.equal(effects, 0);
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
    assert.equal(dead.kind, "Dead letter");
    assert.deepEqual(dead.job, {
      attempts: 3,
      limit: 3,
      status: "DEAD",
      lastFailure: "LEASE_EXPIRED",
      deadLetterRecorded: true,
    });
    incident = followup({url,root,db,name}, store, {batch,claim:exhausted.id,failure:last.id,reason:'Dead letter'});
    const signed = await incident.start();
    await assert.rejects(store.incidentRecovery({...incident.scope,replay:batch}));
    await assert.rejects(store.incidentRecovery({...incident.scope,claim:recovered.id}));
    const pending = await jobs.pendingAlerts();
    assert.equal(pending.length, 1);
    assert.equal(pending[0].job_id, last.id);
    assert.equal(dead.since, pending[0].created_at.toISOString());
    await db.query(
      "UPDATE local_events SET at=now()-interval '2 days' WHERE revision=0 AND claim_id=$1",
      [exhausted.id],
    );
    const aged = await store.alerts({ batch, team: "Operations" });
    assert.equal(aged.total, 1);
    assert.equal(aged.rows[0].kind, "Review overdue");
    assert.equal(aged.rows[0].claim, exhausted.id);
    assert.equal((await store.alerts({ batch, team: "Reviewer" })).total, 0);
    const [run] = await store.list(undefined, batch);
    assert.ok(run.ready);
    const held = run.claims.find((r) => r.id === exhausted.id);
    assert.equal(held.claim, "HELD");
    assert.deepEqual(held.reasons, ["JOB_EXHAUSTED"]);
    assert.equal(held.payment, "NONE");
    assert.equal(run.claims.find((r) => r.id === recovered.id).claim, "REVIEW");
    const history = async (claim) =>
      (await store.audit({ search: claim.id })).rows.filter(
        (r) => r.entity === "claim_job",
      );
    const log = await history(exhausted);
    assert.ok(log.every((event) => event.entity_id === last.id));
    assert.equal(
      log.filter((event) => event.action === "JOB_STARTED").length,
      3,
    );
    assert.equal(log.filter((event) => event.action === "JOB_RETRY").length, 2);
    assert.equal(log.filter((event) => event.action === "JOB_DEAD").length, 1);
    assert.equal(
      (await history(recovered)).filter(
        (event) => event.action === "JOB_RECOVERED",
      ).length,
      1,
    );
    api.listen(0, "127.0.0.1");
    await once(api, "listening");
    web = await preview({
      configFile: false,
      root: "apps/web",
      preview: {
        host: "127.0.0.1",
        port: 0,
        proxy: { "/api": "http://127.0.0.1:" + api.address().port },
      },
    });
    const origin = "http://127.0.0.1:" + web.httpServer.address().port;
    browser = await chromium.launch();
    const page = await browser.newPage();
    await page.goto(origin + "/operations?alerts=0&alertTeam=Engineering");
    const panel = page.locator(".operational-alerts");
    const alert = panel.getByRole("button", {
      name: /Dead letter.*Attempts used 3 of 3.*Worker lease expired/,
    });
    await alert.waitFor();
    await checkPhonePanel(page, panel);
    await alert.click();
    await page.waitForURL((u) => u.searchParams.get("claim") === exhausted.id);
    assert.equal(new URL(page.url()).searchParams.get("tab"), "Exceptions");
    const step = page.locator(".exception-step");
    await step.getByText("What happens next · Operations").waitFor();
    await checkPhonePanel(page, page.locator(".exception-case"));
    await step.getByRole("link", { name: "Review pricing attempts" }).click();
    await page.waitForURL(
      (u) =>
        u.searchParams.get("tab") === "Audit" &&
        u.searchParams.get("claim") === exhausted.id,
    );
    await page
      .getByText("Pricing stopped after final attempt", { exact: true })
      .waitFor();
    assert.equal(
      await page.getByText("Pricing attempt started", { exact: true }).count(),
      3,
    );
    const auditUrl = page.url();
    await page.goto(origin + "/review");
    await page.getByLabel("Filter by Team").selectOption("admin");
    const row = page
      .getByRole("row")
      .filter({ hasText: "Review failed pricing job" });
    await row
      .getByRole("link", { name: exhausted.id.slice(0, 8).toUpperCase() })
      .click();
    const toggle = page.getByRole("switch", {
      name: "Show AI investigation guidance",
    });
    const exception = page.getByRole("link", {
      name: "Review exception",
      exact: true,
    });
    for (const enabled of [true, false]) {
      // A failed job has no pricing evidence to investigate. Exercise both
      // saved preferences without expecting an inapplicable guidance switch.
      await page.evaluate(on => localStorage.setItem("rez-claims:synthetic-guidance", on ? "on" : "off"), enabled);
      await page.reload();
      await exception.waitFor();
      assert.equal(await toggle.count(), 0);
      await page.getByText(enabled ? "Operations · Technical hold" : "Operations · Pricing recovery", { exact: true }).waitFor();
      assert.equal(
        await page
          .getByRole("button", { name: "Escalate to selected specialist" })
          .count(),
        0,
      );
      assert.equal(
        await page.getByRole("button", { name: "Investigate with AI" }).count(),
        0,
      );
    }
    await exception.click();
    await step.getByText("What happens next · Operations").waitFor();
    await db.query("DROP TRIGGER pause_pricing ON claim_jobs");
    await page.getByRole("button", { name: "Replay with references" }).click();
    await page.waitForURL(
      (u) =>
        u.searchParams.get("tab") === "Claims" &&
        !!u.searchParams.get("run") &&
        u.searchParams.get("run") !== batch,
    );
    const replay = new URL(page.url()).searchParams.get("run");
    for (let i = 0; i < 6; i++) await worker.tick();
    const [copy] = await store.list(undefined, replay);
    assert.equal(copy.replayOf, exhausted.id);
    const replacement = copy.claims.find(
      (c) => c.scenario === exhausted.scenario,
    );
    assert.equal(replacement.claim, "REVIEW");
    assert.equal(replacement.payment, "NONE");
    assert.notEqual(replacement.receipt, held.receipt);
    const comparison = page.getByRole("region", { name: "Replay comparison" });
    await comparison.getByRole("link", { name: "Open replayed claim" }).click();
    await page.waitForURL(
      (u) => u.searchParams.get("claim") === replacement.id,
    );
    incident.scope.replay = replay;
    await incident.finish(signed);
    delete incident.scope.replay;
    await assert.rejects(incident.current(), /RECOVERY_DISPUTED/);
    incident.scope.replay = replay;
    const [original] = await store.list(undefined, batch);
    assert.deepEqual(
      original.claims.find((c) => c.id === exhausted.id),
      held,
    );
    assert.deepEqual(await jobs.pendingAlerts(), pending);
    // Exhaust a real queued claim already flagged as a possible duplicate.
    // Losing the final lease must not erase the earlier intake decision.
    await db.query(`CREATE TRIGGER pause_pricing BEFORE INSERT ON claim_jobs
      FOR EACH ROW EXECUTE FUNCTION defer_pricing()`);
    const mixed = randomUUID();
    await store.command({ action: "start", id: mixed, trigger: "SETTLEMENT" });
    for (let i = 0; i < 4; i++) await worker.tick();
    const { rows: [candidate] } = await db.query(
      "SELECT id,job_id,reasons FROM local_claims WHERE batch_id=$1 AND scenario='possible-duplicate'",
      [mixed],
    );
    assert.deepEqual(candidate.reasons, ["POTENTIAL_DUPLICATE"]);
    for (let i = 0; i < 3; i++) {
      await due(candidate.job_id);
      const attempt = await jobs.take(randomUUID(), candidate.job_id);
      if (i < 2) assert.equal(await jobs.fail(attempt), "READY");
      else await expire(candidate.job_id);
    }
    // Simulate a mislinked job in the disposable snapshot and repair it only
    // after proving no pricing decision persisted for the unrelated key.
    const { rows: [wrong] } = await db.query(
      "SELECT j.id,j.idempotency_key FROM claim_jobs j JOIN local_claims c ON c.job_id=j.id WHERE c.batch_id=$1 AND c.scenario='professional'",
      [mixed],
    );
    await db.query("UPDATE claim_jobs SET idempotency_key=repeat('b',64) WHERE id=$1",[wrong.id]);
    // Model a replacement lease between taking and completing one other job.
    // The previous worker cannot fail that lease or stop unrelated claims.
    await db.query(`CREATE FUNCTION replace_lease() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF EXISTS (SELECT 1 FROM local_claims WHERE job_id=NEW.entity_id AND scenario='facility') THEN
          UPDATE claim_jobs SET lease=gen_random_uuid(),locked_by=gen_random_uuid()
            WHERE id=NEW.entity_id AND attempts=1;
        END IF;
        RETURN NEW;
      END; $$;
      CREATE TRIGGER replace_first_lease AFTER INSERT ON audit_events
      FOR EACH ROW WHEN (NEW.entity='claim_job' AND NEW.action='JOB_STARTED')
      EXECUTE FUNCTION replace_lease()`);
    await worker.close();
    worker = await localRuns(url, root);
    await db.query("UPDATE claim_jobs SET next_attempt_at=now()-interval '1 second' WHERE status='READY'");
    await worker.tick();
    const [progress] = await store.list(undefined, mixed);
    assert.equal(progress.problem, null);
    assert.equal(progress.ready, false);
    const {rows: [running]} = await db.query(
      "SELECT j.id,j.status,j.attempts FROM claim_jobs j JOIN local_claims c ON c.job_id=j.id WHERE c.batch_id=$1 AND c.scenario='facility'",
      [mixed],
    );
    assert.equal(running.status, "RUNNING");
    assert.equal(running.attempts, 1);
    const {rows: [blocked]} = await db.query(
      "SELECT j.status,c.claim_state,c.review FROM claim_jobs j JOIN local_claims c ON c.job_id=j.id WHERE j.id=$1",
      [wrong.id],
    );
    assert.deepEqual(blocked, { status: 'READY', claim_state: 'QUEUED', review: null });
    await db.query("UPDATE claim_jobs SET idempotency_key=$2 WHERE id=$1",[wrong.id,wrong.idempotency_key]);
    await due(wrong.id);
    await expire(running.id);
    await worker.tick();
    await due(running.id);
    await worker.tick();
    await worker.tick();
    const [result] = await store.list(undefined, mixed);
    assert.equal(result.ready, true);
    const resumed = result.claims.find((c) => c.scenario === "facility");
    assert.equal(resumed.claim, "REVIEW");
    const actions = (await history(resumed)).map((e) => e.action);
    assert.equal(actions.filter((e) => e === "JOB_RECOVERED").length, 1);
    assert.equal(actions.filter((e) => e === "JOB_DONE").length, 1);
    assert.ok(!actions.includes("JOB_RETRY"));
    const combined = result.claims.find((c) => c.id === candidate.id);
    assert.deepEqual(combined.reasons, ["JOB_EXHAUSTED", "POTENTIAL_DUPLICATE"]);
    assert.equal(combined.claim, "HELD");
    assert.ok(!combined.review);
    assert.equal(combined.payment, "NONE");
    assert.equal(combined.events.filter((e) => e.action === "PRICING_EXHAUSTED").length, 1);
    for (const action of ["resolve", "approve"])
      await assert.rejects(store.command({ action, id: combined.id, version: combined.version }), /STALE/);
    const audit = await store.reviewTimeline({
      action: "EXPORT_REVIEW_HISTORY", confirmed: true, batch: mixed,
      claim: combined.id, version: combined.version, updates: 0, investigations: 0,
      lifecycle: { events: combined.events.length, serviceReviews: 0 },
    }, "sandbox");
    assert.ok(audit.includes("JOB_EXHAUSTED|POTENTIAL_DUPLICATE"));
    const backlog = await jobs.pendingAlerts();
    assert.equal(backlog.length, 2);
    await assert.rejects(jobs.markAlerted(undefined), /INVALID_JOB_ID/);
    assert.deepEqual(await jobs.pendingAlerts(), backlog);
    const sent = await Promise.all([jobs.markAlerted(last.id), jobs.markAlerted(last.id)]);
    assert.equal(sent.reduce((n, result) => n + result.count, 0), 1);
    assert.deepEqual(await jobs.pendingAlerts(), backlog.filter(r => r.job_id !== last.id));
    assert.equal((await history(exhausted)).filter(e => e.action === 'JOB_ALERTED').length, 1);
    assert.equal((await engineering()).find(a => a.claim === exhausted.id).kind, 'Dead letter');
    await page.goto(auditUrl);
    const notice = page.getByText('Pricing failure notification recorded', {exact:true});
    await notice.waitFor();
    assert.equal(await notice.count(), 1);
    if (process.env.PRICING_SHOTS) {
      for (const width of [1440, 320]) {
        await page.setViewportSize({width,height:850});
        await notice.scrollIntoViewIfNeeded();
        await page.screenshot({path:process.env.PRICING_SHOTS + width + '.png'});
      }
    }
    console.log("Exhausted pricing retained the duplicate hold and audit after restart.");
    console.log(
      "Operations routing, manual and assisted hold, audit and isolated replay to review passed.",
    );
    console.log(
      "Stalls, lease recovery, exhausted pricing, restart, alert timestamp, mobile navigation and claim audit passed.",
    );
  } finally {
    await incident?.close();
    await browser?.close();
    await web?.close();
    api.close();
    api.closeAllConnections();
    await Promise.all([jobs.close(), worker.close(), store.close()]);
  }
});
