import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { PlanDecisionEvidence, planDecisionCsv } from '@rez-claims/contracts';

function savedDecision(): PlanDecisionEvidence {
  const line = {
    group: 'SYN-A',
    service: 'ZERO',
    reference: {
      kind: 'BUNDLE' as const,
      plan: 'SYN-P',
      section: 'B5',
      version: 'A',
      start: '2026-01-01',
      end: '2026-12-31',
    },
  };
  const target = randomUUID();
  const held = {
    claim: randomUUID(),
    batch: randomUUID(),
    revision: 3,
    linked: true,
    status: 'held' as const,
    service: line.service,
    group: line.group,
    plan: line.reference.plan,
    date: '2026-04-10',
    reason: 'Held',
    payableCents: 0,
  };
  return {
    decision: {
      id: randomUUID(),
      actor: 'sandbox',
      at: '2026-04-11T12:00:00.000Z',
      action: 'publish',
      request: target,
      version: 1,
      line,
      claim: null,
      batch: null,
      revision: null,
    },
    auditId: randomUUID(),
    employeeId: null,
    impact: {
      target,
      version: 1,
      line: structuredClone(line),
      digest: 'a'.repeat(64),
      conflicts: [],
      rows: [
        { ...held, lineNo: 1 },
        { ...held, lineNo: 2 },
        { ...held, lineNo: 3, status: 'excluded', linked: false },
      ],
    },
    rechecks: [2, 1].map((lineNo) => ({
      claim: held.claim,
      revision: 3,
      lineNo,
      finding: 'BUNDLE',
    })),
  };
}

test('saved decisions require exactly the reviewed held lines, independent of order', () => {
  const saved = savedDecision();
  assert.equal(planDecisionCsv(saved).trim().split('\r\n').length, 4);
  const [a, b] = saved.rechecks;
  for (const rechecks of [
    [],
    [a],
    [a, a],
    [a, b, b],
    [a, { ...b, claim: randomUUID() }],
    [a, { ...b, revision: 4 }],
    [a, { ...b, lineNo: 3 }],
    [a, { ...b, finding: 'COST_SHARE' }],
  ]) {
    assert.equal(PlanDecisionEvidence.safeParse({ ...saved, rechecks }).success, false);
  }
  saved.rechecks.pop();
  assert.throws(() => planDecisionCsv(saved));
});
test('rejection never rechecks a line and publication cannot change the reviewed provision', () => {
  const saved = savedDecision();
  saved.decision.action = 'reject';
  assert.throws(() => planDecisionCsv(saved));
  saved.rechecks = [];
  assert.doesNotThrow(() => planDecisionCsv(saved));
  saved.decision.line.reference.section = 'B7';
  assert.throws(() => planDecisionCsv(saved));
  const paid = savedDecision();
  paid.impact.rows[0]!.status = 'historical';
  assert.throws(() => planDecisionCsv(paid));
});
