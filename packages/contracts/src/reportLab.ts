import { z } from 'zod';
import type { Operator } from './operations.js';
const group = z.enum(['SYN-A', 'SYN-B']);
const audience = z.enum(['employer', 'carrier', 'stop-loss']);
export const ReportRequest = z
  .strictObject({
    group,
    audience,
    from: z.iso.date(),
    through: z.iso.date(),
    basis: z.enum(['service', 'payment']),
    site: z.enum(['all', 'north', 'south']),
  })
  .refine((q) => q.from <= q.through);
export type ReportRequest = z.infer<typeof ReportRequest>;

// Test grants only. No organization accounts or partner authentication.
export function mayPreviewReport(role: Operator, q: Pick<ReportRequest, 'audience' | 'group'>) {
  // Separate recipient-purpose grant. Only the fictional A plan has a stop-loss review.
  if (q.audience === 'stop-loss')
    return q.group === 'SYN-A' && ['sandbox', 'admin', 'finance'].includes(role);
  return (
    role === 'sandbox' ||
    role === 'admin' ||
    (q.group === 'SYN-A' &&
      ((role === 'observer' && q.audience === 'employer') ||
        (role === 'finance' && q.audience === 'carrier')))
  );
}
const value = z.int().nonnegative();
const key = z.string().regex(/^SYN-[A-Z0-9-]+$/);
const amounts = {
  lines: value,
  billed: value,
  allowed: value,
  member: value,
  liability: value,
  gross: value,
  returned: value,
  net: z.int(),
};
const totals = z
  .strictObject({
    ...amounts,
    people: value,
    encounters: value,
    claims: value,
    discount: value,
    benchmarkClaims: value,
    benchmarkCents: value.nullable(),
    savings: z.int().nullable(),
  })
  .refine((t) => {
    if (t.benchmarkClaims > t.claims || t.discount !== t.billed - t.allowed) return false;
    if (!t.claims || t.benchmarkClaims !== t.claims)
      return t.benchmarkCents === null && t.savings === null;
    return t.benchmarkCents !== null && t.savings === t.benchmarkCents - t.allowed;
  });
export const ReportLine = z.strictObject({
  ...amounts,
  person: key,
  claim: key,
  encounter: key,
  service: z.iso.date(),
  payment: z.iso.date().nullable(),
  returnDate: z.iso.date().nullable(),
  site: key,
  system: key,
});
export type ReportLine = z.infer<typeof ReportLine>;
const summary = {
  benchmarkSource: z.literal('SYN-REFERENCE-2026'),
  basis: ReportRequest.shape.basis,
  site: ReportRequest.shape.site,
  from: ReportRequest.shape.from,
  through: ReportRequest.shape.through,
  group,
  totals,
  bySite: z.array(z.strictObject({ site: key, system: key, totals })),
  ledgerNet: z.int(),
};
export const ReportResult = z.discriminatedUnion('audience', [
  z.strictObject({ ...summary, audience: z.literal('employer') }),
  z
    .strictObject({
      ...summary,
      group: z.literal('SYN-A'),
      audience: z.literal('stop-loss'),
      participants: z.array(
        z.strictObject({ person: key, claims: value.positive(), liability: value, net: value }),
      ),
    })
    .refine(
      (r) =>
        new Set(r.participants.map((p) => p.person)).size === r.participants.length &&
        r.participants.length === r.totals.people &&
        r.participants.every((p) => p.net <= p.liability) &&
        (['claims', 'liability', 'net'] as const).every(
          (k) => r.participants.reduce((sum, p) => sum + p[k], 0) === r.totals[k],
        ) &&
        r.ledgerNet === r.totals.net,
    ),
  z.strictObject({ ...summary, audience: z.literal('carrier'), detail: z.array(ReportLine) }),
]);
export type ReportResult = z.infer<typeof ReportResult>;
