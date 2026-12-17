import { z } from 'zod';
export const scenarios = [
  'professional',
  'facility',
  'multi-line',
  'multi-unit',
  'modifier',
  'unlisted',
  'exact-duplicate',
  'possible-duplicate',
  'unknown-provider',
  'ineligible',
  'below-rate',
  'zero-pay',
  'bad-isa',
  'reused-control',
] as const;
export type Scenario = (typeof scenarios)[number];
export const LocalCommand = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('settle'),
    id: z.uuid(),
    version: z.int().nonnegative(),
    bankReference: z.uuid(),
    confirmedCents: z.int().min(0).max(2147483647),
  }),
  z.strictObject({
    action: z.literal('acknowledge'),
    id: z.uuid(),
    version: z.int().nonnegative(),
    documentId: z.uuid(),
    response: z.enum(['999_ACCEPTED', '999_REJECTED', 'TA1_REJECTED']),
  }),
  z.strictObject({ action: z.literal('retry'), id: z.uuid() }),
  z.strictObject({
    action: z.literal('start'),
    empty: z.boolean().optional(),
    id: z.uuid(),
    trigger: z.enum(['INITIATION', 'SETTLEMENT']),
  }),
  z.strictObject({
    action: z.enum(['resolve', 'approve', 'reserve', 'replenish', 'initiate', 'reconcile']),
    id: z.uuid(),
    version: z.int().nonnegative(),
  }),
]);
export type LocalCommand = z.infer<typeof LocalCommand>;
export const LocalReview = z.object({
  roster: z.uuid(),
  schedule: z.uuid(),
  eligible: z.boolean(),
  evidence: z
    .array(
      z.object({
        date: z.string(),
        covered: z.boolean(),
        engaged: z.boolean(),
        raleigh: z.boolean(),
        employerActive: z.boolean(),
        providerListed: z.boolean(),
      }),
    )
    .optional(),
  lines: z.array(
    z.object({
      code: z.string(),
      units: z.string(),
      serviceDate: z.string().optional(),
      modifiers: z.array(z.string()).optional(),
      entryId: z.string().nullable().optional(),
      basis: z.string().nullable().optional(),
      rate: z.int().nullable().optional(),
      hold: z.string().nullable().optional(),
      billed: z.int().nonnegative(),
      paid: z.int().nonnegative().nullable(),
      adjustment: z.int().nonnegative().nullable(),
    }),
  ),
  total: z.int().nonnegative().nullable(),
});
export type LocalReview = z.infer<typeof LocalReview>;
export const LocalRuns = z.array(
  z.object({
    id: z.uuid(),
    createdAt: z.string(),
    trigger: z.string(),
    ready: z.boolean(),
    funded: z.boolean(),
    problem: z.string().nullable(),
    claims: z.array(
      z.object({
        id: z.uuid(),
        receipt: z.uuid(),
        submission: z
          .object({
            type: z.enum(['837P', '837I']),
            claimReference: z.string(),
            billedCents: z.int(),
            source: z.object({
              interchange: z.string(),
              group: z.string(),
              transaction: z.string(),
              sha256: z.string(),
            }),
            lines: z.array(
              z.object({
                lineNo: z.int(),
                serviceDate: z.string(),
                code: z.string().nullable(),
                revenueCode: z.string().nullable(),
                units: z.string(),
                modifiers: z.array(z.string()),
                billedCents: z.int(),
              }),
            ),
          })
          .nullable(),
        scenario: z.enum(scenarios),
        version: z.int(),
        claim: z.string(),
        payment: z.string(),
        remit: z.string(),
        reasons: z.array(z.string()),
        review: LocalReview.nullable(),
        documents: z.array(
          z.object({
            kind: z.string(),
            summary: z
              .object({
                amount: z.int(),
                trace: z.uuid(),
                claim: z.string(),
                lines: LocalReview.shape.lines,
              })
              .nullable(),
            response: z.string().nullable(),
            sentAt: z.string().nullable(),
            sent: z.boolean(),
            failed: z.boolean(),
            id: z.uuid(),
          }),
        ),
        events: z.array(
          z.object({
            action: z.string(),
            actor: z.string(),
            bank_reference: z.uuid().nullable(),
            actor_id: z.uuid().nullable(),
            resolution: z.string().nullable(),
            evidence_ref: z.uuid().nullable(),
            amount: z.int().nullable(),
            at: z.string(),
          }),
        ),
      }),
    ),
  }),
);
export type LocalRuns = z.infer<typeof LocalRuns>;
