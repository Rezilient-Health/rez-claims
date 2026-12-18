import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync, writeFileSync, mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { generateGuides, schema } from './demo-investigation.mjs';
import guides from '../apps/web/src/investigationNotes.json' with { type: 'json' };
test('Only complete synthetic investigation guides without decision instructions', () => {
  assert.deepEqual(schema.parse(guides), guides);
  assert.equal(schema.safeParse({ ...guides, memberId: 'EXAMPLE' }).success, false);
  assert.equal(schema.safeParse({ ...guides, MANUAL_REVIEW: undefined }).success, false);
  for (const check of [
    'Approve the claim now.',
    'Pay the bill immediately.',
    'Check the employee vacation calendar.',
    'Compare the claim with payroll records.',
    'Check service dates and email the provider.',
    'Verify the provider login credentials.',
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

test('fixed guides reject oversized, malformed and decision-bearing responses without echoing content', () => {
  for (const data of [
    'not JSON',
    ' '.repeat(16385) + JSON.stringify(guides),
    ...[
      { question: 'Approve this claim right away?' },
      { check: 'Review this claim. Authorize settlement.' },
      { check: 'Compare ' + 'detail '.repeat(20) + 'carefully.' },
      { escalate: 'Seek specialist review if denied.' },
      { escalate: 'Pay a provider without review.' },
    ].map((fields) =>
      JSON.stringify({ ...guides, MANUAL_REVIEW: { ...guides.MANUAL_REVIEW, ...fields } }),
    ),
  ]) {
    const events = [];
    assert.throws(
      () =>
        generateGuides(
          (_, args) => writeFileSync(args[args.indexOf('--output-last-message') + 1], data),
          (e) => events.push(e),
        ),
      /^Error: INVALID_GUIDES$/,
    );
    assert.equal(events.length, 1);
    assert.equal(events[0].outcome, 'INVALID_GUIDES');
    assert.equal(events[0].outputHash, null);
  }
});
test('one bounded CLI attempt logs only safe hashes, timing and status on failure or success', () => {
  for (const outcome of ['TIMEOUT', 'CLI_FAILED', 'VALIDATED']) {
    const events = [];
    let calls = 0;
    const attempt = () =>
      generateGuides(
        (_, args, options) => {
          calls++;
          assert.equal(options.timeout, 120000);
          assert.equal(options.killSignal, 'SIGKILL');
          assert.deepEqual(options.stdio, ['pipe', 'ignore', 'ignore']);
          if (outcome !== 'VALIDATED')
            throw Object.assign(Error('PRIVATE-DIAGNOSTIC'), {
              code: outcome === 'TIMEOUT' ? 'ETIMEDOUT' : 'EIO',
            });
          writeFileSync(args[args.indexOf('--output-last-message') + 1], JSON.stringify(guides));
        },
        (event) => events.push(event),
      );
    if (outcome === 'VALIDATED') assert.deepEqual(attempt(), guides);
    else
      assert.throws(
        attempt,
        (error) => error.message === outcome && !error.stack.includes('PRIVATE-DIAGNOSTIC'),
      );
    assert.equal(calls, 1);
    assert.equal(events.length, 1);
    const [row] = events;
    assert.equal(row.outcome, outcome);
    assert.match(row.inputHash, /^[a-f0-9]{64}$/);
    if (outcome === 'VALIDATED') assert.match(row.outputHash, /^[a-f0-9]{64}$/);
    else assert.equal(row.outputHash, null);
    assert.deepEqual(Object.keys(row).sort(), [
      'inputHash',
      'latencyMs',
      'outcome',
      'outputHash',
      'purpose',
      'version',
    ]);
    assert.doesNotMatch(
      JSON.stringify(row),
      /PRIVATE-DIAGNOSTIC|POTENTIAL_DUPLICATE|Seek specialist/,
    );
  }
});

test('a failing offline CLI cannot print diagnostics or replace the current demo guides', () => {
  const root = mkdtempSync(join(tmpdir(), 'offline-investigation-test-'));
  const current = new URL('../apps/web/src/investigationNotes.json', import.meta.url);
  const before = readFileSync(current);
  try {
    writeFileSync(join(root, 'codex'), '#!/bin/sh\necho PRIVATE-DIAGNOSTIC >&2\nexit 1\n', {
      mode: 0o700,
    });
    const child = spawnSync(
      process.execPath,
      [fileURLToPath(new URL('./demo-investigation.mjs', import.meta.url))],
      {
        cwd: root,
        env: { PATH: root, HOME: root, TMPDIR: root },
        encoding: 'utf8',
      },
    );
    assert.equal(child.status, 1);
    assert.equal(JSON.parse(child.stdout).outcome, 'CLI_FAILED');
    assert.doesNotMatch(
      child.stdout + child.stderr,
      /PRIVATE-DIAGNOSTIC|POTENTIAL_DUPLICATE|Seek specialist/,
    );
    assert.deepEqual(readFileSync(current), before);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
