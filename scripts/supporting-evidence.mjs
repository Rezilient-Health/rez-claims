import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { referenceTemplate, priorNotes, planNote, SupportRecord, supportNotes } from '@rez-claims/contracts';
import { browserSandbox } from './lab-db.mjs';
import { stage } from './contention.mjs';

const reference = {
  plan: 'SYN-P',
  section: 'B5',
  version: 'A',
  kind: 'COST_SHARE',
  start: '2026-01-01',
  end: '2026-12-31',
};
const requestNote = 'Manual review pending. I reviewed the findings. Awaiting dated balances.';

await browserSandbox((lab) =>
  stage(lab, 2, async ({ store, ids }) => {
    const query = async (sql, params = []) => (await lab.db.query(sql, params)).rows;
    const financials = () =>
      query(`SELECT
    (SELECT jsonb_agg(to_jsonb(c) - ARRAY['version','owner'] ORDER BY id) FROM local_claims c) AS claims,
    (SELECT jsonb_agg(b ORDER BY id) FROM local_batches b) AS batches,
    (SELECT jsonb_agg(d ORDER BY id) FROM local_documents d) AS documents,
    (SELECT jsonb_agg(l ORDER BY posting_key) FROM local_ledger_entries l) AS ledger,
    (SELECT jsonb_agg(b ORDER BY claim_id) FROM local_bank_dispatch b) AS bank`);
    const [a, b] = await Promise.all(
      ids.map(async (id) =>
        (await store.list(undefined, id))[0].claims.find((c) => c.scenario === 'zero-pay'),
      ),
    );
    const before = await financials();
    for (const claim of [a, b]) {
      for (const step of ['REQUEST', 'DRAFT', 'VERIFY']) {
        await store.command(
          {
            action: 'review_update',
            id: claim.id,
            version: claim.version++,
            owner: 'REVIEWER',
            operation: step === 'REQUEST' ? 'ASSIGN' : 'NOTE',
            note: planNote(step),
            planCheck: { step, confirmed: true, ...(step === 'DRAFT' && { reference, written:{authority:'SYN-PLAN',source:'SYN-TERM',received:'2026-04-11'} }) },
          },
          'reviewer',
        );
      }
      const [verified] = await query(
        `SELECT a.plan_record->>'event' AS event,
       c.canonical->'lines'->0->>'serviceDate' AS date
       FROM local_review_actions a JOIN local_claims c ON c.id=a.claim_id
       WHERE a.claim_id=$1 AND a.revision=$2 AND a.plan_record->>'step'='VERIFY'`,
        [claim.id, claim.version],
      );
      claim.planEvent = verified.event;
      claim.serviceDate = verified.date;
    }
    const command = (claim, check) => ({
      action: 'review_update',
      operation: 'NOTE',
      owner: 'REVIEWER',
      id: claim.id,
      version: claim.version,
      note: check.step === 'REQUEST' ? requestNote : supportNotes[check.step],
      supportCheck: { confirmed: true, planEvent: claim.planEvent, ...check },
    });
    const history = (id) =>
      query(
        `SELECT a.revision,a.action,a.owner,a.at,a.acting_role,a.support_record AS record,
      e.action AS audit,e.at AS audited,e.actor,e.entity_id
      FROM local_review_actions a LEFT JOIN audit_events e ON e.id=(a.support_record->>'event')::uuid
      WHERE a.claim_id=$1 AND a.support_record IS NOT NULL ORDER BY a.revision`,
        [id],
      );
    async function save(claim, check) {
      const update = command(claim, check);
      await store.command(update, 'reviewer');
      claim.version++;
      await assert.rejects(store.command(update, 'reviewer'), /STALE/);
      const row = (await history(claim.id)).at(-1);
      const record = SupportRecord.parse(row.record);
      assert.equal(row.revision, claim.version);
      assert.equal(row.action, 'NOTE');
      assert.equal(row.owner, 'REVIEWER');
      assert.equal(row.acting_role, 'REVIEWER');
      assert.equal(row.entity_id, claim.id);
      assert.equal(row.actor, 'simulated reviewer');
      assert.match(row.audit, new RegExp('_' + check.step + '$'));
      assert.ok(row.at instanceof Date);
      assert.deepEqual(row.audited, row.at);
      assert.equal(record.step, check.step);
      assert.equal(record.planEvent, claim.planEvent);
      assert.equal(record.serviceDate, claim.serviceDate);
      assert.deepEqual(record.reference, reference);
      if (check.request) assert.equal(record.request, check.request);
      if (check.response) assert.equal(record.response, check.response);
      if (check.reply) assert.deepEqual(record.reply, check.reply);
      return record;
    }
    const request = { step: 'REQUEST' };
    for (const role of ['pricing', 'benefits', 'finance'])
      await assert.rejects(store.command(command(a, request), role), /ROLE_DENIED/);
    const reject = async (check, claim = a) =>
      assert.rejects(store.command(command(claim, check), 'reviewer'));
    await reject({ ...request, planEvent: b.planEvent });
    const first = await save(a, request);
    const second = await save(b, request);
    assert.notEqual(first.request, second.request);
    await reject(request);

    async function addNote(expected) {
      await store.command({
        id: a.id, version: a.version, action: 'review_update', operation: 'NOTE',
        owner: 'REVIEWER', note: 'Checked earlier correspondence.',
      }, 'reviewer');
      a.version++;
      const row = (await store.overview()).rows.find(r => r.id === a.id);
      assert.equal(row.supportStep, expected);
      assert.equal(!!row.allowanceMismatch, expected === 'CONFIRM');
      await reject(request);
    }
    await addNote('REQUEST');
    const earlier = await store.priorClaims({ id: b.id, search: a.id });
    assert.equal(earlier.candidates[0]?.id, a.id);
    await store.command({
      id: b.id, version: b.version, action: 'review_update', operation: 'NOTE',
      owner: 'REVIEWER', note: priorNotes.UNCERTAIN,
      prior: { id: a.id, version: a.version, finding: 'UNCERTAIN' },
    }, 'reviewer');
    b.version++;
    await reject(request, b);
    assert.equal((await store.overview()).rows.find(r => r.id === b.id).supportStep, 'REQUEST');
    const reply = {
      plan: reference.plan,
      section: reference.section,
      version: reference.version,
      kind: reference.kind,
      source: 'SYN-BALANCES',
      serviceDate: a.serviceDate,
      received: '2026-04-11',
      outcome: 'CONFLICTS',
    };
    const receive = { step: 'RECEIVE', request: first.request, reply };
    await reject(receive, b);
    await reject({ ...receive, request: second.request });
    await reject({ ...receive, planEvent: randomUUID() });
    for (const change of [
      { plan: 'SYN-Q' },
      { section: 'B6' },
      { version: 'B' },
      { kind: 'BUNDLE' },
      { serviceDate: '2026-01-01' },
      { received: '2025-12-31' },
      { received: '2999-01-01' },
    ])
      await reject({ ...receive, reply: { ...reply, ...change } });

    const conflict = await save(a, receive);
    await addNote('RECEIVE');
    const confirm = { step: 'CONFIRM', request: first.request, response: conflict.event };
    await reject(receive);
    await reject(confirm);
    await save(a, { ...confirm, step: 'DISPUTE' });
    await reject(receive);
    const balances = { design:'EMBEDDED', start:'2026-01-01',end:'2026-12-31',asOf:a.serviceDate,
      individual:150000,credited:50000,family:300000,familyCredited:100000,allowed:12500,memberBps:2000,reportedMember:12500 };
    const corrected = { ...receive, reply: { ...reply, balances, source: 'SYN-CORRECTED', outcome: 'SUPPORTS' } };
    for (const invalid of [undefined,{...balances,asOf:'2026-04-09'},{...balances,reportedMember:0},
      {...balances,familyCredited:300000},{...balances,end:'2026-04-09'},{...balances,allowed:0,reportedMember:0}])
      await reject({...corrected,reply:{...corrected.reply,balances:invalid}});
    await reject({ ...corrected, reply: { ...corrected.reply, received: a.serviceDate } });
    const supported = await save(a, corrected);
    await reject(confirm);
    await reject({ ...confirm, response: supported.event }, b);
    const rate = cents => query(
      "UPDATE fee_schedule_entries SET rate_cents=$1 WHERE schedule_id=$2 AND entry_id='SYN-1' RETURNING entry_id",
      [cents, a.review.schedule],
    );
    assert.equal((await rate(2501)).length, 1);
    await assert.rejects(store.command(command(a, { ...confirm, response: supported.event }), 'reviewer'), /SCHEDULE_CHANGED/);
    await rate(2500);
    await save(a, { ...confirm, response: supported.event });
    await reject({ ...confirm, response: supported.event });
    await addNote('CONFIRM');
    const events = await history(a.id);
    assert.deepEqual(
      events.map((e) => e.record.step),
      ['REQUEST', 'RECEIVE', 'DISPUTE', 'RECEIVE', 'CONFIRM'],
    );
    assert.equal(new Set(events.map((e) => e.record.event)).size, 5);
    assert.ok(events.every((e, i) => !i || e.at >= events[i - 1].at));
    assert.equal((await history(b.id)).length, 1);
    assert.deepEqual(await financials(), before);
    const { rows } = await store.overview();
    assert.deepEqual(rows.filter(r=>r.supportStep).map(r=>[r.id,r.supportStep]).sort(),
      [[a.id,'CONFIRM'],[b.id,'REQUEST']].sort());
    assert.equal(rows.find(r=>r.id===a.id).allowanceMismatch,true);
    assert.doesNotMatch(JSON.stringify(rows),/memberBps|familyCredited|reportedMember/);
    assert.doesNotMatch(JSON.stringify(rows),/SYN-CORRECTED|SYN-BALANCES|support_record/);
    const handoff = (step,operation,owner) => ({
      ...command(a,{...confirm,step,response:supported.event}),operation,owner,
      ...(operation==='RETURN' && {confirmedReview:'SERVICE_RATE'}),
    });
    const refer = handoff('PRICE_REVIEW','ESCALATE','PRICING');
    await assert.rejects(store.command(refer,'pricing'),/ROLE_DENIED/);
    await assert.rejects(store.command({...refer,supportCheck:{...refer.supportCheck,response:conflict.event}},'reviewer'));
    await store.command(refer,'reviewer');
    a.version++;
    const discrepancy = handoff('RATE_DISPUTE','NOTE','PRICING');
    for (const role of ['reviewer','benefits','admin','finance']) await assert.rejects(store.command(discrepancy,role));
    const back = handoff('SOURCE_DISPUTE','RETURN','REVIEWER');
    await assert.rejects(store.command({...back,supportCheck:undefined,note:'Reviewed.'},'pricing'));
    await assert.rejects(store.command({...back,confirmedReview:'CLAIM_EVIDENCE'},'pricing'));
    await store.command(discrepancy,'pricing');
    a.version++;
    const disputeEvent = (await history(a.id)).at(-1).record.event;
    const referenceVersion = 'SYN-LAB-RECHECK';
    await store.importReference({ ...referenceTemplate, version: referenceVersion,
      entries: referenceTemplate.entries.map(e => e.codeStart === 'ZERO' ? { ...e, rateCents: balances.allowed } : e) });
    const replay = { action: 'start', trigger: 'SETTLEMENT', id: randomUUID(),
      replayOf: a.id, disputeEvent, referenceVersion };
    await rate(2501);
    await assert.rejects(store.command(replay), /SCHEDULE_CHANGED/);
    await rate(2500);
    assert.deepEqual(await query('SELECT id FROM local_batches WHERE id=$1', [replay.id]), []);
    await assert.rejects(store.command({...discrepancy,version:a.version},'pricing'));
    await assert.rejects(store.command(back,'pricing'));
    await store.command({...back,version:a.version},'pricing');
    a.version++;
    const trail=(await history(a.id)).slice(-3);
    assert.deepEqual(trail.map(r=>r.acting_role),['REVIEWER','PRICING','PRICING']);
    assert.equal(trail[2].audit,'REVIEW_RETURN');
    assert.equal((await query('SELECT event_id FROM local_review_confirmations WHERE claim_id=$1 AND revision=$2',[a.id,a.version]))[0].event_id,trail[2].record.event);
    assert.ok(trail.every(r=>r.record.response===supported.event && r.record.pricing.entry && r.record.pricing.priced===0));
    const audited = (await store.list(undefined,ids[0]))[0].claims.find(c=>c.id===a.id);
    for(const full of [false,true]){
      const timeline = await store.reviewTimeline({
        action:'EXPORT_REVIEW_HISTORY',confirmed:true,batch:ids[0],claim:audited.id,
        version:audited.version,updates:audited.updates.length,
        investigations:audited.investigationSteps?.length??0,
        ...(full && {lifecycle:{events:audited.events.length,serviceReviews:audited.serviceReviews?.length??0}}),
      },'sandbox');
      assert.ok(timeline.includes('Return confirmed / Evidence SOURCE_DISPUTE'));
      assert.ok(timeline.includes('response '+supported.event));
      assert.ok(timeline.includes(trail[2].record.pricing.schedule));
      for(const secret of ['SYN-BALANCES','SYN-CORRECTED',b.id]) assert.ok(!timeline.includes(secret));
    }
    assert.deepEqual(await financials(),before);
    await reject(corrected);
    await save(a,{...corrected,reply:{...corrected.reply,source:'SYN-REVISED'}});
    // Advance the isolated fixture to ensure old evidence cannot drive a newer revision.
    await query('UPDATE local_claims SET version=version+1 WHERE id=$1',[b.id]);
    const refreshed = await store.overview();
    assert.equal(refreshed.rows.find(r=>r.id===b.id).supportStep,undefined);
    console.log(
      'Supporting plan evidence verified across two held claims. No financial or outbound changes.',
    );
  }),
);
