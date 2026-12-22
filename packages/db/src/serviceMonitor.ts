import { createHash } from 'node:crypto';
import {
  ServiceBoard,
  ServiceCommand,
  ServicePolicy,
  serviceChoices,
  type Alerts,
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
  return {
    ...expected,
    reason: 'Missing feed',
    opened: expected.due,
    resolved: matches.length === 1 && matches[0]!.verified === true,
  };
}
export function monitorAlert(
  employer: string,
  row: Alerts['rows'][number],
): Observation | undefined {
  switch (row.kind) {
    case 'Job stalled':
    case 'Dead letter':
    case 'Funding wait':
    case 'Reconciliation overdue':
    case 'Response overdue':
    case 'Bank mismatch':
      return {
        employer,
        source: [row.batch, row.claim, row.kind].join('/'),
        opened: row.since,
        reason: row.kind,
        resolved: false,
      };
  }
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
  return async (input?: ServiceCommand) => {
    const change = input && ServiceCommand.parse(input);
    const rules = ServicePolicy.parse(policy);
    if (grant.employer !== rules.employer) throw Error('SERVICE_DENIED');
    const items = new Map<string, { item: ServiceCase; signal: Observation }>();
    for (const signal of structuredClone(await read())) {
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
      const queue =
        reason === 'Missing feed'
          ? 'Failed file'
          : reason === 'Response overdue'
            ? 'External follow-up'
            : reason === 'Dead letter' || reason === 'Job stalled'
              ? 'Engineering'
              : 'Payment discrepancy';
      if (items.has(key)) throw Error('DUPLICATE_SOURCE');
      items.set(key, {
        item: { employer: rules.employer, revision: rules.revision, key, queue, opened },
        signal,
      });
    }
    if (
      change &&
      (!items.has(change.key) ||
        change.revision !== rules.revision ||
        change.employer !== rules.employer)
    )
      throw Error('SERVICE_CHANGED');
    const board: ServiceBoard = [];
    for (const { item, signal } of items.values()) {
      if (change && item.key !== change.key) continue;
      const owners = rules.owners[item.queue];
      if (grant.team !== owners.primary && grant.team !== owners.backup) {
        if (change) throw Error('SERVICE_DENIED');
        continue;
      }
      const { clock, history } = await desk.apply(item, rules, undefined, grant);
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
        ...(signal.posting && { posting: signal.posting }),
        resolved: signal.resolved,
        clock,
        history: history.map(({ sequence, at, role, step, evidence, confirmed }) => ({
          sequence,
          at,
          role,
          step,
          evidence,
          confirmed,
        })),
      };
      const row = ServiceBoard.parse([raw])[0]!;
      if (
        clock.status === 'Closed' &&
        (!signal.resolved || history.at(-1)?.postingDigest !== signal.posting?.digest)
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
      if (change) {
        if (
          change.postingDigest !== signal.posting?.digest ||
          !serviceChoices(row).includes(change.step)
        )
          throw Error('SERVICE_CHANGED');
        await desk.apply(item, rules, change, grant, async () => {
          const current = (await read()).filter(
            (r) =>
              r.employer === grant.employer &&
              r.opened === signal.opened &&
              r.reason === signal.reason &&
              r.source === signal.source,
          );
          return (
            current.length === 1 &&
            current[0]!.resolved === signal.resolved &&
            current[0]!.posting?.digest === signal.posting?.digest
          );
        });
        return [];
      }
      if (!history.length && signal.resolved) continue;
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
}
