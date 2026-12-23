import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { workflows } from '../apps/api/src/workflows.ts';
import { arrivals, reconcile } from './release-ci.mjs';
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

test('release review retains each scope outcome and links named gates to registered risks', () => {
  const report = packet(candidate, checklist, scope, risks, diagrams, readApprovals());
  assert.deepEqual(report.decisions[0].riskIds, ['R06', 'R07', 'R08', 'R15']);
  assert.deepEqual(report.decisions[1].riskIds, ['R08', 'R09']);
  assert.equal(new Set(report.decisions.flatMap((g) => g.riskIds)).size, 15);
  const items = report.packages.flatMap((p) => p.references);
  assert.ok(items.every((item) => item.title && item.outcome && item.baseline));
  assert.equal(items.find((item) => item.id === '8.8').title, 'Demo and regression');
  assert.match(items.find((item) => item.id === '8.8').outcome, /assistance both on and off/);
  for (const altered of [
    checklist.replace('R06–R08', 'R08–R06'),
    checklist.replace('R13–R14', 'R13–R16'),
    checklist.replace('R01–R05, R12', 'R01–R05'),
    checklist.replace('| Privacy and access |', '| Unrelated gate |'),
  ])
    assert.throws(() => packet(candidate, altered, scope, risks, diagrams, readApprovals()));
});

function readApprovals() {
  return JSON.parse(readFileSync('docs/workflows/approvals.json', 'utf8'));
}

test('inconsistent revision evidence never appears as a matching decision', () => {
  const changed = structuredClone(diagrams);
  changed[0].approval = { revision: 'b'.repeat(64), date: '2026-12-22', decision: 'RP-1' };
  assert.throws(() => packet(candidate, checklist, scope, risks, changed, readApprovals()));
});

test('retain scope review links and reject missing, duplicate or misdirected references', () => {
  const build = (source) => packet(candidate, checklist, source, risks, diagrams, readApprovals());
  const items = build(scope).packages.flatMap((p) => p.references);
  assert.ok(items.every((item) => item.reviewLinks?.length));
  const link = 'https://github.com/Rezilient-Health/rez-claims/pull/52';
  assert.ok(items.find((item) => item.id === '1.1').reviewLinks.includes(link));
  const entry = '[#52](' + link + ')';
  for (const change of [
    '',
    entry + ', ' + entry,
    entry.replace('#52', '#53'),
    entry.replace('rez-claims/', 'other/'),
    entry + ' | extra',
  ]) {
    assert.throws(() => build(scope.replace(entry, change)), /review link/i);
  }
});

test('review distinguishes a stacked source from its first integration and preserves failed main checks', () => {
  const [base, head, merge, landing, main] = ['1', '2', '3', '4', '5'].map((x) => x.repeat(40));
  const history = [
    main + ' ' + landing,
    landing + ' ' + base + ' ' + merge,
    merge + ' ' + base + ' ' + head,
    head + ' ' + base,
    base,
  ];
  const landed = arrivals(main, history.join('\n'));
  assert.equal(landed.get(head), landing);
  assert.equal(landed.get(merge), landing);
  const job = (id) => ({
    name: 'check',
    workflowName: 'Validate framework',
    status: 'COMPLETED',
    conclusion: 'SUCCESS',
    detailsUrl: 'https://github.com/Rezilient-Health/rez-claims/actions/runs/' + id + '/job/91',
  });
  const run = (id, sha, event = 'push', conclusion = 'success') => ({
    databaseId: id,
    headSha: sha,
    event,
    headBranch: 'main',
    status: 'completed',
    conclusion,
  });
  const pr = {
    number: 11,
    state: 'MERGED',
    headRefOid: head,
    mergeCommit: { oid: merge },
    statusCheckRollup: [job(1)],
  };
  const runs = [run(1, head, 'pull_request'), run(2, landing, 'push', 'failure'), run(3, main)];
  const link = 'https://github.com/Rezilient-Health/rez-claims/pull/11';
  const collect = (patch = {}) =>
    reconcile({
      links: [link, link],
      candidate: main,
      main,
      ancestors: new Set(landed.keys()),
      landed,
      pulls: [pr],
      runs,
      ...patch,
    });
  const report = collect();
  assert.equal(report.reviews.length, 1);
  assert.equal(report.withGaps, 1);
  assert.equal(report.reviews[0].mainCheck.result, 'failure');
  assert.equal(report.reviews[0].laterPassingMain.sha, main);
  assert.equal(report.reviews[0].landedAt, landing);
  assert.equal(report.candidateMainCheck.result, 'success');
  assert.equal(collect({ runs: [...runs, run(4, landing)] }).withGaps, 0);
  const branch = collect({ candidate: head, ancestors: new Set([base, head]) });
  assert.equal(branch.candidateMainCheck, null);
  assert.equal(branch.includesCurrentMain, false);
  assert.equal(branch.candidateReviews[0].headCheck.sha, head);
  assert.equal(collect({ links: [], candidate: head }).candidateReviews.length, 1);
  assert.ok(branch.reviews[0].gaps.includes('Main integration outside candidate history'));
  for (const state of ['OPEN', 'CLOSED']) {
    const [review] = collect({ pulls: [{ ...pr, state }] }).reviews;
    assert.equal(review.merge, null);
    assert.equal(review.sourceArrived, landing);
    assert.deepEqual(review.gaps, ['No confirmed merge']);
  }
  assert.equal(collect({ pulls: [] }).reviews[0].state, 'UNKNOWN');
  const [outside] = collect({ pulls: [{ ...pr, mergeCommit: { oid: candidate } }] }).reviews;
  assert.equal(outside.sourceArrived, landing);
  assert.deepEqual(outside.gaps, ['Merge outside main history']);
  for (const patch of [
    { pulls: [{ ...pr, statusCheckRollup: [job(1), job(99)] }] },
    { runs: [run(1, base, 'pull_request')] },
    { runs: [run(1, head, 'workflow_dispatch')] },
    { runs: [run(1, head, 'pull_request', 'cancelled')] },
    {
      pulls: [{ ...pr, statusCheckRollup: [job(1), job(4)] }],
      runs: [...runs, { ...run(4, head, 'pull_request'), status: 'queued' }],
    },
    { pulls: [{ ...pr, statusCheckRollup: [{ ...job(1), conclusion: 'FAILURE' }] }] },
  ])
    assert.ok(collect(patch).reviews[0].gaps.includes('PR check unverified'));
  assert.equal(
    collect({ runs: [{ ...run(2, landing), headBranch: 'other' }] }).reviews[0].mainCheck,
    null,
  );
});
