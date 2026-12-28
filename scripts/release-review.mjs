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

// Separate evidence by decision, even when the coordinator or source is shared.
// Each entry points at the underlying scope item and its current workflow.
const finance = [
  ['HB payee', '5.1', 'RP-1750', 'funding', ['R01', 'R03', 'R05'], 'Finance and contracting',
    'Verify the dated facility mapping, billing identifiers, location and independently enrolled account.'],
  ['PB payee', '5.1', 'RP-1750', 'funding', ['R02', 'R03', 'R05'], 'Finance and contracting',
    'Verify group versus rendering provider, dated contract, alternate payee rules and account changes.'],
  ['Payment grouping', '5.2', 'RP-1750', 'funding', ['R04'], 'Finance and Integrations',
    'Document permitted HB and PB combinations per funding account, payee, transaction and 835.'],
  ['Bank method', '5.3', 'RP-1750', 'settlement', ['R05', 'R12'], 'Treasury and Finance',
    'Confirm funding source, transfer method, enrollment verification, trace lookup and uncertain outcomes.'],
  ['Release authority', '5.10', 'RP-1750', 'funding', ['R05', 'R12'], 'Treasury and Finance',
    'Name independent preparation and approval roles, limits, revocation and release controls.'],
  ['835 timing', '5.6', 'RP-1747', 'remit', ['R12'], 'Finance and Integrations',
    'Confirm initiation or settlement, pickup deadline, response owner and failed payment handling.'],
  ['Zero payment', '4.8', 'RP-1738', 'zero', ['R07', 'R11', 'R12'], 'Benefits and Finance',
    'Confirm valid zero versus missing rule, responsibility, adjustment codes and no-payment remittance policy.'],
  ['Returns and recovery', '2.9', 'RP-1802', 'settlement', ['R09', 'R12'], 'Finance',
    'Document dispute, reversal, recovery and reissue authority with duplicate prevention and independent approval.'],
  ...['HB', 'PB'].map(form => [form + ' Epic posting', '5.7', 'RP-1803', 'posting', ['R11'], 'Integrations and Finance',
    'Obtain separate ' + form + ' posting results, adjustment mappings, unresolved workqueues and named Epic sign-off.']),
];

// An internal coordinator records each external decision. An acknowledgment
// never stands in for the separate Finance posting or release record.
const operations = [
  ...['837P inbound', '837I inbound', '835 outbound'].map(stream => [
    'FinThrive ' + stream, '6.8', 'RP-1805', 'certification', ['R10'], 'Integrations',
    'Verify the ' + stream + ' guide, enrollment, test plan and settings revisions, all seven results and dated written partner response.',
  ]),
  ['Support coverage', '8.1', 'RP-1804', 'service-clock', ['R13'], 'Operations',
    'Confirm primary and backup contacts, escalation route, handoff coverage and incident response drill.'],
  ['Service targets', '8.2', 'RP-1804', 'service-clock', ['R13'], 'Operations',
    'Confirm calendars, response windows, pause policy, reminders, destinations and overdue handling.'],
  ['Reporting permissions', '7.7', 'RP-1756', 'reporting', ['R14'], 'Reporting and Privacy',
    'Verify approved recipients, disclosure limits, retention, schedule and delivery controls by audience.'],
  ['Restore objectives', '8.5', 'RP-1755', 'recovery', [], 'Engineering',
    'Compare measured recovery time and data loss with agreed targets. Verify journal, archive, sign-outs and replay.'],
  ['Rollback authority', '8.5', 'RP-1755', 'recovery', [], 'Engineering and Operations',
    'Identify the prior build, stop conditions and authorized decision maker. Reconcile external effects before restart.'],
];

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
  function scoped(group, definitions) {
    return definitions.map(([name, item, ticket, workflow, riskIds, proposedCoordinator, required]) => {
      const revision = revisions.find(r => r.id === workflow);
      assert.ok(revision, 'Missing ' + group + ' workflow');
      assert.equal(items.find(i => i.id === item)?.ticket, ticket, 'Unexpected ' + group + ' scope assignment');
      assert.ok(riskIds.every(id => risks.some(r => r.id === id)), 'Unknown ' + group + ' risk');
      return { name, item, ticket, workflow, workflowRevision: revision.revision, riskIds,
        proposedCoordinator, required, decision: 'unverified' };
    });
  }
  const financeDecisions = scoped('Finance', finance);
  const operationalDecisions = scoped('Operations', operations);
  unique([...decisions, ...financeDecisions, ...operationalDecisions].map(d => d.name), 26);
  return { commit, deployment: 'HOLD', decisions, financeDecisions, operationalDecisions, risks, packages, revisions };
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
    const definition = result.decisions.find(g => g.name === row?.name);
    if (
      !definition ||
      Object.keys(row).length !== (definition.workflowRevision ? 10 : 9) ||
      (definition.workflowRevision && (typeof row.workflowRevision !== 'string' ||
        !/^[a-f0-9]{64}$/.test(row.workflowRevision))) ||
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
  function status(row, workflowRevision) {
    if (!row) return 'missing';
    if (row.commit !== result.commit) return 'candidate changed';
    if (row.environment !== environment) return 'environment changed';
    if (row.configurationRevision !== configurationRevision) return 'configuration changed';
    if (row.workflowRevision !== workflowRevision) return 'workflow changed';
    if (Date.parse(row.recordedAt) > now) return 'future record';
    if (Date.parse(row.expiresAt) <= now) return 'expired';
    return row.decision === 'approved' ? 'verify source' : row.decision;
  }
  return result.decisions.map(({ name, workflowRevision }) =>
    ({ name, status: status(records.get(name), workflowRevision) }));
}

export function inspectReleaseEvidence(result, rows, environment, configurationRevision, now) {
  const financeEnd = result.decisions.length + result.financeDecisions.length;
  const decisions = [...result.decisions, ...result.financeDecisions, ...result.operationalDecisions];
  const checked = inspectEvidence({ commit: result.commit, decisions }, rows, environment, configurationRevision, now);
  return {
    gates: checked.slice(0, result.decisions.length),
    finance: checked.slice(result.decisions.length, financeEnd),
    operations: checked.slice(financeEnd),
    // Keep the proposed team separate from the authority named in a controlled record.
    followUp: checked.map(({ name, status }, index) => {
      const { proposedCoordinator, required, item, ticket, workflow } = decisions[index];
      const diagram = workflow && result.revisions.find(r => r.id === workflow);
      return {
        name, status, proposedCoordinator, required,
        ...(workflow ? { item, ticket, workflow, diagramReview: diagram?.review ?? 'missing record' } : {}),
        next: status === 'verify source' ? 'Verify the source and decision authority'
          : status === 'declined' ? 'Resolve the objection before requesting another decision'
          : status === 'pending' ? 'Follow up with the decision owner'
          : status === 'missing' ? 'Request a decision for this candidate'
          : 'Request a current record for this candidate and configuration',
      };
    }),
  };
}

// A package can contain multiple items and a ticket can span multiple packages.
// Keep independent decisions even when they share an evidence document.
const stages = ['implementation', 'local', 'sandbox', 'human', 'partner', 'production'];
const blockers = ['defect', 'policy', 'access', 'partner', 'evidence', 'approval'];

export function inspectItemEvidence(result, rows, environment, configurationRevision, now) {
  if (!Array.isArray(rows)) throw Error('Invalid evidence context');
  const items = result.packages.flatMap(pkg => pkg.references.map(ref => ({
    item: ref.id, ticket: ref.ticket, package: pkg.id,
  })));
  const assignments = new Map(items.map(item => [item.item, item]));
  const decisions = items.flatMap(({ item }) => stages.map(stage => ({ name: item + '/' + stage })));
  const reasons = new Map();
  const records = rows.map((row, index) => {
    const target = assignments.get(row?.item);
    if (!target || target.ticket !== row.ticket || target.package !== row.package ||
        !stages.includes(row.stage) || Object.hasOwn(row, 'name') ||
        !(row.decision === 'approved' ? row.blocker === null : blockers.includes(row.blocker)))
      throw Error('Invalid scope evidence at row ' + (index + 1));
    const { item, stage, ticket, package: pkg, blocker, ...record } = row;
    const name = item + '/' + stage;
    reasons.set(name, blocker);
    return { name, ...record };
  });
  const checked = inspectEvidence({ commit: result.commit, decisions }, records, environment, configurationRevision, now);
  const statuses = new Map(checked.map(row => [row.name, row.status]));
  return items.map(item => ({
    ...item,
    checks: stages.map(stage => {
      const key = item.item + '/' + stage;
      const status = statuses.get(key);
      const blocker = status === 'pending' || status === 'declined' ? reasons.get(key) : null;
      return { stage, status, blocker };
    }),
  }));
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
    ['--evidence', '--items'].includes(mode)
      ? extra.length === 2
      : !extra.length && (mode === undefined || mode === '--github' || mode === '--checkouts'),
    'Expected --github, --checkouts, --items or --evidence ENVIRONMENT CONFIG_REVISION',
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
  if (['--evidence', '--items'].includes(mode)) {
    const [environment, configurationRevision] = extra;
    const checkedAt = Date.now();
    result.evidenceReview = {
      environment,
      configurationRevision,
      checkedAt: new Date(checkedAt).toISOString(),
      ...(mode === '--items'
        ? { items: inspectItemEvidence(result, readEvidence(), environment, configurationRevision, checkedAt) }
        : inspectReleaseEvidence(result, readEvidence(), environment, configurationRevision, checkedAt)),
    };
  }
  if (mode === '--github' || mode === '--checkouts') {
    const { collect } = await import('./release-ci.mjs');
    result.ci = collect(result, mode === '--checkouts');
  }
  assert.equal(snapshot(), commit, 'Candidate changed during review');
  console.log(JSON.stringify(result, null, 2));
}
