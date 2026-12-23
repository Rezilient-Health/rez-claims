import { isDeepStrictEqual } from 'node:util';
import { createHash } from 'node:crypto';
import {
  ServiceBoard,
  ServiceCommand,
  ServicePolicy,
  serviceChoices,
  Alerts,
  type ServiceCase,
  type VerifiedEmployee,
} from '@rez-claims/contracts';
import { createServiceDesk } from './serviceDesk.js';

type Grant = { employee: VerifiedEmployee; team: ServiceBoard[number]['team']; employer: string };
type Observation = {
  employer: string;
  source: string;
  reason: ServiceBoard[number]['reason'];
  opened: string;
  resolved: boolean;
  fingerprints?: string[];
  alert?: ServiceBoard[number]['alert'];
  feed?: ServiceBoard[number]['feed'];
  posting?: ServiceBoard[number]['posting'];
};
// A dated manifest from the host must identify exactly which feed was expected.
export function missedFeed(
  expected: { employer: string; source: string; due: string },
  received: readonly { employer: string; source: string; verified: boolean }[],
  now: number,
): Observation | undefined {
  if (
    !/^SYN-[A-Z0-9-]{1,40}$/.test(expected.source) ||
    !Number.isFinite(now) ||
    !Number.isFinite(Date.parse(expected.due)) ||
    new Date(expected.due).toISOString() !== expected.due
  )
    throw Error('INVALID_MANIFEST');
  if (Date.parse(expected.due) > now) return;
  const matches = received.filter(
    (r) => r.employer === expected.employer && r.source === expected.source,
  );
  const verified = matches.filter(r => r.verified === true).length;
  const digest = createHash('sha256')
    .update(JSON.stringify([expected.employer, expected.source, expected.due, matches.length, verified]))
    .digest('hex');
  return {
    employer: expected.employer,
    source: expected.source,
    feed: { matches: matches.length, verified, digest },
    reason: 'Missing feed',
    opened: expected.due,
    resolved: matches.length === 1 && verified === 1,
  };
}
export function monitorAlert(employer: string, input: Alerts['rows'][number]): Observation {
  const row = Alerts.shape.rows.element.parse(input);
  const { team, responseProblem, missingAcceptance, missingApproval, sourceHold } = row;
  return {
    employer,
    source: [row.batch, row.claim, row.kind].join('/'),
    opened: new Date(row.since).toISOString(),
    reason: row.kind,
    resolved: false,
    alert: {
      team,
      responseProblem,
      missingAcceptance,
      missingApproval,
      sourceHold,
      ...(row.job && { job: row.job }),
      ...(row.missingActors && { missingActors: true as const }),
      digest: createHash('sha256').update(JSON.stringify(row)).digest('hex'),
    },
  };
}

function queueFor(signal: Observation): ServiceCase['queue'] {
  if (signal.reason === 'Missing feed') return 'Failed file';
  if (signal.reason === 'Posting discrepancy') return 'Payment discrepancy';
  if (!signal.alert) throw Error('INVALID_SOURCE');
  if (signal.reason === 'Response overdue' || signal.reason === '835 confirmation overdue')
    return 'External follow-up';
  if (
    signal.reason === 'Delivery overdue' ||
    signal.reason === 'Pickup failed' ||
    signal.reason === 'Response failed'
  )
    return 'Failed file';
  return signal.alert.team === 'Finance' ? 'Payment discrepancy' : signal.alert.team;
}

// Source reconciliations remain visible after the alert disappears. Absence from a page
// never constitutes resolution. The host supplies only evidence for this employer.
export function serviceMonitor(
  desk: ReturnType<typeof createServiceDesk>,
  assignment: Grant,
  policy: ServicePolicy,
  read: () => Promise<Observation[]>,
) {
  const grant = structuredClone(assignment);
  const monitor = async (input?: ServiceCommand, sessionActive?: () => Promise<boolean>) => {
    const change = input && ServiceCommand.parse(input);
    const rules = ServicePolicy.parse(policy);
    if (grant.employer !== rules.employer) throw Error('SERVICE_DENIED');
    if (change && (change.revision !== rules.revision || change.employer !== rules.employer))
      throw Error('SERVICE_CHANGED');
    const load = () => desk.readSource(grant, rules.employer, read);
    const items = new Map<string, { item: ServiceCase; signal: Observation }>();
    for (const signal of structuredClone(await load())) {
      if (signal.employer !== grant.employer) throw Error('SERVICE_DENIED');
      const { source, reason, opened } = signal;
      if (!source || typeof signal.resolved !== 'boolean') throw Error('INVALID_SOURCE');
      const key =
        'SYN-' +
        createHash('sha256')
          .update(JSON.stringify([grant.employer, source, reason, opened]))
          .digest('hex')
          .slice(0, 32)
          .toUpperCase();
      const queue = queueFor(signal);
      if (
        !!signal.posting !== (reason === 'Posting discrepancy') ||
        (signal.posting && (grant.team !== 'Finance' || grant.employee.role !== 'finance'))
      )
        throw Error('SERVICE_DENIED');
      if (items.has(key)) throw Error('DUPLICATE_SOURCE');
      items.set(key, {
        item: { employer: rules.employer, revision: rules.revision, key, queue, opened },
        signal,
      });
    }
    if (change && !items.has(change.key)) throw Error('SERVICE_CHANGED');
    const board: ServiceBoard = [];
    const visible = [...items.values()].filter(({ item }) => {
      if (change && item.key !== change.key) return false;
      const owners = rules.owners[item.queue];
      if (grant.team !== owners.primary && grant.team !== owners.backup) {
        if (change) throw Error('SERVICE_DENIED');
        return false;
      }
      return true;
    });
    const snapshots = await desk.inspect(
      visible.map((v) => v.item),
      rules,
      grant,
    );
    for (const { item, signal } of visible) {
      const { clock, history } = snapshots.get(item.key)!;
      const raw = {
        ...item,
        team: grant.team,
        reference:
          signal.reason === 'Missing feed'
            ? signal.source
            : 'SYN-' +
              signal.source
                .split('/')
                .slice(0, 2)
                .filter(Boolean)
                .map((v) => v.slice(0, 8).toUpperCase())
                .join('-'),
        reason: signal.reason,
        ...(signal.feed && { feed: signal.feed }),
        ...(signal.alert && { alert: signal.alert }),
        ...(signal.posting && { posting: signal.posting }),
        resolved: signal.resolved,
        clock,
        history: history.map(({ sequence, at, role, step, evidence, confirmed, alertDigest }) => ({
          ...(alertDigest && { alertDigest }),
          sequence,
          at,
          role,
          step,
          evidence,
          confirmed,
        })),
      };
      const row = ServiceBoard.parse([raw])[0]!;
      const digest = signal.feed?.digest ?? signal.alert?.digest;
      // Pre-count feed closures retain their history only while the source
      // still verifies recovery. Never attach a new digest to an old action.
      const legacyFeed = signal.feed && !history.at(-1)?.alertDigest;
      if (
        clock.status === 'Closed' &&
        (!signal.resolved ||
          history.at(-1)?.postingDigest !== signal.posting?.digest ||
          (!legacyFeed && history.at(-1)?.alertDigest !== digest))
      )
        throw Error('RECOVERY_DISPUTED');
      if (signal.fingerprints) {
        let index = 0;
        for (const event of history) {
          if (!event.postingDigest) throw Error('POSTING_HISTORY_CHANGED');
          index = signal.fingerprints.indexOf(event.postingDigest, index);
          if (index < 0) throw Error('POSTING_HISTORY_CHANGED');
        }
      }
      // A source recovered before the first action never opened an assignment.
      // Reject stale writes to the same rows omitted from the read model.
      if (!history.length && signal.resolved) {
        if (change) throw Error('SERVICE_CHANGED');
        continue;
      }
      if (change) {
        if (
          change.alertDigest !== digest ||
          change.postingDigest !== signal.posting?.digest ||
          !serviceChoices(row).includes(change.step)
        )
          throw Error('SERVICE_CHANGED');
        await desk.apply(item, rules, change, grant, async () => {
          const current = (await load()).filter(
            (r) =>
              r.employer === grant.employer &&
              r.opened === signal.opened &&
              r.reason === signal.reason &&
              r.source === signal.source,
          );
          return (
            current.length === 1 &&
            isDeepStrictEqual(current[0], signal)
          );
        }, undefined, sessionActive);
        return [];
      }
      board.push(row);
    }
    return ServiceBoard.parse(
      board.sort(
        (a, b) =>
          Number(a.clock.status === 'Closed') - Number(b.clock.status === 'Closed') ||
          a.opened.localeCompare(b.opened),
      ),
    );
  };
  return Object.assign(monitor, {
    acceptsViewer: (viewer: VerifiedEmployee) => isDeepStrictEqual(viewer, grant.employee),
  });
}
