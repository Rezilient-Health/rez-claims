import { checkTest835Output, exampleRemittance } from '@rez-claims/x12/examples';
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
  test(form + ' preserves ordered modifiers and holds changed or ambiguous services', () => {
    const input = structuredClone(batch);
    const signed = structuredClone(profile);
    const service = input.claims[0]!.lines[0]!;
    service.modifiers = ['25', 'GT', 'AA', '59'];
    assert.throws(() => buildTestRemittance(input, signed), /ALLOCATION_MISMATCH/);
    signed.payment.claims[0]!.lines[0]!.modifiers = [...service.modifiers];
    assert.throws(() => buildTestRemittance(input, signed), /COPAY_AUTHORITY/);
    signed.approvedCopay[0]!.service = structuredClone(service);
    const bytes = buildTestRemittance(input, signed);
    const rows = new TextDecoder().decode(bytes).split('~').filter(s => s.startsWith('SVC*'));
    assert.equal(rows[0], 'SVC*HC:99283:25:GT:AA:59*100.00*65.00*' +
      (form === '837I' ? '0450' : '') + '*1**1');
    assert.equal(rows[1]?.split('*')[1], 'HC:71046');
    for (const mods of [[], ['GT', '25', 'AA', '59'], ['25']]) {
      service.modifiers = mods;
      assert.throws(() => buildTestRemittance(input, signed), /ALLOCATION_MISMATCH/);
    }
    for (const mods of [['25', '25'], ['', 'AA'], ['G:'], ['AB', 'CD', 'EF', 'GH', 'IJ']]) {
      service.modifiers = mods;
      assert.throws(() => buildTestRemittance(input, signed), /SERVICE_EVIDENCE/);
    }
  });
  test(form + ' requires independent copay evidence after a corrected payment allocation', () => {
    for (const change of [
      { date: '2026-12-09' }, { units: 2 }, { procedure: '99213' },
      { paid: 6501, contractual: 2499 }, ...(form === '837I' ? [{ revenue: '0320' }] : []),
    ]) {
      const { batch: corrected, profile: signed } = exampleRemittance(form);
      const claim = corrected.claims[0]!;
      const service = claim.lines[0]!;
      Object.assign(service, change);
      claim.paid = service.paid + claim.lines[1]!.paid;
      corrected.amount = signed.payment.cents = claim.paid + corrected.claims[1]!.paid;
      signed.payment.claims = structuredClone(corrected.claims);
      assert.throws(() => buildTestRemittance(corrected, signed), /COPAY_AUTHORITY/);
      signed.approvedCopay[0]!.service = structuredClone(service);
      assert.ok(buildTestRemittance(corrected, signed).length);
    }
    for (const patch of [{ control: 'SYN-OLD' }, { payee: 'SYN-OLD' },
      { form: form === '837P' ? '837I' : '837P' }, { service: undefined }]) {
      const signed = structuredClone(profile);
      Object.assign(signed.approvedCopay[0]!, patch);
      assert.throws(() => buildTestRemittance(batch, signed), /COPAY_AUTHORITY/);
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
      // All totals still balance when only the service bearing the copay changes.
      reject((b) => {
        const first = b.claims[0]!.lines[0]!;
        const second = b.claims[0]!.lines[1]!;
        second.responsibility = first.responsibility;
        second.contractual -= first.responsibility;
        first.contractual += first.responsibility;
        first.responsibility = 0;
      }, /COPAY_AUTHORITY/);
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

for (const form of ['837P', '837I'] as const) {
  test(form + ' verifies emitted payment, service and liability fields against the approved allocation', () => {
    const { batch, profile } = exampleRemittance(form);
    const bytes = buildTestRemittance(batch, profile);
    const references = checkTest835Output(bytes, batch);
    assert.deepEqual(references.map(r => r.pr3), [13, null, null]);
    assert.deepEqual(references.map(r => r.line), [14, 18, 23]);
    const original = new TextDecoder().decode(bytes);
    for (const [field, substitution] of [
      ['000000145', '000000146'],
      ['TRN*1*SYN-T1', 'TRN*1*SYN-T9'],
      ['BPR*I*175.00', 'BPR*I*175.01'],
      ['SYN-PROVIDER', 'SYN-OTHER'],
      ['SYN-C1', 'SYN-C2'],
      ['CLP*SYN-A', 'CLP*SYN-B'],
      ['120.00*10.00', '120.00*0.00'],
      ['HC:99283', 'HC:99283:25'],
      ['*1**1~DTM', '*2**1~DTM'],
      ['DTM*472*20261208', 'DTM*472*20261209'],
      ['CAS*CO*45', 'CAS*CO*97'],
      ['CAS*PR*3', 'CAS*PR*1'],
      ['REF*6R*SYN-L1', 'REF*6R*SYN-L2'],
      ['25.00~CAS*PR*3*10.00', '24.00~CAS*PR*3*11.00'],
      ...(form === '837I' ? [['0450', '0320'] as const] : []),
    ] as const) {
      const changed = original.replaceAll(field, substitution);
      assert.notEqual(changed, original);
      assert.throws(() => checkTest835Output(new TextEncoder().encode(changed), batch), /OUTPUT_MISMATCH/);
    }
  });
  test(form + ' cannot emit a different trace from the one checked against Finance', () => {
    const { batch, profile } = exampleRemittance(form);
    let reads = 0;
    const input = { ...batch, get trace() { return reads++ ? 'SYN-CHANGED' : batch.trace; } };
    const text = new TextDecoder().decode(buildTestRemittance(input, profile));
    assert.ok(text.includes('TRN*1*' + profile.payment.trace + '~'));
  });
}

for (const form of ['837P', '837I'] as const) {
  test(form + ' never translates unsupported outcomes into paid claims or copays', () => {
    for (const source of ['draft', 'finance', 'readback', 'benefits', 'payment', 'approval', 'profile', 'batch']) {
      const { batch, profile } = exampleRemittance(form);
      const bytes = buildTestRemittance(batch, profile);
      const claim = batch.claims[0]!;
      const adjustment = { adjustments: [{ group: 'PR', reason: '1', cents: 1000 }] };
      if (source === 'payment') Object.assign(profile.payment, { reversal: true });
      if (source === 'approval') Object.assign(profile.approvedCopay[0]!, { reason: '1' });
      if (source === 'profile') Object.assign(profile, { denial: true });
      if (source === 'batch') Object.assign(batch, { status: 'VOID' });
      if (source === 'draft') Object.assign(claim, { status: 'DENIED' });
      if (source === 'finance') Object.assign(profile.payment.claims[0]!.lines[0]!, adjustment);
      if (source === 'benefits') Object.assign(profile.approvedCopay[0]!.service, adjustment);
      if (source === 'readback') {
        Object.assign(claim.lines[0]!, adjustment);
        assert.throws(() => checkTest835Output(bytes, batch), /OUTPUT_MISMATCH/);
      } else {
        assert.throws(() => buildTestRemittance(batch, profile), /UNSUPPORTED_OUTCOME/, source);
      }
    }
  });
}

for (const form of ['837P', '837I'] as const) {
  test(form + ' independently checks archived paid totals even when the supplied allocation agrees', () => {
    for (const defect of ['payment', 'claim', 'service', 'zero', 'duplicate']) {
      const { batch, profile } = exampleRemittance(form);
      let text = new TextDecoder().decode(buildTestRemittance(batch, profile));
      const claim = batch.claims[1]!;
      const line = claim.lines[0]!;
      const offset = text.indexOf('CLP*SYN-B');
      assert.ok(offset > 0);
      const last = text.slice(offset);
      if (defect === 'payment') {
        batch.amount++;
        text = text.replace('175.00', '175.01');
      } else if (defect === 'claim') {
        claim.billed++;
        text = text.replace('CLP*SYN-B*1*70.00', 'CLP*SYN-B*1*70.01');
      } else if (defect === 'service') {
        line.contractual++;
        text = text.slice(0, offset) + last.replace('CAS*CO*45*15.00', 'CAS*CO*45*15.01');
      } else if (defect === 'zero') {
        // Balanced, but the paid-only profile cannot establish a zero disposition.
        batch.amount -= claim.paid;
        claim.paid = line.paid = 0;
        line.contractual = line.billed;
        text = text.slice(0, offset).replace('175.00', '120.00') +
          last.replaceAll('55.00', '0.00').replace('CAS*CO*45*15.00', 'CAS*CO*45*70.00');
      } else {
        claim.reference = batch.claims[0]!.reference;
        text = text.replace('CLP*SYN-B', 'CLP*SYN-A');
      }
      assert.throws(() => checkTest835Output(new TextEncoder().encode(text), batch), /OUTPUT_MISMATCH/, defect);
    }
  });
}
