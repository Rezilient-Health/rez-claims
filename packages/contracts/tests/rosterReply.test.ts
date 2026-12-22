import assert from 'node:assert/strict';
import test from 'node:test';
import { rosterWork, providerPeriodsCsv, RosterPeriods, rosterOutcome, RosterStep } from '@rez-claims/contracts';

const provider = '0000000006';
const period = { start:'2026-01-01', end:'2026-03-31' };
const header = 'provider,npi,start,end\r\n';
const row = 'SYN-A,0000000006,2026-01-01,2026-03-31';
test('roster input validates the claim provider, source shape and effective periods', () => {
  assert.deepEqual(providerPeriodsCsv(header+row,provider),[period]);
  assert.throws(()=>providerPeriodsCsv(header+row,'1234567893'));
  assert.throws(()=>providerPeriodsCsv(header+row+'\n'+row.replace('SYN-A','SYN-B'),provider));
  assert.throws(()=>providerPeriodsCsv(header+row+',extra',provider));
  assert.throws(()=>providerPeriodsCsv(header+row.replace('03-31','02-31'),provider));
  assert.throws(()=>RosterPeriods.parse([period,period]));
  assert.throws(()=>RosterPeriods.parse([{...period,end:'2025-01-01'}]));
  assert.equal(rosterOutcome([period],period.end),'RECHECK_PROVIDER');
  assert.equal(rosterOutcome([period],'2026-04-01'),'REQUEST_ROSTER');
  assert.equal(rosterOutcome([period,{...period,end:'2026-06-01'}],period.start),'CONFLICT');
});
test('only historical confirmations accept sample identifiers', () => {
  const old = {step:'RECEIVED',version:'SYN-ROSTER-A',confirmed:true};
  assert.equal(RosterStep.safeParse(old).success,false);
  assert.equal(RosterStep.safeParse({...old,step:'CHECKED'}).success,true);
  const evidence = {step:'RECEIVED',provider,periods:[period],method:'CSV',confirmed:true};
  assert.equal(RosterStep.safeParse(evidence).success,true);
  assert.equal(RosterStep.safeParse({...evidence,result:'RECHECK_PROVIDER'}).success,false);
});

test('a dated match follows transfers but cannot close a later Benefits referral', () => {
  const match = { revision: 2, action: 'NOTE', roster_record: { result: 'RECHECK_PROVIDER' as const } };
  const history = [
    { revision: 1, action: 'ESCALATE' },
    match,
    { revision: 3, action: 'TRANSFER' },
  ];
  assert.equal(rosterWork(history, 'PRICING', true), undefined);
  assert.equal(rosterWork(history, 'BENEFITS', true), 'RECHECK_PROVIDER');
  const returned = [...history, { revision: 4, action: 'RETURN' }, { revision: 5, action: 'NOTE' }];
  assert.equal(rosterWork(returned, 'REVIEWER', false), 'RETURNED');
  const reopened = [...returned, { revision: 6, action: 'ESCALATE' }];
  assert.equal(rosterWork(reopened, 'BENEFITS', true), 'NEW_RESPONSE');
  const conflict = { revision: 7, action: 'NOTE', roster_record: { result: 'CONFLICT' as const } };
  assert.equal(rosterWork([conflict, ...reopened], 'BENEFITS', true), 'CONFLICT');
  assert.equal(rosterWork([...reopened, conflict, { revision: 8, action: 'RETURN' }], 'REVIEWER', false), undefined);
});
