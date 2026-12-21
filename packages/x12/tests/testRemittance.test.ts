import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildTestRemittance, inspectEnvelope, type TestRemittance } from '@rez-claims/x12';

for (const form of ['837P', '837I'] as const) {
  const payee = 'SYN-PROVIDER';
  const revision = 'SYN-V1';
  const profile = {
    enabled: true as const,
    form,
    revision,
    payee,
    payment: { trace: 'SYN-T1', cents: 17500, control: '000000145' },
    approvedCopay: [{ revision, claim: 'SYN-A', line: 'SYN-L1', cents: 1000 }],
  };
  const line = {
    reference: 'SYN-L1',
    procedure: '99283',
    ...(form === '837I' && { revenue: '0450' }),
    date: '2026-12-08',
    units: 1,
    billed: 10000,
    paid: 6500,
    contractual: 2500,
    responsibility: 1000,
  };
  const other = {
    ...line,
    reference: 'SYN-L2',
    procedure: '71046',
    billed: 7000,
    paid: 5500,
    contractual: 1500,
    responsibility: 0,
  };
  const batch: TestRemittance = {
    payee,
    control: '000000145',
    trace: 'SYN-T1',
    amount: 17500,
    claims: [
      {
        payee,
        form,
        reference: 'SYN-A',
        control: 'SYN-C1',
        billed: 17000,
        paid: 12000,
        responsibility: 1000,
        lines: [line, other],
      },
      {
        payee,
        form,
        reference: 'SYN-B',
        control: 'SYN-C2',
        billed: 7000,
        paid: 5500,
        responsibility: 0,
        lines: [other],
      },
    ],
  };
  test(form + ' balances a test remittance across two claims and three services', () => {
    const bytes = buildTestRemittance(batch, profile);
    const { segments } = inspectEnvelope(bytes, { usage: 'T', versions: ['005010X221A1'] });
    const rows = (tag: string) =>
      segments.filter((row) => row[0] === tag).map((row) => row.join('*'));
    assert.deepEqual(rows('BPR'), ['BPR*I*175.00*C*NON']);
    assert.deepEqual(rows('TRN'), ['TRN*1*SYN-T1']);
    assert.deepEqual(rows('CLP'), [
      'CLP*SYN-A*1*170.00*120.00*10.00**SYN-C1',
      'CLP*SYN-B*1*70.00*55.00*0.00**SYN-C2',
    ]);
    assert.deepEqual(rows('CAS'), [
      'CAS*CO*45*25.00',
      'CAS*PR*3*10.00',
      'CAS*CO*45*15.00',
      'CAS*CO*45*15.00',
    ]);
    assert.equal(rows('SVC').length, 3);
    assert.equal(
      rows('SVC')[0],
      'SVC*HC:99283*100.00*65.00*' + (form === '837I' ? '0450' : '') + '*1**1',
    );
    assert.deepEqual(bytes, buildTestRemittance(batch, profile));
  });
  test(
    form + ' holds stale liability, wrong payee, duplicate evidence and penny differences',
    () => {
      assert.throws(() => buildTestRemittance(batch), /TEST_SCOPE/);
      assert.throws(
        () => buildTestRemittance(batch, { ...profile, revision: 'SYN-V2' }),
        /COPAY_AUTHORITY/,
      );
      assert.throws(
        () => buildTestRemittance(batch, { ...profile, approvedCopay: [] }),
        /COPAY_AUTHORITY/,
      );
      function reject(change: (b: TestRemittance) => void, reason: RegExp) {
        const b = structuredClone(batch);
        change(b);
        assert.throws(() => buildTestRemittance(b, profile), reason);
      }
      reject((b) => (b.claims[1]!.payee = 'SYN-OTHER'), /CLAIM_SCOPE/);
      reject((b) => (b.claims[1]!.reference = 'SYN-A'), /DUPLICATE_REFERENCE/);
      reject((b) => (b.claims[0]!.lines[1]!.reference = 'SYN-L1'), /DUPLICATE_REFERENCE/);
      reject((b) => b.claims[0]!.lines[1]!.contractual++, /LINE_BALANCE/);
      reject((b) => b.claims[0]!.paid++, /CLAIM_BALANCE/);
      reject((b) => b.amount++, /PAYMENT_EVIDENCE/);
      assert.throws(
        () =>
          buildTestRemittance(
            { ...batch, amount: 17501 },
            { ...profile, payment: { ...profile.payment, cents: 17501 } },
          ),
        /PAYMENT_BALANCE/,
      );
      reject((b) => (b.trace = 'SYN-T2'), /PAYMENT_EVIDENCE/);
      reject((b) => (b.claims[0]!.control = 'SYN-FAKE~TRN*1'), /TEST_REFERENCE/);
      reject((b) => (b.claims[0]!.lines[0]!.date = '2026-02-29'), /SERVICE_EVIDENCE/);
    },
  );
}
