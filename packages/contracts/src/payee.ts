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

// Single fictional destination for the local bank only. Never a directory fallback.
export const localFundingExample = {
  employer: 'WakeMed',
  administrator: 'Rezilient',
  payee: 'SYN-PROVIDER',
} as const;

// Trusted Finance evidence only. No destination account or routing details.
export const PayeeEnrollment = z.strictObject({
  scope: PayeeScope,
  mapping: id,
  payee: id,
  revision: id,
  status: z.enum(['pending', 'approved', 'revoked']),
  start: z.iso.date(),
  end: z.iso.date(),
  preparedBy: z.uuid(),
  decision: z
    .strictObject({
      reviewer: z.uuid(),
      role: z.literal('finance'),
      revision: id,
      confirmed: z.literal(true),
      evidence: id,
    })
    .optional(),
});

const confirmation = {
  base: z.int().nonnegative(),
  confirmed: z.literal(true),
  evidence: id,
  revision: id,
};
export const EnrollmentCommand = z.discriminatedUnion('step', [
  z.strictObject({
    ...confirmation,
    step: z.literal('prepare'),
    start: z.iso.date(),
    end: z.iso.date(),
  }),
  z.strictObject({ ...confirmation, step: z.literal('approve') }),
  z.strictObject({ ...confirmation, step: z.literal('revoke') }),
]);
export type EnrollmentCommand = z.infer<typeof EnrollmentCommand>;
export type PayeeEnrollment = z.infer<typeof PayeeEnrollment>;
