import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareExamples, exampleIds } from '@rez-claims/x12/examples';

const profile = {
  ...exampleIds, environment: 'Test', professional: true, institutional: true, remittance: true,
  guides: { '837P': '005010X222A1', '837I': '005010X223A2', '835': '005010X221A1' },
} as const;
const statuses = (changes: Partial<Parameters<typeof compareExamples>[0]>) =>
  compareExamples({ ...profile, ...changes }).map(r => r.status);

test('fixed examples reverse the 835 address and compare each guide independently', () => {
  const result = compareExamples(profile);
  assert.deepEqual(result.map(r => r.status), ['Matched','Matched','Matched']);
  assert.deepEqual(result.map(r => r.checks.find(c => c.field === 'Sender ID')?.actual),
    ['SYN-PARTNER','SYN-PARTNER','SYN-REZ']);
  assert.deepEqual(statuses({ guides: { ...profile.guides, '837I': 'OTHER' } }), ['Matched','Mismatch','Matched']);
  assert.deepEqual(statuses({ professional: false, remittance: false }), ['Excluded','Matched','Excluded']);
  assert.deepEqual(statuses({ environment: 'Production' }), Array(3).fill('Mismatch'));
});

test('every missing or conflicting identifier prevents a match without changing the samples', () => {
  for (const field of Object.keys(exampleIds)) {
    assert.deepEqual(statuses({ [field]: '' }), Array(3).fill('Incomplete'));
    const changed = compareExamples({ ...profile, [field]: 'OTHER' });
    assert.deepEqual(changed.map(r => r.status), Array(3).fill('Mismatch'));
    for (const row of changed) assert.ok(!row.text.includes('OTHER'));
  }
});

import { generatedPair, compareGeneratedPair } from '@rez-claims/x12/examples';

test('generated remittance checks distinguish reference, adjustment and total errors', () => {
  for (const kind of ['837P', '837I'] as const) {
    const result = compareGeneratedPair(generatedPair(kind));
    assert.deepEqual(result.issues, []);
    assert.equal(result.evidence?.paid, kind === '837P' ? 7500 : 12000);
    const adjustment = compareGeneratedPair(generatedPair(kind, 'adjustment'));
    assert.equal(adjustment.evidence?.rows[0]?.difference, 1);
    assert.match(adjustment.issues.join(), /adjustments/);
    assert.equal(compareGeneratedPair(generatedPair(kind, 'reference')).evidence, null);
    assert.match(compareGeneratedPair(generatedPair(kind, 'payment')).issues.join(), /reported payment/);
  }
});

test('line matching checks service identity, patient share and amounts without rounding malformed values', () => {
  const pair = generatedPair('837I');
  const change = (from: string, to: string) => compareGeneratedPair({ ...pair, remit: pair.remit.replace(from, to) });
  assert.throws(() => change('SYN-I-B','SYN-I-A'), /repeated/);
  assert.equal(change('SYN-I-B','SYN-I-X').evidence, null);
  assert.match(change('HC:99283','HC:99999').issues.join(), /procedure/);
  assert.match(change('DTM*472*20261208','DTM*472*20261209').issues.join(), /service date/);
  assert.match(change('0450','0451').issues.join(), /revenue/);
  assert.match(change('120*10~','120*11~').issues.join(), /responsibility/);
  assert.match(change('71046*70','71046*71').issues.join(), /Billed/);
  assert.throws(() => change('71046*70','71046*70.001'), /amount/);
  assert.throws(() => change('CAS*CO','CAS*ZZ'), /adjustment/);
  assert.throws(() => change('*T*:', '*P*:'), /USAGE/);
});

import { generatedBatch, compareGeneratedBatch } from '@rez-claims/x12/examples';

test('one payment balances unordered professional, facility and zero-paid claims by scoped reference', () => {
  const data = generatedBatch('balanced');
  const batch = compareGeneratedBatch(data);
  assert.equal(batch.balanced, true);
  assert.equal(batch.payment, 19500);
  assert.equal(batch.count, 3);
  assert.deepEqual(batch.rows.map(r => [r.ref, r.evidence?.paid]), [['SYN-P',7500],['SYN-I',12000],['SYN-Z',0]]);
  assert.equal(batch.rows[2]!.evidence?.rows[0]?.r.costShare, 10000);
  assert.equal(compareGeneratedBatch({ ...data, claims: [...data.claims].reverse() }).balanced, true);
  assert.throws(() => compareGeneratedPair({ claim: data.claims[0]!, remit: data.remit }), /single remittance/);
});

test('duplicate, missing and cross-payer references block only the affected links despite balanced totals', () => {
  const data = generatedBatch('balanced');
  for (const input of [generatedBatch('duplicate'),generatedBatch('missing'),
    { ...data, claims: [...data.claims, data.claims[0]!] },
    { ...data, claims: data.claims.map((s,i) => i ? s : s.replace('SYN-PLAN','OTHER')) }]) {
    const result = compareGeneratedBatch(input);
    assert.equal(result.balanced, false);
    assert.equal(result.payment, result.total);
    assert.ok(result.rows.some(r => !r.evidence && r.issues.length));
    assert.equal(result.rows.find(r => r.ref === 'SYN-I')?.evidence?.paid,12000);
  }
});

test('a line discrepancy blocks a balanced header and a header mismatch preserves claim evidence', () => {
  const line = compareGeneratedBatch(generatedBatch('adjustment'));
  assert.equal(line.balanced,false);
  assert.equal(line.payment,line.total);
  assert.equal(line.rows[1]!.evidence?.rows[0]?.difference,1);
  const header = compareGeneratedBatch(generatedBatch('payment'));
  assert.equal(header.balanced,false);
  assert.equal(header.payment - header.total,-1);
  assert.ok(header.rows.every(row => row.evidence && !row.issues.length));
});

test('comparison positions identify each original field even for reordered files and equal references', () => {
  for (const mode of ['balanced','adjustment','duplicate','missing','payment'] as const) {
    const batch = generatedBatch(mode);
    batch.claims.reverse();
    const report = compareGeneratedBatch(batch);
    const positions = [...report.payments, ...report.rows.flatMap(r => r.references),
      ...report.rows.flatMap(r => r.evidence?.rows.flatMap(l => [...l.line.fields, ...l.r.fields]) ?? [])];
    assert.equal(report.payments.length,4);
    for (const p of positions) {
      const file = p.format === '835' ? batch.remit : batch.claims[p.document]!;
      const fields = file.split('~')[p.segment - 1]!.split('*');
      assert.equal(fields[0], p.tag);
      assert.equal(fields[p.element], p.value);
      assert.ok(p.value);
    }
    if (mode === 'duplicate') {
      const repeated = report.rows.find(r => r.ref === 'SYN-P')!.references.filter(p => p.format === '835');
      assert.equal(new Set(repeated.map(p => p.segment)).size, 2);
    }
    if (mode === 'adjustment') {
      const line = report.rows.find(r => r.ref === 'SYN-I')!.evidence!.rows[0]!;
      assert.deepEqual(line.r.fields.filter(f => f.tag === 'CAS').map(f => f.value), ['24.99','10']);
    }
  }
});
