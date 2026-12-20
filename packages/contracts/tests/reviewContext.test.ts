import { comparisonSession, planComparison, verifyComparison } from '@rez-claims/contracts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextComparison, reviewDecision } from '@rez-claims/contracts';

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
  assert.equal(reviewDecision({...input, pricingReturned: true, reasons: ['ZERO_PAY_REVIEW']}).kind, 'PLAN_RULE');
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
  return { organization:'sample', workspace:'lab', claim:'a', revision:1, session:'one',
    role:'REVIEWER', policy:'sandbox', enabled:true, decision:reviewDecision(input),
    available:[{read:'UPDATED_ROSTER' as const, version:'updated'}], inspected:[] };
}
const facts = [{line:17, matches:1, version:'updated', citation:'entry-a'}];
const response = {finding:'MATCH', action:'RECHECK_PROVIDER', citations:['entry-a']};

test('a comparison is single flight and reauthorized on every use', async () => {
  const state = snapshot();
  const compare = comparisonSession(() => state);
  let calls = 0;
  const inspect = async () => { calls++; return {facts,response}; };
  const [first, second] = await Promise.all([compare(inspect), compare(inspect)]);
  assert.equal(first.kind, 'PROPOSAL');
  assert.deepEqual(first, second);
  first.proposal.citations.pop();
  assert.deepEqual(await compare(inspect), second);
  state.enabled = false;
  assert.equal((await compare(inspect)).kind, 'SKIP');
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
      return {facts,response};
    });
    assert.equal(late.kind, 'STALE');
  }
});

test('citation and outcome must agree with every affected line and dated source', () => {
  const plan = planComparison(snapshot())!;
  for (const invalid of [[], [...facts,...facts], ...[{line:2},{version:'old'},{matches:0},{matches:2}]
      .map(change => [{...facts[0]!,...change}])]) {
    assert.equal(verifyComparison(plan,invalid,response),undefined);
  }
  for (const change of [{action:'PAY'},{finding:'MISSING'},{citations:['other']},
      {citations:[]},{citations:['entry-a','entry-a']},{note:'untrusted'}]) {
    assert.equal(verifyComparison(plan,facts,{...response,...change}),undefined);
  }
});
