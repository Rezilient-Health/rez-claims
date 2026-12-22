import { z } from 'zod';

// Existing inspections keep their original A/B/C identifiers. New replies
// are identified by the server from the provider and normalized periods.
const ReplyVersion = z.string().regex(/^SYN-ROSTER-(?:[ABC]|[a-f0-9]{64})$/);
const Period = z.strictObject({start:z.iso.date(),end:z.iso.date()}).refine(p=>p.start<=p.end);
export const RosterPeriods = z.array(Period).min(1).max(3)
  .transform(rows=>rows.sort((a,b)=>a.start.localeCompare(b.start)||a.end.localeCompare(b.end)))
  .refine(rows=>new Set(rows.map(p=>p.start+'/'+p.end)).size===rows.length);
export const RosterStep = z.discriminatedUnion('step',[
  z.strictObject({step:z.literal('RECEIVED'), provider:z.string().regex(/^\d{10}$/),
    periods:RosterPeriods, method:z.enum(['CSV','MANUAL']), confirmed:z.literal(true)}),
  z.strictObject({step:z.literal('CHECKED'), version:ReplyVersion, confirmed:z.literal(true)}),
]);
export type RosterStep = z.infer<typeof RosterStep>;
export const RosterRecord = z.strictObject({
  version:ReplyVersion, step:z.enum(['RECEIVED','CHECKED']), confirmed:z.literal(true),
  method:z.enum(['CSV','MANUAL']).optional(),
  source:z.string().length(64), roster:z.uuid(), line:z.int().positive(), date:z.iso.date(),
  result:z.enum(['PENDING','RECHECK_PROVIDER','REQUEST_ROSTER','CONFLICT']),
  periods:RosterPeriods,
  instruction:z.string(), event:z.uuid(), employee:z.uuid().nullable(),
  provider:z.string().regex(/^\d{10}$/),
});
export type RosterRecord = z.infer<typeof RosterRecord>;
export const rosterNotes = {
  PENDING: 'Provider roster received. Benefits must inspect the dated response.',
  RECHECK_PROVIDER: 'One active entry found. Request a provider recheck before releasing the hold.',
  REQUEST_ROSTER: 'No active entry found. Request a corrected roster for the service date.',
  CONFLICT: 'Overlapping entries found. Benefits must clarify the authoritative entry.',
};

export function rosterOutcome(periods: RosterRecord['periods'], date: string) {
  const active = periods.filter(p => p.start <= date && date <= p.end).length;
  return active > 1 ? 'CONFLICT' : active === 1 ? 'RECHECK_PROVIDER' : 'REQUEST_ROSTER';
}

// Transfers stay within one referral. Returned findings remain available for
// audit and duplicate detection but cannot satisfy a later request.
type RoutingUpdate = { revision: number; action: string };
export function activeRosterUpdate<T extends RoutingUpdate & { roster_record?: unknown }>(
  updates: readonly T[],
) {
  const boundary = updates.reduce((n, u) =>
    u.action === 'ESCALATE' || u.action === 'RETURN' ? Math.max(n, u.revision) : n, -1);
  return updates.reduce<T | undefined>((latest, u) =>
    u.roster_record && u.revision > (latest?.revision ?? boundary) ? u : latest, undefined);
}

export const RosterWork = z.enum([
  'PENDING', 'RECHECK_PROVIDER', 'REQUEST_ROSTER', 'CONFLICT', 'NEW_RESPONSE', 'RETURNED',
]);
export function rosterWork(
  updates: readonly (RoutingUpdate & { roster_record?: { result: RosterRecord['result'] } | null })[],
  owner: string | null,
  escalated: boolean,
): z.infer<typeof RosterWork> | undefined {
  const active = activeRosterUpdate(updates);
  if (escalated && owner === 'BENEFITS') {
    return active?.roster_record?.result ??
      (updates.some(u => u.roster_record) ? 'NEW_RESPONSE' : undefined);
  }
  if (escalated || owner !== 'REVIEWER') return;
  const routing = updates.filter(u => ['RETURN', 'ASSIGN', 'ESCALATE'].includes(u.action))
    .sort((a,b) => b.revision - a.revision);
  const returned = routing[0];
  if (returned?.action !== 'RETURN') return;
  const prior = activeRosterUpdate(updates.filter(u => u.revision < returned.revision));
  if (prior?.roster_record?.result === 'RECHECK_PROVIDER') return 'RETURNED';
}
