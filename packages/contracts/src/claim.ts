import { z } from 'zod';
const value = z
  .string()
  .min(1)
  .refine((s) => s.trim() === s && !/[\x00-\x1f]/.test(s));
const cents = z.int().nonnegative();
const line = z
  .strictObject({
    lineNo: z.int().positive(),
    sourceSegment: z.int().positive(),
    codeSystem: value.nullable(),
    code: value.nullable(),
    modifiers: z.array(value),
    revenueCode: value.nullable(),
    serviceDate: z.iso.date(),
    billedCents: cents,
    // Preserve the received precision until Q4 resolves the approved representation.
    units: z
      .string()
      .regex(/^\d+(?:\.\d+)?$/)
      .refine((s) => /[1-9]/.test(s)),
  })
  .refine((l) => (l.code === null) === (l.codeSystem === null));
// Generated examples only. Coverage identifiers are not individual matching keys.
const syntheticPerson = z.strictObject({
  name: z.string().regex(/^[A-Za-z]+ Example$/),
  birthDate: z.iso.date(),
  sex: z.enum(['Female', 'Male']),
  address: z.literal('100 Example Lane, Sample City, NC 00000'),
});
export const SyntheticParties = z.strictObject({
  patient: syntheticPerson,
  subscriber: syntheticPerson,
  relationship: z.enum(['Self', 'Child']),
  subscriberId: z.string().regex(/^SYN-SUB-[0-9]+$/),
  groupNumber: z.string().regex(/^SYN-GROUP-[0-9]+$/),
  payer: z.literal('Example Health Plan'),
});
export const CanonicalClaim = z
  .strictObject({
    source: z.strictObject({
      receiptId: z.uuid(),
      sha256: z.string().regex(/^[a-f0-9]{64}$/),
      interchange: value,
      group: value,
      transaction: value,
      version: value,
      claimSegment: z.int().positive(),
    }),
    type: z.enum(['837P', '837I']),
    claimReference: value,
    memberId: value,
    syntheticParties: SyntheticParties.optional(),
    billingNpi: z.string().regex(/^\d{10}$/),
    payerId: value,
    filingIndicator: value,
    billType: value.nullable(),
    billedCents: cents,
    lines: z.array(line).nonempty(),
  })
  .refine((c) => new Set(c.lines.map((l) => l.lineNo)).size === c.lines.length)
  .refine((c) => new Set(c.lines.map((l) => l.sourceSegment)).size === c.lines.length)
  .refine((c) => c.lines.every((l) => l.sourceSegment > c.source.claimSegment))
  .refine((c) =>
    c.type === '837P'
      ? c.billType === null && c.lines.every((l) => l.code !== null)
      : c.billType !== null && c.lines.every((l) => l.revenueCode !== null),
  );
export type CanonicalClaim = z.infer<typeof CanonicalClaim>;

export function parseCanonicalClaim(input: unknown) {
  const result = CanonicalClaim.safeParse(input);
  if (!result.success) throw new Error('INVALID_CANONICAL_CLAIM');
  return result.data;
}
