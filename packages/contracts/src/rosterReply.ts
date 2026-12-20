import { z } from 'zod';

// Immutable synthetic replies, scoped to the original missing-provider fixture.
// Never reuse these version identifiers for different evidence.
export const replies = {
  'SYN-ROSTER-A': ['2026-12-31'],
  'SYN-ROSTER-B': ['2026-03-31'],
  'SYN-ROSTER-C': ['2026-10-31','2026-12-31'],
} as const;
export const ReplyVersion = z.enum(['SYN-ROSTER-A','SYN-ROSTER-B','SYN-ROSTER-C']);
export const RosterStep = z.strictObject({
  version: ReplyVersion, step:z.enum(['RECEIVED','CHECKED']), confirmed:z.literal(true),
});
export type RosterStep = z.infer<typeof RosterStep>;
export const RosterRecord = RosterStep.extend({
  source:z.string().length(64), roster:z.uuid(), line:z.int().positive(), date:z.iso.date(),
  result:z.enum(['PENDING','RECHECK_PROVIDER','REQUEST_ROSTER','CONFLICT']),
  periods:z.array(z.strictObject({start:z.iso.date(),end:z.iso.date()})),
  instruction:z.string(), event:z.uuid(), employee:z.uuid().nullable(),
  provider:z.literal('1234567893'),
});
export type RosterRecord = z.infer<typeof RosterRecord>;
export const rosterNotes = {
  PENDING: 'Simulated provider roster received. Benefits must inspect the dated response.',
  RECHECK_PROVIDER: 'One active entry found. Request a provider recheck before releasing the hold.',
  REQUEST_ROSTER: 'No active entry found. Request a corrected roster for the service date.',
  CONFLICT: 'Overlapping entries found. Benefits must clarify the authoritative entry.',
};

export function rosterOutcome(periods: RosterRecord['periods'], date: string) {
  const active = periods.filter(p => p.start <= date && date <= p.end).length;
  return active > 1 ? 'CONFLICT' : active === 1 ? 'RECHECK_PROVIDER' : 'REQUEST_ROSTER';
}
