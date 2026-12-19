import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { LocalCommand, allowed } from '@rez-claims/contracts';
import { previewLineProposal } from '@rez-claims/domain';
const input = {
  claimReference: 'SYN-1',
  billedCents: 35000,
  lines: [
    { lineNo: 1, code: 'VISIT', billedCents: 30000 },
    { lineNo: 4, code: 'LAB', billedCents: 5000 },
  ],
};
const review = {
  total: 15500,
  lines: [
    { code: 'VISIT', units: '1', billed: 30000, paid: 12500, adjustment: 17500 },
    { code: 'LAB', units: '1', billed: 5000, paid: 3000, adjustment: 2000 },
  ],
};
test('a proposal changes only the selected line preview and leaves the claim intact', () => {
  const snapshot = structuredClone(review);
  assert.deepEqual(previewLineProposal(input, review, 4, 3101), {
    lineNo: 4,
    code: 'LAB',
    billed: 5000,
    original: 3000,
    proposed: 3101,
    adjustment: 1899,
    originalTotal: 15500,
    proposedTotal: 15601,
  });
  assert.equal(previewLineProposal(input, review, 4, 0).proposedTotal, 12500);
  assert.deepEqual(review, snapshot);
});
test('reject bad cents, stale totals, unbalanced lines and unknown source lines', () => {
  for (const value of [-1, 5001, 30.5, Infinity, 3000])
    assert.throws(() => previewLineProposal(input, review, 4, value));
  assert.throws(() => previewLineProposal(input, review, 2, 12));
  assert.throws(() => previewLineProposal(input, { ...review, total: 15000 }, 4, 12));
  const unbalanced = structuredClone(review);
  unbalanced.lines[1]!.adjustment++;
  assert.throws(() => previewLineProposal(input, unbalanced, 4, 12));
});
test('only reviewers and sandbox may submit a reasoned proposal', () => {
  const cmd = {
    action: 'propose_line',
    id: randomUUID(),
    version: 1,
    lineNo: 4,
    amountCents: 3101,
    reason: 'Please verify the selected rate.',
  };
  assert.ok(LocalCommand.safeParse(cmd).success);
  for (const reason of ['', '   ', '...', 'ab', 'Ref 123'])
    assert.ok(!LocalCommand.safeParse({ ...cmd, reason }).success);
  assert.ok(!LocalCommand.safeParse({ ...cmd, proposedTotal: 1 }).success);
  assert.ok(allowed('reviewer', cmd.action));
  assert.ok(allowed('sandbox', cmd.action));
  for (const role of ['admin', 'observer', 'finance', 'pricing', 'benefits'] as const)
    assert.ok(!allowed(role, cmd.action));
});
