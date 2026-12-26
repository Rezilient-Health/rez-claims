import { isDeepStrictEqual } from 'node:util';
import { createHash } from 'node:crypto';
import {
  ServiceBoard,
  ServiceCommand,
  ServicePolicy,
  serviceChoices,
  serviceQueue,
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
  received: readonly { employer: string; source: string; due: string; receipt: string; digest: string; verified: boolean }[],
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
  // Due identifies the manifest slot, independent of actual arrival time.
  const matches = received.filter((r) => {
    if (r.employer !== expected.employer || r.source !== expected.source) return false;
    if (typeof r.due !== 'string' || !Number.isFinite(Date.parse(r.due)) ||
        new Date(r.due).toISOString() !== r.due) throw Error('INVALID_RECEIPT');
    if (r.due !== expected.due) return false;
    if (
      typeof r.receipt !== 'string' ||
      !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(r.receipt) ||
      typeof r.digest !== 'string' || !/^[a-f0-9]{64}$/.test(r.digest) ||
      typeof r.verified !== 'boolean'
    ) throw Error('INVALID_RECEIPT');
    return true;
  });
  const verified = matches.filter(r => r.verified).length;
  // Sorting preserves duplicates while ignoring storage read order.
  const evidence = matches.map(r => JSON.stringify([r.receipt, r.digest, r.verified])).sort();
  const digest = createHash('sha256')
    .update(JSON.stringify([expected.employer, expected.source, expected.due, evidence]))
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
      ...(row.delivery && { delivery: row.delivery }),
      ...(row.job && { job: row.job }),
      ...(row.missingActors && { missingActors: true as const }),
      digest: createHash('sha256').update(JSON.stringify(row)).digest('hex'),
    },
  };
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
      const queue = serviceQueue(signal.reason, signal.alert?.team);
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
        initialOwners: rules.owners[item.queue],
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
        history: history.map(({ sequence, at, role, step, evidence, confirmed, alertDigest, postingDigest }) => ({
          ...(postingDigest && { postingDigest }),
          ...(alertDigest && { alertDigest }),
          sequence,
          at,
          role,
          step,
          evidence,
          confirmed,
        })),
      };
      const digest = signal.feed?.digest ?? signal.alert?.digest;
      if (
        clock.status === 'Closed' &&
        (!signal.resolved ||
          history.at(-1)?.postingDigest !== signal.posting?.digest ||
          history.at(-1)?.alertDigest !== digest)
      )
        throw Error('RECOVERY_DISPUTED');
      const row = ServiceBoard.parse([raw])[0]!;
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
