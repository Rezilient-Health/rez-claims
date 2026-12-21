import { isDeepStrictEqual } from 'node:util';
import { createHash } from 'node:crypto';
import { compareLocalClose, type LocalRuns, type ServicePolicy } from '@rez-claims/contracts';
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
  const observe: Monitor[3] = async () => {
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
    const digest = createHash('sha256')
      .update(JSON.stringify([first.auth.version, first.evidence, current.evidence]))
      .digest('hex');
    return [
      {
        employer,
        reason: 'Posting discrepancy',
        source: [run.id, first.auth.claim, first.evidence.source].join('/'),
        opened: new Date(first.evidence.observedAt).toISOString(),
        resolved: current.route === 'FINANCE_SIGN_OFF',
        posting: {
          digest,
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
    ];
  };
  const monitor = serviceMonitor(desk, access, rules, observe);

  // Internal preparation only. The service-monitor HTTP route exposes only the board.
  async function prepareAudit(confirmed: boolean) {
    if (confirmed !== true) throw Error('SERVICE_DENIED');
    const [row] = await monitor();
    if (!row?.posting || row.clock.status !== 'Closed') throw Error('CLOSED_POSTING_REQUIRED');
    const { employer, key, revision, opened, queue } = row;
    const digest = row.posting.digest;
    const result = await desk.apply(
      { employer, key, revision, opened, queue },
      rules,
      undefined,
      access,
      async () => {
        const [fresh] = await observe();
        return fresh?.resolved === true && fresh.posting?.digest === digest;
      },
      { confirmed: true, count: row.history.length, digest },
    );
    if (!('csv' in result)) throw Error('SERVICE_DENIED');
    return { request: result.request, csv: result.csv };
  }
  return Object.assign(monitor, { prepareAudit });
}
