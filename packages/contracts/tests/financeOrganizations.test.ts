import assert from 'node:assert/strict';
import { test } from 'node:test';
import { financeOrganizations, type CaseRow, type PaymentSetupBoard } from '@rez-claims/contracts';

const row = (id: string, group?: string) => ({
  id, batch:'run', claim:'APPROVED', member:'same',
  ...(group && {financeGroup:{id:group,name:'Shared label'}}),
} as CaseRow);
const account = (claim:string, group:string, payer:string) => ({
  account:'run', organization:'SYN-TEST', provisionedGroup:group,
  available:true,current:true,stripe:{claim,payer,enabled:true},
} as PaymentSetupBoard[number]);

test('Finance separates claims in one run and never borrows a grant for another claim', () => {
  const a = account('one','SYN-A','WakeMed');
  const b = account('two','SYN-B','Other');
  const {keys, sources, labels} = financeOrganizations([
    row('one'),row('two','SYN-B'),row('three'),row('four','SYN-C'),row('five','SYN-D'),
  ],[a,b]);
  assert.deepEqual(sources.get(keys.get('one')!),[a]);
  assert.deepEqual(sources.get(keys.get('two')!),[b]);
  assert.equal(keys.get('three'),'unassigned');
  assert.notEqual(keys.get('four'),keys.get('five'));
  assert.equal(labels.get(keys.get('four')!), 'Shared label · SYN-C');
  assert.equal(sources.size,2);
  assert.equal(sources.has(''),false);
});

test('Finance suppresses mismatched, ambiguous, invalid and unavailable funding', () => {
  const a = account('one','SYN-A','WakeMed');
  const c = row('one');
  for(const result of [
    financeOrganizations([row('one','SYN-B')],[a]),
    financeOrganizations([c],[a,a]),
    financeOrganizations([{...c,submissionIssue:true}],[a]),
    financeOrganizations([c],[{...a,available:false}]),
    financeOrganizations([c],[{...a,account:'other'}]),
  ]) assert.equal(result.sources.size,0);
});
