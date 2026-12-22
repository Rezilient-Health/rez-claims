import { z } from 'zod';
const cents = z.int().min(0).max(100_000_000);
const member = z.enum(['Subscriber', 'Dependent']);
const period = z.union([z.literal(2026), z.literal(2027)]);
const id = z.string().regex(/^SYN-[A-Z0-9-]{1,32}$/);
export const LabPlan = z
  .strictObject({
    design: z.enum(['EMBEDDED', 'AGGREGATE']).optional(),
    individual: cents,
    family: cents,
    copay: cents.optional(),
    memberBps: z.int().min(0).max(10000),
    hsa: z.boolean(),
  })
  .refine((p) => p.individual <= p.family);
export type LabPlan = z.infer<typeof LabPlan>;
export const LabOpening = z.strictObject({
  year: period,
  Subscriber: cents,
  Dependent: cents,
});
export type LabOpening = z.infer<typeof LabOpening>;
export const LabEvent = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('service'),
    id,
    member,
    date: z.iso.date().regex(/^202[67]-/),
    allowed: cents.positive(),
  }),
  z.strictObject({ kind: z.literal('reverse'), id, target: id }),
]);
export type LabEvent = z.infer<typeof LabEvent>;
