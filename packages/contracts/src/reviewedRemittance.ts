import { z } from 'zod';
import { ReplyPolicy, responseCatalog } from './responsePolicy.js';

const key = z.string().regex(/^SYN-[A-Z0-9-]{1,30}$/);
const cents = z.int().min(0).max(99999999999);
const sha = z.string().regex(/^[a-f0-9]{64}$/);
const npi = z.string().regex(/^00000000\d{2}$/);
const stamp = z.int().positive();
const codes = responseCatalog['835'];
const included = z.strictObject({
  kind: z.literal('priced'),
  schedule: key,
  entry: key,
  allowed: cents.positive(),
  deductible: cents,
  coinsurance: cents,
  copay: cents,
  paid: cents,
  accumulator: key,
});
const exclusion = z.strictObject({
  kind: z.literal('excluded'),
  provision: key,
  reason: z.literal(codes.excluded),
  remark: z.literal(codes.remark),
  paid: z.literal(0),
});
const line = z.strictObject({
  line: z.int().positive(),
  reference: key,
  procedure: z.string().regex(/^[A-Z0-9]{5}$/),
  modifiers: z
    .array(z.string().regex(/^[A-Z0-9]{2}$/))
    .max(4)
    .refine((m) => new Set(m).size === m.length),
  revenue: z.string().regex(/^([0-9]{4})?$/),
  units: z.int().min(1).max(99999999),
  date: z.iso.date(),
  billed: cents.positive(),
  result: z.discriminatedUnion('kind', [included, exclusion]),
});
export const ReviewedClaim = z
  .strictObject({
    receipt: z.uuid(),
    archive: sha,
    ordinal: z.int().positive(),
    revision: key,
    reference: key,
    control: key,
    organization: key,
    group: key,
    form: z.enum(['837P', '837I']),
    provider: npi,
    payee: npi,
    plan: key,
    schedule: key,
    eligibility: key,
    policy: key,
    profile: z.int().positive(),
    catalog: z.literal(responseCatalog.revision),
    start: z.iso.date(),
    end: z.iso.date(),
    billed: cents.positive(),
    paid: cents,
    member: cents,
    outcome: z.enum(['paid', 'adjusted', 'partial', 'denied', 'zero']),
    lines: z.array(line).min(1).max(999),
  })
  .refine(
    (c) =>
      c.lines.every(
        (l, i) =>
          l.line === i + 1 &&
          l.date >= c.start &&
          l.date <= c.end &&
          (c.form === '837I' ? !!l.revenue : !l.revenue) &&
          (l.result.kind === 'excluded' || l.result.schedule === c.schedule),
      ) && new Set(c.lines.map((l) => l.reference)).size === c.lines.length,
  );
export type ReviewedClaim = z.infer<typeof ReviewedClaim>;

const approval = z.strictObject({
  actor: key,
  role: z.enum(['claims', 'benefits', 'policy', 'legal']),
  confirmed: z.literal(true),
  decision: z.literal('approved'),
  digest: sha,
  at: stamp,
  event: z.uuid(),
});
export const DispositionReview = z.strictObject({
  claim: ReviewedClaim,
  stage: z.enum(['pending', 'accepted', 'rejected']),
  holds: z.array(key),
  approvals: z.array(approval),
  priorResponse: z.enum(['none', 'sent', 'uncertain']),
});
export type DispositionReview = z.infer<typeof DispositionReview>;
export const RemittanceAuthority = z.strictObject({
  policy: ReplyPolicy,
  profileDigest: sha,
  revision: key,
  organization: key,
  now: stamp,
  payer: key,
  payee: npi,
  control: z.string().regex(/^\d{9}$/),
  trace: key,
  enabled: z.literal('offline-comparison'),
  date: z.iso.date(),
  authority: z.strictObject({
    claims: key,
    benefits: key,
    policy: key.optional(),
    legal: key.optional(),
  }),
  allocations: z
    .array(
      z.strictObject({
        reference: key,
        control: key,
        revision: key,
        digest: sha,
        paid: cents,
        provider: npi,
        payee: npi,
        trace: key,
        date: z.iso.date(),
        method: z.enum(['synthetic-check', 'none']),
        recordedAt: stamp,
        stage: z.enum(['initiated', 'settled', 'no-payment']),
        event: z.uuid(),
      }),
    )
    .min(1)
    .max(999),
  amount: cents,
  permit: z.array(z.enum(['paid', 'adjusted', 'partial', 'denied', 'zero'])).nonempty(),
});
export type RemittanceAuthority = z.infer<typeof RemittanceAuthority>;
