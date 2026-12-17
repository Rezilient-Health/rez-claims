import { z } from 'zod';
import type { Operator } from './operations.js';
const group = z.enum(['SYN-A', 'SYN-B']);
const audience = z.enum(['employer', 'carrier']);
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
const totals = z.strictObject({
  ...amounts,
  people: value,
  encounters: value,
  claims: value,
  discount: value,
  savings: z.int().nullable(),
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
  group,
  totals,
  bySite: z.array(z.strictObject({ site: key, system: key, totals })),
  ledgerNet: z.int(),
};
export const ReportResult = z.discriminatedUnion('audience', [
  z.strictObject({ ...summary, audience: z.literal('employer') }),
  z.strictObject({ ...summary, audience: z.literal('carrier'), detail: z.array(ReportLine) }),
]);
export type ReportResult = z.infer<typeof ReportResult>;
