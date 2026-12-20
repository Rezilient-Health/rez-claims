import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LocalCommand, planChoices, planNote, planProgress, PlanStep, sampleRuleApplies } from '@rez-claims/contracts';

test('plan reference steps use bounded synthetic statements and require confirmation', () => {
  for (const step of PlanStep.options) {
    const payload = { action:'review_update', id:crypto.randomUUID(), version:1, operation:'NOTE',
      owner:'BENEFITS', note:planNote(step), planCheck:{step,confirmed:true,...(step==='NO_RULE' && {
        absence:{service:'ZERO',serviceDate:'2026-04-10',received:'2026-04-11',source:'SYN-P'}
      })} };
    assert.ok(LocalCommand.safeParse(payload).success);
    if (step==='NO_RULE') {
      assert.ok(!LocalCommand.safeParse({...payload,planCheck:{step,confirmed:true}}).success);
      assert.ok(!LocalCommand.safeParse({...payload,planCheck:{...payload.planCheck,step:'VERIFY'}}).success);
    }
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

import { planActions, PlanReference, planReferenceApplies } from '@rez-claims/contracts';
test('older comparisons resume at entry and verified references end external intake', () => {
  const comparison = {revision:2,action:'NOTE',note:'Plan evidence. I compared the dated response with the existing sample rule in Plan Alpha, Section Blue. No change proposed.'};
  assert.ok(planActions([comparison]).includes('DRAFT'));
  assert.ok(!planActions([comparison]).includes('VERIFY'));
  assert.deepEqual(planActions([comparison,{revision:3,action:'NOTE',note:planNote('VERIFY')}]),[]);
});
test('rule evidence requires bounded IDs, a supported provision and one dated service', () => {
  const reference = PlanReference.parse({plan:'ALPHA',version:'V2',section:'B-5',
    kind:'BUNDLE',start:'2026-01-01',end:'2026-12-31'});
  for (const change of [{kind:'APPROVE'},{section:'free text'},{start:'2027-01-01'}])
    assert.ok(!PlanReference.safeParse({...reference,...change}).success);
  const line = {code:'ZERO',serviceDate:reference.end};
  assert.ok(planReferenceApplies(reference,[line]));
  assert.ok(!planReferenceApplies(reference,[line,line]));
  assert.ok(!planReferenceApplies(reference,[{...line,serviceDate:'2027-01-01'}]));
});
