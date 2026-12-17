import { z } from 'zod';

export const RoleGrant = z.strictObject({
  actorId: z.uuid(),
  employerId: z.uuid(),
  role: z.enum(['reviewer', 'payment_approver', 'admin']),
});
export type RoleGrant = z.infer<typeof RoleGrant>;
const base = { taskId: z.uuid(), revision: z.int().nonnegative() };
const reason = z.string().trim().min(1).max(400);
export const ReviewRequest = z.discriminatedUnion('action', [
  z.strictObject({ ...base, action: z.literal('approve_as_priced') }),
  z.strictObject({
    ...base,
    action: z.literal('override'),
    lineNo: z.int().positive(),
    amountCents: z.int().nonnegative(),
    reason,
  }),
  z.strictObject({
    ...base,
    action: z.literal('deny'),
    reasonCode: z.string().regex(/^[A-Z0-9_-]{1,40}$/),
    evidenceRef: z.uuid(),
  }),
  z.strictObject({
    ...base,
    action: z.literal('resolve_duplicate'),
    evidenceRef: z.uuid(),
    reason,
  }),
]);
export const ReviewFilters = z.strictObject({
  employerId: z.uuid(),
  hold: z
    .string()
    .regex(/^[A-Z_]{1,64}$/)
    .optional(),
  minAgeHours: z.int().nonnegative().optional(),
  status: z.enum(['OPEN', 'RESOLVED']).optional(),
});
