import { z } from 'zod';

const id = z.string().regex(/^SYN-[A-Z0-9-]{1,40}$/);
export const PayeeScope = z.strictObject({
  organization: id,
  group: id,
  contract: id,
  plan: id,
  location: id,
  revision: id,
  enabled: z.literal(true),
});
export const PayeeDirectory = z
  .strictObject({
    scope: PayeeScope,
    rows: z.array(
      z
        .strictObject({
          form: z.enum(['837P', '837I']),
          billingNpi: z.string().regex(/^\d{10}$/),
          tin: z.string().regex(/^\d{9}$/),
          payee: id,
          mapping: id,
          start: z.iso.date(),
          end: z.iso.date(),
          status: z.enum(['approved', 'pending', 'revoked']),
          approvalRevision: id.optional(),
        })
        .refine((r) => r.start <= r.end),
    ),
  })
  .refine((d) => new Set(d.rows.map((r) => r.mapping)).size === d.rows.length);
