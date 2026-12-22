import { exampleRemittance } from '@rez-claims/x12/examples';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildTestRemittance, inspectEnvelope, type TestRemittance } from '@rez-claims/x12';

for (const form of ['837P', '837I'] as const) {
  const { batch, profile } = exampleRemittance(form);
  test(form + ' requires the same approved allocation even when totals still balance', () => {
    for (const mutate of [
      (b: TestRemittance) => {
        const [a, other] = b.claims[0]!.lines;
        a!.paid++;
        a!.contractual--;
        other!.paid--;
        other!.contractual++;
      },
      (b: TestRemittance) => (b.claims[0]!.lines[1]!.units = 2),
      (b: TestRemittance) => (b.claims[1]!.control = 'SYN-C3'),
      (b: TestRemittance) => (b.claims[1]!.lines[0]!.reference = 'SYN-NEW'),
      (b: TestRemittance) => (b.claims[1]!.lines[0]!.procedure = '99213'),
      (b: TestRemittance) => (b.claims[1]!.lines[0]!.date = '2026-12-09'),
    ]) {
      const changed = structuredClone(batch);
      mutate(changed);
      assert.throws(() => buildTestRemittance(changed, profile), /ALLOCATION_MISMATCH/);
    }
    for (const patch of [{ claims: [] }, { revision: 'SYN-STALE' }]) {
      const payment = { ...profile.payment, ...patch };
      assert.throws(
        () => buildTestRemittance(batch, { ...profile, payment }),
        /ALLOCATION_MISMATCH/,
      );
    }
  });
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
