import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { workflows } from '../apps/api/src/workflows.ts';
import { packet } from './release-review.mjs';

const read = (name) => readFileSync('docs/' + name + '.md', 'utf8');
const checklist = read('READINESS');
const scope = read('SCOPE_LANES');
const risks = read('RISK_REGISTER');
const diagrams = await workflows();
const candidate = 'a'.repeat(40);

test('candidate packet preserves all evidence gaps and cannot grant release', () => {
  const rows = diagrams.map((d) => ({ ...d, approval: null }));
  const result = packet(candidate, checklist, scope, risks, rows, {
    [rows[0].id]: { revision: 'b'.repeat(64) },
  });
  assert.equal(result.deployment, 'HOLD');
  assert.equal(result.decisions.filter((g) => g.decision === 'unverified').length, 8);
  assert.equal(result.risks.length, 15);
  assert.equal(result.packages.length, 24);
  assert.equal(result.packages.flatMap((p) => p.references).length, 77);
  assert.equal(result.revisions[0].review, 'revision changed');
  assert.equal(result.revisions[1].review, 'missing record');
  assert.equal(result.revisions.length, diagrams.length);
  const all = rows.map((row) => ({
    ...row,
    approval: { revision: row.revision, date: '2026-01-01', decision: 'RP-0' },
  }));
  const signed = packet(
    candidate,
    checklist,
    scope,
    risks,
    all,
    Object.fromEntries(all.map((d) => [d.id, d.approval])),
  );
  assert.ok(signed.revisions.every((r) => r.review === 'matching record'));
  assert.equal(signed.deployment, 'HOLD');
});

test('missing gates, duplicated risks, stale mappings and incomplete commits stop generation', () => {
  for (const args of [
    [candidate, checklist.replace(/^\| Privacy and access .*$/m, ''), scope, risks],
    [candidate, checklist, scope, risks.replace('| R15 |', '| R14 |')],
    [candidate, checklist, scope.replace('| 1.1 ', '| 5.1 '), risks],
    [candidate, checklist.replace('| A1 |', '| A2 |'), scope, risks],
    ['main', checklist, scope, risks],
  ])
    assert.throws(() => packet(...args, diagrams, {}));
});
