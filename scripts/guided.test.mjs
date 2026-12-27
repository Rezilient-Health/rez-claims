import { exampleTask, rehearse } from './analysis/guided-examples.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { guide, instruction, keys, evaluate, remittanceChecks } from './analysis/guided.mjs';
import {
  planResponseTask,
  AcknowledgmentProblem,
  ResponseProblem,
  ReferenceIssue,
  ReceivedFile,
  PatientLinkProblem,
  ReplayFinding,
  ReplayIssue,
  ServiceFinding,
  serviceWorkKinds,
  ruleTypes,
  documentedHolds,
  scenarios,
  parseRoster,
  referenceTemplate as template,
  reviewDecision,
} from '@rez-claims/contracts';
import { runHoldChecks, resolvePlan, intakeChecks, priceLocal } from '@rez-claims/domain';
import { inspectFixtureBatch, compareDelivery } from '@rez-claims/x12';
import { fixture } from '../packages/db/dist/fixture.js';
import {
  generatedPair,
  generatedBatch,
  compareGeneratedPair,
} from '../packages/x12/dist/examples.js';
import { compareGeneratedBatch } from '../packages/x12/dist/pair.js';

const common = [
  'balanced',
  'adjustment',
  'payment',
  'units',
  'date',
  'charge',
  'provider',
  'subscriber',
  'patient',
];
const expected = {
  hold: [
    ...documentedHolds,
    'ZERO_PAY_REVIEW',
    'SCHEDULE_NOT_EFFECTIVE',
    'UNSUPPORTED_RATE_OR_UNITS',
    'PRICING_REQUIRED',
  ],
  lookup: [
    'Matched',
    'Missing version',
    'Missing enrollment',
    'Ambiguous enrollment',
    'Group conflict',
    'Missing provision',
    'Conflicting provisions',
    'Unavailable',
    'No governing rule',
  ],
  reference: ReferenceIssue.options,
  patient: PatientLinkProblem.options,
  response: ResponseProblem.options,
  replay: [...ReplayIssue.options, ...ReplayFinding.options],
  ack: AcknowledgmentProblem.shape.reason.options,
  service: ServiceFinding.shape.checks.element.options,
  work: serviceWorkKinds,
  provision: Object.keys(ruleTypes),
  intake: [
    'INVALID_CLAIM',
    'PAYER_MISMATCH',
    'INVALID_FILING_INDICATOR',
    'INVALID_NPI_CHECKSUM',
    'CHARGE_MISMATCH',
    'EXACT_DUPLICATE',
  ],
  edi: [
    ...common,
    'duplicate',
    'missing',
    'reference',
    'service',
    'line',
    'line-payment',
    'responsibility',
  ],
};
const state = (key, changes = {}) => ({
  authorized: true,
  enabled: true,
  current: true,
  pending: false,
  inspected: false,
  facts: instruction(key).evidence.map(() => 'confirmed'),
  ...changes,
});
test('exact coverage of workflow catalog, findings, lookup results and generated EDI comparisons', async () => {
  const catalog = JSON.parse(
    readFileSync(new URL('../docs/workflows/catalog.json', import.meta.url)),
  );
  const covered = catalog.flatMap((x) => x.coverage);
  assert.deepEqual(covered.toSorted(), keys.toSorted());
  assert.equal(new Set(covered).size, covered.length);
  assert.deepEqual(
    covered.filter((key) => Object.hasOwn(expected, key.split('/')[0])).toSorted(),
    Object.entries(expected).flatMap(([a, b]) => b.map((v) => a + '/' + v)).toSorted(),
  );
  const hold = await runHoldChecks();
  assert.ok(hold.controlPassed && hold.checks.every((x) => x.detected && x.approvalBlocked));
  assert.throws(() => instruction('scenario/unknown'));
});

test('all instructions preserve authorization, missing evidence, manual access and suppression of repeat work', () => {
  for (const key of keys) {
    const card = instruction(key),
      s = state(key);
    const decide = (patch) => guide(key, { ...s, ...patch });
    assert.deepEqual(decide({ authorized: false }), { kind: 'WAIT_FOR_OWNER' });
    assert.equal(decide({ current: false }).kind, 'REFRESH');
    assert.throws(() => decide({ note: 'unexpected' }));
    if (key.startsWith('demo/')) {
      assert.equal(decide({}).kind, 'DEMO');
      continue;
    }
    if (key === 'rule/NO_RULE' || key === 'lookup/No governing rule') {
      assert.equal(decide({}).kind, 'MANUAL_POLICY');
      continue;
    }
    assert.equal(decide({ pending: true }).kind, 'WAIT_FOR_REPLY');
    assert.equal(decide({}).action, card.next);
    for (const [i, label] of card.evidence.entries()) {
      const facts = s.facts.with(i, 'missing');
      assert.deepEqual(decide({ facts }).gaps, [label], key);
      assert.equal(decide({ facts: s.facts.with(i, 'conflict') }).kind, 'CONFLICT');
    }
    const facts = s.facts.with(0, 'interpret');
    assert.equal(decide({ facts, enabled: false }).kind, 'MANUAL_REVIEW');
    assert.equal(decide({ facts, inspected: true }).kind, 'MANUAL_REVIEW');
    if (card.method !== 'Compare') {
      assert.equal(decide({ facts }).kind, 'MANUAL_REVIEW');
      continue;
    }
    const task = decide({ facts }).task;
    assert.equal(task.question, card.question);
    const citations = task.sources.map((x) => x.slot);
    const result = { finding: 'SUPPORTS', citations, gaps: [] };
    const check = (r) => evaluate(key, { ...s, facts }, r);
    assert.equal(check(result).kind, 'HUMAN_REVIEW');
    assert.equal(check({ ...result, finding: 'CONFLICT' }).kind, 'CONFLICT');
    assert.equal(
      check({ ...result, finding: 'INSUFFICIENT', citations: citations.slice(1), gaps: [1] }).kind,
      'INSUFFICIENT',
    );
    for (const bad of [
      null,
      { ...result, action: 'pay' },
      { ...result, citations: [999] },
      { ...result, citations: [...citations, 1] },
      { ...result, citations: [] },
    ])
      assert.deepEqual(check(bad), decide({ facts, enabled: false }), key);
    assert.equal(evaluate(key, { ...s, facts, authorized: false }, result).kind, 'WAIT_FOR_OWNER');
  }
});

test('each decision preserves its manual task across assistance modes and failures', async () => {
  for (const key of keys) {
    for (const value of ['confirmed', 'missing', 'conflict', 'absent', 'interpret']) {
      const s = state(key, { facts: state(key).facts.with(0, value) });
      const manual = guide(key, { ...s, enabled: false });
      const assisted = guide(key, s);
      assert.deepEqual(assisted.manual ?? assisted, manual, key);
      assert.deepEqual(guide(key, { ...s, inspected: true }), manual, key);
      if (assisted.kind !== 'COMPARE') continue;
      const failed = {
        complete: async () => {
          throw Error('Unavailable');
        },
      };
      assert.deepEqual(await rehearse(key, () => ({ revision: 1, state: s }), failed), manual, key);
      let revision = 1;
      assert.deepEqual(
        await rehearse(key, () => ({ revision: revision++, state: s }), failed),
        { kind: 'REFRESH' },
        key,
      );
    }
  }
});

const schedule = {
  id: randomUUID(),
  effective_from: new Date(template.effectiveFrom),
  effective_through: new Date(template.effectiveThrough),
  entries: template.entries.map((e) => ({
    entry_id: e.id,
    setting: e.setting,
    code_system: e.codeSystem,
    code_start: e.codeStart,
    code_end: e.codeEnd,
    modifiers: e.modifiers,
    basis: e.basis,
    rate_cents: e.rateCents,
    percent_bps: e.percentBps,
  })),
};
const roster = {
  id: randomUUID(),
  sourceHash: 'a'.repeat(64),
  records: parseRoster(template.roster),
};
const outcomes = {
  professional: 12500,
  facility: 40000,
  'multi-line': 15000,
  'multi-unit': 25000,
  modifier: 15000,
  unlisted: 'CODE_NOT_ON_SCHEDULE',
  'exact-duplicate': 'EXACT_DUPLICATE',
  'possible-duplicate': 'POTENTIAL_DUPLICATE',
  'unknown-provider': 'PROVIDER_NOT_ON_LIST',
  ineligible: 'NOT_ELIGIBLE_ON_DOS',
  'below-rate': 'BILLED_LESS_THAN_ALLOWED',
  'zero-pay': 'ZERO_PAY_REVIEW',
  'bad-isa': 'INVALID_ENVELOPE',
  'reused-control': 'REUSED_CONTROL',
};
test('replay original Operations fixtures through envelope, duplicate, roster and schedule checks', () => {
  assert.deepEqual(Object.keys(outcomes), [...scenarios]);
  const prior = [],
    deliveries = [];
  const batch = randomUUID();
  for (const name of scenarios) {
    const { envelope, companion } = JSON.parse(fixture(batch, name));
    const bytes = Buffer.from(envelope);
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const key = 'scenario/' + name;
    assert.ok(instruction(key));
    if (name === 'bad-isa') {
      assert.throws(() => inspectFixtureBatch(bytes));
      continue;
    }
    const [received] = inspectFixtureBatch(bytes);
    assert.deepEqual(
      received.lines.map((x) => x.lineNo),
      companion.lines.map((x) => x.lineNo),
    );
    const delivery = { sha256, control: received.source.interchange };
    if (deliveries.some((d) => compareDelivery(d, delivery) === 'REUSED_CONTROL')) {
      assert.equal(name, 'reused-control');
      continue;
    }
    deliveries.push(delivery);
    const claim = {
      ...received,
      ...companion,
      source: { ...received.source, receiptId: randomUUID(), sha256 },
    };
    const intake = intakeChecks(claim, 'SYN-P', prior);
    if (intake.errors.length) {
      assert.deepEqual(intake.errors, [outcomes[name]]);
      assert.ok(instruction('intake/' + intake.errors[0]));
      continue;
    }
    const { review, holds } = priceLocal(claim, prior, roster, schedule);
    prior.push(claim);
    if (typeof outcomes[name] === 'number') {
      assert.equal(review.total, outcomes[name]);
      assert.deepEqual(holds, []);
      continue;
    }
    assert.ok(holds.includes(outcomes[name]), name);
    const card = instruction('hold/' + outcomes[name]);
    assert.equal(card.question, instruction(key).question);
    const d = reviewDecision({
      authorized: true,
      blocked: false,
      review,
      reasons: holds,
      submitted: claim.lines,
      escalated: false,
      owner: null,
      hasWork: false,
      pricingReturned: false,
    });
    if (name === 'possible-duplicate') {
      assert.equal(d.kind, 'MANUAL');
      continue;
    }
    assert.equal(d.kind, 'PROPOSE', name);
    assert.deepEqual(d.evidence.lines, [1], name);
    assert.equal(d.draft.owner, card.owner.toUpperCase());
  }
});

test('837P and 837I matched to 835, including service and financial discrepancies', () => {
  const codes = (pair) => remittanceChecks(compareGeneratedPair(pair)).map((c) => c.code);
  for (const kind of ['837P', '837I']) {
    for (const mode of [...common, 'reference']) {
      const pair = generatedPair(kind, mode);
      assert.deepEqual(codes(pair), [mode], kind + ' ' + mode);
    }
    const pair = generatedPair(kind);
    const changed = (a, b) => codes({ ...pair, remit: pair.remit.replace(a, b) });
    assert.deepEqual(changed(/REF\*6R\*[^~]+/, 'REF*6R*SYN-OTHER'), ['line']);
    assert.deepEqual(changed(/SVC\*HC:\d+/, 'SVC*HC:00001'), ['service']);
    assert.deepEqual(changed(/(CLP\*[^~]+\*)\d+~/, '$1' + '99~'), ['responsibility']);
    assert.deepEqual(changed(/(SVC\*[^*]+\*100\*)\d+/, '$1' + '22'), [
      'line-payment',
      'adjustment',
    ]);
  }
});
test('mixed 835 preserves unrelated findings, including zero paid with member responsibility', () => {
  for (const mode of [...common, 'missing', 'duplicate']) {
    const batch = generatedBatch(mode);
    batch.claims.reverse();
    const report = compareGeneratedBatch(batch);
    assert.deepEqual(
      remittanceChecks(report)
        .map((c) => c.code)
        .sort(),
      mode === 'duplicate' ? ['duplicate', 'missing'] : [mode],
      mode,
    );
    if (mode === 'balanced') {
      const zero = report.rows.find((r) => r.evidence?.paid === 0);
      assert.ok(zero.evidence.costShare > 0);
    }
  }
});
test('dated plan results distinguish absent information, conflict and confirmed absence', () => {
  const interval = { start: '2026-01-01', end: '2026-12-31' },
    asOf = '2026-05-01T00:00:00Z';
  const line = { personId: 'SYN-M', date: '2026-04-10', asOf, service: 'ZERO' };
  const enrollment = {
    ...interval,
    group: 'SYN-G',
    plan: 'SYN-P',
    personId: line.personId,
    recordedAt: asOf,
  };
  function published(version, start, service = 'ZERO') {
    const request = randomUUID();
    const e = {
      request,
      version,
      at: asOf,
      actor: 'sandbox',
      claim: null,
      batch: null,
      revision: null,
      line: {
        group: enrollment.group,
        service,
        reference: {
          ...interval,
          start,
          plan: enrollment.plan,
          section: 'A',
          kind: 'BUNDLE',
          version: 'V' + version,
        },
      },
    };
    return [
      { ...e, id: request, action: 'propose' },
      { ...e, id: randomUUID(), action: 'publish' },
    ];
  }
  const events = published(1, interval.start);
  const mismatch = resolvePlan(events, [enrollment], {...line, submittedGroup:'SYN-OTHER'});
  assert.deepEqual(mismatch, {status:'Group conflict'});
  assert.equal(instruction('lookup/' + mismatch.status).method, 'Human');
  assert.equal(planResponseTask(mismatch.status).reason, 'ENROLLMENT');
  for (const [status, versions, coverage] of [
    ['Missing enrollment', events, []],
    ['Ambiguous enrollment', events, [enrollment, { ...enrollment, plan: 'SYN-Q' }]],
    ['Missing version', events.slice(0, 1), [enrollment]],
    ['Missing provision', published(1, interval.start, 'VISIT'), [enrollment]],
    ['Conflicting provisions', [...events, ...published(2, '2026-03-01')], [enrollment]],
    ['Matched', events, [enrollment]],
  ]) {
    const result = resolvePlan(versions, coverage, line);
    assert.equal(result.status, status);
    assert.ok(instruction('lookup/' + result.status));
    if (status === 'Conflicting provisions') {
      assert.equal(result.conflicts.length, 2);
      assert.equal(result.request, undefined);
      assert.equal(planResponseTask(status).reason, 'CONFLICT');
      assert.equal(instruction('lookup/' + status).owner, 'Benefits');
    }
  }
  const key = 'lookup/Missing provision';
  assert.equal(
    guide(key, state(key, { facts: ['confirmed', 'confirmed', 'missing'] })).kind,
    'NEEDS_EVIDENCE',
  );
  assert.equal(
    guide(key, state(key, { facts: ['confirmed', 'confirmed', 'interpret'] })).kind,
    'COMPARE',
  );
  assert.equal(guide(key, state(key, { pending: true })).kind, 'WAIT_FOR_REPLY');
  const noRule = 'lookup/No governing rule';
  assert.equal(guide(noRule, state(noRule)).kind, 'MANUAL_POLICY');
  assert.equal(
    guide(key, state(key, { facts: ['confirmed', 'confirmed', 'absent'] })).kind,
    'MANUAL_POLICY',
  );
});

test('eligibility and balance proposals cite only supported lines', () => {
  const serviceDate = '2026-04-10';
  const input = {
    submitted: [1, 2].map((lineNo) => ({ lineNo, serviceDate })),
    authorized: true,
    blocked: false,
    owner: null,
    escalated: false,
    hasWork: false,
    pricingReturned: false,
  };
  const passed = {
    date: serviceDate,
    engaged: true,
    raleigh: true,
    employerActive: true,
    covered: true,
    providerListed: true,
  };
  const priced = { serviceDate, paid: 1, billed: 1, adjustment: 0 };
  const route = (reason, check = {}, line = {}) =>
    reviewDecision({
      ...input,
      reasons: [reason],
      review: {
        roster: roster.id,
        schedule: schedule.id,
        evidence: [passed, { ...passed, ...check }],
        lines: [priced, { ...priced, ...line }],
      },
    });
  for (const field of ['covered', 'engaged', 'raleigh', 'employerActive'])
    assert.deepEqual(route('NOT_ELIGIBLE_ON_DOS', { [field]: false }).evidence.lines, [2]);
  assert.deepEqual(
    route('BALANCE_ERROR', {}, { hold: 'BALANCE_ERROR', paid: null, adjustment: null }).evidence
      .lines,
    [2],
  );
  for (const reason of [
    'NOT_ELIGIBLE_ON_DOS',
    'BALANCE_ERROR',
    'CODE_NOT_ON_SCHEDULE',
    'ZERO_PAY_REVIEW',
  ])
    assert.equal(route(reason).kind, 'MANUAL');
});

test('every comparison has a bounded fictional evidence packet and rejects unsupported findings', async () => {
  for (const key of keys) {
    const card = instruction(key);
    if (card.method !== 'Compare' || key.startsWith('demo/')) continue;
    const s = state(key, { facts: card.evidence.map(() => 'interpret') });
    const task = exampleTask(key, s);
    assert.equal(task.evidence.sources.length, card.evidence.length);
    assert.ok(task.evidence.sources.every((x) => x.fact.length > 10));
    const all = task.evidence.sources.map((x) => x.slot);
    const accepted = [];
    for (const finding of ['INSUFFICIENT', 'CONFLICT', 'SUPPORTS']) {
      const response = {
        finding,
        citations: finding === 'INSUFFICIENT' ? all.slice(0, -1) : all,
        gaps: finding === 'INSUFFICIENT' ? all.slice(-1) : [],
      };
      const result = await rehearse(key, () => ({ revision: 1, state: s }), {
        complete: async () => JSON.stringify(response),
      });
      if (result.kind !== 'MANUAL_REVIEW') accepted.push(result.kind);
    }
    assert.equal(accepted.length, 1, key);
  }
});
test('do not start or repeat a comparison without a usable new source', async () => {
  const key = 'lookup/Missing provision';
  const s = state(key, { facts: ['confirmed', 'confirmed', 'interpret'] });
  let calls = 0;
  const provider = {
    complete: async () => {
      calls++;
      return JSON.stringify({ finding: 'SUPPORTS', citations: [1, 2, 3], gaps: [] });
    },
  };
  for (const changes of [
    { pending: true },
    { authorized: false },
    { current: false },
    { inspected: true },
    { enabled: false },
    { facts: ['confirmed', 'confirmed', 'missing'] },
  ]) {
    await rehearse(key, () => ({ revision: 1, state: { ...s, ...changes } }), provider);
  }
  assert.equal(calls, 0);
  let revision = 0;
  assert.equal(
    (await rehearse(key, () => ({ revision: revision++, state: s }), provider)).kind,
    'REFRESH',
  );
  assert.equal(
    (await rehearse(key, () => ({ revision: 1, state: s }), provider)).kind,
    'HUMAN_REVIEW',
  );
  assert.equal(
    (
      await rehearse(
        key,
        () => ({ revision: 1, state: s }),
        { complete: () => new Promise(() => {}) },
        5,
      )
    ).kind,
    'MANUAL_REVIEW',
  );
});

test('both intake forms route all contracted findings and keep every combined edit', async () => {
  const { intakeInventory } = await import('./scenario-inventory.mjs');
  const rows = intakeInventory();
  const mixed = ReceivedFile.options.find(option => option.shape.format.value === 'MIXED_837');
  const reasons = mixed.shape.claims.element.shape.intake.shape.reasons.element.options;
  for (const form of ['837P', '837I']) {
    const cases = rows.filter(r => r.form === form);
    assert.deepEqual(new Set(cases.flatMap(r => r.reasons)), new Set(reasons));
    assert.equal(cases.filter(r => r.status === 'Passed intake').length, 1);
    assert.equal(cases.find(r => r.name === 'Combined edits').routes.length, 4);
    for (const row of cases) {
      assert.equal(row.routes.length, row.reasons.length);
      for (const [index, key] of row.routes.entries()) {
        const reason = row.reasons[index];
        const held = reason === 'POTENTIAL_DUPLICATE';
        assert.equal(row.status, held ? 'Held' : 'Rejected');
        assert.equal(key, (held ? 'hold/' : 'intake/') + reason);
        const card = instruction(key);
        assert.equal(card.owner, reason.endsWith('_DUPLICATE') ? 'Claims Review' : 'Operations');
        for (const enabled of [false, true]) {
          const missing = guide(key, state(key, { enabled, facts: card.evidence.map(() => 'missing') }));
          assert.equal(missing.kind, 'NEEDS_EVIDENCE');
          assert.equal(missing.action, card.missing);
          const confirmed = guide(key, state(key, { enabled }));
          assert.equal(confirmed.kind, 'REVIEW');
          assert.equal(confirmed.action, card.next);
        }
      }
    }
  }
  const questions = expected.intake.map(reason => instruction('intake/' + reason).question);
  assert.equal(new Set(questions).size, expected.intake.length);
});

test('the published scenario inventory matches all current decisions and gated 837 fixtures', async () => {
  const { inventory, renderInventory } = await import('./scenario-inventory.mjs');
  const { claims, decisions, blockers, remittances } = inventory();
  const errors = new Set([
    'TEST_SCOPE_REQUIRED', 'CLAIM_SCOPE', 'TEST_REFERENCE', 'TEST_AMOUNT',
    'DUPLICATE_REFERENCE', 'SERVICE_EVIDENCE', 'COPAY_AUTHORITY', 'LINE_BALANCE',
    'CLAIM_BALANCE', 'PAYMENT_EVIDENCE', 'PAYMENT_BALANCE', 'ALLOCATION_MISMATCH', 'OUTPUT_MISMATCH', 'UNSUPPORTED_OUTCOME',
  ]);
  for (const form of ['837I', '837P']) {
    const rows = remittances.filter((r) => r.form === form);
    assert.equal(rows.filter((r) => r.result === 'Ready for review').length, 1);
    assert.deepEqual(new Set(rows.filter((r) => r.name !== 'Balanced batch').map((r) => r.result)), errors);
    const changed = rows.find((r) => r.name === 'Changed copay reason in output');
    assert.equal(changed.result, 'OUTPUT_MISMATCH');
    assert.equal(changed.owner, 'Finance');
    assert.match(changed.next, /Benefits approval/);
    assert.ok(rows.every((r) => r.owner && r.next));
    assert.equal(new Set(rows.map((r) => r.name)).size, rows.length);
  }
  const { submissionHoldReasons } = await import('@rez-claims/domain');
  assert.deepEqual(new Set(submissionHoldReasons), new Set(Object.keys(blockers)));
  for (const c of claims)
    assert.ok(c.reason === 'VERIFY_SCHEDULE' || Object.hasOwn(blockers, c.reason));
  assert.deepEqual(decisions.map((d) => d.key).toSorted(), keys.toSorted());
  assert.equal(new Set(claims.map((c) => c.name)).size, claims.length);
  for (const d of decisions) {
    assert.ok(d.owner && d.evidence.length && d.next && d.missing, d.key);
    assert.ok(readFileSync(new URL(d.suite, import.meta.url)).length, d.suite);
  }
  assert.equal(
    readFileSync(new URL('../docs/SCENARIO_INVENTORY.md', import.meta.url), 'utf8'),
    renderInventory(),
    'Scenario coverage changed. Review the diff from npm run inventory.',
  );
});

test('local scope and evidence changes discard late answers even when the claim revision stays fixed', async () => {
  const key = 'hold/CODE_NOT_ON_SCHEDULE';
  const original = {
    revision: 1,
    employee: 'EMPLOYEE-PRIVATE',
    employer: 'ORG-PRIVATE',
    policy: 'POLICY-PRIVATE',
    source: 'SOURCE-PRIVATE',
    state: state(key, { facts: ['confirmed', 'confirmed', 'interpret'] }),
  };
  for (const field of ['employee', 'employer', 'policy', 'source']) {
    for (const fail of [false, true]) {
      const current = structuredClone(original);
      let sent;
      const result = await rehearse(
        key,
        () => current,
        {
          complete: async (request) => {
            sent = JSON.stringify(request);
            current[field] += '-changed';
            if (fail) throw Error('Unavailable');
            return JSON.stringify({ finding: 'SUPPORTS', citations: [1, 2, 3], gaps: [] });
          },
        },
        1000,
        'signed',
      );
      assert.ok(sent && !sent.includes('PRIVATE'));
      assert.deepEqual(result, { kind: 'REFRESH' });
    }
  }
});
