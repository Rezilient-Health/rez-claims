import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { workflows } from '../apps/api/src/workflows.ts';
import { allPulls, arrivals, reconcile, validationPages, checkOpenBases, checkoutRevision, verifyOpenSnapshot } from './release-ci.mjs';
import { inspectItemEvidence, inspectEvidence, inspectReleaseEvidence, packet } from './release-review.mjs';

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
  const runs = [{ ...run(1, head, 'pull_request'), pullNumbers: [11] }, run(2, landing, 'push', 'failure'), run(3, main)];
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
  const stacked = collect({ pulls: [pr, { ...pr, number: 12, mergeCommit: { oid: landing } }] });
  assert.deepEqual(stacked.integrations, [{
    sha: landing, mainCheck: report.reviews[0].mainCheck, inCandidate: true, linked: [11], unlinked: [12],
  }]);
  assert.equal(stacked.integrations[0].mainCheck.result, 'failure');
  assert.equal(report.reviews.length, 1);
  assert.equal(report.withGaps, 1);
  assert.equal(report.reviews[0].mainCheck.result, 'failure');
  assert.equal(report.reviews[0].laterPassingMain.sha, main);
  assert.equal(report.reviews[0].landedAt, landing);
  assert.equal(report.candidateMainCheck.result, 'success');
  assert.equal(collect({ runs: [...runs, run(4, landing)] }).withGaps, 0);
  const integrated = collect({
    pulls: [{ ...pr, statusCheckRollup: [job(1), job(6)] }],
    runs: [...runs, run(6, head, 'push', 'failure')],
  });
  assert.equal(integrated.reviews[0].headCheck.result, 'success');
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
  const failed = { ...job(1), conclusion: 'FAILURE' };
  for (const jobs of [[job(1), failed], [failed, job(1)], [failed], [job(1), job(99)]]) {
    const evidence = collect({ pulls: [{ ...pr, statusCheckRollup: jobs }] }).reviews[0];
    assert.ok(evidence.gaps.includes('PR check unverified'));
    assert.equal(evidence.headCheck.result, 'unverified');
    assert.equal(evidence.headCheck.runResult, 'success');
  }
  const open = collect({
    candidate: head,
    pulls: [{ ...pr, state: 'OPEN' }, { ...pr, number: 12, state: 'OPEN', statusCheckRollup: [failed] }],
  });
  assert.deepEqual(open.openHeads, { passed: [11], failed: [], pending: [], unverified: [12] });
  // GitHub returns the same check rollup for two PRs sharing a head.
  const shared = [11, 12].map(number => ({
    ...pr, number, state: 'OPEN', statusCheckRollup: [job(1), job(7)],
  }));
  const second = { ...run(7, head, 'pull_request', 'failure'), pullNumbers: [12] };
  const pair = collect({ pulls: shared, runs: [...runs, second] });
  assert.deepEqual(pair.openHeads, { passed: [11], failed: [12], pending: [], unverified: [] });
  assert.equal(pair.reviews[0].headCheck.association, 'direct');
  for (const pullNumbers of [undefined, [], [12], [11, 12]]) {
    const ambiguous = collect({ pulls: [{ ...pr, state: 'OPEN' }],
      runs: [{ ...runs[0], pullNumbers }] });
    assert.deepEqual(ambiguous.openHeads.unverified, [11]);
  }
  const archived = [{ ...runs[0], pullNumbers: [] }, ...runs.slice(1)];
  assert.equal(collect({ runs: archived }).reviews[0].headCheck.association, 'unique historical head');
  const repeated = collect({ runs: archived, pulls: [pr, { ...pr, number: 12 }] });
  for (const row of [...repeated.reviews, ...repeated.unlinkedReviews]) {
    assert.equal(row.headCheck.result, 'unverified');
    assert.equal(row.headCheck.runResult, 'success');
    assert.equal(row.headCheck.association, 'ambiguous');
  }
  const historical = shared.map(row => ({
    ...row, state: 'MERGED', statusCheckRollup: [
      job(1), { ...job(7), detailsUrl: job(7).detailsUrl.replace('/job/91', '/job/92') },
    ],
  }));
  const reads = [];
  const recovered = collect({
    pulls: historical, runs: [...archived, { ...second, pullNumbers: [] }],
    readHistorical(id) {
      reads.push(id);
      return { head, base, merge, pull: id === '91' ? 11 : 12 };
    },
  });
  assert.deepEqual(reads, ['91', '92']);
  assert.equal(recovered.reviews[0].headCheck.association, 'checkout');
  assert.equal(recovered.reviews[0].headCheck.result, 'success');
  assert.equal(recovered.unlinkedReviews[0].headCheck.result, 'failure');
  for (const tested of [null, { head, base, merge }, { head: base, pull: 11 }]) {
    const missing = collect({ pulls: historical, runs: archived, readHistorical: () => tested });
    assert.equal(missing.reviews[0].headCheck.result, 'unverified');
  }
  for (const [status, conclusion, expected] of [
    ['queued', null, 'pending'], ['completed', 'failure', 'failure'], ['completed', 'success', 'unverified'],
  ]) {
    const stale = collect({ runs: [...runs, { ...runs[0], databaseId: 8, status, conclusion }] });
    assert.equal(stale.reviews[0].headCheck.result, expected);
    assert.match(stale.reviews[0].headCheck.run, /runs\/8$/);
  }
  const unrelated = 'f'.repeat(40);
  const separate = collect({
    pulls: [3, 4, 5, 6].map(number => ({
      ...pr, number, headRefOid: unrelated, state: 'OPEN', statusCheckRollup: [job(number + 10)],
    })),
    runs: [...runs, { ...run(13, unrelated, 'pull_request', 'failure'), pullNumbers: [3] },
      { ...run(14, unrelated, 'pull_request'), pullNumbers: [4], status: 'in_progress' },
      run(15, unrelated, 'pull_request', 'cancelled')],
  });
  assert.deepEqual(separate.openHeads, { passed: [], failed: [3], pending: [4], unverified: [5, 6] });
  assert.equal(open.mainCheck.result, 'success');
  assert.equal(open.candidateMainCheck, null);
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

test('scope omissions include branch ancestors and squash arrivals without crediting unrelated work', () => {
  const [base, feature, head, squash, other] = ['1', '2', '3', '4', '5'].map(x => x.repeat(40));
  const pull = (number, headRefOid, state = 'OPEN', oid) => ({
    number, headRefOid, state, mergeCommit: oid ? { oid } : null, statusCheckRollup: [],
  });
  const result = reconcile({
    links: ['https://github.com/Rezilient-Health/rez-claims/pull/1'],
    candidate: head, main: squash, ancestors: new Set([base, squash, feature, head]),
    landed: new Map([[base,base],[squash,squash]]), runs: [],
    pulls: [
      pull(5, other, 'OPEN', squash), // GitHub may expose a provisional merge on an open PR.
      pull(4, head), pull(3, feature), pull(2, other, 'MERGED', squash),
      pull(1, base, 'MERGED', base), pull(6, other, 'CLOSED'),
    ],
  });
  assert.deepEqual(result.reviews.map(r => r.number), [1]);
  assert.deepEqual(result.unlinkedReviews.map(r => r.number), [2,3,4]);
  assert.deepEqual(result.candidateReviews.map(r => r.number), [4]);
  assert.equal(result.unlinkedReviews[0].headInCandidate, false);
  assert.equal(result.unlinkedReviews[0].mergeInCandidate, true);
  assert.equal(result.unlinkedReviews[1].sourceArrived, null);
  assert.ok(result.unlinkedReviews.every(r => r.gaps.includes('PR check unverified')));
  assert.equal(result.withGaps, 1);
});

test('release evidence flags a full history window without inferring a missing PR result', () => {
  const history = {
    candidate, main:candidate, ancestors:new Set([candidate]), landed:new Map([[candidate,candidate]]),
    links:['https://github.com/Rezilient-Health/rez-claims/pull/1'],
    pulls:Array.from({length:500},(_,i)=>({number:i+2,headRefOid:'1'.repeat(40),state:'OPEN'})),
    runs:Array.from({length:1000},(_,i)=>({databaseId:i+1,event:'workflow_dispatch'})),
  };
  const full = reconcile(history);
  assert.deepEqual(full.historyWindow,{pulls:500,runs:1000,pullLimitReached:true,runLimitReached:true});
  assert.deepEqual(full.reviews[0].gaps,['Missing PR']);
  assert.deepEqual(full.unlinkedReviews,[]);
  assert.equal(full.openHeads.unverified.length, 500);
  const shorter = reconcile({...history, pulls:history.pulls.slice(1), runs:history.runs.slice(1)});
  assert.deepEqual(shorter.historyWindow,{pulls:499,runs:999,pullLimitReached:false,runLimitReached:false});
});

const release = packet(candidate, checklist, scope, risks, diagrams, {});
const sample = release.decisions.map(({ name }) => ({
  name,
  commit: candidate,
  environment: 'pilot',
  configurationRevision: 'config-4',
  owner: 'owner-ref',
  evidenceLocation: 'record-42',
  decision: 'approved',
  recordedAt: '2026-12-21T00:00:00Z',
  expiresAt: '2026-12-24T00:00:00Z',
}));
const inspect = (rows) =>
  inspectEvidence(release, rows, 'pilot', 'config-4', Date.UTC(2026, 11, 23));

test('complete metadata never grants approval or discloses evidence identifiers', () => {
  const report = inspect([...sample].reverse());
  assert.equal(report.length, 8);
  assert.ok(report.every((r) => r.status === 'verify source'));
  assert.equal(report[0].name, sample[0].name);
  assert.ok(!JSON.stringify(report).includes('record-42'));
  assert.ok(release.decisions.every((r) => r.decision === 'unverified'));
  assert.equal(release.deployment, 'HOLD');
});

test('reopen stale gates and distinguish missing, declined and pending replies', () => {
  const rows = sample.slice(0, 7).map((r) => ({ ...r }));
  rows[0].commit = 'b'.repeat(40);
  rows[1].environment = 'live';
  rows[2].configurationRevision = 'config-5';
  rows[3].expiresAt = '2026-12-23T00:00:00Z';
  rows[4].recordedAt = '2026-12-23T00:00:01Z';
  rows[5].decision = 'declined';
  rows[6].decision = 'pending';
  assert.deepEqual(
    inspect(rows).map((r) => r.status),
    [
      'candidate changed',
      'environment changed',
      'configuration changed',
      'expired',
      'future record',
      'declined',
      'pending',
      'missing',
    ],
  );
});

test('reject duplicate, malformed and unexpected evidence without echoing content', () => {
  for (const rows of [
    [...sample, sample[0]],
    null,
    [null],
    ...[
      { name: 'unknown' },
      { owner: '' },
      { decision: 'yes' },
      { expiresAt: '2026-02-30T00:00:00Z' },
      { recordedAt: '2027-01-01T00:00:00Z' },
      { evidenceLocation: 'https://example.test' },
      { note: 'private' },
    ].map((change) => [{ ...sample[0], ...change }]),
  ]) {
    assert.throws(() => inspect(rows), /^Error: Invalid evidence/);
  }
});

test('Finance checks stay scoped to the candidate, workflow and individual billing stream', () => {
  const entries = release.financeDecisions;
  assert.deepEqual(entries.map(d => d.name), [
    'HB payee', 'PB payee', 'Payment grouping', 'Bank method', 'Release authority',
    '835 timing', 'Zero payment', 'Returns and recovery', 'HB Epic posting', 'PB Epic posting',
  ]);
  const supplied = entries.map(({ name, workflowRevision }) => ({ ...sample[0], name, workflowRevision }));
  const review = rows => inspectReleaseEvidence(release, rows, 'pilot', 'config-4', Date.UTC(2026, 11, 23));
  const partial = review([...sample, supplied[0], supplied[8]]);
  assert.deepEqual(partial.gates, inspect(sample));
  assert.equal(partial.finance[0].status, 'verify source');
  assert.equal(partial.finance[1].status, 'missing');
  assert.equal(partial.finance[8].status, 'verify source');
  assert.equal(partial.finance[9].status, 'missing');
  assert.equal(review(sample).finance.every(r => r.status === 'missing'), true);
  const complete = review(supplied);
  assert.ok(complete.gates.every(r => r.status === 'missing'));
  assert.ok(complete.finance.every(r => r.status === 'verify source'));
  assert.equal(release.deployment, 'HOLD');
  assert.ok(entries.every(d => d.decision === 'unverified' && d.required && d.proposedCoordinator));
  assert.ok(!/record-42|owner-ref/.test(JSON.stringify(complete)));
  for (const [change, expected] of [
    [{ workflowRevision: '0'.repeat(64) }, 'workflow changed'],
    [{ configurationRevision: 'another' }, 'configuration changed'],
    [{ decision: 'declined' }, 'declined'],
    [{ decision: 'pending' }, 'pending'],
    [{ expiresAt: '2026-12-22T00:00:00Z' }, 'expired'],
  ]) assert.equal(review([{ ...supplied[0], ...change }]).finance[0].status, expected);
  for (const rows of [
    [supplied[0], supplied[0]], [{ ...supplied[0], workflowRevision: undefined }],
    [{ ...sample[0], workflowRevision: '0'.repeat(64) }], [{ ...supplied[0], note: 'private' }],
    [{ ...supplied[0], name: 'both payees' }], [null], null,
  ]) assert.throws(() => review(rows), /Invalid evidence/);
});

test('Finance packet requires the mapped workflows and tickets', () => {
  assert.throws(() => packet(candidate, checklist, scope, risks,
    diagrams.filter(d => d.id !== 'funding'), {}), /Finance workflow/);
  assert.throws(() => packet(candidate, checklist, scope.replace(
    '| 5.10 Finance decisions | RP-1750', '| 5.10 Finance decisions | RP-9999'), risks, diagrams, {}),
    /Finance scope/);
});

test('directional partner decisions cannot satisfy posting, operational readiness or release', () => {
  const entries = release.operationalDecisions;
  assert.deepEqual(entries.map(r => r.name), [
    'FinThrive 837P inbound', 'FinThrive 837I inbound', 'FinThrive 835 outbound',
    'Support coverage', 'Service targets', 'Reporting permissions', 'Restore objectives', 'Rollback authority',
  ]);
  const review = rows => inspectReleaseEvidence(release, rows, 'pilot', 'config-4', Date.UTC(2026, 11, 23));
  const supplied = entries.map(({ name, workflowRevision }) => ({ ...sample[0], name, workflowRevision }));
  const partial = review([supplied[0], { ...supplied[2], decision: 'declined' },
    { ...supplied[3], workflowRevision: '0'.repeat(64) }, { ...supplied[6], configurationRevision: 'older' }]);
  assert.deepEqual(partial.operations.map(r => r.status), [
    'verify source', 'missing', 'declined', 'workflow changed', 'missing', 'missing', 'configuration changed', 'missing',
  ]);
  assert.ok(partial.finance.every(r => r.status === 'missing'));
  assert.ok(partial.gates.every(r => r.status === 'missing'));
  assert.ok(review(sample).operations.every(r => r.status === 'missing'));
  assert.ok(review(supplied).operations.every(r => r.status === 'verify source'));
  assert.doesNotMatch(JSON.stringify(partial), /owner-ref|record-42/);
  assert.equal(release.deployment, 'HOLD');
  assert.throws(() => review([supplied[0], supplied[0]]), /Invalid evidence/);
  assert.throws(() => packet(candidate, checklist, scope, risks,
    diagrams.filter(d => d.id !== 'certification'), {}), /Operations workflow/);
  assert.throws(() => packet(candidate, checklist, scope.replace(
    '| 6.8 Certification execution | RP-1805', '| 6.8 Certification execution | RP-9999'),
    risks, diagrams, {}), /Operations scope/);
});

test('release history retains older reviews and validation runs beyond both original windows', () => {
  const requested = [];
  const all = Array.from({ length: 1000 }, (_, i) => ({ number: 1000 - i }));
  const pulls = allPulls(limit => {
    requested.push(limit);
    return all.slice(0, limit);
  });
  assert.deepEqual(requested, [500, 1000, 2000]);
  assert.equal(pulls.at(-1).number, 1);
  const runs = Array.from({ length: 1001 }, (_, i) => ({
    databaseId: 1001 - i, headSha: candidate, event: 'push', headBranch: 'main',
    status: 'completed', conclusion: i ? 'success' : 'failure',
  }));
  const pages = [];
  for (let i = 0; i < runs.length; i += 100)
    pages.push(JSON.stringify({ total_count: runs.length, runs: runs.slice(i, i + 100) }));
  assert.deepEqual(validationPages(pages.join('\n')), runs);
  assert.throws(() => validationPages(pages.slice(0, -1).join('\n')), /Incomplete/);
  const result = reconcile({
    candidate, main: candidate, ancestors: new Set([candidate]), landed: new Map([[candidate, candidate]]),
    links: [], pulls, runs, paginated: true,
  });
  assert.deepEqual(result.historyWindow, {
    pulls: 1000, runs: 1001, pullLimitReached: false, runLimitReached: false,
  });
  assert.equal(result.mainCheck.result, 'failure');
});

test('release review refuses shifted or duplicate validation pages', () => {
  const page = (total_count, databaseId) =>
    JSON.stringify({ total_count, runs: [{ databaseId, headSha: candidate }] });
  assert.throws(() => validationPages(page(2, 1) + '\n' + page(3, 2)), /changed/);
  assert.throws(() => validationPages(page(2, 1) + '\n' + page(2, 1)), /Overlapping/);
  assert.throws(() => validationPages(page(1, null)));
  assert.deepEqual(validationPages('{"total_count":0,"runs":[]}'), []);
});

const { name: gateName, ...metadata } = sample[0];
const itemSample = {
  ...metadata, item: '5.5', ticket: 'RP-1746', package: 'F1', stage: 'local', blocker: null,
};
const inspectItems = rows =>
  inspectItemEvidence(release, rows, 'pilot', 'config-4', Date.UTC(2026, 11, 23));

test('scope evidence stays separate for every item and readiness stage', () => {
  const report = inspectItems([
    itemSample,
    { ...itemSample, stage: 'partner', decision: 'pending', blocker: 'partner' },
    { ...itemSample, stage: 'sandbox', decision: 'declined', blocker: 'defect' },
    { ...itemSample, stage: 'human', commit: 'b'.repeat(40) },
    { ...itemSample, stage: 'production', environment: 'another' },
  ]);
  assert.equal(report.length, 77);
  assert.equal(new Set(report.map(r => r.item)).size, 77);
  assert.equal(report.filter(r => r.item !== '5.5')
    .flatMap(r => r.checks).filter(c => c.status === 'missing').length, 76 * 6);
  assert.deepEqual(report.find(r => r.item === '5.5').checks, [
    { stage: 'implementation', status: 'missing', blocker: null },
    { stage: 'local', status: 'verify source', blocker: null },
    { stage: 'sandbox', status: 'declined', blocker: 'defect' },
    { stage: 'human', status: 'candidate changed', blocker: null },
    { stage: 'partner', status: 'pending', blocker: 'partner' },
    { stage: 'production', status: 'environment changed', blocker: null },
  ]);
  assert.doesNotMatch(JSON.stringify(report), /record-42|owner-ref/);
  assert.equal(release.deployment, 'HOLD');
  assert.ok(release.financeDecisions.every(d => d.decision === 'unverified'));
});

test('reject misplaced, ambiguous or sensitive scope records without echoing them', () => {
  for (const patch of [
    { item: '5.55' }, { stage: 'finance' }, { package: 'F2' }, { ticket: 'RP-1750' },
    { decision: 'pending' }, { blocker: 'private-value' }, { blocker: 'defect' },
    { name: gateName }, { note: 'private-value' }, { stage: ['local'] },
  ]) assert.throws(() => inspectItems([{ ...itemSample, ...patch }]), /^Error: Invalid .*row 1$/);
  assert.throws(() => inspectItems([itemSample, itemSample]), /Invalid evidence at row 2/);
  assert.throws(() => inspectItems([null]), /row 1/);
  assert.throws(() => inspectItems({}), /Invalid evidence context/);
});

test('even a fully populated scope review cannot grant deployment or substitute for a gate', () => {
  const rows = inspectItems([]).flatMap(({ item, ticket, package: pkg, checks }) =>
    checks.map(({ stage }) => ({ ...itemSample, item, ticket, package: pkg, stage })));
  assert.equal(rows.length, 462);
  const results = inspectItems(rows.reverse()).flatMap(r => r.checks);
  assert.equal(results.filter(r => r.status === 'verify source').length, 462);
  assert.equal(release.deployment, 'HOLD');
  assert.ok(release.decisions.every(gate => gate.decision === 'unverified'));
  assert.throws(() => inspect(rows), /Invalid evidence/);
  assert.throws(() => inspectItems(sample), /Invalid scope evidence/);
  for (const [patch, expected] of [
    [{ configurationRevision: 'other' }, 'configuration changed'],
    [{ expiresAt: '2026-12-23T00:00:00Z' }, 'expired'],
    [{ recordedAt: '2026-12-23T12:00:00Z' }, 'future record'],
  ]) {
    const result = inspectItems([{ ...itemSample, decision: 'pending', blocker: 'policy', ...patch }]);
    const local = result.find(r => r.item === '5.5').checks.find(c => c.stage === 'local');
    assert.deepEqual(local, { stage: 'local', status: expected, blocker: null });
  }
});

const base = '1'.repeat(40);
const head = '2'.repeat(40);
const merge = '3'.repeat(40);
const checkout = [
  '##[group]Run actions/checkout@v7.0.1',
  'HEAD is now at 3333333 Merge ' + head + ' into ' + base,
  '##[endgroup]',
  '[command]/usr/bin/git log -1 --format=%H',
  merge,
];
const job = {
  name: 'check', workflowName: 'Validate framework', status: 'COMPLETED', conclusion: 'SUCCESS',
  detailsUrl: 'https://github.com/Rezilient-Health/rez-claims/actions/runs/42/job/71',
};
const pull = { number: 1, state: 'OPEN', headRefOid: head, baseRefOid: base, baseRefName: 'main',
  statusCheckRollup: [job] };

test('only the original checkout records the tested merge and both parents', () => {
  const steps = [...checkout, '##[group]Run tests', 'private text', ...checkout];
  const log = steps.map(line => '2026-12-25T13:15:11.5101378Z ' + line).join('\r\n');
  assert.deepEqual(checkoutRevision(log), { merge, head, base });
  for (const lines of [
    [], checkout.slice(1), checkout.slice(0,-1), [...checkout.slice(0,-1), head],
    [...checkout, checkout[1]], ['##[group]Run tests', ...checkout],
    [checkout[0], '##[group]Run tests', ...checkout.slice(1)],
  ]) assert.equal(checkoutRevision(lines.join('\n')), null);
});

test('the initial fetch must identify the exact tested merge for historical attribution', () => {
  const fetch = '[command]/usr/bin/git -c protocol.version=2 fetch --depth=2 origin +' +
    merge + ':refs/remotes/pull/217/merge';
  const read = (...lines) => checkoutRevision([checkout[0], ...lines, ...checkout.slice(1)].join('\n'));
  assert.deepEqual(read(fetch), { head, base, merge, pull: 217 });
  assert.equal(read(fetch, fetch), null);
  assert.equal(read(fetch.replace(merge, head)), null);
  assert.deepEqual(checkoutRevision([...checkout, '##[group]Run next', fetch].join('\n')),
    { head, base, merge });
});

test('base review never credits a matching tree as an exact checkout', () => {
  const report = {openHeads: {passed: [1]}};
  const tested = { base, head, merge };
  const check = (patch, result = tested, tree = s => s) =>
    checkOpenBases(report, [{ ...pull, ...patch }], [{databaseId:42,event:'pull_request',pullNumbers:[1]}], id => {
      assert.equal(id, '71');
      return result;
    }, tree);
  assert.deepEqual(check({}).needsReview, []);
  assert.equal(check({}).rows[0].status, 'exact');
  for (const [input, expected] of [
    [check({baseRefOid: merge}), 'base changed'],
    [check({baseRefOid: merge}, tested, () => head), 'same files'],
    [check({baseRefOid: merge}, tested, () => null), 'tree unavailable'],
    [check({}, null), 'checkout unavailable'],
    [check({}, { ...tested, pull: 2 }), 'PR association unverified'],
    [check({}, { ...tested, head: merge }), 'head changed'],
    [check({statusCheckRollup:[job,job]}), 'job unverified'],
    [check({statusCheckRollup:[{...job,detailsUrl:'other'}]}), 'job unverified'],
  ]) {
    assert.equal(input.rows[0].status, expected);
    assert.deepEqual(input.needsReview,[1]);
  }
  assert.deepEqual(report.openHeads.passed, [1]);
  const foreign = { ...job, detailsUrl: job.detailsUrl.replace('42/job/71', '53/job/72') };
  const shared = checkOpenBases(report, [{ ...pull, statusCheckRollup: [foreign, job] }],
    [{databaseId:42, event:'pull_request', pullNumbers:[1]}, {databaseId:53, event:'pull_request', pullNumbers:[2]}],
    id => { assert.equal(id, '71'); return tested; }, () => assert.fail());
  assert.equal(shared.rows[0].status, 'exact');
  for (const pullNumbers of [undefined, [], [2], [1, 2]]) {
    const other = checkOpenBases(report, [pull], [{databaseId:42, event:'pull_request', pullNumbers}], () => assert.fail(), () => assert.fail());
    assert.equal(other.rows[0].status, 'PR association unverified');
  }
  const skipped = checkOpenBases({openHeads:{passed:[]}}, [pull,{...pull,number:2,state:'MERGED'}], [],
    () => assert.fail(), () => assert.fail());
  assert.deepEqual(skipped.needsReview,[1]);
  assert.equal(skipped.rows[0].status,'head unverified');
});

test('changes to PR targets, heads or selected jobs invalidate a checkout snapshot', () => {
  const another = { ...pull, number: 2 };
  verifyOpenSnapshot([pull, another],[another, pull]);
  for (const patch of [
    {state:'MERGED'}, {baseRefOid: merge}, {headRefOid: merge}, {baseRefName:'other'},
    {statusCheckRollup: []}, {statusCheckRollup:[{ ...job, conclusion:'FAILURE' }]},
  ]) assert.throws(() => verifyOpenSnapshot([pull], [{...pull,...patch}]), /Open PRs changed/);
  assert.throws(() => verifyOpenSnapshot([pull], [pull, another]), /Open PRs changed/);
});

test('release follow-up separates local workflow approval from external evidence', () => {
  const [pb, hb, outbound, support] = release.operationalDecisions.map(({ name, workflowRevision }) =>
    ({ ...sample[0], name, workflowRevision }));
  const result = inspectReleaseEvidence(release, [
    { ...support, decision: 'pending' }, pb, { ...hb, decision: 'declined' },
    { ...outbound, workflowRevision: '0'.repeat(64) },
  ], 'pilot', 'config-4', Date.UTC(2026, 11, 23));
  assert.equal(result.followUp.length, 26);
  const [professional, institutional, remit, coverage, targets] = result.followUp.slice(18);
  assert.equal(professional.name, pb.name);
  assert.equal(professional.status, 'verify source');
  assert.equal(professional.diagramReview, 'missing record');
  assert.equal(professional.ticket, 'RP-1805');
  assert.match(professional.next, /authority/);
  assert.match(institutional.next, /objection/);
  assert.equal(remit.status, 'workflow changed');
  assert.match(remit.next, /current record/);
  assert.match(coverage.next, /Follow up/);
  assert.equal(targets.status, 'missing');
  assert.equal(targets.proposedCoordinator, 'Operations');
  assert.ok(result.followUp.every(r => r.required && r.proposedCoordinator && r.next));
  assert.doesNotMatch(JSON.stringify(result), /owner-ref|record-42/);
  assert.equal(release.deployment, 'HOLD');
});

test('readiness assessment maps each item and original package to the current checklist', () => {
  const result = packet(candidate, checklist, scope, risks, diagrams, readApprovals());
  const { packages, revisions, risks: register, financeDecisions, operationalDecisions } = result;
  const assessment = read('PLATFORM_READINESS');
  assert.ok(assessment.includes('The catalog contains ' + revisions.length + ' workflows.'));
  const table = assessment.split('\n').filter(line => line.startsWith('| '))
    .map(line => line.split('|').slice(1, -1).map(field => field.trim()));
  const items = table.filter(([title]) => /^\d+\.\d+ /.test(title));
  const groups = table.filter(([id]) => /^[A-H]\d$/.test(id));
  assert.equal(items.length, 77);
  assert.equal(groups.length, 24);
  const original = Array.from(read('PHASES').matchAll(/^### ([A-H]\d) — /gm), match => match[1]);
  assert.deepEqual(groups.map(([id]) => id), original);
  for (const pkg of packages) {
    const row = groups.find(([id]) => id === pkg.id);
    assert.deepEqual(row, [
      pkg.id,
      pkg.references.map(ref => ref.id).join(', '),
      pkg.local.replaceAll('](#', '](READINESS.md#'),
      pkg.remaining,
    ]);
    for (const ref of pkg.references) {
      const title = ref.id + ' ' + ref.title;
      const item = items.find(([name]) => name === title);
      assert.ok(item, title);
      assert.equal(item.length, 6);
      assert.equal(item[1], ref.ticket + ' · ' + pkg.id);
      assert.ok(revisions.some(r => item[2].endsWith('[' + r.id + '](../' + r.file + ')')), title);
      assert.equal(item[3].match(/\]\(\.\.\//g)?.length, 2);
      const [path, riskList] = item[4].split(' · ');
      assert.ok(table.some(([label, manual, assisted]) => label === path && manual && assisted), title);
      const ids = riskList.split(', ');
      if (['Access', 'Recovery'].includes(path)) assert.equal(riskList, 'Release gate');
      else for (const id of ids) assert.ok(register.some(r => r.id === id), title + ' ' + id);
      for (const decision of [...financeDecisions, ...operationalDecisions]) {
        if (decision.item !== ref.id) continue;
        for (const id of decision.riskIds) assert.ok(ids.includes(id), title + ' missing ' + id);
      }
      assert.match(item[5], /^.+ · .+\.$/);
    }
  }
  for (const [, target, anchor] of assessment.matchAll(/\]\(([^)#]*)(?:#([^)]+))?\)/g)) {
    if (target.startsWith('https://')) continue;
    const source = target ? readFileSync('docs/' + target, 'utf8') : assessment;
    assert.ok(source.length, target);
    if (anchor) {
      const headings = Array.from(source.matchAll(/^#+ (.+)$/gm), ([, heading]) =>
        heading.toLowerCase().replace(/[^a-z0-9 -]/g, '').replaceAll(' ', '-'));
      assert.ok(headings.includes(anchor), target + '#' + anchor);
    }
  }
});
