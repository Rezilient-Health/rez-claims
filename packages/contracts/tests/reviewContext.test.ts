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
