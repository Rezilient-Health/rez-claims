// Build an offline review packet. This command cannot approve a deployment.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { matchingApproval, workflows } from '../apps/api/src/workflows.ts';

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

// Preserve the documented gate order and risk assignments even if row counts match.
const gates = [
  ['Covered services and pricing', 'R06–R08, R15'],
  ['Corrections and disputes', 'R08–R09'],
  ['Exchange and posting', 'R10–R11'],
  ['Money movement', 'R01–R05, R12'],
  ['Support and reporting', 'R13–R14'],
  ['Privacy and access'],
  ['Release and recovery'],
  ['Go-live'],
];

function riskIds(references) {
  if (!references) return [];
  return references.split(', ').flatMap((range) => {
    const [first, last = first] = range.split('–').map((id) => Number(id.slice(1)));
    return Array.from(
      { length: last - first + 1 },
      (_, i) => 'R' + String(first + i).padStart(2, '0'),
    );
  });
}

export function packet(commit, readiness, scope, register, diagrams, signed) {
  assert.match(commit, /^[0-9a-f]{40}$/);
  const checklist = rows(readiness);
  const start = checklist.findIndex(([name]) => name === 'Gate');
  const end = checklist.findIndex(([name]) => name === 'Capability');
  assert.ok(start >= 0 && end > start && checklist[end - 1][0] === 'Go-live');
  const decisions = checklist.slice(start + 2, end).map(([name, coordinator, required], index) => {
    assert.ok(name && coordinator && required);
    assert.equal(name, gates[index]?.join(' · '), 'Unexpected gate or risk assignment');
    return {
      name,
      riskIds: riskIds(gates[index][1]),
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
  assert.deepEqual(
    [...new Set(decisions.flatMap((g) => g.riskIds))].sort(),
    risks.map((r) => r.id),
  );
  const items = rows(scope)
    .filter(([name]) => /^\d+\./.test(name))
    .map(([name, mapping, baseline, outcome, links, ...extra]) => {
      const [, ticket, pkg] = /^(RP-\d+) · ([A-H]\d)$/.exec(mapping) ?? [];
      assert.ok(ticket && pkg, 'Unmapped scope item');
      const [id, ...words] = name.split(' ');
      const title = words.join(' ').trim();
      assert.ok(title && baseline && outcome, 'Scope item lacks review criteria');
      assert.ok(links && !extra.length, 'Missing or misplaced review links for ' + id);
      const reviewLinks = links.split(', ').map((entry) => {
        const number = /^\[#([1-9]\d*)\]/.exec(entry)?.[1];
        const url = 'https://github.com/Rezilient-Health/rez-claims/pull/' + number;
        assert.ok(
          number && entry === '[#' + number + '](' + url + ')',
          'Invalid review link for ' + id,
        );
        return url;
      });
      assert.equal(
        new Set(reviewLinks).size,
        reviewLinks.length,
        'Duplicate review link for ' + id,
      );
      return { id, title, baseline, outcome, ticket, reviewLinks, pkg };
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
      const references = items.filter((i) => i.pkg === id).map(({ pkg, ...details }) => details);
      assert.ok(local && remaining && references.length, 'Missing package evidence or references');
      return { id, local, remaining, references };
    });
  unique(
    packages.map((p) => p.id),
    24,
  );
  assert.equal(packages.flatMap((p) => p.references).length, 77);
  assert.ok(diagrams.length);
  const ids = new Set(diagrams.map((d) => d.id));
  assert.equal(ids.size, diagrams.length);
  assert.ok(Object.keys(signed).every((id) => ids.has(id)));
  for (const { id, revision, approval } of diagrams) {
    assert.match(revision, /^[0-9a-f]{64}$/);
    assert.deepEqual(
      approval,
      matchingApproval(revision, signed[id]),
      'Inconsistent diagram decision',
    );
  }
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

// Review references only. Never import a supplied decision into the checklist.
export function inspectEvidence(
  result,
  rows,
  environment,
  configurationRevision,
  now = Date.now(),
) {
  const ref = (v) => typeof v === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,95}$/.test(v);
  const timestamp = (v) => {
    if (typeof v !== 'string' || !Number.isFinite(Date.parse(v))) return false;
    const iso = new Date(v).toISOString();
    return iso === v || iso.replace('.000Z', 'Z') === v;
  };
  const records = new Map();
  if (!ref(environment) || !ref(configurationRevision) || !Array.isArray(rows))
    throw Error('Invalid evidence context');
  for (const [i, row] of rows.entries()) {
    if (
      !row ||
      Object.keys(row).length !== 9 ||
      !result.decisions.some((g) => g.name === row.name) ||
      records.has(row.name) ||
      ![row.owner, row.environment, row.configurationRevision, row.evidenceLocation].every(ref) ||
      typeof row.commit !== 'string' ||
      !/^[0-9a-f]{40}$/.test(row.commit) ||
      !['approved', 'declined', 'pending'].includes(row.decision) ||
      !timestamp(row.recordedAt) ||
      !timestamp(row.expiresAt) ||
      Date.parse(row.recordedAt) >= Date.parse(row.expiresAt)
    )
      throw Error('Invalid evidence at row ' + (i + 1));
    records.set(row.name, row);
  }
  function status(row) {
    if (!row) return 'missing';
    if (row.commit !== result.commit) return 'candidate changed';
    if (row.environment !== environment) return 'environment changed';
    if (row.configurationRevision !== configurationRevision) return 'configuration changed';
    if (Date.parse(row.recordedAt) > now) return 'future record';
    if (Date.parse(row.expiresAt) <= now) return 'expired';
    return row.decision === 'approved' ? 'verify source' : row.decision;
  }
  return result.decisions.map(({ name }) => ({ name, status: status(records.get(name)) }));
}

function readEvidence() {
  try {
    return JSON.parse(readFileSync(0, 'utf8'));
  } catch {
    throw Error('Invalid evidence JSON on stdin');
  }
}

function snapshot() {
  const commit = git('rev-parse', 'HEAD');
  if (git('status', '--porcelain', '--untracked-files=normal'))
    throw Error('Use a clean checkout of the exact candidate commit.');
  return commit;
}

if (import.meta.main) {
  const [mode, ...extra] = process.argv.slice(2);
  assert.ok(
    mode === '--evidence'
      ? extra.length === 2
      : !extra.length && (mode === undefined || mode === '--github'),
    'Expected --github or --evidence ENVIRONMENT CONFIG_REVISION',
  );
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
  if (mode === '--evidence') {
    const [environment, configurationRevision] = extra;
    const checkedAt = Date.now();
    result.evidenceReview = {
      environment,
      configurationRevision,
      checkedAt: new Date(checkedAt).toISOString(),
      gates: inspectEvidence(result, readEvidence(), environment, configurationRevision, checkedAt),
    };
  }
  if (mode === '--github') {
    const { collect } = await import('./release-ci.mjs');
    result.ci = collect(result);
  }
  assert.equal(snapshot(), commit, 'Candidate changed during review');
  console.log(JSON.stringify(result, null, 2));
}
