import { verifyMixedAccess } from './mixed-access.mjs';
import assert from 'node:assert/strict';
import { referenceTemplate } from '@rez-claims/contracts';
import { createLocalClaims } from '@rez-claims/db';

export async function checkMixedRates(root, url, db, receipts, first) {
  const original = first.original;
  const claim = (await receipts.detail(original)).claims[1];
  const read = async (role = 'reviewer', id = original) =>
    (await receipts.detail(id, ['reviewer','benefits','admin'].includes(role), role)).claims[1];
  const directory = createLocalClaims(url);
  const group = 'SYN-E', plan = 'SYN-RATES';
  const period = {start:'2026-01-01', end:'2026-12-31'};
  try {
    await directory.importReference(referenceTemplate);
    await directory.importReference({...referenceTemplate,version:'SYN-LAB-OLD',effectiveThrough:'2026-04-09'});
    const lab = referenceTemplate.entries[1];
    for (const [version, entries] of [
      ['SYN-LAB-NONE',referenceTemplate.entries.filter(e=>e.codeStart !== 'LAB')],
      ['SYN-LAB-TIE',[...referenceTemplate.entries,{...lab,id:'SYN-TIE',rateCents:3200}]],
      ['SYN-LAB-ZERO',referenceTemplate.entries.map(e=>e.codeStart === 'LAB' ? {...e,rateCents:0} : e)],
    ]) await directory.importReference({...referenceTemplate,version,entries});
    await directory.operate({action:'register_employer', revision:0, group, issuer:'SYN-ISS', roster:referenceTemplate.version});
    for (const [index, [location, schedule, funding]] of [
      ['SYN-NORTH','SYN-LAB-1','SYN-ACCOUNT-A'],
      ['SYN-SOUTH','SYN-LAB-1','SYN-ACCOUNT-B'],
      ['SYN-WEST','SYN-LAB-OLD','SYN-ACCOUNT-A'],
      ['SYN-EAST','SYN-LAB-MISSING','SYN-ACCOUNT-A'],
      ['SYN-ONE','SYN-LAB-NONE','SYN-ACCOUNT-A'],
      ['SYN-TWO','SYN-LAB-TIE','SYN-ACCOUNT-A'],
      ['SYN-THREE','SYN-LAB-ZERO','SYN-ACCOUNT-A'],
    ].entries()) {
      await directory.operate({action:'add_route',revision:index+1,group,plan,...period,
        system:'SYN-X',location,schedule,funding,contract:'SYN-C'});
    }
    await directory.operate({action:'add_coverage', revision:8, group, plan,...period,
      eligibilityId:'SYN-POLICY',individual:'SYN-IND',personId:claim.claimsPatientId});
  } finally { await directory.close(); }

  // The other two claims still require enrollment, independent of the
  // current specialist exchange. Neither should disappear during handoffs.
  const siblings = (await receipts.mixedQueue('benefits')).rows;
  assert.deepEqual(siblings.map(r=>[r.reference,r.outcome]), [['A','No coverage'],['C','No coverage']]);
  const assigned = async role => {
    const {rows} = await receipts.mixedQueue(role);
    if (role !== 'benefits') return rows;
    assert.deepEqual(rows.filter(r=>r.claim!==claim.claimId), siblings);
    return rows.filter(r=>r.claim===claim.claimId);
  };
  const save = async (lineNo, location) => {
    const {date, site} = (await read()).eligibility.lines[lineNo-1];
    const command = {action:site.history.length ? 'correct_site' : 'confirm_site',
      receipt:original,claim:claim.claimId, date, lineNo, system:'SYN-X',location,
      source:'SYN-DOC-'+lineNo, context:site.context,revision:site.history.length,confirmed:true};
    if (!site.history.length && lineNo === 1) await verifyMixedAccess(db, receipts, command, 'benefits');
    await receipts.confirmSite(command,'benefits');
  };
  let previous;
  const check = async (role, outcome, reason) => {
    const review = (await read()).eligibility;
    assert.equal(review.outcome,outcome);
    assert.equal(review.owner,role === 'finance' ? 'Finance' : 'Pricing');
    assert.ok(review.lines.every(line => line.site.comparison?.amount == null));
    const specialist = await read(role);
    assert.equal(specialist.eligibility, undefined);
    assert.equal(specialist.specialistHold.outcome,outcome);
    assert.doesNotMatch(JSON.stringify(specialist),/SYN-ACCOUNT|SYN-DOC|SYN-RATES|context|history|canConfirm/);
    assert.deepEqual((await read(role,first.duplicate)).specialistHold,specialist.specialistHold);
    if (reason) {
      assert.deepEqual(specialist.specialistHold.lines.map(l=>[l.lineNo,l.hold]),[[2,reason]]);
    } else assert.deepEqual(specialist.specialistHold.lines.map(l=>l.location),['SYN-NORTH','SYN-SOUTH']);
    for (const other of ['observer', role === 'finance' ? 'pricing' : 'finance'])
      assert.equal((await read(other)).specialistHold,undefined);
    const task = (await assigned(role));
    assert.deepEqual(task.map(t=>[t.claim,t.receipt]),[[claim.claimId,original]]);
    // Concurrent reads of the same mixed receipt must retain role-specific projections.
    await Promise.all(Array.from({ length: 12 }, async (_, i) => {
      const viewer = [role, 'observer', role === 'finance' ? 'pricing' : 'finance'][i % 3];
      const result = await read(viewer);
      assert.equal(result.claimId, claim.claimId);
      assert.deepEqual(result.specialistHold, viewer === role ? specialist.specialistHold : undefined);
    }));
    const work = specialist.work;
    const action = role==='finance' ? 'verify_site' : reason==='ZERO_PAY_REVIEW' ? 'verify_policy' : 'verify_rate';
    const recipient = action==='verify_rate' ? 'admin' : 'benefits';
    const command = {action, claim:claim.claimId, receipt:original, fingerprint:work.fingerprint, confirmed:true};
    if (!previous || reason === 'SCHEDULE_NOT_EFFECTIVE') await verifyMixedAccess(db, receipts, command, role);
    if (previous) await assert.rejects(receipts.requestMixed(previous,role));
    previous = command;
    assert.equal((await read(role,first.duplicate)).work.options.length,0);
    for (const patch of [{receipt:first.duplicate},{confirmed:false},{action:role==='pricing'?'verify_site':'verify_rate'},
      {claim:claim.claimsPatientId},{fingerprint:'0'.repeat(64)}])
      await assert.rejects(receipts.requestMixed({...command,...patch},role));
    for (const other of ['reviewer','observer','admin','benefits',role==='pricing'?'finance':'pricing'])
      await assert.rejects(receipts.requestMixed(command,other));
    if (process.argv.includes('--browser') && (!reason || reason === 'SCHEDULE_NOT_EFFECTIVE')) {
      const { reviewMixedFiles } = await import('./mixed-receipt-browser.mjs');
      const local = createLocalClaims(url);
      try {
        await reviewMixedFiles(root,receipts,{id:original},null,null,local,{specialist:role,outcome,action,recipient});
      } finally { await local.close(); }
    } else {
      const attempts = await Promise.allSettled([receipts.requestMixed(command,role),receipts.requestMixed(command,role)]);
      assert.equal(attempts.filter(a=>a.status==='fulfilled').length,1);
    }
    await assert.rejects(receipts.requestMixed(command,role));
    assert.equal((await assigned(role)).length,0);
    assert.deepEqual((await assigned(recipient)).map(r=>r.action),[action]);
    const received = (await read(recipient)).work;
    assert.equal(received.requests.filter(r=>r.current).length,1);
    assert.equal(received.options.length,0);
    assert.equal(received.team,recipient);
    const current=received.requests.find(r=>r.current);
    const revision=current.replies.length;
    const base={...command,requestId:current.id,revision};
    const reply={...base,action:'record_reply',source:'SYN-WRITTEN',received:'2026-01-01',
      start:'2026-01-01',end:'2026-01-02',finding:'matches'};
    for(const patch of [{end:'2025-01-01'},{received:'2099-01-01'},{confirmed:false},{source:'private'},{receipt:first.duplicate},{revision:revision+1}]){
      await assert.rejects(receipts.requestMixed({...reply,...patch},recipient));
    }
    await assert.rejects(receipts.requestMixed(reply,role));
    if (!reason || reason === 'SCHEDULE_NOT_EFFECTIVE') await verifyMixedAccess(db, receipts, reply, recipient);
    const racing=await Promise.allSettled([1,2].map(()=>receipts.requestMixed(reply,recipient)));
    assert.equal(racing.filter(r=>r.status==='fulfilled').length,1);
    const accept={...base,action:'accept_reply',revision:revision+1};
    await assert.rejects(receipts.requestMixed(accept,role));
    assert.equal((await assigned(role))[0].stage,'review');
    await receipts.requestMixed({...accept,action:'clarify_reply',reason:'dates'},role);
    assert.equal((await assigned(recipient))[0].stage,'clarify');
    await receipts.requestMixed({...reply,revision:revision+2,end:'2026-12-31',finding:'correction',source:'SYN-UPDATE'},recipient);
    const final=reason?{...accept,revision:revision+3}:{...accept,revision:revision+3,action:'withdraw_reply',reason:'incorrect'};
    await assert.rejects(receipts.requestMixed(final,recipient));
    await receipts.requestMixed(final,role);
    await assert.rejects(receipts.requestMixed(final,role));
    assert.equal((await assigned(reason?recipient:role))[0].stage,reason?'correct':'manual');
    assert.equal((await read()).eligibility.outcome,outcome);
    assert.equal((await read()).eligibility.outcome,outcome);
  };

  const unconfirmed = (await read()).eligibility.lines[1];
  const pending = {
    action: 'confirm_site', receipt: original, claim: claim.claimId,
    lineNo: 2, date: unconfirmed.date, system: 'SYN-X', location: 'SYN-SOUTH',
    source: 'SYN-DOC-2', context: unconfirmed.site.context, revision: 0, confirmed: true,
  };
  await save(1,'SYN-NORTH');
  // The first line now affects funding. A confirmation opened before that
  // selection must be reviewed again, even though line two itself is unchanged.
  await assert.rejects(receipts.confirmSite(pending, 'benefits'), /STALE/);
  assert.deepEqual((await read()).eligibility.lines[1].site.history, []);
  assert.equal((await db.query(
    "SELECT count(*)::int n FROM audit_events WHERE entity='service_site' AND entity_id=$1",
    [claim.claimId])).rows[0].n, 1);
  assert.equal((await read()).eligibility.lines[0].site.comparison,undefined);
  await save(2,'SYN-SOUTH');
  await check('finance','Funding conflict');
  await save(2,'SYN-EAST');
  await check('pricing','Rate review','REFERENCE_UNAVAILABLE');
  await save(2,'SYN-WEST');
  await check('pricing','Rate review','SCHEDULE_NOT_EFFECTIVE');
  await save(2,'SYN-ONE');
  await check('pricing','Rate review','CODE_NOT_ON_SCHEDULE');
  await save(2,'SYN-TWO');
  await check('pricing','Rate review','AMBIGUOUS_CODE_MATCH');
  await save(2,'SYN-THREE');
  await check('pricing','Rate review','ZERO_PAY_REVIEW');
  await save(2,'SYN-NORTH');
  const result = (await read()).eligibility;
  assert.equal(result.outcome,'Rate comparison');
  assert.deepEqual(result.lines.map(l=>l.site.comparison.amount),[12500,2500]);
  assert.equal(result.lines[1].site.history.length,7);
  for (const role of ['pricing','finance']) assert.equal((await read(role)).specialistHold,undefined);
  for (const role of ['pricing','finance','admin','benefits']) {
    assert.equal((await assigned(role)).length,0);
    const prior = (await read(role)).priorRequests;
    assert.ok(prior.length && prior.every(r=>!r.current));
  }
  assert.equal((await db.query('SELECT count(*)::int n FROM local_mixed_requests')).rows[0].n,6);
  await assert.rejects(db.query('DELETE FROM local_mixed_replies'),/immutable/);
  await assert.rejects(db.query('DELETE FROM local_mixed_requests'),/immutable/);
  await assert.rejects(db.query("DELETE FROM audit_events WHERE entity='mixed_request'"),/immutable/);
  console.log('Specialist queue ownership, confirmation, concurrent handoff, stale evidence and audit retention passed.');
  for (const table of ['claim_jobs','local_claims','local_documents','local_bank_dispatch'])
    assert.equal((await db.query('SELECT count(*)::int n FROM '+table)).rows[0].n,0);
  // A partial restore can leave a request or response audit without its record.
  const snapshot = async () => (await receipts.detail(original, true, 'reviewer')).claims;
  const before = await snapshot();
  const site = result.lines[1].site;
  const correction = { action:'correct_site', receipt:original, claim:claim.claimId,
    lineNo:2, date:result.lines[1].date, system:'SYN-X', location:'SYN-SOUTH',
    source:'SYN-DOC-8', context:site.context, revision:site.history.length, confirmed:true };
  await db.query("INSERT INTO audit_events(entity,entity_id,actor,action) VALUES ('mixed_reply',$1,'admin','RECORD_REPLY')",[claim.claimId]);
  const after = await snapshot();
  assert.equal(after[1].eligibility.outcome,'Follow-up history unavailable');
  assert.deepEqual([after[0],after[2]], [before[0],before[2]]);
  assert.deepEqual(after[1].eligibility.lines,result.lines.map(({lineNo,date})=>({lineNo,date})));
  await assert.rejects(receipts.confirmSite(correction,'benefits'), /REPLY_HISTORY/);
  assert.equal((await db.query('SELECT count(*)::int n FROM local_service_sites WHERE claim_id=$1 AND line_no=2',[claim.claimId])).rows[0].n,site.history.length);
  assert.equal((await read('admin', first.duplicate)).work,undefined);
  assert.equal((await read('admin')).priorRequests,undefined);
  for (const role of ['pricing','finance','benefits']) assert.equal((await assigned(role)).length,0);
  assert.deepEqual((await receipts.mixedQueue('admin')).rows.map(r=>r.claim),[claim.claimId]);
  if (process.argv.includes('--browser')) {
    const { reviewMixedFiles } = await import('./mixed-receipt-browser.mjs');
    const local = createLocalClaims(url);
    try {
      await reviewMixedFiles(root,receipts,{id:original},null,null,local,{specialist:'admin',isolated:'followup'});
    } finally { await local.close(); }
  }
  await db.query("INSERT INTO audit_events(entity,entity_id,actor,action) VALUES ('mixed_request',$1,'pricing','VERIFY_RATE')",[before[0].claimId]);
  assert.deepEqual((await receipts.mixedQueue('admin')).rows.map(r=>r.claim),[before[0].claimId,claim.claimId]);
  assert.deepEqual((await snapshot())[2],before[2]);
  console.log('Mixed funding, missing and expired rates, specialist isolation and full correction history passed.');
}
