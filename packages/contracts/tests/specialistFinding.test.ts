import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { savedSpecialistFinding } from '@rez-claims/contracts';

const evidence = { source: 'a'.repeat(64), schedule: randomUUID(), roster: randomUUID() };
const note = { action: 'NOTE', owner: 'PRICING', investigation: evidence };

test('a finding belongs to the assigned team and the exact submitted evidence', () => {
  assert.equal(savedSpecialistFinding([note], 'PRICING', evidence), note);
  assert.equal(savedSpecialistFinding([note], 'BENEFITS', evidence), undefined);
  for (const changed of [
    { source: 'b'.repeat(64) },
    { roster: randomUUID() },
    { schedule: randomUUID() },
  ]) {
    assert.equal(savedSpecialistFinding([note], 'PRICING', { ...evidence, ...changed }), undefined);
  }
});

test('manual follow-up and transfers preserve the finding until return or a new referral', () => {
  const history = [
    note,
    { action: 'NOTE', owner: 'PRICING', investigation: null },
    { action: 'ASSIGN', owner: 'BENEFITS' },
    { action: 'ASSIGN', owner: 'PRICING' },
  ];
  assert.equal(savedSpecialistFinding(history, 'PRICING', evidence), note);
  for (const action of ['RETURN', 'ESCALATE']) {
    const next = [...history, { action, owner: 'PRICING' }];
    assert.equal(savedSpecialistFinding(next, 'PRICING', evidence), undefined);
  }
});
