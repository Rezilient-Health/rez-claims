import { inspectTestSubmissions } from '@rez-claims/x12';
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
  for (const mode of ['balanced','adjustment','duplicate','missing','payment','units','date','charge'] as const) {
    const batch = generatedBatch(mode);
    batch.claims.reverse();
    const report = compareGeneratedBatch(batch);
    const positions = [...report.payments, ...report.rows.flatMap(r => r.references),
      ...report.rows.flatMap(r => r.evidence?.rows.flatMap(l => l.fields) ?? []),
      ...report.rows.flatMap(r => r.evidence?.charges.fields ?? [])];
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

test('service identity checks flag original units and dates even with a balanced payment', () => {
  for (const format of ['837P','837I'] as const) {
    for (const scenario of ['units','date','charge'] as const) {
      const pair = generatedPair(format, scenario);
      const { issues, evidence } = compareGeneratedPair(pair);
      assert.equal(issues.length, 1);
      assert.ok(evidence);
      const first = evidence.rows[0]!;
      assert.equal(first.difference, 0);
      assert.equal(first.line.units, 1);
      assert.equal(first.line.date, '2026-12-08');
      assert.equal(first.r.paidUnits, 1);
      if (scenario === 'charge') {
        assert.match(issues[0]!, /claim charge/);
        assert.equal(evidence.charges.claim - evidence.charges.submitted, 100);
        assert.equal(evidence.charges.reported, evidence.charges.services);
      } else {
        assert.match(issues[0]!, scenario === 'units' ? /original units/ : /service date/);
        assert.deepEqual(first.fields.slice(0,2).map(f => f.tag + f.element), scenario === 'date'
          ? ['DTP3','DTM2'] : [format === '837P' ? 'SV14' : 'SV25','SVC7']);
      }
      const batch = compareGeneratedBatch(generatedBatch(scenario));
      assert.equal(batch.payment, batch.total);
      assert.equal(batch.balanced, false);
      assert.deepEqual(batch.rows.filter(row => row.issues.length).map(row => row.ref), ['SYN-I']);
    }
  }
});

test('submitted units compare with original units independently of paid quantity', () => {
  const pair = generatedPair('837P');
  const compare = (suffix: string) => compareGeneratedPair({
    claim: pair.claim.replace('UN*1','UN*3'), remit: pair.remit.replace('*1**1~DTM', suffix + '~DTM'),
  });
  const partial = compare('*1**3');
  assert.deepEqual(partial.issues, []);
  assert.equal(partial.evidence?.rows[0]?.r.paidUnits, 1);
  assert.match(compare('*3').issues.join(), /Original units missing/);
  assert.throws(() => compare('*1**2.5'), /units/);
  assert.throws(() => compare('*-1**3'), /units/);
});

test('generated service examples reject unsupported units, invalid dates and broken line sequence', () => {
  for (const format of ['837P','837I'] as const) {
    const pair = generatedPair(format);
    const change = (a: string, b: string) => compareGeneratedPair({ ...pair, claim: pair.claim.replace(a,b) });
    for (const value of ['0','-1','1.5','','1e1']) assert.throws(() => change('UN*1','UN*'+value), /units/);
    assert.throws(() => change('UN*1','ZZ*1'), /unit type/);
    assert.throws(() => change('LX*1','LX*2'), /sequence/);
    assert.throws(() => change('472*D8','472*RD8'), /date format/);
    assert.throws(() => change('D8*20261208','D8*20260229'), /service date/);
    assert.throws(() => compareGeneratedPair({ ...pair, remit: pair.remit.replace('472*20261208','472*20261301') }), /service date/);
    if (format === '837I') assert.throws(() => change('SV2*0450','SV2*'), /service details/);
  }
});

test('generated direct payment checks require a unique reference and three matching identities', () => {
  for (const kind of ['837P', '837I'] as const) {
    const matched = compareGeneratedPair(generatedPair(kind));
    assert.equal(matched.parties?.self, kind === '837P');
    assert.deepEqual(matched.parties?.checks.map(c => c.submitted.value),
      ['SYN-PROVIDER','SYN-SUB',kind === '837P' ? 'SYN-SUB' : 'SYN-DEPENDENT']);
    for (const role of ['provider','subscriber','patient'] as const) {
      const input = generatedPair(kind, role);
      const result = compareGeneratedPair(input);
      assert.equal(result.evidence, null);
      assert.match(result.issues.join(), /Identity review/);
      assert.deepEqual(result.parties?.checks.filter(c => !c.matches).map(c => c.role), [role]);
    }
    assert.equal(compareGeneratedPair(generatedPair(kind,'reference')).parties, null);
  }
});

test('mixed remittance holds only conflicting identities and never chooses among duplicate references', () => {
  for (const role of ['provider','subscriber','patient'] as const) {
    const input = generatedBatch(role);
    input.claims.reverse();
    const result = compareGeneratedBatch(input);
    assert.equal(result.balanced, false);
    assert.equal(result.total, result.payment);
    assert.deepEqual(result.rows.filter(r => !r.evidence).map(r => r.ref), ['SYN-I']);
    for (const row of result.rows) {
      assert.ok(row.parties);
      for (const check of row.parties.checks) {
        assert.equal(check.matches, row.ref !== 'SYN-I' || role !== check.role);
        for (const point of [check.submitted, check.reported]) {
          const raw = point.format === '835' ? input.remit : input.claims[point.document]!;
          const segment = raw.split('~')[point.segment - 1]!.split('*');
          assert.equal(segment[0], point.tag);
          assert.equal(segment[point.element], point.value);
        }
      }
    }
  }
  const duplicate = compareGeneratedBatch(generatedBatch('duplicate'));
  assert.equal(duplicate.rows.find(r => r.ref === 'SYN-P')!.parties, null);
});

test('invalid party roles, missing IDs and ambiguous dependent context cannot produce a comparison', () => {
  const input = generatedPair('837I');
  for (const [before, after] of [['HL*3*2','HL*3*1'], ['SBR*P**','SBR*P*18*'],
      ['SYN-DEPENDENT','SYN-SUB'], ['SYN-SUB~','~'], ['NM1*85','NM1*82'], ['MI*SYN-SUB','XX*SYN-SUB']] as const) {
    assert.throws(() => compareGeneratedPair({ ...input, claim: input.claim.replace(before,after) }));
  }
  assert.throws(() => compareGeneratedPair({ ...input, remit: input.remit.replace('N1*PE','N1*PR') }));
  assert.throws(() => compareGeneratedPair({ ...input, remit: input.remit.replace('NM1*QC','NM1*IL') }));
});

for (const form of ['837P', '837I'] as const) {
  test(form + ' profile inspection checks each transaction and isolates subscriber payer evidence', () => {
    const { claim } = generatedPair(form);
    const body = claim.slice(claim.indexOf('ST*'), claim.indexOf('GE*'));
    const second = body.replaceAll('*0001', '*0002').replace('CLM*SYN-', 'CLM*SYN-NEXT-');
    const read = (next: string) => inspectTestSubmissions(
      Buffer.from(claim.replace('GE*1*1', next + 'GE*2*1')), exampleIds.payerId,
    );
    assert.deepEqual(read(second).map(c => c.transaction), [1, 2]);
    for (const invalid of [
      second.replace('PI*SYN-PLAN', 'PI*SYN-OTHER'),
      second.replace('NM1*PR', 'NM1*IL'),
      second.replace('NM1*PR', 'NM1*ZZ'),
      second.replace('PI*SYN-PLAN', 'XX*SYN-PLAN'),
    ]) assert.throws(() => read(invalid), /PAYER_UNVERIFIED/);
    assert.equal(inspectTestSubmissions(Buffer.from(claim.replace('PI*SYN-PLAN','PI*SYN-OTHER'))).length, 1);
  });
}

import { claimServices, reviewEnvelope, tokenize } from '@rez-claims/x12/examples';

test('field context follows the exact claim and service occurrence and clears at boundaries', () => {
  const pair = generatedPair('837I');
  for (const [text, head, line] of [[pair.claim, 'CLM', 'LX'], [pair.remit, 'CLP', 'SVC']] as const) {
    const { segments } = tokenize(Buffer.from(text));
    const headers = (tag: string) => segments.flatMap((s,i) => s[0] === tag ? [i] : []);
    const end = headers('SE')[0]!;
    const selected = reviewEnvelope(segments, end - 1);
    assert.equal(selected.transaction, headers('ST')[0]);
    assert.equal(selected.claim, headers(head)[0]);
    assert.equal(selected.service, headers(line)[1]);
    assert.equal(reviewEnvelope(segments, end).claim, undefined);
    const trailer = segments[end]!;
    trailer[2] = 'WRONG';
    assert.match(reviewEnvelope(segments, end - 1).message!, /control numbers/);
    assert.equal(reviewEnvelope(segments, end - 1).claim, undefined);
    trailer[2] = '0001';
    trailer[1] = '9999';
    assert.match(reviewEnvelope(segments, 0).message!, /count/);
  }
});

import { compareRemittanceGrouping } from '@rez-claims/x12/examples';
test('835 grouping counts all claims, independent traces and qualified payees in a test file', () => {
  const one = generatedPair('837P').remit;
  const multiple = generatedBatch('balanced').remit;
  const next = generatedPair('837I').remit.split('~').slice(2, -3).join('~').replaceAll('0001','0002');
  const both = one.replace('GE*1*', next + '~GE*2*');
  const compare = (text: string, rule: Parameters<typeof compareRemittanceGrouping>[1]) =>
    compareRemittanceGrouping(new TextEncoder().encode(text), rule);
  assert.equal(compare(one, 'One claim').matches, true);
  assert.equal(compare(multiple, 'Confirm').matches, null);
  assert.equal(compare(multiple, 'One claim').matches, false);
  assert.equal(compare(multiple, 'By payment').matches, true);
  assert.deepEqual(compare(both, 'By payee'), {
    rule: 'By payee', claims: 2, payments: 2, payees: 1, matches: true,
  });
  assert.equal(compare(both, 'By payment').matches, false);
  assert.equal(compare(both.replace('XX*SYN-PROVIDER','XX*SYN-OTHER'), 'By payee').matches, false);
  assert.equal(compare(both.replace('XX*SYN-PROVIDER','FI*SYN-PROVIDER'), 'By payee').matches, false);
  for (const file of [both.replace('TRACE-SYN-I','TRACE-SYN-P'), both.replace('TRN*1','TRN*2'),
    one.replace('N1*PE','N1*XX'), one.replace('BPR*','ZZZ*'), one.replace('CLP*','ZZZ*'),
    one.replace('XX*SYN-PROVIDER','XX*'), one.replace('TRACE-SYN-P','TRACE^OTHER')])
    assert.throws(() => compare(file, 'By payee'), /GROUPING_UNVERIFIED/);
});

test('service jumps stay inside one claim even with reused codes and line numbers', () => {
  const file = (s: string) => s.split('~').map(row => row.split('*'));
  const claims = file('CLM*A~LX*1~SV1*HC:VISIT~LX*1~SV2*0450*HC:VISIT~CLM*B~LX*1~HL~LX*2');
  assert.deepEqual(claimServices(claims, 0, false), [{segment:2,field:1},{segment:4,field:2}]);
  assert.deepEqual(claimServices(claims, 5, false), [{segment:6,field:1}]);
  assert.deepEqual(claimServices(claims, 1, false), []);
  for (const boundary of ['CLP', 'PLB', 'LX', 'SE', 'ST']) {
    const remit = file('CLP*A~SVC*HC:VISIT~CAS*CO~SVC*HC:VISIT~' + boundary + '~SVC*HC:OTHER');
    assert.deepEqual(claimServices(remit, 0, true), [{segment:1,field:1},{segment:3,field:1}]);
  }
});

test('matching blank or padded references never establish a claim or service match', () => {
  for (const type of ['837P','837I'] as const) {
    const pair = generatedPair(type);
    for (const value of ['   ', ' SYN', 'SYN ']) {
      for (const pattern of [/(CLM|CLP)\*[^*]+/, /(REF\*6R)\*[^~]+/]) {
        const change = (s: string) => s.replace(pattern, '$1*' + value);
        assert.throws(() => compareGeneratedPair({ claim: change(pair.claim), remit: change(pair.remit) }), /reference/);
      }
    }
  }
});

test('balanced payment totals cannot validate malformed trace, payer or service references', () => {
  const batch = generatedBatch('balanced');
  for (const pattern of [/(TRN\*1)\*[^~]+/, /(REF\*2U)\*[^~]+/, /(REF\*6R)\*[^~]+/]) {
    for (const value of ['   ', ' SYN', 'SYN ']) {
      const remit = batch.remit.replace(pattern, '$1*' + value);
      assert.throws(() => compareGeneratedBatch({ ...batch, remit }), /reference/);
    }
  }
});

test('matching invalid modifier lists cannot substantiate service identity', () => {
  const pair = generatedPair('837P');
  for (const suffix of [':25:25', ':25:59:AA:BB:CC']) {
    const change = (s: string) => s.replace('HC:99213', 'HC:99213' + suffix);
    assert.throws(() => compareGeneratedPair({ claim: change(pair.claim), remit: change(pair.remit) }), /service details/);
    assert.throws(() => compareGeneratedPair({ ...pair, remit: change(pair.remit) }), /service details/);
  }
});

test('matching dollars cannot clear conflicting payment instructions or dispositions', () => {
  const batch = generatedBatch('balanced');
  for (const [from, to, field, claim] of [
    ['*C*NON','*D*NON','BPR03',''],
    ['BPR*I*','BPR*C*','BPR01',''],
    ['*C*NON','*C*ACH','BPR04',''],
    ['SYN-I*1*170','SYN-I*22*170','CLP02','SYN-I'],
    ['SYN-P*1*100','SYN-P*4*100','CLP02','SYN-P'],
    ['CAS*PR*3','CAS*PR*1','CAS02','SYN-I'],
    ['CAS*PR*1','CAS*PR*3','CAS02','SYN-Z'],
    ['CAS*CO*45','CAS*CO*97','CAS02','SYN-I'],
  ] as const) {
    const remit = batch.remit.replace(from,to);
    const actual = compareGeneratedBatch({...batch,remit});
    assert.equal(actual.total,actual.payment);
    assert.equal(actual.balanced,false,field);
    assert.deepEqual(actual.rows.filter(r => r.issues.length).map(r => r.ref),claim ? [claim] : []);
    const findings = claim ? actual.rows.find(r => r.ref === claim)!.evidence!.conflicts : actual.header;
    assert.equal(findings.length,1);
    const {point} = findings[0]!;
    assert.equal(point.tag+'0'+point.element,field);
    assert.equal(remit.split('~')[point.segment-1]!.split('*')[point.element],point.value);
  }
});

test('comparison preserves source evidence when the 835 meaning changes without a price change', () => {
  for (const format of ['837P','837I'] as const) {
    for (const scenario of ['direction','reversal','reason'] as const) {
      const pair = generatedPair(format,scenario);
      const result = compareGeneratedPair(pair);
      assert.equal(result.issues.length,1);
      assert.equal(result.evidence!.payment,result.evidence!.paid);
      const [conflict] = [...result.header,...result.evidence!.conflicts];
      assert.equal(conflict!.point.value,{direction:'D',reversal:'22',reason:'97'}[scenario]);
      if (scenario==='reason') assert.match(conflict!.message,/expects CO\/45/);
    }
  }
  const result = compareGeneratedBatch(generatedBatch('zeroReason'));
  assert.equal(result.balanced,false);
  const [affected] = result.rows.filter(row => row.issues.length);
  assert.equal(affected!.ref,'SYN-Z');
  assert.equal(affected!.evidence!.paid,0);
  assert.match(affected!.issues[0]!,/expects PR\/1/);
});
