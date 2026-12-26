import { interruptInsert } from './interrupt-insert.mjs';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { investigationReadback, confirmedReviewWrite, investigationDraft, matchesTimeline } from '@rez-claims/contracts';
import { browserSandbox } from './lab-db.mjs';
import { stage } from './contention.mjs';
import { operatorLab } from './operator-lab.mjs';

await browserSandbox((lab) =>
  stage(lab, 1, async ({ store, ids: [batch] }) => {
    const api = await operatorLab(store);
    const find = async (scenario) =>
      (await store.list(undefined, batch))[0].claims.find((c) => c.scenario === scenario);
    // Suspend a real insert after role and evidence validation, then revoke the
    // session or replace its workspace without changing the employee or role.
    async function interrupt(role, command, table, replace = false) {
      const snapshot = async () => ({
        run: (await store.list(undefined, batch))[0],
        audit: (await lab.db.query('SELECT count(*) FROM audit_events')).rows[0].count,
      });
      const before = await snapshot();
      const claim = before.run.claims.find(c => c.id === command.id);
      const signed = claim.investigationSteps?.find(s => s.review_id === command.reviewId);
      const actor = await api.issue(role, {}, signed?.employee_id);
      const response = await interruptInsert(lab.db, table,
        () => api.request(actor.jwt, command),
        () => replace ? actor.changeRole(role) : actor.revoke(),
      );
      assert.equal(response.status, 401, command.step ?? command.operation ?? command.action);
      assert.deepEqual(await response.json(), {error:'unauthorized'});
      assert.deepEqual(await snapshot(), before);
    }
    function plan(c) {
      const draft = investigationDraft(c.reasons, c.escalated, c.owner);
      assert.ok(draft);
      return {
        action: 'review_update',
        id: c.id,
        version: c.version,
        ...draft,
        reviewId: randomUUID(),
        investigation: {
          source: c.submission.source.sha256,
          roster: c.review.roster,
          schedule: c.review.schedule,
        },
      };
    }
    const sign = async (role, cmd, purpose) => {
      const { id, version, reviewId, investigation: evidence } = cmd;
      await api.run(role, { action: 'investigation_step', step: 'REVIEWED', id, version, reviewId, evidence, purpose });
      return cmd;
    };
    try {
      const clean = await find('professional');
      await interrupt('reviewer', { action: 'approve', id: clean.id, version: clean.version }, 'local_events');
      const c = await find('unlisted');
      const cmd = plan(c);
      assert.equal(cmd.owner, 'PRICING');
      await api.staleSession('reviewer', cmd);
      await api.denied('finance', cmd);
      for (const patch of [
        { owner: 'BENEFITS' },
        { operation: 'ASSIGN' },
        { note: 'Please check pricing.' },
        { investigation: undefined, reviewId: undefined },
        { investigation: { ...cmd.investigation, source: '0'.repeat(64) } },
        { investigation: { ...cmd.investigation, roster: randomUUID() } },
        { investigation: { ...cmd.investigation, schedule: randomUUID() } },
      ])
        await assert.rejects(api.run('reviewer', { ...cmd, ...patch }), /command_conflict/);
      const altered = structuredClone(c.review);
      altered.evidence = [];
      const change = (review) =>
        lab.db.query('UPDATE local_claims SET review=$1 WHERE id=$2', [review, c.id]);
      await change(altered);
      await assert.rejects(api.run('reviewer', cmd), /command_conflict/);
      await change(c.review);
      assert.deepEqual(await find('unlisted'), c);
      await assert.rejects(api.run('reviewer', cmd), /command_conflict/);
      const outsider = await api.issue('reviewer');
      assert.equal((await api.request(outsider.jwt, { ...cmd, reviewId: undefined })).status, 400);
      await interrupt('reviewer', {
        action:'investigation_step', step:'REVIEWED', id:cmd.id, version:cmd.version,
        reviewId:cmd.reviewId, evidence:cmd.investigation,
      }, 'local_investigation_steps');
      await sign('reviewer', cmd);
      await interrupt('reviewer', cmd, 'local_review_actions', true);
      assert.equal((await api.request(outsider.jwt, cmd)).status, 409);
      const attempts = await Promise.allSettled([
        api.run('reviewer', cmd),
        api.run('reviewer', cmd),
      ]);
      assert.equal(attempts.filter((a) => a.status === 'fulfilled').length, 1);
      const pending = await find('unlisted');
      assert.equal(confirmedReviewWrite(pending,cmd),true);
      for (const change of [{id:randomUUID()}, {reviewId:randomUUID()}, {version:pending.version},
          {owner:'BENEFITS'}, {note:'Different finding.'}, {operation:'NOTE'},
          {investigation:{...cmd.investigation,schedule:randomUUID()}}]) {
        assert.equal(confirmedReviewWrite(pending,{...cmd,...change}),false);
      }
      for (const change of [{investigationSteps:[]}, {updates:[]}, {updates:[...pending.updates,...pending.updates]},
          {investigationSteps:[...pending.investigationSteps,...pending.investigationSteps]}]) {
        assert.equal(confirmedReviewWrite({...pending,...change},cmd),false);
      }
      const note = plan(pending);
      assert.equal(note.operation, 'NOTE');
      assert.notEqual(note.note, cmd.note);
      assert.match(note.note, /No applicable rate was found/);
      assert.match(note.note, /Keep the claim on hold/);
      await assert.rejects(api.run('pricing', { ...note, note: cmd.note }), /command_conflict/);
      await api.denied('benefits', note);
      await api.denied('reviewer', note);
      await assert.rejects(
        api.run('pricing', { ...note, operation: 'RETURN', confirmedReview: 'CLAIM_EVIDENCE', owner: 'REVIEWER', note: 'Reviewed.' }),
        /command_conflict/,
      );
      await assert.rejects(api.run('pricing', { ...note, reviewId: cmd.reviewId }), /command_conflict/);
      await sign('pricing', note);
      await interrupt('pricing', note, 'local_review_actions');
      await api.run('pricing', note);
      await assert.rejects(api.run('pricing', note), /command_conflict/);
      const after = await find('unlisted');
      assert.equal(confirmedReviewWrite(after,note),true);
      assert.equal(confirmedReviewWrite(after,cmd),false);
      assert.deepEqual(
        after.updates.map((u) => u.investigation),
        [cmd.investigation, note.investigation],
      );
      for (const bad of [
        { ...cmd.investigation, extra: 'untrusted' },
        { ...cmd.investigation, source: null },
      ]) {
        await assert.rejects(
          lab.db.query('UPDATE local_review_actions SET investigation=$1 WHERE claim_id=$2', [
            bad,
            c.id,
          ]),
          { code: '23514' },
        );
      }
      await api.run('pricing', {
        action: 'review_update',
        id: c.id,
        version: after.version,
        operation: 'NOTE',
        owner: 'PRICING',
        note: 'Manual pricing check.',
      });
      const manual = await find('unlisted');
      assert.equal(manual.updates.at(-1).investigation, null);
      assert.deepEqual(manual.updates.slice(0, 2), after.updates);
      assert.equal(after.escalated, true);
      assert.equal(after.claim, 'HELD');
      assert.deepEqual(
        after.updates.map((u) => u.acting_role),
        ['REVIEWER', 'PRICING'],
      );
      assert.deepEqual(after.events, c.events);
      assert.deepEqual(after.review, c.review);
      assert.deepEqual(after.documents, c.documents);
      // Even a fresh version cannot repeat the same evidence within the open escalation.
      async function rejectRepeat(current) {
        await assert.rejects(sign('pricing', plan(current)), /command_conflict/);
        await assert.rejects(sign('pricing', plan(current), 'PRICING_RETURN'), /command_conflict/);
        await assert.rejects(api.run('pricing', plan(current)), /command_conflict/);
        assert.deepEqual(await find('unlisted'), current);
      }
      await rejectRepeat(manual);
      async function handoff(role, operation, owner) {
        const current = await find('unlisted');
        await api.run(role, {
          action: 'review_update',
          id: current.id,
          version: current.version,
          operation,
          owner,
          note: 'Check the applicable schedule.',
        });
      }
      await handoff('pricing', 'ASSIGN', 'BENEFITS');
      await handoff('benefits', 'ASSIGN', 'PRICING');
      await rejectRepeat(await find('unlisted'));
      const awaitingReturn = await find('unlisted');
      const returning = {
        action: 'review_update', id: awaitingReturn.id, version: awaitingReturn.version,
        operation: 'RETURN', owner: 'REVIEWER', note: 'Check the applicable schedule.',
      };
      const pricing = await api.issue('pricing');
      for (const confirmedReview of [undefined, false, 'UNKNOWN']) {
        const rejected = await api.request(pricing.jwt, { ...returning, confirmedReview });
        assert.equal(rejected.status, 400);
      }
      await assert.rejects(store.command(returning, 'pricing'), /INVALID_REVIEW_UPDATE/);
      assert.deepEqual(await find('unlisted'), awaitingReturn);
      const confirmed = { ...returning, confirmedReview: 'CLAIM_EVIDENCE' };
      assert.equal((await api.request(pricing.jwt, { ...confirmed, version: confirmed.version - 1 })).status, 409);
      // A valid signature and claim version cannot excuse changed evidence.
      await change(altered);
      try {
        assert.equal((await api.request(pricing.jwt, confirmed)).status, 409);
      } finally {
        await change(c.review);
      }
      assert.deepEqual(await find('unlisted'), awaitingReturn);
      await interrupt('pricing', confirmed, 'local_review_confirmations', true);
      assert.equal((await api.request(pricing.jwt, confirmed)).status, 200);
      // After return the specialist no longer owns this claim.
      assert.equal((await api.request(pricing.jwt, confirmed)).status, 403);
      const returned = await find('unlisted');
      assert.equal(returned.claim, 'HELD');
      const record = returned.updates.at(-1).confirmation;
      assert.equal(record.event.employee_id, pricing.employeeId);
      assert.equal(record.event.employee_role, 'pricing');
      const route = 'review-audit.csv?batch=' + batch + '&claim=' + awaitingReturn.id;
      assert.equal((await api.request(pricing.jwt, undefined, route)).status, 403);
      const observer = await api.issue('observer');
      const report = await api.request(observer.jwt, undefined, route);
      assert.equal(report.status, 200);
      const csv = await report.text();
      assert.equal(csv.trim().split('\n').length, 2 + returned.investigationSteps.length);
      for (const value of [record.statement, record.event_id, pricing.employeeId, awaitingReturn.id])
        assert.ok(csv.includes(value));
      assert.equal(csv.includes(returning.note), false);
      await assert.rejects(lab.db.query('DELETE FROM local_review_confirmations WHERE event_id=$1',
        [record.event_id]), /immutable/);
      await assert.rejects(api.run('reviewer', plan(returned)), /command_conflict/);
      assert.deepEqual(await find('unlisted'), returned);
      // A reviewer can still ask a new question explicitly.
      await api.run('reviewer', { ...plan(returned), investigation: undefined, reviewId: undefined,
        note: 'Please check the revised schedule from the contract owner.' });
      await api.run('pricing', await sign('pricing', plan(await find('unlisted'))));
      const reopened = await find('unlisted');
      assert.equal(reopened.updates.filter((u) => u.action === 'NOTE' && u.investigation).length, 2);
      assert.equal(reopened.payment, 'NONE');
      await rejectRepeat(reopened);
      const other = await find('unknown-provider');
      const benefits = plan(other);
      assert.equal(benefits.owner, 'BENEFITS');
      await api.run('reviewer', await sign('reviewer', benefits));
      const followUp = plan(await find('unknown-provider'));
      assert.match(followUp.note, /updated provider roster/);
      await api.run('benefits', await sign('benefits', followUp));
      const active = await find('unknown-provider');
      assert.equal(active.payment, 'NONE');
      await assert.rejects(sign('benefits', plan(active)), /command_conflict/);
      await assert.rejects(sign('benefits', plan(active), 'PRICING_RETURN'), /command_conflict/);
      assert.deepEqual(await find('unknown-provider'), active);
      const benefitReturn = { ...confirmed, id: active.id, version: active.version };
      const specialist = await api.issue('benefits');
      assert.equal((await api.request(specialist.jwt, {
        ...benefitReturn, confirmedReview: 'SERVICE_RATE',
      })).status, 409);
      const { rows: [pinned] } = await lab.db.query(
        'SELECT canonical,reasons FROM local_claims WHERE id=$1', [active.id],
      );
      for (const [source, reasons] of [
        [{ ...pinned.canonical, claimReference: 'SYN-CHANGED' }, pinned.reasons],
        [pinned.canonical, ['NOT_ELIGIBLE_ON_DOS']],
      ]) {
        const replace = (value, holds) => lab.db.query(
          'UPDATE local_claims SET canonical=$2,reasons=$3 WHERE id=$1', [active.id, value, holds],
        );
        await replace(source, reasons);
        try {
          assert.equal((await api.request(specialist.jwt, benefitReturn)).status, 409);
        } finally {
          await replace(pinned.canonical, pinned.reasons);
        }
        assert.deepEqual(await find('unknown-provider'), active);
      }
      assert.equal((await api.request(specialist.jwt, benefitReturn)).status, 200);
      const runRoute = 'review-audit.csv?batch=' + batch + '&scope=run';
      const runCsv = await (await api.request(observer.jwt, undefined, runRoute)).text();
      assert.equal(runCsv.trim().split('\n').length, 3 + reopened.investigationSteps.length + active.investigationSteps.length);
      assert.ok(runCsv.includes(specialist.employeeId) && runCsv.includes(pricing.employeeId));
      assert.equal((await api.request(observer.jwt, undefined, route + '&scope=run')).status, 400);
      const nextCsv = await (await api.request(observer.jwt, undefined, route)).text();
      assert.ok(csv.trim().split('\r\n').every(line => nextCsv.includes(line)));
      assert.equal(nextCsv.trim().split('\n').length, 2 + reopened.investigationSteps.length);
      assert.equal(
        investigationDraft(['NOT_ELIGIBLE_ON_DOS', 'CODE_NOT_ON_SCHEDULE'], false, null),
        undefined,
      );
      const zero = await find('zero-pay');
      const signer = await api.issue('reviewer');
      const otherSigner = await api.issue('reviewer');
      const step = {
        action: 'investigation_step', id: zero.id, version: zero.version,
        reviewId: randomUUID(), step: 'REVIEWED', evidence: plan(zero).investigation,
      };
      const decline = { ...step, step: 'DECLINED' };
      const submitStep = async (cmd, who = signer) => (await api.request(who.jwt, cmd)).status;
      assert.equal(await submitStep({ ...step, purpose: 'PRICING_RETURN' }), 409);
      assert.equal(await submitStep(decline), 409);
      assert.equal(await submitStep(step, observer), 403);
      assert.equal(await submitStep({ ...step, version: zero.version + 1 }), 409);
      assert.equal(await submitStep({ ...step, evidence: { ...step.evidence, roster: randomUUID() } }), 409);
      assert.equal(await submitStep(step), 200);
      assert.equal(await submitStep(step), 409);
      assert.equal(await submitStep(decline, otherSigner), 409);
      await interrupt('reviewer', decline, 'local_investigation_steps', true);
      assert.equal(await submitStep(decline), 200);
      assert.equal(await submitStep(decline), 409);
      assert.equal(await submitStep({ ...plan(zero), reviewId: step.reviewId }), 409);
      const { investigationSteps, ...unchanged } = await find('zero-pay');
      assert.deepEqual(unchanged, zero);
      assert.deepEqual(investigationSteps.map(s => s.step), ['REVIEWED', 'DECLINED']);
      const reviewed = investigationSteps.find(s=>s.step==='REVIEWED');
      const declinedStep = investigationSteps.find(s=>s.step==='DECLINED');
      const readback = steps => investigationReadback(zero,{...zero,investigationSteps:steps},
        step.reviewId,'DECLINED',declinedStep.summary);
      assert.equal(readback(investigationSteps),'SAVED');
      assert.equal(readback([reviewed]),'MISSING');
      for (const change of [{employee_id:randomUUID()},{team:'PRICING'},{summary:'Other decision.'},
        {event_id:reviewed.event_id},{revision:zero.version+1},
        {evidence:{...declinedStep.evidence,roster:randomUUID()}},
        {evidence:{...declinedStep.evidence,schedule:randomUUID()}}])
        assert.equal(readback([reviewed,{...declinedStep,...change}]),'CONFLICT');
      assert.equal(readback([declinedStep]),'CONFLICT');
      assert.equal(readback([...investigationSteps,reviewed]),'CONFLICT');
      const reportSteps = await (await api.request(observer.jwt, undefined, runRoute)).text();
      for (const value of [signer.employeeId, step.reviewId, step.evidence.source, 'DECLINED', 'REVIEWED'])
        assert.ok(reportSteps.includes(value));
      const history = (c, patch = {}, user = observer) => api.request(user.jwt, {
        action: 'EXPORT_REVIEW_HISTORY', confirmed: true, batch, claim: c.id, version: c.version,
        updates: c.updates.length, investigations: c.investigationSteps?.length ?? 0, ...patch,
      }, 'review-history.csv');
      assert.equal((await history(reopened, {}, pricing)).status, 403);
      assert.equal((await history(reopened, { confirmed: false })).status, 400);
      assert.equal((await history(reopened, { batch: randomUUID() })).status, 412);
      assert.equal((await history(returned)).status, 412);
      const lifecycle = c => ({ events:c.events.length, serviceReviews:c.serviceReviews?.length??0 });
      assert.equal((await history(reopened, { lifecycle:lifecycle(reopened) }, pricing)).status,403);
      async function verifyPreparation(response, item, contents, action) {
        const digest = createHash('sha256').update(contents).digest('hex');
        assert.equal(response.headers.get('x-report-version'), digest);
        const records = await lab.db.query(`SELECT id,employee_id,employee_role,actor,export_revision,export_rows,export_sha256
          FROM audit_events WHERE entity='review_export' AND entity_id=$1 AND action=$2 AND export_sha256=$3`,
          [item.id, action, digest]);
        assert.equal(records.rowCount, 1);
        const { id, ...metadata } = records.rows[0];
        assert.deepEqual(metadata, {
          employee_id: observer.employeeId, employee_role: 'observer', actor: 'observer',
          export_revision: item.version, export_rows: contents.trim().split('\r\n').length - 1, export_sha256: digest,
        });
        if (item.id === reopened.id) {
          await assert.rejects(lab.db.query('UPDATE audit_events SET export_rows=export_rows+1 WHERE id=$1', [id]), /immutable/);
          await assert.rejects(lab.db.query('DELETE FROM audit_events WHERE id=$1', [id]), /immutable/);
        }
      }
      for(const item of (await store.list(undefined,batch))[0].claims) {
        const report = await history(item,{lifecycle:lifecycle(item)});
        assert.equal(report.status,200,item.scenario);
        assert.match(report.headers.get('content-disposition'),new RegExp('claim-history-'+item.id));
        const record = await report.text();
        assert.ok(matchesTimeline(record, item, true), item.scenario);
        const automatedRow = record.split('\r\n').find(line => line.includes('"worker"') && line.includes('"Claim"'));
        assert.ok(automatedRow, item.scenario);
        const altered = automatedRow.replace('"Simulation","",""', '"Employee","' + signer.employeeId + '","reviewer"');
        assert.notEqual(altered, automatedRow);
        assert.equal(matchesTimeline(record.replace(automatedRow, altered), item, true), false);
        await verifyPreparation(report, item, record, 'PREPARE_CLAIM_HISTORY');
        if (item.events.some(e => e.action === 'REVIEW_HELD') && item.reasons.length) {
          const changed = record.replace('"' + item.reasons.join('|') + '"', '"OTHER_REASON"');
          assert.notEqual(changed, record);
          assert.equal(matchesTimeline(changed, item, true), false);
        }
        assert.ok(record.includes(item.receipt) && record.includes(item.events[0].action));
        if(item.id===reopened.id)assert.ok(record.includes(pricing.employeeId)&&!record.includes(returning.note));
      }
      const timeline = await history(reopened);
      assert.equal(timeline.status, 200);
      const text = await timeline.text();
      assert.ok(matchesTimeline(text, reopened, false));
      await verifyPreparation(timeline, reopened, text, 'PREPARE_REVIEW_HISTORY');
      for (const value of ['Return confirmed', 'Transferred', 'Escalated']) {
        assert.ok(text.includes(value));
        assert.equal(matchesTimeline(text.replace(value, 'Assigned'), reopened, false), false);
      }
      const stripped = text.replace(/,"[a-f0-9]{64}"\r\n/, ',""\r\n');
      assert.notEqual(stripped, text);
      assert.equal(matchesTimeline(stripped, reopened, false), false);
      assert.equal(text.trim().split('\n').length, reopened.updates.length + reopened.investigationSteps.length + 1);
      for (const signed of reopened.investigationSteps) assert.equal(text.split(signed.review_id).length - 1, 2);
      assert.equal(text.split('ESCALATION_TRANSFERRED').length - 1, 2);
      assert.equal(text.split('REVIEW_ESCALATE').length - 1, 2);
      assert.ok(text.includes(record.event_id) && text.includes(pricing.employeeId));
      assert.ok(!text.includes(returning.note) && !text.includes('Manual pricing check.'));
      await assert.rejects(lab.db.query('UPDATE local_review_actions SET review_id=NULL WHERE claim_id=$1 AND review_id IS NOT NULL', [reopened.id]), /immutable/);
      const declined = await history(await find('zero-pay'));
      assert.equal(declined.status, 200);
      const decisions = await declined.text();
      assert.ok(decisions.indexOf('INVESTIGATION_REVIEWED') >= 0);
      assert.ok(decisions.indexOf('INVESTIGATION_DECLINED') > decisions.indexOf('INVESTIGATION_REVIEWED'));
      assert.ok(decisions.includes(signer.employeeId));
      // Older writers never supplied an event link. A coincident actor and timestamp
      // must not cause an unverified note to inherit the current signer's identity.
      await lab.db.query(`WITH prior AS (
        UPDATE local_claims SET version=version+1 WHERE id=$1 RETURNING id,version
      ) INSERT INTO local_review_actions(claim_id,revision,actor_id,acting_role,owner,action,note)
        SELECT id,version,$2,'REVIEWER','REVIEWER','NOTE','Earlier note.' FROM prior`,[zero.id,randomUUID()]);
      const legacy = await history(await find('zero-pay'));
      assert.equal(legacy.status,200);
      const historical = await legacy.text();
      assert.ok(matchesTimeline(historical, await find('zero-pay'), false));
      const priorRow=historical.split('\n').find(line=>line.includes('LEGACY_NOTE'));
      assert.ok(priorRow.includes('Unverified') && !priorRow.includes('Earlier note.') && !priorRow.includes(signer.employeeId));
      const revoked=await api.issue('observer');
      revoked.revoke();
      assert.equal((await history(reopened,{},revoked)).status,401);
      await assert.rejects(lab.db.query("UPDATE local_review_actions SET audit_expected=false WHERE claim_id=$1 AND action='NOTE'",[reopened.id]),/immutable/);
      const original = await find('zero-pay');
      const automated = async (employee, role) => lab.db.query(
        `UPDATE audit_events SET employee_id=$2, employee_role=$3
         WHERE entity='local_claim' AND entity_id=$1 AND action='REVIEW_HELD'`,
        [original.id, employee, role],
      );
      const prepCount = async () => (await lab.db.query(
        "SELECT count(*) FROM audit_events WHERE entity='review_export' AND entity_id=$1",
        [original.id],
      )).rows[0].count;
      const previousCount = await prepCount();
      assert.equal((await automated(signer.employeeId, 'reviewer')).rowCount, 1);
      assert.equal((await history(original, {lifecycle:lifecycle(original)})).status, 412);
      assert.equal(await prepCount(), previousCount);
      assert.equal((await automated(null, null)).rowCount, 1);

      await lab.db.query("UPDATE inbound_files SET sha256=repeat('a',64),archive_ref=repeat('a',64)||'.bin' WHERE receipt_id=$1", [original.receipt]);
      assert.equal((await history(original)).status, 412);
      assert.equal((await history(original,{lifecycle:lifecycle(original)})).status, 412);
      await lab.db.query("UPDATE inbound_files SET sha256=$2::text,archive_ref=$2::text||'.bin' WHERE receipt_id=$1", [original.receipt, original.receiptEvidence.digest]);
      const exported = await lab.db.query("SELECT employee_id,action FROM audit_events WHERE entity='review_export' AND entity_id=$1 ORDER BY action",[reopened.id]);
      assert.deepEqual(exported.rows,['PREPARE_CLAIM_HISTORY','PREPARE_REVIEW_HISTORY'].map(action=>({employee_id:observer.employeeId,action})));
      await lab.db.query("UPDATE local_review_actions SET note='Changed.' WHERE claim_id=$1 AND action='NOTE' AND investigation IS NULL",[reopened.id]);
      assert.equal((await history(reopened)).status, 412);
      assert.equal((await history(reopened,{lifecycle:lifecycle(reopened)})).status,412);
      // A partial import can leave the event without a step, or a decline
      // without its matching sign-off. Neither export may attest to that history.
      const audited = await find('zero-pay');
      const exportCount = async () => (await lab.db.query(
        "SELECT count(*) FROM audit_events WHERE entity='review_export' AND entity_id=$1", [zero.id]
      )).rows[0].count;
      assert.equal((await history(audited)).status, 200);
      assert.equal((await history(audited, { lifecycle: lifecycle(audited) })).status, 200);
      const claimRoute = 'review-audit.csv?batch=' + batch + '&claim=' + zero.id;
      const download = async path => (await api.request(observer.jwt, undefined, path)).status;
      assert.equal(await download(claimRoute), 200);
      assert.equal(await download(runRoute), 200);
      const beforeInvalid = await exportCount();
      const invalidExport = async investigations => {
        assert.equal(await download(claimRoute), 412);
        assert.equal(await download(runRoute), 412);
        assert.equal(await download('review-audit.csv?batch=' + batch + '&claim=' + active.id), 200);
        for (const extra of [{}, { lifecycle: lifecycle(audited) }])
          assert.equal((await history(audited, { investigations, ...extra })).status, 412);
      };
      const event = randomUUID();
      await lab.db.query(`INSERT INTO audit_events(id, actor, action, entity, entity_id)
        VALUES ($1,'simulated reviewer','INVESTIGATION_DECLINED','local_claim',$2)`, [event, zero.id]);
      await invalidExport(2);
      const review = randomUUID();
      await lab.db.query(`INSERT INTO local_investigation_steps
        SELECT $1,claim_id,revision,$2,step,team,evidence,summary FROM local_investigation_steps
        WHERE review_id=$3 AND step='DECLINED'`, [event, review, step.reviewId]);
      await invalidExport(3);
      // Even a matching review ID cannot pair a simulated decline with an employee confirmation.
      await lab.db.query(`WITH signed AS (
        INSERT INTO audit_events(actor, action, entity, entity_id, employee_id, employee_role, at)
        SELECT actor, action, entity, entity_id, employee_id, employee_role, at
        FROM audit_events WHERE id=(SELECT event_id FROM local_investigation_steps
          WHERE review_id=$1 AND step='REVIEWED') RETURNING id
      ) INSERT INTO local_investigation_steps
        SELECT signed.id,claim_id,revision,$2,step,team,evidence,summary FROM local_investigation_steps,signed
        WHERE review_id=$1 AND step='REVIEWED'`, [step.reviewId, review]);
      await invalidExport(4);
      assert.equal(await exportCount(), beforeInvalid);
      console.log(
        'Assisted review gates passed for Pricing and Benefits, changed evidence, permissions and competing confirmations.',
      );
    } finally {
      api.close();
    }
  }),
);

// Replay one pristine snapshot independently of the damaged evidence cases.
await import('./review-parity.mjs');
