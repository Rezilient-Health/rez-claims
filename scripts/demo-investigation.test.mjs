import test from 'node:test';
import assert from 'node:assert/strict';
import { schema } from './demo-investigation.mjs';
import guides from '../apps/web/src/investigationNotes.json' with { type: 'json' };
test('Only complete synthetic investigation guides without decision instructions', () => {
  assert.deepEqual(schema.parse(guides), guides);
  assert.equal(schema.safeParse({ ...guides, memberId: 'EXAMPLE' }).success, false);
  assert.equal(schema.safeParse({ ...guides, MANUAL_REVIEW: undefined }).success, false);
  for (const check of [
    'Approve the claim now.',
    'Pay the bill immediately.',
    'Allow $120 for this service.',
    '<script>foo()</script>',
  ]) {
    assert.equal(
      schema.safeParse({ ...guides, MANUAL_REVIEW: { ...guides.MANUAL_REVIEW, check } }).success,
      false,
    );
  }
});
