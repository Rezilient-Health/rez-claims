// Build an offline review packet. This command cannot approve a deployment.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { workflows } from '../apps/api/src/workflows.ts';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const rows = (text) =>
  text
    .split(/\r?\n/)
    .filter((line) => line.startsWith('| '))
    .map((line) =>
      line
        .split('|')
        .slice(1, -1)
        .map((cell) => cell.trim()),
    );
function unique(items, expected) {
  assert.equal(items.length, expected, 'Incomplete release checklist');
  assert.equal(new Set(items).size, expected, 'Duplicate release checklist row');
}

export function packet(commit, readiness, scope, register, diagrams, signed) {
  assert.match(commit, /^[0-9a-f]{40}$/);
  const checklist = rows(readiness);
  const start = checklist.findIndex(([name]) => name === 'Gate');
  const end = checklist.findIndex(([name]) => name === 'Capability');
  assert.ok(start >= 0 && end > start && checklist[end - 1][0] === 'Go-live');
  const decisions = checklist.slice(start + 2, end).map(([name, coordinator, required]) => {
    assert.ok(name && coordinator && required);
    return {
      name,
      proposedCoordinator: coordinator,
      required,
      decision: 'unverified',
      owner: null,
      recordedAt: null,
      evidenceLocation: null,
      environment: null,
      expiresAt: null,
      configurationRevision: null,
    };
  });
  unique(
    decisions.map((g) => g.name),
    8,
  );
  const risks = rows(register)
    .filter(([id]) => /^R\d{2}$/.test(id))
    .map(([id, question, lead, followUp]) => {
      assert.ok(question && lead && followUp);
      return { id, question, lead, followUp };
    });
  assert.deepEqual(
    risks.map((r) => r.id),
    Array.from({ length: 15 }, (_, i) => 'R' + String(i + 1).padStart(2, '0')),
  );
  const items = rows(scope)
    .filter(([name]) => /^\d+\./.test(name))
    .map(([name, mapping]) => {
      const [, ticket, pkg] = /^(RP-\d+) · ([A-H]\d)$/.exec(mapping) ?? [];
      assert.ok(ticket && pkg, 'Unmapped scope item');
      return { id: name.split(' ')[0], ticket, pkg };
    });
  const expected = [9, 9, 9, 11, 10, 8, 7, 9, 5].flatMap((size, lane) =>
    Array.from({ length: size }, (_, i) => lane + 1 + '.' + (i + 1)),
  );
  assert.deepEqual(
    items.map((i) => i.id),
    expected,
  );
  const packages = checklist
    .filter(([id]) => /^[A-H]\d$/.test(id))
    .map(([id, local, remaining]) => {
      const references = items
        .filter((i) => i.pkg === id)
        .map(({ id, ticket }) => ({ id, ticket }));
      assert.ok(local && remaining && references.length, 'Missing package evidence or references');
      return { id, local, remaining, references };
    });
  unique(
    packages.map((p) => p.id),
    24,
  );
  assert.equal(packages.flatMap((p) => p.references).length, 77);
  assert.ok(diagrams.length);
  const revisions = diagrams.map(({ id, file, revision, approval }) => ({
    id,
    file,
    revision,
    approval,
    review: approval
      ? 'matching record'
      : Object.hasOwn(signed, id)
        ? 'revision changed'
        : 'missing record',
  }));
  return { commit, deployment: 'HOLD', decisions, risks, packages, revisions };
}

function snapshot() {
  const commit = git('rev-parse', 'HEAD');
  if (git('status', '--porcelain', '--untracked-files=normal'))
    throw Error('Use a clean checkout of the exact candidate commit.');
  return commit;
}

if (import.meta.main) {
  const commit = snapshot();
  assert.equal(git('rev-parse', '--show-prefix'), '', 'Run from the repository root');
  const read = (file) => git('show', commit + ':docs/' + file);
  const result = packet(
    commit,
    read('READINESS.md'),
    read('SCOPE_LANES.md'),
    read('RISK_REGISTER.md'),
    await workflows(),
    JSON.parse(read('workflows/approvals.json')),
  );
  assert.equal(snapshot(), commit, 'Candidate changed during review');
  console.log(JSON.stringify(result, null, 2));
}
