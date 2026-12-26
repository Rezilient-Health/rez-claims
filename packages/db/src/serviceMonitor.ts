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
type FeedSlot = { employer: string; source: string; due: string };
type FeedReceipt = FeedSlot & { receipt: string; digest: string; verified: boolean };

function validSlot(slot: FeedSlot) {
  const reference = (v: string) => typeof v === 'string' && /^SYN-[A-Z0-9-]{1,40}$/.test(v);
  return reference(slot.employer) && reference(slot.source) && typeof slot.due === 'string' &&
    Number.isFinite(Date.parse(slot.due)) && new Date(slot.due).toISOString() === slot.due;
}

const slotKey = (slot: FeedSlot) => JSON.stringify([slot.source, slot.due]);
const fingerprint = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

// Read the employer's full receipt history in one snapshot, including slots
// outside the current worklist. A receipt can establish only one delivery.
export function monitorFeeds(
  employer: string, manifest: readonly FeedSlot[], received: readonly FeedReceipt[], now: number,
): Observation[] {
  const slots = new Map<string, FeedReceipt[]>();
  if (!Number.isFinite(now)) throw Error('INVALID_MANIFEST');
  for (const slot of manifest) {
    if (!validSlot(slot) || slot.employer !== employer || slots.has(slotKey(slot)))
      throw Error('INVALID_MANIFEST');
    slots.set(slotKey(slot), []);
  }

  const uses = new Map<string, FeedReceipt[]>();
  for (const row of received) {
    if (row.employer !== employer) continue;
    if (!validSlot(row) || typeof row.receipt !== 'string' ||
        !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(row.receipt) ||
        typeof row.digest !== 'string' || !/^[a-f0-9]{64}$/.test(row.digest) ||
        typeof row.verified !== 'boolean') throw Error('INVALID_RECEIPT');
    slots.get(slotKey(row))?.push(row);
    const entries = uses.get(row.receipt) ?? [];
    entries.push(row);
    uses.set(row.receipt, entries);
  }
  const conflicts = new Map<string, string>();
  for (const [id, entries] of uses) {
    if (entries.some(row => slotKey(row) !== slotKey(entries[0]!))) {
      conflicts.set(id, fingerprint(entries.map(row =>
        JSON.stringify([row.source, row.due, row.digest, row.verified])).sort()));
    }
  }
  return manifest.filter(slot => Date.parse(slot.due) <= now).map(({source, due}) => {
    const matches = slots.get(slotKey({employer, source, due}))!;
    const verified = matches.filter(row => row.verified).length;
    const reused = matches.some(row => conflicts.has(row.receipt));
    // Preserve earlier digests exactly unless a receipt crosses delivery slots.
    const evidence = matches.map(row => {
      const conflict = conflicts.get(row.receipt);
      return JSON.stringify([row.receipt, row.digest, row.verified, ...(conflict ? [conflict] : [])]);
    }).sort();
    return {
      employer, source, reason: 'Missing feed', opened: due,
      feed: { matches: matches.length, verified, digest: fingerprint([employer, source, due, evidence]),
        ...(reused && { reused: true as const }) },
      resolved: !reused && matches.length === 1 && verified === 1,
    };
  });
}

export function missedFeed(expected: FeedSlot, received: readonly FeedReceipt[], now: number) {
  return monitorFeeds(expected.employer, [expected], received, now)[0];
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
