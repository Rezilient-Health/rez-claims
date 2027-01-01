import { isDeepStrictEqual } from 'node:util';
import { createHash } from 'node:crypto';
import {
  PostingAuditRequest,
  compareLocalClose,
  postingPosition,
  postingTimeKey,
  type LocalRuns,
  type ServicePolicy,
} from '@rez-claims/contracts';
import { serviceMonitor } from './serviceMonitor.js';

type Monitor = Parameters<typeof serviceMonitor>;
type Source = {
  employer: string;
  run: LocalRuns[number];
  grant: unknown;
  original: unknown;
  prior?: unknown;
  intermediate?: unknown[];
  latest?: unknown;
};

// Trusted host retrieves the original discrepancy and any subsequent report.
// Retain the original case key. A corrected report can only close follow-up.
export function postingFollowup(
  desk: Monitor[0],
  assignment: Monitor[1],
  policy: ServicePolicy,
  read: () => Promise<Source>,
) {
  const access = structuredClone(assignment);
  const rules = structuredClone(policy);
  if (
    access.team !== 'Finance' ||
    access.employee.role !== 'finance' ||
    rules.owners['Payment discrepancy'].primary !== 'Finance'
  )
    throw Error('SERVICE_DENIED');
  const observe = async () => {
    const {
      employer,
      run,
      grant,
      original,
      prior,
      intermediate = [],
      latest,
    } = structuredClone(await read());
    if (employer !== access.employer) throw Error('SERVICE_DENIED');
    const first = compareLocalClose(run, grant, original);
    if (
      first.auth.employee !== access.employee.employeeId ||
      first.route !== 'FINANCE_DISPUTE' ||
      !('evidence' in first) ||
      !first.evidence
    )
      throw Error('POSTING_DISPUTE_REQUIRED');
    if (intermediate.length && latest === undefined) throw Error('FRESH_POSTING_REQUIRED');
    const reports = [first.evidence];
    function checked(input: unknown) {
      const result = compareLocalClose(run, grant, input);
      if (!('evidence' in result) || !result.evidence) throw Error('FRESH_POSTING_REQUIRED');
      return result;
    }
    let current: ReturnType<typeof checked> = first;
    for (const input of [...intermediate, ...(latest === undefined ? [] : [latest])]) {
      current = checked(input);
      if (
        !current.evidence ||
        reports.some((r) => r.source.toLowerCase() === current.evidence?.source.toLowerCase()) ||
        postingTimeKey(current.evidence.observedAt) <= postingTimeKey(reports.at(-1)!.observedAt)
      )
        throw Error('FRESH_POSTING_REQUIRED');
      reports.push(current.evidence);
    }
    if (!current.evidence || !current.lines) throw Error('FRESH_POSTING_REQUIRED');
    const earlier = prior === undefined ? undefined : checked(prior).evidence;
    if (
      prior !== undefined &&
      (!earlier ||
        reports.some((r) => r.source.toLowerCase() === earlier.source.toLowerCase()) ||
        postingTimeKey(earlier.observedAt) >= postingTimeKey(first.evidence.observedAt))
    )
      throw Error('INVALID_ORIGINAL_POSTING');

    // Carry forward an unchanged event only. Reversal and replacement are
    // distinct events. Replaying the original posting cannot clear a reversal.
    type Line = (typeof first.evidence.lines)[number];
    const events = new Map<string, Line>();
    const released = new Set<string>();
    const active = new Map<number, string>();
    const reversed = new Map<string, string>();
    const reversals: { line: number; originalCents: number | null }[] = [];
    const history = earlier ? [earlier, ...reports] : reports;
    // Check in both directions, including a later source reusing a past event.
    const sources = new Set(history.map((report) => report.source.toLowerCase()));
    const reserved = new Set(sources);
    // An amended report can repeat a milestone only with the same meaning.
    const milestones = new Map<string, string>();
    for (const report of history) {
      for (const [kind, entry] of [['import', report.epicImport], ['release', report.cashRelease]] as const) {
        if (!entry) continue;
        const id = entry.reference.toLowerCase();
        const key = JSON.stringify([kind, postingTimeKey(entry.at), 'status' in entry ? entry.status : null,
          kind === 'release' ? report.epicImport?.reference.toLowerCase() : null]);
        if ((milestones.has(id) && milestones.get(id) !== key) || sources.has(id))
          throw Error('REUSED_POSTING_EVENT');
        milestones.set(id, key);
        reserved.add(id);
      }
    }
    for (const report of history) {
      for (const line of report.lines) {
        if (!line.workqueue) continue;
        const queue = line.workqueue.toLowerCase();
        if (sources.has(queue) || milestones.has(queue)) throw Error('REUSED_POSTING_EVENT');
        reserved.add(queue);
      }
    }
    for (const report of history) {
      const incoming = new Map<string, Line>();
      for (const line of report.lines) {
        const id = line.event.toLowerCase();
        const existing = events.get(id);
        if (
          reserved.has(id) ||
          (line.reversalOf && reserved.has(line.reversalOf.toLowerCase())) ||
          incoming.has(id) ||
          reversed.has(id) ||
          (existing && (active.get(line.line) !== id || !isDeepStrictEqual(existing, line)))
        )
          throw Error('REUSED_POSTING_EVENT');
        if (report.cashRelease) released.add(id);
        incoming.set(id, line);
        if (!line.reversalOf || existing) continue;
        const target = line.reversalOf.toLowerCase();
        const original = events.get(target);
        if (
          report === earlier ||
          reversed.has(target) ||
          (original &&
            (active.get(line.line) !== target ||
              original.line !== line.line ||
              original.posted === 0 ||
              original.reversalOf))
        )
          throw Error('INVALID_ORIGINAL_POSTING');
        reversed.set(target, id);
        reversals.push({
          line: line.line,
          // A disputed amount is observable but cannot substantiate a reversal.
          originalCents:
            original && released.has(target) && !original.workqueue && line.line <= first.lines.length ? original.posted : null,
        });
      }
      for (const [id, line] of incoming) {
        if (reversed.has(id)) throw Error('REUSED_POSTING_EVENT');
        events.set(id, line);
        active.set(line.line, id);
      }
    }
    const source837 = run.claims.find((c) => c.id === first.auth.claim)?.submission?.source.sha256;
    if (!source837 || !/^[a-f0-9]{64}$/.test(source837)) throw Error('INVALID_SOURCE');
    // Preserve the original two-report digest format for existing cases.
    const fingerprints: string[] = [];
    const hash = (value: unknown) =>
      createHash('sha256').update(JSON.stringify(value)).digest('hex');
    let prefix = '';
    for (const [i, report] of reports.entries()) {
      const base = i < 2 ? [first.auth.version, first.evidence, report] : [prefix, report];
      prefix = hash(base);
      fingerprints.push(prefix);
      if (earlier) fingerprints.push(hash([prefix, earlier]));
    }
    const digest = fingerprints.at(-1)!;
    const { totals } = postingPosition(run, [{ grant, posting: current.evidence }]);
    const { billed, allowed, adjusted, paid, returned, outstanding } = totals;
    const entries = new Map(current.evidence.lines.map((item) => [item.line, item]));
    const services = current.lines.map(({ line, billed, allowed, adjustment, posted }) => {
      const entry = entries.get(line);
      return {
        line,
        billed,
        allowed,
        adjusted: adjustment!,
        posted,
        postedAdjustment: entry?.adjustment ?? null,
        workqueue: !!entry?.workqueue,
        reversed: !!entry?.reversalOf,
      };
    });
    return {
      claim: first.auth.claim,
      version: first.auth.version,
      document: first.evidence.document,
      signal: {
        employer,
        reason: 'Posting discrepancy' as const,
        source: [run.id, first.auth.claim, first.evidence.source].join('/'),
        opened: new Date(first.evidence.observedAt).toISOString(),
        resolved:
          current.route === 'FINANCE_SIGN_OFF' && reversals.every((r) => r.originalCents !== null),
        fingerprints,
        posting: {
          digest,
          ...(reversals.length && { reversals }),
          source837,
          source835: current.evidence.digest,
          stage: current.stage,
          billing: current.evidence.billing,
          lines: current.lines.filter((line) => !line.matched).map((line) => line.line),
          unlinked: current.unlinked.length,
          remitted: current.remitted,
          balances: { billed, allowed, adjusted, paid, returned, outstanding },
          services,
          posted: totals.posted,
        },
      },
    };
  };
  const monitor = serviceMonitor(desk, access, rules, async () => [(await observe()).signal]);

  async function prepareAudit(input: PostingAuditRequest, viewer: Monitor[1]['employee'], sessionActive?: () => Promise<boolean>) {
    if (!isDeepStrictEqual(viewer, access.employee)) throw Error('SERVICE_DENIED');
    const request = PostingAuditRequest.parse(input);
    if (request.employer !== access.employer || request.revision !== rules.revision)
      throw Error('SERVICE_CHANGED');
    const { signal, claim, version, document } = await desk.readSource(
      access,
      rules.employer,
      observe,
    );
    const [row] = await serviceMonitor(desk, access, rules, async () => [signal])();
    if (!row?.posting || row.clock.status !== 'Closed') throw Error('CLOSED_POSTING_REQUIRED');
    const { employer, key, revision, opened, queue } = row;
    const digest = row.posting.digest;
    if (
      request.employer !== employer ||
      request.key !== key ||
      request.revision !== revision ||
      request.count !== row.history.length ||
      request.digest !== digest ||
      request.source837 !== row.posting.source837 ||
      request.source835 !== row.posting.source835
    )
      throw Error('SERVICE_CHANGED');
    const result = await desk.apply(
      { employer, key, revision, opened, queue },
      rules,
      undefined,
      access,
      async () => {
        const { signal: fresh } = await desk.readSource(access, rules.employer, observe);
        return (
          fresh?.resolved === true &&
          fresh.posting?.digest === digest &&
          fresh.posting.source837 === request.source837 &&
          fresh.posting.source835 === request.source835
        );
      },
      {
        request,
        reversals: row.posting.reversals?.length ?? 0,
        claim,
        version,
        document,
      },
      sessionActive,
    );
    if (!('csv' in result)) throw Error('SERVICE_DENIED');
    return { request: result.request, csv: result.csv };
  }
  return Object.assign(monitor, {
    prepareAudit,
  });
}
