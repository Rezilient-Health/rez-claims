import { isDeepStrictEqual } from 'node:util';
import { createHash } from 'node:crypto';
import {
  PostingAuditRequest,
  compareLocalClose,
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
    const { employer, run, grant, original, latest } = await read();
    if (employer !== access.employer) throw Error('SERVICE_DENIED');
    const first = compareLocalClose(run, grant, original);
    if (
      first.auth.employee !== access.employee.employeeId ||
      first.route !== 'FINANCE_DISPUTE' ||
      !('evidence' in first) ||
      !first.evidence
    )
      throw Error('POSTING_DISPUTE_REQUIRED');
    const current = latest === undefined ? first : compareLocalClose(run, grant, latest);
    if (
      !('evidence' in current) ||
      !current.evidence ||
      (latest !== undefined &&
        (current.evidence.source === first.evidence.source ||
          Date.parse(current.evidence.observedAt) <= Date.parse(first.evidence.observedAt)))
    )
      throw Error('FRESH_POSTING_REQUIRED');
    // An unchanged service can carry forward. A changed posting needs its own event.
    const events = new Map(first.evidence.lines.map((line) => [line.event, line]));
    for (const line of current.evidence.lines) {
      const prior = events.get(line.event);
      if (prior && !isDeepStrictEqual(line, prior)) throw Error('REUSED_POSTING_EVENT');
    }
    const source837 = run.claims.find((c) => c.id === first.auth.claim)?.submission?.source.sha256;
    if (!source837 || !/^[a-f0-9]{64}$/.test(source837)) throw Error('INVALID_SOURCE');
    const digest = createHash('sha256')
      .update(JSON.stringify([first.auth.version, first.evidence, current.evidence]))
      .digest('hex');
    return {
      claim: first.auth.claim,
      version: first.auth.version,
      document: first.evidence.document,
      signal: {
        employer,
        reason: 'Posting discrepancy' as const,
        source: [run.id, first.auth.claim, first.evidence.source].join('/'),
        opened: new Date(first.evidence.observedAt).toISOString(),
        resolved: current.route === 'FINANCE_SIGN_OFF',
        posting: {
          digest,
          source837,
          source835: current.evidence.digest,
          billing: current.evidence.billing,
          lines: current.lines.filter((line) => !line.matched).map((line) => line.line),
          unlinked: current.unlinked.length,
          remitted: current.remitted,
          posted:
            current.unlinked.length || current.lines.some((l) => l.posted === null)
              ? null
              : current.lines.reduce((sum, l) => sum + l.posted!, 0),
        },
      },
    };
  };
  const monitor = serviceMonitor(desk, access, rules, async () => [(await observe()).signal]);

  async function prepareAudit(input: PostingAuditRequest, viewer: Monitor[1]['employee']) {
    if (!isDeepStrictEqual(viewer, access.employee)) throw Error('SERVICE_DENIED');
    const request = PostingAuditRequest.parse(input);
    const { signal, claim, version, document } = await observe();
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
        const { signal: fresh } = await observe();
        return (
          fresh?.resolved === true &&
          fresh.posting?.digest === digest &&
          fresh.posting.source837 === request.source837 &&
          fresh.posting.source835 === request.source835
        );
      },
      {
        request,
        claim,
        version,
        document,
      },
    );
    if (!('csv' in result)) throw Error('SERVICE_DENIED');
    return { request: result.request, csv: result.csv };
  }
  return Object.assign(monitor, {
    prepareAudit,
    acceptsViewer: (viewer: Monitor[1]['employee']) => isDeepStrictEqual(viewer, access.employee),
  });
}
