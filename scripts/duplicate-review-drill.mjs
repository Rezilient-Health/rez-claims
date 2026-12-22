import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { paymentRegister, registerCSV } from '@rez-claims/contracts';
import { browserSandbox } from './lab-db.mjs';
import { stage } from './contention.mjs';

await browserSandbox((lab) =>
  stage(lab, 2, async ({ store, worker, ids: [batch, baseline] }) => {
    const run = async () => (await store.list(undefined, batch))[0];
    const current = async () =>
      (await run()).claims.find((c) => c.scenario === 'possible-duplicate');
    const { id, receipt } = await current();
    const move = async (action, extra = {}) =>
      store.command({ id, action, version: (await current()).version, ...extra });
    const change = async (ref) => {
      const result = await lab.db.query(
        "UPDATE local_events SET evidence_ref=$1 WHERE action='RESOLVE' AND claim_id=$2",
        [ref, id],
      );
      assert.equal(result.rowCount, 1);
    };
    const kind = 'DUPLICATE_EVIDENCE_MISMATCH';
    const warnings = async (team, target) =>
      (await store.alerts({ team, batch: target })).rows.filter(
        (a) => a.kind === 'Duplicate evidence mismatch',
      );
    const work = (kind) => store.worklist({ kind, hours: '0', page: '0' });
    assert.equal((await work(kind)).total, 0);
    const original = (await run()).claims.find(c => c.scenario === 'professional');
    for (const target of [original.receipt, receipt]) {
      const adjust = delta => lab.db.query('UPDATE inbound_files SET size=size+$2 WHERE receipt_id=$1', [target, delta]);
      await adjust(1);
      try {
        assert.equal((await current()).duplicateOf, undefined);
        assert.ok((await current()).referenceIssues.includes(kind));
        assert.equal((await work(kind)).total, target === receipt ? 1 : 2);
        await assert.rejects(move('resolve'), /SUBMISSION_MISMATCH|DUPLICATE_EVIDENCE_MISMATCH/);
      } finally {
        await adjust(-1);
      }
      assert.equal((await current()).duplicateOf, original.id);
    }
    const orphan = randomUUID();
    await lab.db.query(
      `INSERT INTO audit_events(id,actor,action,entity,entity_id)
       VALUES ($1,'simulated reviewer','RESOLVE','local_claim',$2)`, [orphan, id],
    );
    await assert.rejects(move('resolve'), /DUPLICATE_EVIDENCE_MISMATCH/);
    await lab.db.query('DELETE FROM audit_events WHERE id=$1', [orphan]);
    await move('resolve');
    await move('approve');
    const initial = await store.registeredReport(batch);
    const before = await current();
    const audit = (await lab.db.query(
      "SELECT * FROM audit_events WHERE entity='local_claim' AND entity_id=$1 AND action='RESOLVE'",
      [id],
    )).rows[0];
    const timeline = () => store.reviewTimeline({
      action: 'EXPORT_REVIEW_HISTORY', confirmed: true, batch, claim: id, version: before.version,
      updates: before.updates.length, investigations: before.investigationSteps?.length ?? 0,
      lifecycle: { events: before.events.length, serviceReviews: before.serviceReviews?.length ?? 0 },
    }, 'sandbox');
    await timeline();
    async function checkAuditHold() {
      await assert.rejects(timeline(), /INVALID_HISTORY/);
      assert.ok((await current()).referenceIssues.includes(kind));
      assert.equal((await current()).duplicateOf, undefined);
      assert.equal((await work(kind)).total, 1);
      await assert.rejects(store.registeredReport(batch), /DUPLICATE_EVIDENCE_MISMATCH/);
      await assert.rejects(move('reserve'), /DUPLICATE_EVIDENCE_MISMATCH/);
      assert.equal((await current()).version, before.version);
    }
    for (const change of [
      "actor='worker'",
      "at=at + interval '1 minute'",
      "action='MISSING_RESOLUTION'",
      "employee_role='finance', employee_id=gen_random_uuid()",
    ]) {
      await lab.db.query('UPDATE audit_events SET ' + change + ' WHERE id=$1', [audit.id]);
      await checkAuditHold();
      await lab.db.query(
        'UPDATE audit_events SET actor=$2,at=$3,action=$4,employee_role=$5,employee_id=$6 WHERE id=$1',
        [audit.id, audit.actor, audit.at, audit.action, audit.employee_role, audit.employee_id],
      );
    }
    for (const partial of ["employee_role='reviewer'", "employee_id=gen_random_uuid()"]) {
      await assert.rejects(
        lab.db.query('UPDATE audit_events SET ' + partial + ' WHERE id=$1', [audit.id]),
        { code: '23514', constraint: 'audit_employee_pair' },
      );
    }
    const conflict = randomUUID();
    await lab.db.query(
      `INSERT INTO audit_events (id,actor,action,entity,entity_id,at)
       SELECT $1,actor,action,entity,entity_id,at FROM audit_events WHERE id=$2`,
      [conflict, audit.id],
    );
    await checkAuditHold();
    await lab.db.query('DELETE FROM audit_events WHERE id=$1', [conflict]);
    assert.deepEqual(await current(), before);
    await change(randomUUID());
    const flagged = await current();
    assert.ok(flagged.referenceIssues.includes(kind));
    assert.equal(flagged.duplicateOf, undefined);
    const overview = (await store.overview(true)).rows.find((row) => row.id === id);
    assert.ok(overview.referenceIssues.includes(kind));
    const list = await work(kind);
    assert.equal(list.total, 1);
    assert.equal(list.items[0].claim, id);
    assert.ok(!list.items[0].flags.includes('RESERVE'));
    assert.ok(!(await work('RESERVE')).items.some((item) => item.claim === id));
    const alerts = await warnings('Operations', batch);
    assert.deepEqual(
      alerts.map((a) => a.claim),
      [id],
    );
    assert.deepEqual(await warnings('Finance', batch), []);
    assert.deepEqual(await warnings('Operations', baseline), []);
    assert.doesNotMatch(
      JSON.stringify([list, alerts]),
      /memberId|canonical|patientId|sha256|receipt/i,
    );
    const register = paymentRegister(await run());
    assert.equal(register.exceptions, 1);
    assert.equal(register.rows[0].verification, 'Needs verification');
    assert.equal(register.rows[0].issues, 'Check duplicate evidence');
    assert.match(registerCSV(register), /Check duplicate evidence/);
    await assert.rejects(store.registeredReport(batch), /DUPLICATE_EVIDENCE_MISMATCH/);
    await assert.rejects(
      store.registeredComparison(baseline, batch),
      /DUPLICATE_EVIDENCE_MISMATCH/,
    );
    assert.ok(await store.registeredReport(baseline));
    await assert.rejects(move('reserve'), /DUPLICATE_EVIDENCE_MISMATCH/);
    assert.equal((await current()).version, before.version);
    await change(receipt);
    assert.deepEqual(await current(), before);
    assert.equal((await work(kind)).total, 0);
    assert.deepEqual(await warnings('Operations', batch), []);
    assert.deepEqual(await store.registeredReport(batch), initial);
    assert.equal(paymentRegister(await run()).exceptions, 0);
    assert.ok((await work('RESERVE')).items.some((item) => item.claim === id));
    for (const [action, flag] of [
      ['reserve', 'INITIATE'],
      ['initiate', 'CONFIRM_SETTLEMENT'],
    ]) {
      await move(action);
      await change(randomUUID());
      assert.ok(!(await work(flag)).items.some((item) => item.claim === id));
      await change(receipt);
      assert.ok((await work(flag)).items.some((item) => item.claim === id));
    }
    await move('settle', { confirmedCents: 12500, bankReference: randomUUID() });
    await worker.tick();
    const doc = (await current()).documents.find((d) => d.kind === '835');
    await move('acknowledge', { documentId: doc.id, response: '999_ACCEPTED' });
    await worker.tick();
    await change(randomUUID());
    assert.ok(!(await work('RECONCILE')).items.some((item) => item.claim === id));
    await assert.rejects(move('reconcile'), /DUPLICATE_EVIDENCE_MISMATCH/);
    await change(receipt);
    assert.ok((await work('RECONCILE')).items.some((item) => item.claim === id));
    await move('reconcile');
    assert.equal(paymentRegister(await run()).rows[0].verification, 'Verified');
    // Process the clean item first. A bad decision on the second item must
    // roll back the first reservation and its audit in the same transaction.
    const otherRun = async () => (await store.list(undefined, baseline))[0];
    const clean = (await otherRun()).claims.find((c) => c.scenario === 'professional');
    const flaggedOther = (await otherRun()).claims.find((c) => c.scenario === 'possible-duplicate');
    await store.command({ action: 'resolve', id: flaggedOther.id, version: flaggedOther.version });
    for (const item of [clean, flaggedOther]) {
      const row = (await otherRun()).claims.find((c) => c.id === item.id);
      await store.command({ action: 'approve', id: row.id, version: row.version });
    }
    const group = async () => {
      const rows = (await otherRun()).claims;
      return store.operate({
        action: 'group',
        batch: baseline,
        total: 25000,
        items: [clean, flaggedOther].map((item) => ({
          id: item.id,
          version: rows.find((c) => c.id === item.id).version,
        })),
      });
    };
    const alterOther = (ref) =>
      lab.db.query(
        "UPDATE local_events SET evidence_ref=$1 WHERE action='RESOLVE' AND claim_id=$2",
        [ref, flaggedOther.id],
      );
    await alterOther(clean.receipt);
    const badGroup = await otherRun();
    await assert.rejects(group(), /DUPLICATE_EVIDENCE_MISMATCH/);
    assert.deepEqual(await otherRun(), badGroup);
    await alterOther(flaggedOther.receipt);
    await group();
    assert.equal(paymentRegister(await otherRun()).reserved, 25000);
    assert.equal((await otherRun()).reservationGroups[0].verified, true);
    console.log(
      'Duplicate review alerts, register, employer scope, worklist recovery and reconciliation passed.',
    );
  }),
);
