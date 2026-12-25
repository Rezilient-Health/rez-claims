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

function validationJob(job) {
  if (!job.detailsUrl?.startsWith(prefix)) return null;
  const match = job.detailsUrl.slice(prefix.length).match(/^([1-9]\d*)\/job\/([1-9]\d*)$/);
  return match && { run: Number(match[1]), id: match[2] };
}

function directReview(run) {
  const ids = run?.pullNumbers;
  return Array.isArray(ids) && ids.length === 1 && Number.isSafeInteger(ids[0]) && ids[0] > 0
    ? ids[0] : undefined;
}

export function reconcile({ links, candidate, main, ancestors, landed, pulls, runs, paginated = false, readHistorical }) {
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
  // Check rollups belong to commits and may be identical for separate PRs.
  const headCounts = new Map();
  for (const { headRefOid } of pulls)
    headCounts.set(headRefOid, (headCounts.get(headRefOid) ?? 0) + 1);
  const newestReview = new Map();
  for (const run of runs) {
    const number = directReview(run);
    if (run.event !== 'pull_request' || byNumber.get(number)?.headRefOid !== run.headSha) continue;
    if (!newestReview.has(number) || newestReview.get(number).databaseId < run.databaseId)
      newestReview.set(number, run);
  }
  const recovered = new Map();
  const review = (number) => {
    const pr = byNumber.get(number);
    if (!pr) return { number, state: 'UNKNOWN', gaps: ['Missing PR'] };
    const head = pr.headRefOid;
    assert.match(head, sha);
    const checks = (pr.statusCheckRollup ?? []).filter(j =>
      j.name === 'check' && j.workflowName === 'Validate framework');
    const jobs = [];
    let incomplete = false;
    for (const job of checks) {
      const run = byRun.get(validationJob(job)?.run);
      if (!run || run.headSha !== head) {
        incomplete = true;
        continue;
      }
      // A main push can share the SHA. Its result belongs to mainCheck only.
      const associated = directReview(run);
      if (run.event !== 'pull_request' || (associated && associated !== number)) continue;
      let tested;
      if (readHistorical && pr.state !== 'OPEN' && headCounts.get(head) > 1 &&
          Array.isArray(run.pullNumbers) && run.pullNumbers.length === 0) {
        const { id } = validationJob(job);
        if (!recovered.has(id)) recovered.set(id, readHistorical(id));
        const recorded = recovered.get(id);
        if (recorded?.head === head && recorded.pull) {
          if (recorded.pull !== number) continue;
          tested = recorded;
        }
      }
      jobs.push({ job, run, tested });
    }
    // The run list can advance before the corresponding job appears in the rollup.
    const latest = jobs.reduce((last, { run }) =>
      !last || run.databaseId > last.databaseId ? run : last, newestReview.get(number));
    const headCheck = proof(latest);
    if (headCheck) {
      const historical = ['MERGED', 'CLOSED'].includes(pr.state) && headCounts.get(head) === 1 &&
        Array.isArray(latest.pullNumbers) && latest.pullNumbers.length === 0;
      const selected = jobs.filter(({ run }) => run === latest);
      const recoveredJob = selected.length === 1 && selected[0].tested;
      headCheck.association = directReview(latest) === number ? 'direct' :
        historical ? 'unique historical head' : recoveredJob ? 'checkout' : 'ambiguous';
      if (recoveredJob) {
        headCheck.tested = recoveredJob;
        headCheck.job = selected[0].job.detailsUrl;
      }
      const contested = incomplete || !selected.length || selected.some(({ job }) =>
        job.status !== 'COMPLETED' || job.conclusion !== 'SUCCESS');
      if (headCheck.association === 'ambiguous' || (headCheck.result === 'success' && contested)) {
        headCheck.runResult = headCheck.result;
        headCheck.result = 'unverified';
      }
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

// GitHub's PR metadata can show today's base even for a run on an earlier one.
// Read only the initial checkout step. Never emit the log, even on a parse error.
export function checkoutRevision(log) {
  const lines = log.split(/\r?\n/).map(line => line.replace(/^\S+Z /, ''));
  const first = lines.findIndex(l => l.startsWith('##[group]Run '));
  if (first < 0 || !lines[first].startsWith('##[group]Run actions/checkout@')) return null;
  const step = [];
  for (const line of lines.slice(first + 1)) {
    if (line.startsWith('##[group]Run ')) break;
    if (line !== '##[endgroup]') step.push(line);
  }
  const found = step.filter(line => line.startsWith('HEAD is now at '));
  const match = found[0]?.match(/^HEAD is now at ([a-f0-9]{7,40}) Merge ([a-f0-9]{40}) into ([a-f0-9]{40})$/);
  if (found.length !== 1 || !match) return null;
  const at = step.indexOf(found[0]);
  const merge = step[at + 2];
  if (step[at + 1] !== '[command]/usr/bin/git log -1 --format=%H' ||
      !sha.test(merge) || !merge.startsWith(match[1])) return null;
  const tested = { merge, head: match[2], base: match[3] };
  const fetches = step.filter(line => line.startsWith('[command]/usr/bin/git ') &&
    line.includes(' fetch ') && line.includes('refs/remotes/pull/'));
  if (!fetches.length) return tested;
  const fetch = fetches[0].match(/ origin \+([a-f0-9]{40}):refs\/remotes\/pull\/([1-9]\d*)\/merge$/);
  if (fetches.length !== 1 || step.indexOf(fetches[0]) >= at || !fetch ||
      fetch[1] !== merge || !Number.isSafeInteger(Number(fetch[2]))) return null;
  return { ...tested, pull: Number(fetch[2]) };
}

export function checkOpenBases(report, pulls, runs, readJob, tree) {
  const byRun = new Map(runs.map(r => [r.databaseId, r]));
  const open = new Map(pulls.filter(p => p.state === 'OPEN').map(p => [p.number, p]));
  const passed = new Set(report.openHeads.passed);
  const rows = [...open.keys()].sort((a,b) => a-b).map(number => {
    const pr = open.get(number);
    const row = { number, base: pr.baseRefOid, head: pr.headRefOid };
    if (!passed.has(number)) return { ...row, status: 'head unverified' };
    const jobs = (pr.statusCheckRollup ?? []).filter(j => {
      if (j.name !== 'check' || j.workflowName !== 'Validate framework') return false;
      const run = byRun.get(validationJob(j)?.run);
      if (run && run.event !== 'pull_request') return false;
      const associated = directReview(run);
      return !associated || associated === number;
    });
    if (!jobs.length) return { ...row, status: 'PR association unverified' };
    const url = jobs[0]?.detailsUrl;
    const job = jobs[0] && validationJob(jobs[0]);
    if (!sha.test(row.base) || jobs.length !== 1 || !job)
      return { ...row, status: 'job unverified' };
    if (directReview(byRun.get(job.run)) !== number)
      return { ...row, job: url, status: 'PR association unverified' };
    const tested = readJob(job.id);
    if (!tested) return { ...row, job: url, status: 'checkout unavailable' };
    const evidence = { ...row, job: url, tested };
    if (tested.pull && tested.pull !== number) return { ...evidence, status: 'PR association unverified' };
    if (tested.head !== row.head) return { ...evidence, status: 'head changed' };
    if (tested.base === row.base) return { ...evidence, status: 'exact' };
    const before = tree(tested.base), current = tree(row.base);
    if (!sha.test(before) || !sha.test(current))
      return { ...evidence, status: 'tree unavailable' };
    return { ...evidence, testedTree: before, currentTree: current,
      status: before === current ? 'same files' : 'base changed' };
  });
  return { rows, needsReview: rows.filter(r => r.status !== 'exact').map(r => r.number) };
}

export function verifyOpenSnapshot(before, after) {
  const snapshot = pulls => pulls.filter(p => p.state === 'OPEN')
    .sort((a,b) => a.number - b.number)
    .map(p => [p.number, p.headRefOid, p.baseRefOid, p.baseRefName,
      (p.statusCheckRollup ?? []).filter(job => job.workflowName === 'Validate framework')
        .map(j => [j.name, j.detailsUrl, j.status, j.conclusion]).sort()]);
  if (JSON.stringify(snapshot(before)) !== JSON.stringify(snapshot(after)))
    throw Error('Open PRs changed during review. Refresh and retry.');
}

export function collect(packet, checkouts = false) {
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
  const list = state => allPulls(limit => JSON.parse(read(
    'gh', 'pr', 'list', '--repo', repo, '--state', state, '--limit', String(limit),
    '--json', 'number,state,headRefOid,baseRefOid,baseRefName,mergeCommit,statusCheckRollup',
  )));
  const pulls = list('all');
  // Default collection reads only review metadata.
  const output = read(
    'gh', 'api', '--paginate', 'repos/' + repo + '/actions/workflows/validate.yml/runs?per_page=100',
    '--jq', '{total_count,runs:[.workflow_runs[]|{headSha:.head_sha,headBranch:.head_branch,databaseId:.id,pullNumbers:[.pull_requests[]?.number],event,status,conclusion}]}',
  );
  const runs = validationPages(output);
  const links = packet.packages.flatMap((p) => p.references.flatMap((r) => r.reviewLinks));
  const job = id => {
    try {
      const log = execFileSync('gh', ['api', 'repos/' + repo + '/actions/jobs/' + id + '/logs'], {
        encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'],
      });
      return checkoutRevision(log);
    } catch {
      return null;
    }
  };
  const report = reconcile({
    links, candidate: packet.commit, main, ancestors, landed, pulls, runs, paginated: true,
    readHistorical: checkouts ? job : undefined,
  });
  if (checkouts) {
    const tree = id => {
      try {
        return execFileSync('git', ['rev-parse', '--verify', id + '^{tree}'], {
          encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'],
        }).trim();
      } catch {
        return null;
      }
    };
    report.openBases = checkOpenBases(report, pulls, runs, job, tree);
    verifyOpenSnapshot(pulls, list('open'));
  }
  assert.equal(tip(), main, 'Main changed during review. Refresh history and retry.');
  return { capturedAt: new Date().toISOString(), ...report };
}
