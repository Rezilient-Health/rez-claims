// Read-only launch evidence. A successful run cannot authorize deployment.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

const pullLimit = 500;
const runLimit = 1000;
const repo = 'Rezilient-Health/rez-claims';
const prefix = 'https://github.com/' + repo + '/actions/runs/';
const sha = /^[a-f0-9]{40}$/;

// Walk the main spine oldest first. A PR merged into another feature branch
// can arrive on main later, in a different merge together with other PRs.
export function arrivals(main, history) {
  const parents = new Map();
  for (const line of history.trim().split('\n')) {
    const [id, ...rest] = line.split(' ');
    assert.ok(sha.test(id) && rest.every((x) => sha.test(x)));
    parents.set(id, rest);
  }
  const spine = [];
  for (let id = main; id; id = parents.get(id)[0]) spine.push(id);
  const landed = new Map();
  for (const first of spine.reverse()) {
    const pending = [first];
    while (pending.length) {
      const id = pending.pop();
      if (landed.has(id)) continue;
      landed.set(id, first);
      pending.push(...parents.get(id));
    }
  }
  return landed;
}

export function reconcile({ links, candidate, main, ancestors, landed, pulls, runs, paginated = false }) {
  assert.ok(ancestors.has(candidate) && landed.get(main) === main);
  const byNumber = new Map(pulls.map((p) => [p.number, p]));
  const byRun = new Map(runs.map((r) => [r.databaseId, r]));
  assert.equal(byRun.size, runs.length);
  assert.equal(byNumber.size, pulls.length);
  const pushes = runs
    .filter((r) => r.event === 'push' && r.headBranch === 'main')
    .sort((a, b) => b.databaseId - a.databaseId);
  const proof = (r) =>
    r
      ? {
          sha: r.headSha,
          run: prefix + r.databaseId,
          result: r.status === 'completed' ? r.conclusion || 'unknown' : 'pending',
        }
      : null;
  const newest = new Map();
  for (const run of pushes) if (!newest.has(run.headSha)) newest.set(run.headSha, run);
  const push = (id) => proof(newest.get(id));
  // A later green integration is a lead for investigation. Never substitute
  // it for the result on the original merge or clear the original gap.
  const nextGreen = new Map();
  let next = null;
  for (const id of [...landed.keys()].reverse()) {
    if (landed.get(id) !== id) continue;
    nextGreen.set(id, next);
    if (push(id)?.result === 'success') next = push(id);
  }
  const review = (number) => {
    const pr = byNumber.get(number);
    if (!pr) return { number, state: 'UNKNOWN', gaps: ['Missing PR'] };
    const head = pr.headRefOid;
    assert.match(head, sha);
    const checks = pr.statusCheckRollup ?? [];
    const jobs = checks
      .filter(
        (j) =>
          j.name === 'check' &&
          j.workflowName === 'Validate framework' &&
          j.detailsUrl?.startsWith(prefix),
      )
      .map((job) => ({
        job,
        run: byRun.get(Number(job.detailsUrl.slice(prefix.length).split('/')[0])),
      }))
      .filter(({ run }) => run?.event === 'pull_request' && run.headSha === head)
      .sort((a, b) => b.run.databaseId - a.run.databaseId);
    const latest = jobs[0];
    // Unmatched jobs may be newer than the retained history window.
    // A previous green run cannot substitute for an unverified job.
    const incomplete = checks.some((j) => {
      if (j.name !== 'check' || j.workflowName !== 'Validate framework') return false;
      const id =
        j.detailsUrl?.startsWith(prefix) && Number(j.detailsUrl.slice(prefix.length).split('/')[0]);
      const run = byRun.get(id);
      return !run || run.headSha !== head;
    });
    const headCheck = proof(latest?.run);
    // Reruns can leave multiple job observations for the same workflow run.
    // Keep the run for investigation, but never present a contested pass.
    if (headCheck?.result === 'success' && (incomplete || jobs.some(({ run, job }) =>
      run.databaseId === latest.run.databaseId &&
      (job.status !== 'COMPLETED' || job.conclusion !== 'SUCCESS')
    ))) {
      headCheck.runResult = headCheck.result;
      headCheck.result = 'unverified';
    }
    const merge = pr.state === 'MERGED' ? (pr.mergeCommit?.oid ?? null) : null;
    const landedAt = merge ? (landed.get(merge) ?? null) : null;
    const mainCheck = landedAt && push(landedAt);
    const sourceArrived = landed.get(head) ?? null;
    const laterPassingMain =
      landedAt && mainCheck?.result !== 'success' ? nextGreen.get(landedAt) : null;
    const gaps = [];
    if (headCheck?.result !== 'success') gaps.push('PR check unverified');
    if (!merge) gaps.push('No confirmed merge');
    else if (!landedAt) gaps.push('Merge outside main history');
    else {
      if (!ancestors.has(landedAt)) gaps.push('Main integration outside candidate history');
      if (mainCheck?.result !== 'success') gaps.push('Main check unverified');
    }
    return {
      number,
      state: pr.state,
      head,
      headInCandidate: ancestors.has(head),
      headCheck,
      merge,
      mergeInCandidate: !!merge && ancestors.has(merge),
      landedAt,
      mainCheck,
      laterPassingMain,
      sourceArrived,
      sourceCheck: sourceArrived && push(sourceArrived),
      gaps,
    };
  };
  const reviews = [...new Set(links.map((url) => Number(url.split('/').at(-1))))]
    .sort((a, b) => a - b)
    .map(review);
  // A new PR cannot reliably link to itself in its own scope table. Surface
  // candidate ancestry without assigning a ticket or accepting any criteria.
  const linked = new Set(reviews.map(r => r.number));
  const unlinkedReviews = pulls
    .filter(p => !linked.has(p.number) && (ancestors.has(p.headRefOid) ||
      (p.state === 'MERGED' && p.mergeCommit?.oid && ancestors.has(p.mergeCommit.oid))))
    .map(p => review(p.number))
    .sort((a, b) => a.number - b.number);
  const candidateReviews = pulls
    .filter((p) => p.headRefOid === candidate)
    .map((p) => review(p.number));
  // Count a stacked merge once even when several reviewed PRs landed together.
  // Keep unlinked reviews distinct so a shared landing grants no scope credit.
  const integrations = new Map();
  for (const row of [...reviews, ...unlinkedReviews]) {
    if (!row.landedAt) continue;
    if (!integrations.has(row.landedAt)) integrations.set(row.landedAt, {
      sha: row.landedAt, mainCheck: row.mainCheck, inCandidate: ancestors.has(row.landedAt),
      linked: [], unlinked: [],
    });
    const group = integrations.get(row.landedAt);
    (linked.has(row.number) ? group.linked : group.unlinked).push(row.number);
  }
  // Count each repository PR once, even when multiple scope items cite it.
  const openHeads = { passed: [], failed: [], pending: [], unverified: [] };
  for (const number of pulls.filter(p => p.state === 'OPEN').map(p => p.number).sort((a, b) => a - b)) {
    const result = review(number).headCheck?.result;
    const bucket = result === 'success' ? 'passed' : result === 'failure' ? 'failed' :
      result === 'pending' ? 'pending' : 'unverified';
    openHeads[bucket].push(number);
  }
  return {
    openHeads,
    integrations: [...integrations.values()],
    candidateReviews,
    unlinkedReviews,
    historyWindow: {
      pulls: pulls.length,
      runs: runs.length,
      pullLimitReached: !paginated && pulls.length >= pullLimit,
      runLimitReached: !paginated && runs.length >= runLimit,
    },
    includesCurrentMain: ancestors.has(main),
    candidate,
    main,
    candidateMainCheck: landed.get(candidate) === candidate ? push(candidate) : null,
    mainCheck: push(main),
    reviews,
    withGaps: reviews.filter((r) => r.gaps.length).length,
  };
}

export function allPulls(list) {
  // gh pr list pages internally up to the requested limit. A full window
  // requires another read, including when the total is an exact multiple.
  for (let limit = pullLimit; ; limit *= 2) {
    const pulls = list(limit);
    assert.ok(Array.isArray(pulls) && pulls.length <= limit);
    if (pulls.length < limit) return pulls;
  }
}

export function validationPages(output) {
  const pages = output.trim().split(/\r?\n/).map(line => JSON.parse(line));
  const total = pages[0].total_count;
  assert.ok(Number.isSafeInteger(total) && total >= 0, 'Invalid validation count');
  const runs = [];
  const ids = new Set();
  for (const page of pages) {
    assert.equal(page.total_count, total, 'Validation history changed during review. Retry.');
    assert.ok(Array.isArray(page.runs));
    for (const run of page.runs) {
      assert.ok(Number.isSafeInteger(run.databaseId) && run.databaseId > 0 && sha.test(run.headSha));
      assert.ok(!ids.has(run.databaseId), 'Overlapping validation pages. Retry.');
      ids.add(run.databaseId);
      runs.push(run);
    }
  }
  assert.equal(runs.length, total, 'Incomplete validation history. Retry.');
  return runs;
}

export function collect(packet) {
  const read = (command, ...args) =>
    execFileSync(command, args, {
      encoding: 'utf8',
      maxBuffer: 32 * 1024 * 1024,
    }).trim();
  const tip = () => read('gh', 'api', 'repos/' + repo + '/commits/main', '--jq', '.sha');
  const main = tip();
  assert.match(main, sha);
  assert.equal(
    read('git', 'rev-parse', '--is-shallow-repository'),
    'false',
    'Full history required',
  );
  const landed = arrivals(main, read('git', 'rev-list', '--parents', main));
  const ancestors = new Set(read('git', 'rev-list', packet.commit).split('\n'));
  const pulls = allPulls(limit => JSON.parse(read(
    'gh', 'pr', 'list', '--repo', repo, '--state', 'all', '--limit', String(limit),
    '--json', 'number,state,headRefOid,mergeCommit,statusCheckRollup',
  )));
  // Keep only review metadata. No run logs, triggering payloads or user data.
  const output = read(
    'gh', 'api', '--paginate', 'repos/' + repo + '/actions/workflows/validate.yml/runs?per_page=100',
    '--jq', '{total_count,runs:[.workflow_runs[]|{headSha:.head_sha,headBranch:.head_branch,databaseId:.id,event,status,conclusion}]}',
  );
  const runs = validationPages(output);
  assert.equal(tip(), main, 'Main changed during review. Refresh history and retry.');
  const links = packet.packages.flatMap((p) => p.references.flatMap((r) => r.reviewLinks));
  return {
    capturedAt: new Date().toISOString(),
    ...reconcile({
      links,
      candidate: packet.commit,
      main,
      ancestors,
      landed,
      pulls,
      runs,
      paginated: true,
    }),
  };
}
