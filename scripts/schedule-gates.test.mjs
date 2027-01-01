import test from 'node:test';
import assert from 'node:assert/strict';
import { ProcessingPolicy, submissionTasks } from '@rez-claims/contracts';
import {
  submissionGate,
  competingTerms,
  rateReviewTask,
  correctionReview,
  financeReview,
} from '@rez-claims/domain';
import { inspectTestSubmissions } from '@rez-claims/x12';
import { generatedPair, compareGeneratedPair } from '@rez-claims/x12/examples';
import { file, policy, schedule, library } from './schedule-task-fixtures.mjs';
import { testFiles } from './submission-fixtures.mjs';
const claim = (name) => inspectTestSubmissions(file(name))[0];
const gate = (name, p = policy, s = schedule) => {
  const item = claim(name);
  return submissionGate(item, submissionTasks(item, library), p, s);
};
test('feature flags default off for every generated claim and isolate the contracted settings', () => {
  const { professional, outpatient, ...off } = policy;
  for (const { text } of testFiles)
    for (const item of inspectTestSubmissions(Buffer.from(text))) {
      const plan = submissionTasks(item, library);
      for (const config of [null, {}, off, { ...policy, professional: 'true' }]) {
        const result = submissionGate(item, plan, config, schedule);
        assert.equal(result.reason, 'PROCESSING_DISABLED');
        assert.deepEqual(result.matches, []);
      }
      assert.equal(submissionGate(item, plan, policy, schedule).paymentAllowed, false);
    }
  assert.equal(gate('office', { ...off, outpatient }).reason, 'PROCESSING_DISABLED');
  assert.equal(gate('outpatient', { ...off, professional }).reason, 'PROCESSING_DISABLED');
  for (const name of ['inpatient', 'dental', 'other-facility', 'drug-detail'])
    assert.equal(gate(name).reason, 'PROCESSING_DISABLED');
  for (const name of [
    'dependent',
    'secondary',
    'authorization',
    'anesthesia',
    'range',
    'remote',
    'lab',
    'air',
    'ground',
    'room',
  ])
    assert.equal(gate(name).status, 'HELD');
  for (const name of ['office', 'outpatient', 'multiple'])
    assert.equal(gate(name).status, 'REVIEW_REQUIRED');
  assert.deepEqual(
    gate('multiple').matches.map((m) => m.allowedCents),
    [2000, 1000],
  );
});
test('exact dated reference required and any unmatched line suppresses the entire comparison', () => {
  const one = schedule.entries[0];
  const check = (patch) => gate('office', policy, { ...schedule, ...patch }).reason;
  assert.equal(check({ status: 'PROPOSED', signedBy: null }), 'SCHEDULE_NOT_SIGNED');
  assert.equal(check({ sourceSha256: 'a'.repeat(64) }), 'SCHEDULE_MISMATCH');
  assert.equal(check({ version: 'OTHER' }), 'SCHEDULE_MISMATCH');
  assert.equal(check({ effectiveThrough: '2026-12-07' }), 'SCHEDULE_NOT_EFFECTIVE');
  assert.equal(check({ entries: [one, { ...one, id: 'COPY' }] }), 'AMBIGUOUS_RATE');
  assert.equal(check({ entries: [{ ...one, modifiers: ['25'] }] }), 'RATE_MISSING');
  assert.equal(check({ entries: [{ ...one, rateCents: 0 }] }), 'ZERO_PAY_REVIEW');
  assert.equal(check({ entries: [{ ...one, basis: 'DRG' }] }), 'METHOD_UNCONFIRMED');
  assert.equal(check({ entries: [{ ...one, rateCents: 99999 }] }), 'AMOUNT_REVIEW');
  assert.equal(gate('office', { ...policy, group: 'OTHER' }).reason, 'GROUP_MISMATCH');
  assert.equal(gate('office', { ...policy, mappings: [] }).reason, 'SETTING_NOT_AUTHORIZED');
  const partial = gate('multiple', policy, { ...schedule, entries: [one] });
  assert.deepEqual([partial.line, partial.reason, partial.matches], ['2', 'RATE_MISSING', []]);
});
test('Pricing can compare new evidence only once and only with both switches on', () => {
  const missing = gate('multiple', policy, { ...schedule, entries: [schedule.entries[0]] });
  const context = {
    role: 'pricing',
    current: true,
    pending: false,
    enabled: true,
    amendment: 'SYN-ADDENDUM',
    inspected: [],
  };
  const run = (patch, assistance = true) =>
    rateReviewTask(library, missing, ProcessingPolicy.parse({ ...policy, assistance }), {
      ...context,
      ...patch,
    });
  const assisted = run({});
  assert.equal(assisted.kind, 'COMPARE');
  assert.deepEqual(run({}, false), assisted.manual);
  assert.deepEqual(run({ enabled: false }), assisted.manual);
  assert.deepEqual(run({ inspected: ['SYN-ADDENDUM'] }), assisted.manual);
  assert.equal(run({ role: 'reviewer' }).kind, 'WAIT_FOR_OWNER');
  assert.equal(run({ pending: true }).kind, 'WAIT_FOR_REPLY');
  assert.equal(run({ current: false }).kind, 'REFRESH');
  assert.equal(run({ amendment: null }).kind, 'NEEDS_EVIDENCE');
  assert.equal(run({ amendment: policy.sourceSha256 }).kind, 'NEEDS_EVIDENCE');
});
test('corrections require a unique verified payer control and preserve previous financial effects', () => {
  const h = {
    ...policy,
    form: '837P',
    payerControl: 'SYN-ORIGINAL',
    claimId: 'original',
    verified: true,
    payment: 'NONE',
    remit: 'NONE',
  };
  const run = (history, name = 'P-replace') => correctionReview(claim(name), policy, history);
  assert.equal(run([h], 'P-replace-missing').step, 'REQUEST_ORIGINAL_CONTROL');
  for (const candidates of [
    [],
    [h, h],
    [{ ...h, organization: 'OTHER' }],
    [{ ...h, verified: false }],
    [{ ...h, group: 'OTHER' }],
  ])
    assert.equal(run(candidates).step, 'VERIFY_ORIGINAL');
  assert.equal(run([h]).step, 'COMPARE_REPLACEMENT');
  assert.equal(run([h], 'P-void').step, 'CONFIRM_VOID');
  for (const [payment, step] of [
    ['SETTLED', 'REVIEW_REVERSAL_AND_835'],
    ['PENDING', 'CHECK_PENDING_PAYMENT'],
    ['RETURNED', 'RECONCILE_RETURN'],
  ]) {
    const review = run([{ ...h, payment }], 'P-void');
    assert.deepEqual([review.step, review.role, review.paymentAllowed], [step, 'finance', false]);
  }
  assert.equal(run([{ ...h, remit: 'ACKNOWLEDGED' }]).step, 'REVIEW_REVERSAL_AND_835');
});
test('Finance checks the 835 separately from settlement, returns and acknowledgment', () => {
  for (const type of ['837P', '837I']) {
    const report = compareGeneratedPair(generatedPair(type));
    const amount = report.evidence.paid;
    const bank = { trace: report.evidence.trace, amount, state: 'SETTLED' };
    const run = (patch, ack = true) => financeReview(report, { ...bank, ...patch }, amount, ack);
    assert.equal(run({}).step, 'CONFIRM_RECONCILIATION');
    assert.equal(run({}).paymentAllowed, false);
    assert.equal(run({}, false).step, 'AWAIT_ACKNOWLEDGMENT');
    assert.equal(run({ state: 'RETURNED' }).step, 'RECONCILE_RETURN');
    assert.equal(run({ state: 'RETURNED', trace: 'OTHER' }).step, 'MATCH_BANK_TRACE');
    assert.equal(run({ state: 'RETURNED', amount: amount - 1 }).step, 'MATCH_BANK_TRACE');
    assert.equal(financeReview(
      { issues: [], evidence: { trace: bank.trace, payment: 0, paid: 0 } },
      { ...bank, state: 'RETURNED' }, 0, true,
    ).step, 'CHECK_UNEXPECTED_PAYMENT');
    assert.equal(run({ state: 'PENDING' }).step, 'AWAIT_SETTLEMENT');
    assert.equal(run({ trace: 'OTHER' }).step, 'MATCH_BANK_TRACE');
    assert.equal(run({ amount: amount - 1 }).step, 'MATCH_BANK_TRACE');
    for (const scenario of [
      'adjustment',
      'charge',
      'reference',
      'patient',
      'provider',
      'payment',
      'units',
      'date',
    ]) {
      assert.equal(
        financeReview(compareGeneratedPair(generatedPair(type, scenario)), bank, amount, true).step,
        'REVIEW_835',
      );
    }
  }
});

test('competing terms stay scoped to the effective signed schedule and authorized site', () => {
  for (const [name, index] of [
    ['office', 0],
    ['outpatient', 2],
  ]) {
    const item = claim(name);
    const original = schedule.entries[index];
    const entry = policy.mappings[index];
    const conflict = {
      ...schedule,
      entries: [
        original,
        { ...original, id: 'B', rateCents: 1250 },
        { ...original, id: 'UNRELATED', rateCents: 50000 },
      ],
    };
    const profile = {
      ...policy,
      mappings: [entry, { ...entry, entry: 'B' }, { ...entry, entry: 'UNRELATED', location: '99' }],
    };
    const result = gate(name, profile, conflict);
    assert.equal(result.reason, 'AMBIGUOUS_RATE');
    assert.equal(result.paymentAllowed, false);
    assert.deepEqual(result.matches, []);
    const lookup = (p, s) => competingTerms(item, result.line, p, s);
    assert.deepEqual(
      lookup(profile, conflict).map((c) => c.rateCents),
      [1000, 1250],
    );
    assert.deepEqual(lookup({ ...profile, mappings: [] }, conflict), []);
    for (const patch of [
      { group: 'OTHER' },
      { professional: false, outpatient: false },
      { sourceSha256: 'a'.repeat(64) },
    ])
      assert.throws(() => lookup({ ...profile, ...patch }, conflict), /STALE_SCHEDULE/);
    assert.throws(
      () => lookup(profile, { ...conflict, effectiveThrough: '2026-01-01' }),
      /STALE_SCHEDULE/,
    );
  }
});
test('professional and institutional corrections require a one-to-one scoped F8 link', () => {
  for (const prefix of ['P', 'I']) {
    for (const kind of ['replace', 'void']) {
      const item = claim(prefix + '-' + kind);
      const h = {
        organization: policy.organization,
        group: policy.group,
        form: item.form,
        payerControl: item.prior[0],
        claimId: 'original',
        verified: true,
        payment: 'NONE',
        remit: 'NONE',
      };
      const review = (...history) => correctionReview(item, policy, history);
      for (const history of [
        [h, { ...h, payerControl: 'OTHER' }],
        [h, { ...h, claimId: 'second' }],
        [{ ...h, verified: 'false' }],
        [{ ...h, claimId: ' ' }],
      ]) {
        assert.deepEqual(review(...history), {
          step: 'VERIFY_ORIGINAL',
          role: 'reviewer',
          paymentAllowed: false,
        });
      }
      for (const foreign of [
        { organization: 'OTHER' },
        { group: 'OTHER' },
        { form: prefix === 'P' ? '837I' : '837P' },
      ]) {
        assert.equal(review({ ...h, ...foreign }).step, 'VERIFY_ORIGINAL');
        assert.equal(review(h, { ...h, ...foreign }).original, h.claimId);
      }
      for (const prior of [
        [],
        [' '],
        [h.payerControl, h.payerControl],
        [h.payerControl, 'OTHER'],
      ]) {
        assert.equal(
          correctionReview({ ...item, prior }, policy, [h]).step,
          'REQUEST_ORIGINAL_CONTROL',
        );
      }
      const source = file(prefix + '-' + kind).toString();
      // A provider's reference must never become the payer claim control.
      const provider = prefix === 'P' ? '82' : '71';
      const providerLoop = 'NM1*' + provider + '*1*TEST*PROVIDER****XX*0000000006~';
      const scoped = source
        .replace('REF*F8*SYN-ORIGINAL~', '')
        .replace('LX*1~', providerLoop + 'REF*F8*SYN-ORIGINAL~LX*1~')
        .replace(/SE\*(\d+)\*/, (_, count) => 'SE*' + (Number(count) + 1) + '*');
      const [foreignProvider] = inspectTestSubmissions(Buffer.from(scoped));
      assert.deepEqual(foreignProvider.prior, []);
      assert.ok(foreignProvider.issues.includes('MISPLACED_ORIGINAL_CONTROL'));
      assert.equal(correctionReview(foreignProvider, policy, [h]).step, 'VERIFY_SOURCE');
      const valid = source.replace('LX*1~', providerLoop + 'LX*1~')
        .replace(/SE\*(\d+)\*/, (_, count) => 'SE*' + (Number(count) + 1) + '*');
      const [withProvider] = inspectTestSubmissions(Buffer.from(valid));
      assert.equal(correctionReview(withProvider, policy, [h]).original, h.claimId);
      const otherPayer = source
        .replace('REF*F8*SYN-ORIGINAL~', '')
        .replace('LX*1~', 'SBR*S*18*SYN-OTHER~REF*F8*SYN-ORIGINAL~LX*1~')
        .replace(/SE\*(\d+)\*/, (_, count) => 'SE*' + (Number(count) + 1) + '*');
      const [foreignControl] = inspectTestSubmissions(Buffer.from(otherPayer));
      assert.equal(foreignControl.otherCoverage, true);
      assert.deepEqual(foreignControl.prior, []);
      assert.ok(foreignControl.issues.includes('MISPLACED_ORIGINAL_CONTROL'));
      assert.deepEqual(correctionReview(foreignControl, policy, [h]), {
        step: 'VERIFY_SOURCE',
        role: 'reviewer',
        paymentAllowed: false,
      });
      assert.equal(
        submissionGate(foreignControl, submissionTasks(foreignControl, library), policy, schedule)
          .status,
        'HELD',
      );
      const misplaced = file(prefix + '-' + kind)
        .toString()
        .replace('REF*F8*SYN-ORIGINAL~', '')
        .replace('LX*1~', 'LX*1~REF*F8*SYN-ORIGINAL~');
      const [parsed] = inspectTestSubmissions(Buffer.from(misplaced));
      assert.deepEqual(parsed.prior, []);
      assert.ok(parsed.issues.includes('MISPLACED_ORIGINAL_CONTROL'));
      assert.equal(correctionReview(parsed, policy, [h]).step, 'VERIFY_SOURCE');
    }
  }
});
test('competing corrections hold both siblings without affecting unrelated originals', () => {
  for (const prefix of ['P', 'I']) {
    const source = file(prefix + '-replace').toString();
    const block = source.slice(source.indexOf('CLM*'), source.indexOf('SE*'));
    const sibling = block.replace(/CLM\*[^*]+/, 'CLM*SYN-VOID').replace(':7*', ':8*');
    const other = block.replace(/CLM\*[^*]+/, 'CLM*SYN-SECOND').replace('SYN-ORIGINAL', 'OTHER');
    const extra = sibling + other;
    const bytes = source.replace(
      /SE\*(\d+)\*/,
      (_, n) => extra + 'SE*' + (Number(n) + extra.split('~').length - 1) + '*',
    );
    const claims = inspectTestSubmissions(Buffer.from(bytes));
    assert.deepEqual(
      claims.map((c) => c.frequency),
      ['7', '8', '7'],
    );
    assert.deepEqual(
      claims.map((c) => c.issues),
      [['REUSED_ORIGINAL_CONTROL'], ['REUSED_ORIGINAL_CONTROL'], []],
    );
    for (const c of claims.slice(0, 2)) {
      const gate = submissionGate(c, submissionTasks(c, library), policy, schedule);
      assert.equal(gate.reason, 'NON_ORIGINAL');
      assert.equal(gate.paymentAllowed, false);
      const original = {
        organization: policy.organization,
        group: policy.group,
        form: c.form,
        payerControl: 'SYN-ORIGINAL',
        claimId: 'original',
        verified: true,
        payment: 'NONE',
        remit: 'NONE',
      };
      assert.equal(correctionReview(c, policy, [original]).step, 'VERIFY_SOURCE');
    }
  }
});
test('unpaid corrections compare only signed rates with stable line evidence and retain the hold', async () => {
  const { replacementGate } = await import('@rez-claims/domain');
  const { compareReplacementLines, originalLineHold } = await import('../packages/db/dist/managedEvidence.js');
  for (const prefix of ['I', 'P']) {
    const item = claim(prefix + '-replace');
    const plan = submissionTasks(item, library);
    const enabled = { ...policy, replacementComparison: true };
    const run = (p, s = schedule) => replacementGate(item, plan, p, s);
    assert.equal(run(policy).reason, 'PROCESSING_DISABLED');
    assert.equal(
      run(enabled, { ...schedule, status: 'PROPOSED', signedBy: null }).matches.length,
      0,
    );
    const gate = run(enabled);
    assert.equal(gate.paymentAllowed, false);
    assert.equal(gate.matches[0].allowedCents, 1000);
    const l = item.lines[0];
    const before = {
      control: l.control,
      service: l.code,
      modifiers: [],
      date: '2026-12-08',
      location: l.pos || item.facility,
      revenue: l.revenue || null,
      units: 1,
      billed: l.cents,
    };
    const snapshot = (lines) => ({
      original: 'OLD',
      form: item.form,
      payerControl: item.prior[0],
      billed: lines.reduce((sum, x) => sum + x.billed, 0),
      payment: 'NONE',
      remit: 'NONE',
      comparison: { stableControls: true, lines },
    });
    const fractional = { ...item, lines: [{ ...l, units: '1.5' }] };
    const held = replacementGate(fractional, submissionTasks(fractional, library), enabled, schedule);
    assert.equal(held.reason, 'LINE_REVIEW');
    assert.equal(held.line, l.number);
    assert.deepEqual(held.matches, []);
    assert.equal(held.paymentAllowed, false);
    const original = snapshot([before]);
    const compare = (p, i = item) => compareReplacementLines(i, p, gate.matches);
    assert.equal(compare(original)[0].kind, 'Unchanged');
    if (item.form === '837I') {
      for (const location of ['11', '85']) {
        const unsupported = { ...before, location };
        for (const lines of [[unsupported], [before, { ...unsupported, control: 'REMOVED' }]]) {
          const prior = snapshot(lines);
          assert.equal(compare(prior), null);
          assert.equal(originalLineHold(prior), 'ORIGINAL_SETTING');
        }
      }
    }
    // The prior snapshot is independently supplied. A clean replacement
    // cannot make an invalid retained or removed line comparable.
    for (const defect of [
      { service: 'BAD' }, { modifiers: ['XX', 'XX'] }, { modifiers: ['BAD'] },
      { modifiers: ['25', '26', '59', '76', '77'] },
    ]) {
      assert.equal(compare(snapshot([{ ...before, ...defect }])), null);
      assert.equal(compare(snapshot([before, { ...before, control: 'REMOVED', ...defect }])), null);
    }
    assert.equal(compare(snapshot([{ ...before, modifiers: ['25', '59'] }]))[0].kind, 'Changed');
    assert.equal(compare({ ...original, payment: 'PENDING' }), null);
    assert.equal(compare({ ...original, remit: 'SENT' }), null);
    assert.equal(compare(snapshot([])), null);
    assert.equal(compare(original, { ...item, cents: item.cents + 1 }), null);
    for (const allowedCents of [0, -1, 1.5, l.cents + 1])
      assert.equal(compareReplacementLines(item, original, [{ line: '1', allowedCents }]), null);
    assert.equal(compare({ ...original, comparison: undefined }), null);
    assert.equal(compare({ ...original, billed: 0 }), null);
    assert.equal(compare(snapshot([before, before])), null);
    assert.equal(compare(original, { ...item, lines: [{ ...l, control: '' }] }), null);
    const prior = snapshot([
      { ...before, control: 'REMOVED' },
      { ...before, units: 2 },
    ]);
    const second = { ...l, number: '2', control: 'ADDED' };
    const corrected = { ...item, lines: [l, second], cents: 2 * l.cents };
    const rates = replacementGate(corrected, plan, enabled, schedule).matches;
    const versions = structuredClone([corrected, prior]);
    assert.equal(compareReplacementLines(corrected, prior, [rates[0], rates[0]]), null);
    const repeatedLine = { ...corrected, lines: [l, { ...second, number: l.number }] };
    assert.equal(compareReplacementLines(repeatedLine, prior, rates), null);
    assert.deepEqual(
      compareReplacementLines(corrected, prior, [{ ...rates[1], allowedCents: 500 }, rates[0]])
        .map((r) => r.allowed),
      [1000, 500, null],
    );
    assert.deepEqual(
      compareReplacementLines(corrected, prior, rates).map((r) => [r.kind, r.allowed]),
      [
        ['Changed', 1000],
        ['Added', 1000],
        ['Removed', null],
      ],
    );
    assert.deepEqual([corrected, prior], versions);
    assert.equal(
      compareReplacementLines(
        { ...corrected, lines: [l, { ...second, control: l.control }] },
        prior,
        rates,
      ),
      null,
    );
  }
});
test('Finance blocks corrections against conflicting, pending, returned and remitted originals', async () => {
  const { followupRoute } = await import('@rez-claims/domain');
  for (const name of ['I-replace', 'P-replace', 'P-void', 'I-void']) {
    const item = claim(name);
    const h = {
      organization: policy.organization,
      group: policy.group,
      form: item.form,
      payerControl: item.prior[0],
      claimId: 'old',
      verified: true,
      payment: 'SETTLED',
      remit: 'ACKNOWLEDGED',
    };
    const settlement = {
      original: 'old',
      expected: 100,
      acknowledged: true,
      bank: { state: 'SETTLED', trace: 'bank', amount: 100 },
      report: { issues: [], evidence: { trace: 'bank', payment: 100, paid: 100 } },
    };
    for (const state of ['RETURNED', 'PENDING']) {
      const history = [{ ...h, payment: state }];
      const bank = { ...settlement.bank, state };
      for (const [entry, expected] of [
        [undefined, 'VERIFY_PRIOR_FINANCES'],
        [{ ...settlement, bank: { ...bank, trace: 'OTHER' } }, 'MATCH_BANK_TRACE'],
        [{ ...settlement, bank: { ...bank, amount: 99 } }, 'MATCH_BANK_TRACE'],
        [{ ...settlement, bank, report: { issues: [], evidence: null } }, 'REVIEW_835'],
        [{ ...settlement, bank, report: { ...settlement.report, issues: ['mismatch'] } }, 'REVIEW_835'],
      ]) {
        const result = followupRoute(item, policy, { history, settlement: entry });
        assert.deepEqual([result.step, result.role, result.paymentAllowed], [expected, 'finance', false]);
      }
    }
    for (const [history, entry, step] of [
      [h, undefined, 'VERIFY_PRIOR_FINANCES'],
      [{ ...h, payment: 'NONE', remit: 'NONE' }, settlement, 'VERIFY_PRIOR_FINANCES'],
      [h, { ...settlement, original: 'unrelated' }, 'VERIFY_PRIOR_FINANCES'],
      [{ ...h, remit: 'SENT' }, settlement, 'VERIFY_PRIOR_FINANCES'],
      [
        { ...h, payment: 'PENDING' },
        { ...settlement, bank: { ...settlement.bank, state: 'PENDING' } },
        'CHECK_PENDING_PAYMENT',
      ],
      [
        { ...h, payment: 'RETURNED' },
        { ...settlement, bank: { ...settlement.bank, state: 'RETURNED' } },
        'RECONCILE_RETURN',
      ],
      [{ ...h, payment: 'NONE' }, { ...settlement, bank: null }, 'MATCH_BANK_TRACE'],
      [
        h,
        settlement,
        item.frequency === '7' ? 'REVIEW_PAID_REPLACEMENT' : 'REVIEW_REVERSAL_AND_835',
      ],
    ]) {
      const r = followupRoute(item, policy, { history: [history], settlement: entry });
      assert.deepEqual([r.step, r.role, r.paymentAllowed], [step, 'finance', false]);
    }
  }
});
test('signed replacement amounts separate true differences from posting and 835 errors', async () => {
  const { compareAdjustment } = await import('@rez-claims/domain');
  const entries = [
    { line: '1', entry: 'A', allowedCents: 750 },
    { line: '2', entry: 'B', allowedCents: 250 },
  ];
  const run = (paid, remitted = paid, posted = remitted, patch = {}) =>
    compareAdjustment(
      {
        original: 'OLD',
        acknowledged: true,
        expected: paid,
        report: { issues: [], evidence: { trace: 'TRACE', paid: remitted, payment: remitted } },
        bank: { state: 'SETTLED', trace: 'TRACE', amount: paid },
        posting: {
          original: 'OLD',
          verified: true,
          amount: posted,
          trace: 'TRACE',
          reference: 'SYN-POST',
        },
        ...patch,
      },
      'V1',
      entries,
    );
  for (const [args, kind, amount] of [
    [[700], 'SUPPLEMENT', 300],
    [[1001], 'RECOVERY', 1],
    [[900, 800, 700], 'CORRECT_835', 100],
    [[1100, 1100, 0], 'CORRECT_POSTING', 1100],
    [[1000], 'BALANCED', 0],
  ]) {
    const a = run(...args);
    assert.deepEqual([a.kind, a.amount, a.expected], [kind, amount, 1000]);
  }
  for (const patch of [
    { posting: undefined },
    { expected: -1 },
    { expected: undefined },
    { original: 'OTHER' },
    { acknowledged: false },
    { bank: { state: 'RETURNED', trace: 'TRACE', amount: 500 } },
    { bank: { state: 'PENDING', trace: 'TRACE', amount: 500 } },
    { bank: { state: 'SETTLED', trace: 'OTHER', amount: 500 } },
  ])
    assert.equal(run(500, 500, 500, patch), undefined);
  for (const expected of [100, 500])
    assert.equal(run(900, 100, 100, { expected }), undefined);
  assert.equal(run(0), undefined);
  assert.equal(run(900, 900, 900, { expected: 0 }), undefined);
  assert.equal(run(0, 0, 0, { expected: 900 }), undefined);
  assert.equal(run(900, 100, 100, { expected: 900 }).kind, 'CORRECT_835');
  assert.equal(ProcessingPolicy.parse(policy).adjustmentReview, undefined);
});

test('malformed service composites and repeated charges cannot produce a comparison', () => {
  const original = file('office').toString();
  for (const service of ['99213::25','99213:25:25','99213:2','99213:25:26:27:28:29','99213:::::25']) {
    const [item] = inspectTestSubmissions(Buffer.from(original.replace('HC:99213','HC:'+service)));
    assert.ok(item.issues.includes('MODIFIER_SHAPE'));
    assert.deepEqual(submissionGate(item,submissionTasks(item,library),policy,schedule).matches,[]);
  }
  const repeated = original.replace('LX*1~','LX*1~SV1*HC:99213*BAD*UN*1~')
    .replace(/SE\*(\d+)\*/,(_,n)=>'SE*'+(+n+1)+'*');
  assert.ok(inspectTestSubmissions(Buffer.from(repeated))[0].issues.includes('SERVICE_SHAPE'));
  for (const [scenario,patch] of [
    ['office',{pos:'1'}], ['office',{revenue:'0450'}], ['outpatient',{revenue:''}],
    ['office',{code:'9921'}], ['office',{units:'1.5'}], ['office',{cents:NaN}],
  ]) {
    const item = claim(scenario);
    Object.assign(item.lines[0],patch);
    const result = submissionGate(item,submissionTasks(item,library),policy,schedule);
    assert.equal(result.status,'HELD');
    assert.deepEqual(result.matches,[]);
  }
});

test('conflicting bill frequencies cannot reach pricing or identify a prior claim', () => {
  for (const prefix of ['P', 'I']) {
    for (const name of [prefix === 'P' ? 'office' : 'outpatient', prefix + '-replace', prefix + '-void']) {
      const source = file(name).toString();
      const conflict = source.replace(/(:[AB]:)([178])\*/, (_, start, code) =>
        start + code + (code === '8' ? ':7' : ':8') + '*');
      assert.notEqual(conflict, source);
      const [item] = inspectTestSubmissions(Buffer.from(conflict));
      assert.ok(item.issues.includes('CLAIM_HEADER'), name);
      const plan = submissionTasks(item, library);
      assert.equal(plan.primary.key, 'submission/repair');
      const gate = submissionGate(item, plan, policy, schedule);
      assert.equal(gate.status, 'HELD');
      assert.deepEqual(gate.matches, []);
      assert.equal(gate.paymentAllowed, false);
      if (item.frequency !== '1') {
        const history = [{ organization: policy.organization, group: policy.group, form: item.form,
          payerControl: item.prior[0], claimId: 'original', verified: true, payment: 'NONE', remit: 'NONE' }];
        assert.deepEqual(correctionReview(item, policy, history),
          { step: 'VERIFY_SOURCE', role: 'reviewer', paymentAllowed: false });
      }
    }
  }
});

test('a code range cannot be silently outranked by one exact price on an original or replacement', async () => {
  const { replacementGate } = await import('@rez-claims/domain');
  for (const [name, correction, index] of [['office', 'P-replace', 0], ['outpatient', 'I-replace', 2]]) {
    const exact = schedule.entries[index];
    const item = claim(correction);
    const plan = submissionTasks(item, library);
    const enabled = { ...policy, replacementComparison: true };
    for (const [codeStart, codeEnd] of [['99200', exact.codeEnd], [exact.codeStart, '99299'], ['99200','99299']]) {
      const range = { ...exact, id: 'RANGE', codeStart, codeEnd };
      for (const entries of [[range, exact], [exact, range], [range]]) {
        const terms = { ...schedule, entries };
        for (const result of [gate(name, enabled, terms), replacementGate(item, plan, enabled, terms)]) {
          assert.equal(result.reason, 'METHOD_UNCONFIRMED');
          assert.deepEqual(result.matches, []);
          assert.equal(result.paymentAllowed, false);
        }
        assert.throws(() => competingTerms(claim(name), '1', enabled, terms), /STALE_SCHEDULE/);
      }
      for (const change of [{ modifiers: ['25'] }, { codeSystem: 'OTHER' }, {codeStart:'10000',codeEnd:'10010'}]) {
        const terms = { ...schedule, entries: [exact, { ...range, ...change }] };
        assert.equal(gate(name, enabled, terms).reason, 'VERIFY_SCHEDULE');
      }
    }
  }
});

test('misplaced service dates and controls block pricing and correction linkage', async () => {
  const { replacementGate } = await import('@rez-claims/domain');
  for (const name of ['office', 'outpatient', 'multiple', 'P-replace', 'I-replace']) {
    const source = file(name).toString();
    const service = source.match(/SV[12]\*[^~]+~/)[0];
    const date = 'DTP*472*D8*20261208~';
    const control = source.match(/REF\*6R\*[^~]+~/)[0];
    const extra = (segment, before) => source.replace(before, segment + before)
      .replace(/SE\*(\d+)\*/, (_, n) => 'SE*' + (+n + 1) + '*');
    const cases = [
      source.replace(service + date, date + service),
      source.replace(control, '').replace(service, control + service),
      extra(date, 'LX*1~'),
      extra(control, 'LX*1~'),
      extra('DTP*434*RD8*20261207-20261207~', control),
    ];
    for (const changed of cases) {
      assert.notEqual(changed, source);
      const [item] = inspectTestSubmissions(Buffer.from(changed));
      assert.ok(item.issues.includes("MISPLACED_SERVICE_EVIDENCE"), name);
      const plan = submissionTasks(item, library);
      assert.equal(plan.primary.key, 'submission/repair', name);
      const result = (item.frequency === '7' ? replacementGate : submissionGate)(item, plan, policy, schedule);
      assert.equal(result.status, 'HELD');
      assert.deepEqual(result.matches, []);
      assert.equal(result.paymentAllowed, false);
      if (item.frequency === '7')
        assert.equal(correctionReview(item, policy, []).step, 'VERIFY_SOURCE');
    }
  }
});

test('supplied service references must identify one line within one medical claim', async () => {
  const { replacementGate } = await import('@rez-claims/domain');
  for (const name of ['office', 'outpatient', 'P-replace', 'I-replace', 'P-void', 'I-void']) {
    const source = file(name).toString();
    const control = source.match(/REF\*6R\*[^~]+~/)[0];
    const amend = (value, delta) => source.replace(control, value)
      .replace(/SE\*(\d+)\*/, (_, count) => 'SE*' + (Number(count) + delta) + '*');
    for (const [value, delta] of [['REF*6R*~', 0], ['REF*6R*  ~', 0],
      [control + control, 1], [control + 'REF*6R*OTHER~', 1]]) {
      const [item] = inspectTestSubmissions(Buffer.from(amend(value, delta)));
      assert.ok(item.issues.includes('AMBIGUOUS_SERVICE_CONTROL'), name);
      const plan = submissionTasks(item, library);
      assert.equal(plan.primary.key, 'submission/repair');
      assert.equal(plan.primary.owner, 'Operations');
      const check = item.frequency === '7' ? replacementGate : submissionGate;
      const result = check(item, plan, { ...policy, replacementComparison: true }, schedule);
      assert.equal(result.status, 'HELD');
      assert.deepEqual(result.matches, []);
      assert.equal(result.paymentAllowed, false);
      if (item.frequency !== '1') assert.equal(correctionReview(item, policy, []).step, 'VERIFY_SOURCE');
    }
    const [omitted] = inspectTestSubmissions(Buffer.from(amend('', -1)));
    assert.deepEqual(omitted.issues, []);
    if (omitted.frequency === '1')
      assert.equal(submissionGate(omitted, submissionTasks(omitted, library), policy, schedule).reason, 'VERIFY_SCHEDULE');
  }
  const shared = file('siblings').toString().replace(/REF\*6R\*[^~]+~/g, 'REF*6R*SHARED~');
  const siblings = inspectTestSubmissions(Buffer.from(shared));
  assert.equal(siblings.length, 2);
  assert.ok(siblings.every(item => !item.issues.includes('AMBIGUOUS_SERVICE_CONTROL')));
  for (const name of ['duplicate-line-control', 'facility-duplicate-line-control']) {
    const item = claim(name);
    assert.deepEqual(item.issues, ['AMBIGUOUS_SERVICE_CONTROL']);
    assert.equal(gate(name).reason, 'INTAKE_REVIEW');
    assert.deepEqual(gate(name).matches, []);
  }
});
