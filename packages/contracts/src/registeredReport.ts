import { z } from 'zod';
const cents = z.int().nonnegative();
const totals = z.strictObject({
  claims: cents,
  people: cents,
  lines: cents,
  billed: cents,
  approved: cents,
  billedDifference: cents,
  settled: cents,
  returned: cents,
  net: cents,
  outstanding: cents,
});
const key = z.string().regex(/^SYN-[A-Z0-9][A-Z0-9-]{0,30}$/);
export const RegisteredDownload = z.strictObject({ batch: z.uuid(), group: key.optional() });
export const RegisteredReport = z.strictObject({
  batch: z.uuid(),
  totals,
  excluded: cents,
  ledgerNet: cents,
  groups: z.array(z.strictObject({ group: key, plan: key, totals })),
  unresolved: z.array(
    z.strictObject({
      reason: z.enum([
        'Missing identity',
        'No coverage',
        'Overlapping coverage',
        'Group or plan changed',
      ]),
      totals,
    }),
  ),
});
export type RegisteredReport = z.infer<typeof RegisteredReport>;
