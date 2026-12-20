import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LocalCommand, planChoices, planNote, planProgress, PlanStep, sampleRuleApplies } from '@rez-claims/contracts';

test('plan reference steps use bounded synthetic statements and require confirmation', () => {
  for (const step of PlanStep.options) {
    const payload = { action:'review_update', id:crypto.randomUUID(), version:1, operation:'NOTE',
      owner:'BENEFITS', note:planNote(step), planCheck:{step,confirmed:true} };
    assert.ok(LocalCommand.safeParse(payload).success);
    assert.ok(JSON.stringify(payload).length < 512);
    assert.ok(!LocalCommand.safeParse({...payload,planCheck:{step,confirmed:false}}).success);
    assert.ok(!LocalCommand.safeParse({...payload,planCheck:{step,confirmed:true,text:'untrusted'}}).success);
  }
});
test('request, correction and verification are distinct and cannot skip the source', () => {
  assert.deepEqual(planChoices(undefined),['REQUEST']);
  assert.ok(!planChoices('REQUEST').includes('VERIFY'));
  assert.ok(!planChoices('REJECT').includes('VERIFY'));
  assert.deepEqual(planChoices('CORRECT'),['VERIFY','REJECT']);
  assert.equal(planProgress([{action:'NOTE',revision:3,note:'Unrelated'},
    {action:'NOTE',revision:2,note:planNote('REJECT')},
    {action:'ASSIGN',revision:1,note:planNote('REQUEST')}]),'REJECT');
});
test('the sample reference applies only to a single matching service in its effective window', () => {
  const line = {code:'ZERO',serviceDate:'2026-04-01'};
  for (const serviceDate of ['2026-04-01','2026-12-31'])
    assert.ok(sampleRuleApplies([{...line,serviceDate}]));
  for (const lines of [[],[line,line],[{...line,code:'OTHER'}],[{...line,serviceDate:'2026-03-31'}],
    [{...line,serviceDate:'2027-01-01'}]]) assert.ok(!sampleRuleApplies(lines));
});
