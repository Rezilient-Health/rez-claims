import { z } from 'zod';
// Build handoff §8, S3 pricing and decisions. A reference entry does not mean
// its rule is enabled or that a real partner case has passed.
export const documentedHolds = [
  'MEMBER_NOT_FOUND',
  'NOT_ELIGIBLE_ON_DOS',
  'PROVIDER_NOT_ON_LIST',
  'CODE_NOT_ON_SCHEDULE',
  'AMBIGUOUS_CODE_MATCH',
  'POTENTIAL_DUPLICATE',
  'BILLED_LESS_THAN_ALLOWED',
  'INPATIENT_METHOD_UNSET',
  'SCHEDULE_NOT_SIGNED',
  'UNSUPPORTED_BILL_TYPE',
  'AI_DISAGREES',
  'AI_LOW_CONFIDENCE',
  'BALANCE_ERROR',
] as const;

export const HoldChecks = z.strictObject({
  controlPassed: z.boolean(),
  checks: z
    .array(
      z.strictObject({
        code: z.enum(documentedHolds),
        detected: z.boolean(),
        approvalBlocked: z.boolean(),
      }),
    )
    .length(documentedHolds.length)
    .refine((rows) => rows.every((row, i) => row.code === documentedHolds[i])),
});
export type HoldChecks = z.infer<typeof HoldChecks>;
