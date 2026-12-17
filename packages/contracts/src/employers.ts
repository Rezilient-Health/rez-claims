import { z } from 'zod';
const code = z.string().regex(/^SYN-[A-Z0-9][A-Z0-9-]{0,30}$/);
const base = { group: code, revision: z.int().nonnegative() };
const period = { start: z.iso.date(), end: z.iso.date() };
export const employerChanges = [
  z.strictObject({
    ...base,
    action: z.literal('register_employer'),
    revision: z.literal(0),
    issuer: code,
    roster: code,
  }),
  z.strictObject({
    ...base,
    action: z.literal('add_route'),
    ...period,
    plan: code,
    system: code,
    location: code,
    contract: code,
    schedule: code,
    funding: code,
  }),
  z.strictObject({
    ...base,
    action: z.literal('add_coverage'),
    ...period,
    plan: code,
    personId: z.uuid(),
    eligibilityId: code,
    individual: code,
  }),
] as const;
export const EmployerChange = z.discriminatedUnion('action', employerChanges);
export type EmployerChange = z.infer<typeof EmployerChange>;
export const EmployerDirectory = z.object({
  people: z.array(z.object({ id: z.uuid(), token: z.string().regex(/^SYN-M[0-9]+$/) })),
  history: z.array(z.object({ id: z.uuid(), at: z.iso.datetime(), change: EmployerChange })),
});
export type EmployerDirectory = z.infer<typeof EmployerDirectory>;
