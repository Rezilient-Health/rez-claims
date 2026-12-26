import { canReviewPricingReturn, comparisonSession, planComparison, verifyComparison } from '@rez-claims/contracts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { allowanceDecision, type SupportRecord, nextComparison, reviewDecision } from '@rez-claims/contracts';

const date = '2026-04-10';
const input = {
  submitted: [{ lineNo: 17, serviceDate: date }],
  reasons: ['PROVIDER_NOT_ON_LIST'], owner: null, escalated: false,
  authorized: true, blocked: false, hasWork: false, pricingReturned: false,
  review: {
    roster: 'roster-version', schedule: 'rate-version', eligible: false, total: 12500,
    evidence: [{ date, providerListed: false, covered: true, employerActive: true, engaged: true, raleigh: true }],
    lines: [{ serviceDate: date, billed: 30000, adjustment: 17500, paid: 12500, units: '1', code: 'VISIT' }],
  },
};

test('provider gap cites only the failed 837 line and roster, then changes from referral to finding', () => {
  const route = reviewDecision(input);
  assert.equal(route.kind, 'PROPOSE');
  assert.equal(route.draft.owner, 'BENEFITS');
  assert.equal(route.draft.operation, 'ESCALATE');
  assert.equal(route.evidence?.reference, input.review.roster);
  assert.deepEqual(route.evidence?.lines, [17]);
  assert.equal(reviewDecision({...input, escalated: true, owner: 'BENEFITS'}).draft?.operation, 'NOTE');
  assert.equal(reviewDecision({...input, escalated: true, owner: 'PRICING'}).kind, 'MANUAL');
});

test('prior work, permissions and incomplete evidence prevent repeated suggestions', () => {
  assert.equal(reviewDecision({...input, authorized: false}).kind, 'WAIT_FOR_OWNER');
  assert.equal(reviewDecision({...input, hasWork: true}).kind, 'CONTINUE_WORK');
  assert.equal(reviewDecision({...input, pricingReturned: true, reasons: ['ZERO_PAY_REVIEW']}).kind, 'MANUAL');
  for (const override of [{blocked:true}, {review:null}, {submitted:[]},
      {reasons:['PROVIDER_NOT_ON_LIST','ZERO_PAY_REVIEW']},
      {submitted:[{lineNo:17, serviceDate:'2025-04-10'}]}]) {
    assert.equal(reviewDecision({...input,...override}).kind, 'MANUAL');
  }
  const changed = structuredClone(input);
  changed.review.evidence[0]!.providerListed = true;
  assert.equal(reviewDecision(changed).kind, 'CONFLICT');
});

test('only an unexamined, distinct, applicable record enables another comparison', () => {
  const decision = reviewDecision(input);
  const corrected = {read: 'UPDATED_ROSTER', version: 'roster-v2'} as const;
  assert.equal(nextComparison(decision, [], []), undefined);
  assert.equal(nextComparison(decision, [{...corrected, version: input.review.roster}], []), undefined);
  assert.equal(nextComparison(decision, [{...corrected, read:'LINE_LEDGER'}], []), undefined);
  assert.equal(nextComparison(decision, [corrected, {...corrected,version:'roster-v3'}], []), undefined);
  assert.equal(nextComparison(decision, [corrected], [corrected]), undefined);
  assert.equal(nextComparison(reviewDecision({...input, authorized:false}), [corrected], []), undefined);
  assert.deepEqual(nextComparison(decision, [corrected], [])?.outcomes, ['RECHECK_PROVIDER','REQUEST_ROSTER']);
});


function snapshot() {
  return { organization:'sample', workspace:'lab', claim:'a', revision:1, session:'one', employee:'reviewer-a',
    role:'REVIEWER', policy:'sandbox', enabled:true, assistanceAllowed:true, decision:reviewDecision(input),
    available:[{read:'UPDATED_ROSTER' as const, version:'updated'}], inspected:[] };
}
const facts = [{line:17, date, matches:1, version:'updated', citation:'entry-a'}];
const response = {finding:'MATCH', action:'RECHECK_PROVIDER', citations:['entry-a']};

test('a comparison is single flight and reauthorized on every use', async () => {
  const state = snapshot();
  const compare = comparisonSession(() => state);
  let calls = 0;
  const inspect = async () => { calls++; return facts; };
  const [first, second] = await Promise.all([compare(inspect, async () => response), compare(inspect, async () => response)]);
  assert.equal(first.kind, 'PROPOSAL');
  assert.deepEqual(first, second);
  first.proposal.citations.pop();
  assert.deepEqual(await compare(inspect, async () => response), second);
  state.enabled = false;
  assert.equal((await compare(inspect, async () => response)).kind, 'SKIP');
  assert.equal(calls, 1);
});

test('late responses cannot cross scopes or survive a handoff', async () => {
  for (const change of [{organization:'other'}, {workspace:'other'}, {revision:2}, {session:'two'},
      {claim:'b'}, {policy:'changed'}, {role:'BENEFITS'}, {enabled:false}, {available:[]},
      {decision:reviewDecision({...input, hasWork:true})}]) {
    const state = snapshot();
    const compare = comparisonSession(() => state);
    const late = await compare(async () => {
      Object.assign(state,change);
      return facts;
    }, async () => response);
    assert.equal(late.kind, 'STALE');
  }
});

test('citation and outcome must agree with every affected line and dated source', () => {
  const plan = planComparison(snapshot())!;
  for (const invalid of [[], [...facts,...facts], ...[{date:'2026-01-01'},{line:2},{version:'old'},{matches:0},{matches:2}]
      .map(change => [{...facts[0]!,...change}])]) {
    assert.equal(verifyComparison(plan,invalid,response),undefined);
  }
  for (const change of [{action:'PAY'},{finding:'MISSING'},{citations:['other']},
      {citations:[]},{citations:['entry-a','entry-a']},{note:'untrusted'}]) {
    assert.equal(verifyComparison(plan,facts,{...response,...change}),undefined);
  }
});

test('Pricing guidance uses only the dated written response and matched fee entry',()=>{
  const reference = {kind:'COST_SHARE' as const, plan:'SYN-A',section:'B5',version:'A',start:'2026-01-01',end:'2026-12-31'};
  const review = {...input.review, eligible:true, total:0,
    lines:[{...input.review.lines[0]!, entryId:'SYN-FEE', paid:0,adjustment:30000}]};
  const record:SupportRecord = {
    step:'PRICE_REVIEW', employee:null, confirmed:true, serviceDate:date, reference,
    request:'request',requestRevision:1, planEvent:'plan',event:'event',response:'response',
    pricing:{schedule:review.schedule,entry:'SYN-FEE',code:'VISIT',priced:0},
    reply:{kind:reference.kind,plan:reference.plan,version:'A',section:'B5',serviceDate:date,
      received:date,source:'SYN-SOURCE',outcome:'SUPPORTS',
      balances:{design:'INDIVIDUAL',start:reference.start,end:reference.end,asOf:date,
        individual:50000,credited:10000,allowed:12500,reportedMember:12500,memberBps:0}},
  };
  assert.deepEqual(allowanceDecision(record,review,false),{kind:'WAIT'});
  const result = allowanceDecision(record,review,true);
  assert.equal(result.kind,'COMPARE');
  assert.equal(result.difference,12500);
  assert.deepEqual(result.citations,{source:'SYN-SOURCE',entry:'SYN-FEE',version:'A',section:'B5'});
  assert.equal(allowanceDecision({...record,step:'RATE_DISPUTE'},review,true).kind,'CORRECTION');
  assert.equal(allowanceDecision(record,{...review,schedule:'other'},true).kind,'REFRESH');
  assert.equal(allowanceDecision({...record,reference:{...reference,section:'B6'}},review,true).kind,'REFRESH');
  assert.equal(allowanceDecision({...record,serviceDate:'2026-04-11'},review,true).kind,'REFRESH');
});

test('roster cutoff identifies later services even when all enrollment flags pass', () => {
  const current = { ...input.review.evidence[0]!, providerListed: true, verifiedThrough: date };
  const later = '2026-04-11';
  const claim = {
    ...input, reasons: ['NOT_ELIGIBLE_ON_DOS'],
    submitted: [...input.submitted, { lineNo: 23, serviceDate: later }],
    review: { ...input.review, evidence: [current, { ...current, date: later }],
      lines: [...input.review.lines, { ...input.review.lines[0]!, serviceDate: later }] },
  };
  const route = reviewDecision(claim);
  assert.equal(route.kind, 'PROPOSE');
  assert.deepEqual(route.evidence?.lines, [23]);
  assert.match(route.draft.note, /updated eligibility roster/);
  assert.equal(route.draft.owner, 'BENEFITS');
  const corrected = [{read: 'DATED_ENROLLMENT' as const, version: 'new'}];
  assert.equal(nextComparison(route, corrected, []), undefined);
  const specialist = reviewDecision({...claim, escalated:true, owner:'BENEFITS'});
  assert.equal(specialist.kind,'PROPOSE');
  assert.match(specialist.draft.note, /Keep the claim on hold/);
  assert.equal(reviewDecision({...claim, authorized:false}).kind, 'WAIT_FOR_OWNER');
  const gap = reviewDecision({...claim,review:{...claim.review,
    evidence:[current,{...current, date:later,verifiedThrough:later, covered:false}]}});
  assert.deepEqual(nextComparison(gap,corrected,[])?.outcomes,['RECHECK_COVERAGE','REQUEST_COVERAGE']);
});

test('only the assigned role with an employee identity can request a comparison', () => {
  const state = snapshot();
  for (const role of ['BENEFITS', 'ADMIN', 'PRICING'])
    assert.equal(planComparison({...state, role}), undefined);
  assert.equal(planComparison({...state, employee:' '}), undefined);
  const decision = reviewDecision({...input, escalated:true, owner:'BENEFITS'});
  assert.equal(planComparison({...state, decision}), undefined);
  assert.ok(planComparison({...state, decision, role:'BENEFITS'}));
});

test('a changed employee or service date stops the provider before dispatch', async () => {
  for (const change of ['employee','date','unavailable','incorrect fact']) {
    const state = snapshot();
    let unavailable = false;
    let calls = 0;
    const compare = comparisonSession(() => {
      if (unavailable) throw Error('session expired');
      return state;
    });
    const result = await compare(async request => {
      assert.deepEqual(Object.keys(request).sort(), ['dates','lines','next']);
      if (change === 'employee') state.employee = 'reviewer-b';
      if (change === 'date') state.decision.evidence!.dates[0] = '2026-04-11';
      unavailable = change === 'unavailable';
      return change === 'incorrect fact' ? [{...facts[0]!,date:'2025-01-01'}] : facts;
    }, async () => { calls++; return response; });
    assert.equal(calls, 0);
    assert.equal(result.kind, change === 'incorrect fact' ? 'MANUAL' : 'STALE');
  }
});

test('provider sees controlled instructions and cannot reuse a result after access loss', async () => {
  const state = snapshot();
  let active = true;
  let reads = 0;
  const compare = comparisonSession(() => {
    if (!active) throw Error('access unavailable');
    return state;
  });
  const read = async () => { reads++; return facts; };
  const analyze = async (task: unknown) => {
    assert.deepEqual(Object.keys(task as object).sort(), ['outcomes','question']);
    return response;
  };
  assert.equal((await compare(read, analyze)).kind, 'PROPOSAL');
  active = false;
  assert.equal((await compare(read, analyze)).kind, 'SKIP');
  active = true;
  assert.equal((await compare(read, async task => {
    active = false;
    return analyze(task);
  })).kind, 'STALE');
  assert.equal(reads, 2);
});


test('an unrelated stale roster row cannot redirect an enrollment review', () => {
  const gap = { ...input.review.evidence[0]!, providerListed: true, covered: false };
  const unrelated = { ...gap, date: '2026-07-01', verifiedThrough: date };
  const claim = { ...input, reasons: ['NOT_ELIGIBLE_ON_DOS'],
    review: { ...input.review, evidence: [gap, unrelated] } };
  for (const escalated of [false, true]) {
    const decision = reviewDecision({ ...claim, escalated, owner: escalated ? 'BENEFITS' : null });
    assert.deepEqual(decision, { kind: 'MANUAL' });
    assert.equal(nextComparison(decision, [{ read: 'DATED_ENROLLMENT', version: 'new' }], []), undefined);
  }
});

test('combined roster and provider issues retain distinct lines without a suggested action', () => {
  const later = '2026-04-11';
  const claim = {
    ...input, reasons: ['PROVIDER_NOT_ON_LIST', 'NOT_ELIGIBLE_ON_DOS'],
    submitted: [...input.submitted, { lineNo: 23, serviceDate: later }],
    review: { ...input.review, evidence: [input.review.evidence[0]!,
      { ...input.review.evidence[0]!, date: later, verifiedThrough: date, providerListed: true }],
      lines: [...input.review.lines, { ...input.review.lines[0]!, serviceDate: later }] },
  };
  for (const escalated of [true,false]) {
    const decision = reviewDecision({...claim, escalated, owner: escalated ? 'BENEFITS' : null});
    assert.equal(decision.kind, 'MANUAL');
    assert.deepEqual(decision.rosterReview?.coverage.expired, [{ line: 23, date: later, verifiedThrough: date }]);
    assert.deepEqual(decision.rosterReview?.providerLines, [17]);
    assert.equal(nextComparison(decision, [{read:'UPDATED_ROSTER',version:'new'}], []), undefined);
  }
  for (const patch of [{ blocked:true }, { escalated:true, owner:'PRICING' }, { submitted:input.submitted },
    { reasons:[...claim.reasons, 'BALANCE_ERROR'] }])
    assert.deepEqual(reviewDecision({...claim,...patch}), {kind:'MANUAL'});
  assert.deepEqual(reviewDecision({...claim,authorized:false}), {kind:'WAIT_FOR_OWNER'});
});

test('mixed and all-zero siblings require line review without a claim-wide policy shortcut', () => {
  const reasons = ['ZERO_PAY_REVIEW'];
  const line = input.review.lines[0]!;
  const zero = {...line, entryId:'SYN-Z', paid:0, adjustment:line.billed};
  const check = {...input.review.evidence[0]!, providerListed:true};
  const review = {...input.review, eligible:true, lines:[zero], evidence:[check], total:0};
  assert.equal(reviewDecision({...input, reasons, review, pricingReturned:true}).kind,'PLAN_RULE');
  assert.equal(canReviewPricingReturn('PRICING',reasons,review),true);
  for (const sibling of [line,zero]) {
    const data = {...input, reasons, escalated:true, owner:'PRICING',
      submitted:[...input.submitted,{lineNo:23,serviceDate:date}],
      review:{...review, lines:[sibling,zero], total:sibling.paid, evidence:[check,check]}};
    const decision = reviewDecision(data);
    assert.equal(decision.kind,'PROPOSE');
    assert.deepEqual(decision.evidence?.lines,sibling.paid ? [23] : [17,23]);
    assert.match(decision.draft.note,/each affected rate/);
    assert.equal(canReviewPricingReturn('PRICING',reasons,data.review),false);
    assert.equal(reviewDecision({...data,escalated:false,pricingReturned:true}).kind,'MANUAL');
  }
});

test('a partial roster match cannot support a claim-wide recommendation', async () => {
  const second = '2026-04-11';
  const decision = reviewDecision({...input,
    submitted:[...input.submitted,{lineNo:23, serviceDate:second}],
    review:{...input.review, lines:[...input.review.lines,{...input.review.lines[0]!,serviceDate:second}],
      evidence:[...input.review.evidence,{...input.review.evidence[0]!,date:second}]}});
  const state = {...snapshot(), decision};
  const plan = planComparison(state)!;
  const partial = [{line:23, date:second, matches:0, version:'updated', citation:'entry-b'}, ...facts];
  const missing = {finding:'MISSING', action:'REQUEST_ROSTER', citations:['entry-a','entry-b']};
  assert.equal(verifyComparison(plan, partial, missing), undefined);
  let calls = 0;
  const compare = comparisonSession(() => state);
  const run = () => compare(async () => partial, async () => { calls++; return missing; });
  const expected = {kind:'MANUAL',owner:'BENEFITS',lines:[
    {line:17,date,citation:'entry-a',next:'RECHECK_PROVIDER'},
    {line:23,date:second,citation:'entry-b',next:'REQUEST_ROSTER'}]};
  assert.deepEqual(await run(), expected);
  assert.deepEqual(await run(), expected);
  assert.equal(calls, 0);
  state.enabled = false;
  assert.deepEqual(await run(), {kind:'SKIP'});
});

test('whitespace cannot manufacture a new comparison or a trusted citation', () => {
  const state = snapshot();
  for (const version of [' roster-version', 'updated ']) {
    assert.equal(planComparison({...state, available:[{read:'UPDATED_ROSTER',version}]}), undefined);
  }
  const citation = ' entry-a';
  assert.equal(verifyComparison(planComparison(state)!, [{...facts[0]!,citation}],
    {...response,citations:[citation]}), undefined);
});

test('switching to manual drops a late suggestion and retains only reauthorized evidence', async () => {
  const state = snapshot();
  const compare = comparisonSession(() => state);
  const read = async () => facts;
  const manual = {kind:'MANUAL',owner:'BENEFITS',
    lines:[{line:17,date,citation:'entry-a',next:'RECHECK_PROVIDER'}]};
  assert.equal((await compare(read,async () => response)).kind,'PROPOSAL');
  assert.deepEqual(await compare(read),manual);
  const pending = compare(read, async () => {
    assert.deepEqual(await compare(read),manual);
    return response;
  });
  assert.deepEqual(await pending,{kind:'STALE'});
  assert.deepEqual(await compare(read),manual);
  state.enabled = false;
  assert.deepEqual(await compare(read),{kind:'SKIP'});
  state.enabled = true;
  assert.deepEqual(await compare(async () => []),{kind:'MANUAL',owner:'BENEFITS'});
  assert.deepEqual(await compare(read, async () => {
    state.session = 'changed';
    throw Error('offline');
  }),{kind:'STALE'});
});

for (const [reason, source, owner, matched, missing] of [
  ['CODE_NOT_ON_SCHEDULE','CORRECTED_SCHEDULE','PRICING','REPRICE','REQUEST_RATE'],
  ['NOT_ELIGIBLE_ON_DOS','DATED_ENROLLMENT','BENEFITS','RECHECK_COVERAGE','REQUEST_COVERAGE'],
  ['BALANCE_ERROR','LINE_LEDGER','PRICING','RECHECK_TOTALS','REQUEST_RECONCILIATION'],
] as const) {
  test(source + ' preserves dated manual steps and rejects a partial citation set', async () => {
    const dates = [date,'2026-04-11'];
    const covered = source !== 'DATED_ENROLLMENT';
    const submitted = dates.map((serviceDate,i) => ({lineNo:17+i,serviceDate}));
    const decision = reviewDecision({...input,submitted,reasons:[reason],escalated:true,owner,
      review:{...input.review, eligible:covered, total:covered ? null : 25000,
        evidence:dates.map(date=>({...input.review.evidence[0]!,date,providerListed:true,covered})),
        lines:dates.map(serviceDate=>({...input.review.lines[0]!,serviceDate,
          ...(covered ? {hold:reason, paid:null, adjustment:null} : {})}))}});
    const state = {...snapshot(), decision, role:owner, available:[{read:source, version:'corrected'}]};
    for (const counts of [[1,1],[0,0],[1,0]]) {
      const rows = submitted.map(({lineNo,serviceDate},i)=>({line:lineNo,date:serviceDate,
        matches:counts[i]!,version:'corrected',citation:'evidence-'+i}));
      const read = async () => [...rows].reverse();
      const manual = {kind:'MANUAL',owner,lines:rows.map(({line,date,citation,matches}) =>
        ({line,date,citation,next:matches ? matched : missing}))};
      assert.deepEqual(await comparisonSession(()=>state)(read),manual);
      const answer = {finding:counts[0] ? 'MATCH' : 'MISSING', action:counts[0] ? matched : missing,
        citations:rows.map(r=>r.citation)};
      assert.deepEqual(await comparisonSession(()=>state)(read,async()=>({...answer,citations:['evidence-0']})),manual);
      let calls = 0;
      const complete = await comparisonSession(()=>state)(read,async()=>{calls++; return answer;});
      const mixed = counts[0] !== counts[1];
      assert.equal(calls,mixed ? 0 : 1);
      assert.deepEqual(complete,mixed ? manual : {kind:'PROPOSAL', proposal:{...answer,owner,requiresReview:true}});
    }
  });
}

test('comparison access alone cannot enable an adapter and policy changes invalidate proposals', async () => {
  const state: Omit<ReturnType<typeof snapshot>, 'assistanceAllowed'> & {assistanceAllowed?:boolean} = snapshot();
  delete state.assistanceAllowed;
  const compare = comparisonSession(() => state);
  let calls = 0;
  const advisor = async () => { calls++; return response; };
  const read = async () => facts;
  const manual = await compare(read);
  assert.equal(manual.kind, 'MANUAL');
  assert.deepEqual(await compare(read, advisor), manual);
  state.assistanceAllowed = false;
  assert.deepEqual(await compare(read, advisor), manual);
  assert.equal(calls, 0);
  state.assistanceAllowed = true;
  assert.equal((await compare(read, advisor)).kind, 'PROPOSAL');
  state.assistanceAllowed = false;
  assert.deepEqual(await compare(read, advisor), manual);
  assert.equal(calls, 1);
});

test('stalled reads withhold lines and stalled analysis retains only verified evidence', {timeout:2000}, async () => {
  for (const limit of [0,-1,0.5,NaN,Infinity,2147483648]) {
    assert.throws(() => comparisonSession(snapshot,{readMs:limit}), /INVALID_COMPARISON_LIMIT/);
    assert.throws(() => comparisonSession(snapshot,{analysisMs:limit}), /INVALID_COMPARISON_LIMIT/);
  }
  const stuck = () => new Promise<never>(() => {});
  let aborts = 0;
  const monitor = (signal: AbortSignal) => signal.addEventListener('abort', () => aborts++);
  const compare = comparisonSession(snapshot, {readMs:10, analysisMs:10});
  let calls = 0;
  const task = () => compare(async (_, signal) => { monitor(signal); return stuck(); },
    async () => { calls++; return response; });
  const pair = await Promise.all([task(), task()]);
  assert.deepEqual(pair, Array(2).fill({kind:'MANUAL',owner:'BENEFITS'}));
  assert.equal(calls,0);
  assert.equal(aborts,1);
  const assisted = comparisonSession(snapshot,{analysisMs:10});
  const fallback = await assisted(async () => facts, async (_,signal) => {
    monitor(signal);
    return stuck();
  });
  assert.deepEqual(fallback,await comparisonSession(snapshot)(async () => facts));
  assert.equal(aborts,2);
});

test('manual switch and session close release in-flight work without waiting for the provider', {timeout:2000}, async () => {
  const compare = comparisonSession(snapshot);
  let started!: () => void;
  const startedSignal = new Promise<void>(resolve => { started = resolve; });
  let aborted = false;
  const pending = compare(async () => facts, async (_,signal) => {
    signal.addEventListener('abort', () => { aborted = true; });
    started();
    return new Promise<never>(() => {});
  });
  await startedSignal;
  assert.equal((await compare(async () => facts)).kind,'MANUAL');
  assert.equal(aborted,true);
  assert.deepEqual(await pending,{kind:'STALE'});
  let reading!: () => void;
  const readingSignal = new Promise<void>(resolve => { reading = resolve; });
  const stalled = compare(async () => {
    reading();
    return new Promise<never>(() => {});
  },async () => response);
  await readingSignal;
  compare.close();
  assert.deepEqual(await stalled,{kind:'STALE'});
  assert.deepEqual(await compare(async () => facts),{kind:'SKIP'});
});

test('a delayed timer cannot authorize stale lines or a late comparison', async () => {
  const stall = () => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
  let analyzed = 0;
  const lateRead = comparisonSession(snapshot, {readMs: 5});
  const result = await lateRead(async () => { stall(); return facts; }, async () => {
    analyzed++;
    return response;
  });
  assert.deepEqual(result, {kind: 'MANUAL', owner: 'BENEFITS'});
  assert.equal(analyzed, 0);

  const lateReply = comparisonSession(snapshot, {analysisMs: 5});
  const compare = () => lateReply(async () => facts, async () => {
    analyzed++;
    stall();
    return response;
  });
  const manual = await comparisonSession(snapshot)(async () => facts);
  assert.deepEqual(await compare(), manual);
  assert.deepEqual(await compare(), manual);
  assert.equal(analyzed, 1);
});
