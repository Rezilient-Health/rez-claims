import { z } from 'zod';
import { PlanReference } from './planRule.js';

const scope = z.string().regex(/^SYN-[A-Z0-9][A-Z0-9-]{0,30}$/);
const id = z.uuid();
export const PlanLine = z.strictObject({
  group: scope,
  service: z.string().regex(/^[A-Z0-9-]{1,24}$/),
  reference: PlanReference,
});
export type PlanLine = z.infer<typeof PlanLine>;
export const PlanChange = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('propose'), line: PlanLine, base: z.int().nonnegative() }),
  z.strictObject({
    action: z.literal('link'),
    claim: id,
    revision: z.int().nonnegative(),
    target: id.optional(),
  }),
  z.strictObject({ action: z.enum(['publish', 'reject']), target: id, confirmed: z.literal(true) }),
]);
export type PlanChange = z.infer<typeof PlanChange>;
export const PlanEvent = z.object({
  id,
  at: z.iso.datetime(),
  actor: z.enum(['admin', 'sandbox', 'reviewer', 'benefits']),
  action: z.enum(['propose', 'link', 'publish', 'reject']),
  request: id,
  version: z.int().positive(),
  line: PlanLine,
  claim: id.nullable(),
  batch: id.nullable(),
  revision: z.int().nonnegative().nullable(),
});
export type PlanEvent = z.infer<typeof PlanEvent>;
export const PlanLibrary = z.object({
  events: z.array(PlanEvent),
  scopes: z.array(z.object({ group: scope, plan: scope })),
});
export type PlanLibrary = z.infer<typeof PlanLibrary>;
export function samePlan(a: PlanLine, b: PlanLine) {
  return a.group === b.group && a.reference.plan === b.reference.plan && a.service === b.service;
}
export function planRequests(events: PlanEvent[]) {
  return events
    .filter((e) => e.action === 'propose')
    .map((e) => {
      const history = events.filter((r) => r.request === e.id);
      const decision = history.find((r) => r.action === 'publish' || r.action === 'reject');
      return { ...e, decision, links: history.filter((r) => r.claim) };
    });
}
export const PlanFinding = z.object({
  status: z.string(),
  group: scope.optional(),
  plan: scope.optional(),
  request: id.optional(),
  version: z.int().positive().optional(),
  reference: PlanReference.optional(),
  claim: id,
  revision: z.int(),
  service: z.string(),
  date: z.iso.date(),
  asOf: z.iso.datetime(),
  candidate: id.optional(),
  linked: id.optional(),
  canLink: z.boolean(),
});
export type PlanFinding = z.infer<typeof PlanFinding>;
