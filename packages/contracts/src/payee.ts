import { RouteComparison } from './employers.js';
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
  destination: 'SYN-LOCAL-BANK',
  runLimitCents: 500000,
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

// Managed test host pins eligible receipt ordinals independently of the directory.
// The browser can select only the exact reviewed task and displayed evidence.
export const FinanceHost = z
  .strictObject({
    directory: PayeeDirectory,
    assignments: z
      .array(
        z.strictObject({
          receipt: z.uuid(),
          ordinal: z.int().positive(),
          scope: PayeeScope,
          route: RouteComparison.optional(),
        }),
      )
      .min(1)
      .max(50),
  })
  .refine(
    (v) =>
      new Set(v.assignments.map((a) => a.receipt + '/' + a.ordinal)).size === v.assignments.length,
  );
export type FinanceHost = z.infer<typeof FinanceHost>;
const digest = z.string().regex(/^[a-f0-9]{64}$/);
export const PayeeReviewCommand = z.strictObject({
  task: z.uuid(),
  fingerprint: digest,
  command: EnrollmentCommand,
});
export type PayeeReviewCommand = z.infer<typeof PayeeReviewCommand>;
export const StoredEnrollment = z.strictObject({
  command: EnrollmentCommand,
  record: PayeeEnrollment,
  fingerprint: digest,
  context: PayeeReviewCommand.omit({ command: true }).optional(),
});
export const PayeeReviews = z.array(
  z.strictObject({
    task: z.uuid(),
    fingerprint: digest,
    ordinal: z.int().positive(),
    form: z.enum(['837P', '837I']),
    scope: PayeeScope,
    enrollmentAsOf: z.iso.date(),
    from: z.iso.date().nullable(),
    through: z.iso.date().nullable(),
    reason: z.enum([
      'Payee lookup disabled',
      'Verify directory scope',
      'Verify submission',
      'Verify Benefits review',
      'Verify Pricing review',
      'Verify enrollment history',
      'Recheck signed schedule',
      'Verify billing identifiers',
      'Verify pay-to address',
      'Missing payee mapping',
      'Verify service dates',
      'No effective payee mapping',
      'Conflicting payee mappings',
      'Current mapping approval required',
      'Verify current payee enrollment',
      'Independent enrollment confirmation required',
      'Review funding group',
    ]),
    mappingCheck: z.strictObject({
      line: z.int().positive(),
      date: z.iso.date(),
      matches: z.int().nonnegative(),
    }).optional(),
    fundingRoute: z
      .strictObject({
        system: id,
        schedule: id,
        network: id,
        funding: id,
        revision: z.int().positive(),
      })
      .optional(),
    mapping: id.optional(),
    payee: id.optional(),
    base: z.int().nonnegative(),
    enrollment: z
      .strictObject({
        revision: id,
        status: PayeeEnrollment.shape.status,
        start: z.iso.date(),
        end: z.iso.date(),
        mine: z.boolean(),
        reference: id,
        decisions: z.array(z.strictObject({
          step: z.enum(['prepare', 'approve', 'revoke']),
          at: z.iso.datetime(),
          evidence: id,
        })).min(1).max(3),
      })
      .optional(),
    paymentAllowed: z.literal(false),
  }),
);
export type PayeeReviews = z.infer<typeof PayeeReviews>;
