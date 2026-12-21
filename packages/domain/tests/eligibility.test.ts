import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkEligibility } from '@rez-claims/domain';
import { parseRoster } from '@rez-claims/contracts';

const claim = {
  memberId: 'SYN-M',
  employerId: 'SYN-E',
  billingNpi: '0000000000',
  serviceDates: ['2026-02-01', '2026-05-31'],
};
function fixture() {
  return {
    id: 'snapshot',
    sourceHash: 'a'.repeat(64),
    records: parseRoster({
      members: 'member,employer,engaged,raleigh,start,end\nSYN-M,SYN-E,Y,Y,2026-01-01,2026-12-31',
      employers: 'employer,start,end\nSYN-E,2026-02-01,2026-06-30',
      providers: 'provider,npi,start,end\nSYN-P,0000000000,2026-01-01,2026-05-31',
    }),
  };
}
test('inclusive boundaries and multi-date evidence stay tied to one snapshot', () => {
  const s = fixture();
  const result = checkEligibility(s, claim);
  assert.deepEqual(result.holds, []);
  assert.equal(result.snapshotId, s.id);
  assert.equal(result.sourceHash, s.sourceHash);
  assert.equal(result.evidence.length, 2);
  assert.ok(!JSON.stringify(result).includes(claim.memberId));
  const gap = checkEligibility(s, { ...claim, serviceDates: ['2026-02-01', '2026-07-01'] });
  assert.deepEqual(gap.holds, ['NOT_ELIGIBLE_ON_DOS', 'PROVIDER_NOT_ON_LIST']);
  assert.equal(gap.evidence[1]?.covered, true);
  assert.equal(gap.evidence[1]?.employerActive, false);
  assert.equal(gap.evidence[1]?.providerListed, false);
});
test('missing member, employer mismatch, coverage gap and missing provider hold independently', () => {
  const check = (extra: Partial<typeof claim>) =>
    checkEligibility(fixture(), { ...claim, ...extra }).holds;
  assert.deepEqual(check({ memberId: 'SYN-OTHER' }), ['MEMBER_NOT_FOUND']);
  assert.deepEqual(check({ employerId: 'SYN-OTHER' }), ['NOT_ELIGIBLE_ON_DOS']);
  assert.deepEqual(check({ billingNpi: '1111111111' }), ['PROVIDER_NOT_ON_LIST']);
  for (const flag of ['engaged', 'raleigh', 'start'] as const) {
    const s = fixture();
    Object.assign(s.records.members[0]!, { [flag]: flag === 'start' ? '2026-04-01' : 'N' });
    assert.deepEqual(checkEligibility(s, claim).holds, ['NOT_ELIGIBLE_ON_DOS']);
  }
  assert.throws(() => check({ serviceDates: [] }), /MISSING_SERVICE_DATE/);
  assert.throws(() => check({ serviceDates: ['2026-02-30'] }), /INVALID_SERVICE_DATE/);
});

test('roster verification is inclusive and independent of active enrollment dates', () => {
  const s = fixture();
  const records = { ...s.records, verifiedThrough: '2026-02-01' };
  const snapshot = { ...s, records };
  const first = { ...claim, serviceDates: ['2026-02-01'] };
  assert.deepEqual(checkEligibility(snapshot, first).holds, []);
  const stale = checkEligibility(snapshot, claim);
  assert.deepEqual(stale.holds, ['NOT_ELIGIBLE_ON_DOS']);
  assert.equal(stale.evidence[1]?.verifiedThrough, '2026-02-01');
  assert.equal(stale.evidence[1]?.covered, true);
  for (const key of ['members', 'employers', 'providers'] as const) {
    const duplicate = { ...records, [key]: [...records[key], ...records[key]] };
    assert.deepEqual(checkEligibility({ ...s, records: duplicate }, first).holds,
      [key === 'providers' ? 'PROVIDER_NOT_ON_LIST' : 'NOT_ELIGIBLE_ON_DOS']);
  }
});
