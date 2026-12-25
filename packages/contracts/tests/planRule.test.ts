import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clarificationRequest, PlanRecord, previousPlanReference, absenceSummary, PolicyAbsence, activeEvidenceUpdate, LocalCommand, planChoices, planNote, planProgress, PlanStep, sampleRuleApplies } from '@rez-claims/contracts';

test('plan reference steps use bounded synthetic statements and require confirmation', () => {
  for (const step of PlanStep.options) {
    const payload = { action:'review_update', id:crypto.randomUUID(), version:1, operation:'NOTE',
      owner:'BENEFITS', note:planNote(step), planCheck:{step,confirmed:true,...(step==='NO_RULE' && {
        absence:{authority:'SYN-ADMIN',service:'ZERO',serviceDate:'2026-04-10',received:'2026-04-11',source:'SYN-P'}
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

test('support survives only consecutive reviewer notes and comparisons', () => {
  const request = { revision: 3, action: 'NOTE', owner: 'REVIEWER', support_record: {step:'REQUEST'} };
  const note = { revision: 4, action: 'NOTE', owner: 'REVIEWER', acting_role: 'REVIEWER' };
  const comparison = { ...note, revision: 5, comparison: { finding: 'DISTINCT' } };
  assert.equal(activeEvidenceUpdate([comparison, request, note], 5), request);
  assert.equal(activeEvidenceUpdate([request, comparison], 5), undefined);
  assert.equal(activeEvidenceUpdate([request, note, note], 4), undefined);
  for (const change of [
    { action: 'ASSIGN' }, { acting_role: 'PRICING' }, { owner: 'BENEFITS' },
    { investigation: {} }, { roster_record: {} }, { proposal: {} },
  ]) assert.equal(activeEvidenceUpdate([request, { ...note, ...change }], 4), undefined);
  const newPlan = { ...note, plan_record: { step: 'VERIFY' } };
  assert.equal(activeEvidenceUpdate([request, newPlan], 4), newPlan);
});

test('legacy findings remain readable but cannot authorize a new no-rule finding', () => {
  const absence = PolicyAbsence.parse({
    service:'ZERO', serviceDate:'2026-04-10', received:'2026-04-11', source:'SYN-P',
  });
  assert.match(absenceSummary(absence), /Authority not recorded/);
  const payload = {action:'review_update', id:crypto.randomUUID(), version:1, operation:'NOTE',
    owner:'BENEFITS', note:planNote('NO_RULE'), planCheck:{step:'NO_RULE',confirmed:true,absence}};
  assert.equal(LocalCommand.safeParse(payload).success, false);
});

test('a clarification retains the latest provision regardless of history order', () => {
  const reference = PlanReference.parse({plan:'ALPHA',version:'V2',section:'B-5',
    kind:'BUNDLE',start:'2026-01-01',end:'2026-12-31'});
  const entry = {confirmed:true, employee:null, event:crypto.randomUUID()};
  const history = [
    {revision:5, plan_record:{...entry, step:'CORRECT', reference}},
    {revision:1, plan_record:{...entry, step:'DRAFT', reference:{...reference, version:'V1'}}},
    {revision:6, plan_record:{...entry, step:'REJECT'}},
    {revision:7, plan_record:{...entry, step:'CLARIFY', reason:'CONFLICT'}},
  ];
  assert.deepEqual(previousPlanReference(history), reference);
  assert.deepEqual(previousPlanReference(history.reverse()), reference);
  assert.equal(previousPlanReference([{revision:1, plan_record:null}]), undefined);
});

test('clarification preserves confirmed wording and accepts legacy reason-only history',()=>{
  const entry={step:'CLARIFY',reason:'DATES',confirmed:true,event:crypto.randomUUID(),employee:null};
  const clarification=clarificationRequest({code:'ZERO',serviceDate:'2026-04-10'},'DATES');
  assert.equal(clarification.text,'Service ZERO on 2026-04-10. Please confirm the effective dates for the service date shown. Please respond in writing.');
  assert.equal(PlanRecord.parse(entry).clarification,undefined);
  assert.deepEqual(PlanRecord.parse({...entry,clarification}).clarification,clarification);
  for (const change of [{reason:'VERSION'},{step:'CANCEL'},{clarification:{...clarification,text:'Edited'}}])
    assert.equal(PlanRecord.safeParse({...entry,clarification,...change}).success,false);
  assert.equal(LocalCommand.safeParse({action:'review_update',id:crypto.randomUUID(),version:1,
    operation:'NOTE',owner:'BENEFITS',note:planNote('CLARIFY'),planCheck:{
      step:'CLARIFY',reason:'DATES',confirmed:true,clarification}}).success,false);
});
