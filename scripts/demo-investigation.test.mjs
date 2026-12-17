import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, writeFileSync } from 'node:fs';
import { generateGuides, schema } from './demo-investigation.mjs';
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

test('Codex CLI uses a temporary read-only session and validates its final message', () => {
  let directory;
  const simulate = (result) =>
    generateGuides((command, args, options) => {
      directory = options.cwd;
      assert.equal(command, 'codex');
      assert.equal(args[0], 'exec');
      assert.ok(args.includes('--ephemeral'));
      assert.equal(args[args.indexOf('--sandbox') + 1], 'read-only');
      assert.ok(!('OPENAI_API_KEY' in options.env));
      assert.ok(existsSync(args[args.indexOf('--output-schema') + 1]));
      writeFileSync(args[args.indexOf('--output-last-message') + 1], JSON.stringify(result));
    });
  assert.deepEqual(simulate(guides), guides);
  assert.equal(existsSync(directory), false);
  assert.throws(() => simulate({}));
  assert.equal(existsSync(directory), false);
});
