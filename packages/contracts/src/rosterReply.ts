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
