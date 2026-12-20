import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AccumulatorEvidence, accumulatorIssue, compareAccumulator } from '@rez-claims/contracts';

const date = '2026-04-10';
const base: AccumulatorEvidence = {
  design:'EMBEDDED', start:'2025-07-01', end:'2026-06-30', asOf:date,
  individual:120000, credited:105000, family:200000, familyCredited:190000,
  allowed:12500, memberBps:2000, reportedMember:10500,
};
test('a family cap limits the deductible before coinsurance and preserves cents',()=>{
  const r = compareAccumulator(base,date);
  assert.deepEqual([r.individualRemaining,r.familyRemaining,r.deductible,r.coinsurance,r.member,r.plan],
    [15000,10000,10000,500,10500,2000]);
  assert.match(r.issue!, /positive plan/);
  assert.equal(compareAccumulator({...base, allowed:10001,memberBps:5000},date).coinsurance,1);
});
test('individual and aggregate balances exclude inapplicable credits',()=>{
  const {individual,credited,family,familyCredited,...common}=base;
  const single = {...common,individual,credited,design:'INDIVIDUAL' as const,reportedMember:12500};
  assert.equal(accumulatorIssue(single,date),undefined);
  assert.equal(compareAccumulator({...common,family,familyCredited,design:'AGGREGATE'},date).plan,2000);
  assert.ok(accumulatorIssue({...single,family},date));
  assert.ok(accumulatorIssue({...single,credited:120001},date));
  assert.ok(accumulatorIssue({...single,allowed:0,reportedMember:0},date));
  assert.ok(accumulatorIssue({...single,reportedMember:0},date));
});
test('period boundaries, stale credits and invalid amounts fail closed',()=>{
  assert.ok(accumulatorIssue(undefined,date));
  for (const change of [{start:'2026-04-11'},{end:'2026-04-09'},{asOf:'2026-04-09'},
    {familyCredited:5000},{familyCredited:200001}])
    assert.ok(compareAccumulator({...base,...change},date).error);
  for (const change of [{allowed:-1},{credited:0.2},{memberBps:10001},{asOf:'2026-02-29'},{hsaWithdrawal:1}])
    assert.equal(AccumulatorEvidence.safeParse({...base,...change}).success,false);
});
