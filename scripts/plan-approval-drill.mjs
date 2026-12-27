import { createApiServer } from '@rez-claims/api';
import { setTimeout as delay } from 'node:timers/promises';
import { once } from 'node:events';
import { interruptInsert } from './interrupt-insert.mjs';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { planNote, planDecisionCsv } from '@rez-claims/contracts';
import { browserSandbox } from './lab-db.mjs';
import { stage } from './contention.mjs';

// Attributed local decisions exercise separate employee identities without enabling live access.
await browserSandbox((lab) =>
  stage(lab, 2, async ({ store, ids }) => {
    const author = { role: 'reviewer', employeeId: randomUUID() };
    const admin = { role: 'admin', employeeId: randomUUID() };
    const recorder = { role: 'reviewer', employeeId: randomUUID() };
    const verifier = { role: 'reviewer', employeeId: randomUUID() };
    const linker = { role: 'reviewer', employeeId: randomUUID() };
    const zero = async (id) =>
      (await store.list(undefined, id))[0].claims.find((c) => c.scenario === 'zero-pay');
    const claim = await zero(ids[0]);
    const group = 'SYN-A',
      plan = 'SYN-P',
      start = '2026-01-01',
      end = '2026-12-31';
    await store.operate({
      action: 'register_employer',
      revision: 0,
      group,
      issuer: 'SYN-I',
      roster: 'SYN-R',
    });
    await store.operate({
      action: 'add_route',
      revision: 1,
      group,
      plan,
      start,
      end,
      system: 'SYN-X',
      location: 'SYN-N',
      schedule: 'SYN-V1',
      contract: 'SYN-C',
      funding: 'SYN-F',
    });
    await store.operate({
      action: 'add_coverage',
      revision: 2,
      group,
      plan,
      start,
      end,
      eligibilityId: 'SYN-M',
      individual: 'SYN-I',
      personId: claim.personId,
    });
    assert.equal((await store.planFinding(claim.id, 'reviewer')).status, 'Missing version');
    const reference = { plan, start, end, kind: 'BUNDLE', section: 'B5', version: 'A' };
    const written = { authority: 'SYN-PLAN', source: 'SYN-TERM', received: '2026-04-11' };
    const submit = async (claim, author, submitRule) => {
      for (const step of ['REQUEST', 'DRAFT', 'VERIFY']) {
        const contributor = step === 'DRAFT' ? recorder : step === 'VERIFY' && !submitRule ? verifier : author;
        await store.command(
          {
            action: 'review_update',
            operation: step === 'REQUEST' ? 'ASSIGN' : 'NOTE',
            id: claim.id,
            version: claim.version++,
            owner: 'REVIEWER',
            note: planNote(step),
            planCheck: {
              step,
              confirmed: true,
              ...(step === 'DRAFT' && { reference, written }),
              ...(step === 'VERIFY' && { submitRule }),
            },
          },
          contributor.role,
          contributor,
        );
      }
    };
    await submit(claim, author, { group, base: 0 });
    const fingerprint = async () => {
      const results = [];
      for (const table of [
        'local_claims',
        'local_batches',
        'local_ledger_entries',
        'local_bank_dispatch',
        'local_documents',
        'local_events',
      ]) {
        const query =
          "SELECT md5(string_agg(to_jsonb(t)::text,'' ORDER BY to_jsonb(t)::text)) AS value FROM " +
          table +
          ' t';
        results.push((await lab.db.query(query)).rows[0].value);
      }
      return results;
    };

    const [draft] = (await store.planLibrary()).events;
    const preview = await store.planImpact(draft.id, 'admin', admin);
    assert.deepEqual(preview.sources[0].written, written);
    assert.equal(preview.rows.filter((r) => r.linked).length, 1);
    assert.equal(preview.rows.filter((r) => !r.linked && r.status === 'held').length, 1);
    const second = await zero(ids[1]);
    await submit(second, linker);
    await store.planChange({action:'link', group, base:1, confirmed:true, claim:second.id, revision:second.version, target:draft.id},
      'reviewer',linker);
    const baseline = await fingerprint();
    const linked = await store.planImpact(draft.id, 'admin', admin);
    assert.equal(linked.rows.filter((r) => r.linked).length, 2);
    assert.notEqual(linked.digest, preview.digest);
    assert.equal(linked.decisionAccess,'eligible');
    for (const person of [author,recorder,verifier,linker]) {
      const view = await store.planImpact(draft.id,'admin',{...admin,employeeId:person.employeeId.toUpperCase()});
      assert.equal(view.decisionAccess,'contributor');
      assert.equal(view.digest,linked.digest);
      assert.deepEqual(view.rows,linked.rows);
    }
    assert.equal((await store.planImpact(draft.id,'sandbox')).decisionAccess,'session');
    const approve = {
      action: 'publish',
      confirmed: true,
      target: draft.id,
      digest: linked.digest,
    };
    await assert.rejects(
      store.planChange(approve, 'admin', { ...admin, employeeId: author.employeeId }),
      /FORBIDDEN/,
    );
    await assert.rejects(
      store.planChange(approve, 'admin', { ...admin, employeeId: author.employeeId.toUpperCase() }),
      /FORBIDDEN/,
    );
    await assert.rejects(
      store.planChange({ ...approve, digest: preview.digest }, 'admin', admin),
      /STALE/,
    );
    // A restored reference can change without touching the claim's review JSON.
    const schedule = (await lab.db.query(
      "SELECT review->>'schedule' AS id FROM local_claims WHERE id=$1", [second.id],
    )).rows[0].id;
    async function withChangedRate(check) {
      const adjust = (delta) => lab.db.query(
        "UPDATE fee_schedule_entries SET rate_cents=rate_cents+$2 WHERE schedule_id=$1 AND entry_id='SYN-1'",
        [schedule, delta],
      );
      assert.equal((await adjust(1)).rowCount, 1);
      try {
        await check();
      } finally {
        await adjust(-1);
      }
    }
    async function withChangedRoster(check) {
      const { rows: [roster] } = await lab.db.query(
        "SELECT id, source_hash FROM roster_snapshots WHERE id=(SELECT (review->>'roster')::uuid FROM local_claims WHERE id=$1)",
        [second.id],
      );
      const change = (hash) => lab.db.query('UPDATE roster_snapshots SET source_hash=$1 WHERE id=$2', [hash, roster.id]);
      await change('0'.repeat(64));
      try {
        await check();
      } finally {
        await change(roster.source_hash);
      }
    }
    for (const mutate of [withChangedRate, withChangedRoster]) {
      await mutate(async () => {
        const stale = await store.planImpact(draft.id, 'admin', admin);
        assert.equal(stale.rows.filter(r => r.status === 'unresolved' && r.payableCents === null &&
          r.comparison.afterCents === null && /Finance and Benefits/.test(r.comparison.nextCheck)).length, 2);
        assert.notEqual(stale.digest, linked.digest);
        await assert.rejects(store.planChange(approve, 'admin', admin), /STALE/);
        await assert.rejects(store.planChange({...approve, digest: stale.digest}, 'admin', admin), /STALE/);
      });
    }
    assert.equal((await store.planImpact(draft.id, 'admin', admin)).digest, linked.digest);
    for (const contributor of [recorder, verifier]) {
      for (const command of [approve, {...approve,action:'reject'},
        {...approve,action:'reject',correction:'SOURCE'}]) {
        await assert.rejects(store.planChange(command,'admin',
          {...admin,employeeId:contributor.employeeId.toUpperCase()}),/FORBIDDEN/);
      }
    }
    for (const action of ['publish', 'reject']) {
      await assert.rejects(
        store.planChange({ ...approve, action }, 'admin', {
          ...admin,
          employeeId: linker.employeeId.toUpperCase(),
        }),
        /FORBIDDEN/,
      );
    }
    await assert.rejects(store.planChange(approve, 'sandbox'), /FORBIDDEN/);
    await assert.rejects(store.planChange({ ...approve, confirmed: false }, 'admin', admin));
    assert.deepEqual(await fingerprint(), baseline);
    // Simulate a partial database write on this disposable database only.
    await lab.db.query(`
      CREATE FUNCTION skip_test_recheck() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW.claim = '${claim.id}'::uuid THEN RETURN NULL; END IF;
        RETURN NEW;
      END;
      $$;
      CREATE TRIGGER skip_test_recheck BEFORE INSERT ON local_plan_rechecks
        FOR EACH ROW EXECUTE FUNCTION skip_test_recheck();
    `);
    try {
      await assert.rejects(store.planChange(approve, 'admin', admin), /STALE/);
      assert.equal((await lab.db.query('SELECT count(*)::int AS n FROM local_plan_rechecks')).rows[0].n, 0);
      assert.ok(!(await store.planLibrary()).events.some((e) => e.action === 'publish'));
      assert.deepEqual(await fingerprint(), baseline);
    } finally {
      await lab.db.query('DROP TRIGGER skip_test_recheck ON local_plan_rechecks; DROP FUNCTION skip_test_recheck()');
    }
    // The reviewer can lose the session or independent decision grant
    // after checking the preview but before all linked findings have saved.
    const reviewers = new Set([admin.employeeId]);
    const employee = { ...admin, workspaceKey: randomUUID(), expiresAt: Date.now() + 60000 };
    let active = employee;
    const server = createApiServer(undefined, undefined, store, async () => active,
      undefined, undefined, reviewers);
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const post = (action, correction) => fetch('http://127.0.0.1:' + server.address().port + '/api/plan-manager', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Synthetic-Run': '1' },
      body: JSON.stringify({ ...approve, action, correction }),
    });
    let decision;
    try {
      const snapshot = async () => ({
        events: (await store.planLibrary()).events,
        audit: (await lab.db.query("SELECT count(*) FROM audit_events WHERE entity='plan_change'")).rows[0].count,
        findings: (await lab.db.query('SELECT count(*) FROM local_plan_rechecks')).rows[0].count,
        claims: await fingerprint(),
      });
      const original = await snapshot();
      const inspect = async () => {
        const response = await fetch('http://127.0.0.1:'+server.address().port+'/api/plan-manager?impact='+draft.id);
        assert.equal(response.status,200);
        return response.json();
      };
      reviewers.add(recorder.employeeId);
      active = {...employee,employeeId:recorder.employeeId};
      assert.equal((await inspect()).decisionAccess,'contributor');
      active = employee;
      reviewers.delete(recorder.employeeId);
      assert.equal((await inspect()).decisionAccess,'eligible');
      assert.deepEqual(await snapshot(),original);
      for (const action of ['publish','reject']) {
        const publishing = action === 'publish';
        const response = await interruptInsert(lab.db,
          publishing ? 'local_plan_rechecks' : 'local_plan_events',
          () => post(action),
          () => {
            if (publishing) active = null;
            else reviewers.delete(admin.employeeId);
          });
        assert.equal(response.status, 401);
        assert.deepEqual(await response.json(), { error: 'unauthorized' });
        assert.deepEqual(await snapshot(), original);
        active = employee;
        reviewers.add(admin.employeeId);
      }
      // Hold publication inside the transaction until both competing decisions
      // have reached the same plan lock with the original impact digest.
      let competing;
      const response = await interruptInsert(lab.db, 'local_plan_rechecks',
        () => post('publish'),
        async () => {
          competing = Promise.all([post('reject'), post('reject', 'SOURCE')]);
          for (let i = 0; i < 120; i++) {
            const { rows } = await lab.db.query(`
              SELECT count(*)::int AS waiting FROM pg_locks
              WHERE locktype='advisory' AND objid=70412026 AND NOT granted
                AND database=(SELECT oid FROM pg_database WHERE datname=current_database())`);
            if (rows[0].waiting === 2) return;
            await delay(20);
          }
          assert.fail('Expected rejection and change request to wait for publication');
        });
      for (const conflict of await competing) {
        assert.equal(conflict.status, 409);
        assert.deepEqual(await conflict.json(), { error: 'conflict' });
      }
      const after = await snapshot();
      assert.equal(after.events.length, original.events.length + 1);
      assert.equal(Number(after.audit), Number(original.audit) + 1);
      assert.equal(Number(after.findings), Number(original.findings) + 2);
      assert.deepEqual(after.claims, original.claims);
      assert.equal(response.status, 200);
      decision = await response.json();
    } finally {
      server.close();
      server.closeAllConnections();
      await once(server, 'close');
    }
    const saved = await store.planDecision(decision.id, 'admin', admin);
    assert.equal(saved.employeeId, admin.employeeId);
    const evidence = await lab.db.query(
      "SELECT a.id FROM audit_events a JOIN local_plan_events p ON p.id=a.entity_id WHERE a.entity='plan_change' AND p.request=$1 AND a.at=p.at AND a.employee_role=p.actor",
      [draft.id],
    );
    assert.equal(evidence.rowCount, 3);
    for (const row of evidence.rows) {
      await assert.rejects(
        lab.db.query('UPDATE audit_events SET employee_id=$1 WHERE id=$2', [randomUUID(), row.id]),
        /immutable/,
      );
      await assert.rejects(
        lab.db.query('DELETE FROM audit_events WHERE id=$1', [row.id]),
        /immutable/,
      );
    }
    for (const [actor, action, role, offset] of [
      ['benefits', 'PLAN_PUBLISH', 'admin', 0],
      ['admin', 'PLAN_REJECT', 'admin', 0],
      ['admin', 'PLAN_PUBLISH', 'reviewer', 0],
      ['admin', 'PLAN_PUBLISH', 'admin', 1],
    ]) {
      await assert.rejects(
        lab.db.query(
          `INSERT INTO audit_events(actor,action,entity,entity_id,at,employee_id,employee_role)
           SELECT $2,$3,entity,entity_id,at + $5::int * interval '1 millisecond',employee_id,$4
           FROM audit_events WHERE id=$1`,
          [saved.auditId, actor, action, role, offset],
        ),
        /Mismatched plan attribution/,
      );
    }
    await assert.rejects(
      lab.db.query(
        `INSERT INTO audit_events(actor,action,entity,entity_id,at,employee_id,employee_role)
      SELECT actor,action,entity,entity_id,at,employee_id,employee_role FROM audit_events WHERE id=$1`,
        [saved.auditId],
      ),
      /plan_change_audit_once/,
    );
    assert.deepEqual(await store.planDecision(decision.id, 'admin', admin), saved);
    assert.equal(saved.impact.digest, linked.digest);
    assert.ok(!('decisionAccess' in saved.impact));
    assert.deepEqual(saved.impact.sources.map(s=>s.confirmedBase).sort(),[0,1]);
    assert.match(planDecisionCsv(saved),/Shared request confirmed against v1/);
    assert.equal(saved.rechecks.length, 2);
    assert.ok(saved.rechecks.every((r) => r.finding === 'BUNDLE'));
    await assert.rejects(store.planChange(approve, 'admin', admin), /STALE/);
    await withChangedRate(async () => {
      assert.deepEqual(await store.planReassessments('reviewer'), []);
      assert.deepEqual(await store.planDecision(decision.id, 'admin', admin), saved);
    });
    assert.equal((await store.planReassessments('reviewer')).length, 2);
    assert.deepEqual(await fingerprint(), baseline);
    console.log('Attributed rule review, two scoped rechecks and unchanged balances passed.');
  }),
);
