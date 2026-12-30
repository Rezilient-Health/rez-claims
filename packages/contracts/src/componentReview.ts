import { z } from 'zod';
import { RouteComparison } from './employers.js';

const id = z.string().regex(/^SYN-[A-Z0-9-]{1,48}$/);
const interval = { start: z.iso.date(), end: z.iso.date() };
const ordered = (r: { start: string; end: string }) => r.start <= r.end;
const person = z.uuid().toLowerCase();

// The host verifies the archive, patient assignment and revision. The UI cannot supply policy.
export const ComponentAssignment = RouteComparison.extend({
  archive: z.string().regex(/^[0-9a-f]{64}$/),
  reference: id,
  claimId: person,
  patientId: person,
  subscriberId: person,
  individual: id,
  eligibilityId: id,
  member: id,
  issuer: id,
  payer: id,
  policyVersion: id,
  eligibilityVersion: id,
  engagementVersion: id,
  relationship: z.enum(['self', 'dependent', 'pending-newborn']),
}).refine(
  (a) =>
    a.claimId !== a.patientId &&
    a.claimId !== a.subscriberId &&
    (a.relationship === 'self') === (a.patientId === a.subscriberId),
);
export type ComponentAssignment = z.infer<typeof ComponentAssignment>;

// Projection from a versioned read model. Absence of an end date is not proof of open coverage.
export const DatedEvidence = z.strictObject({
  organization: id,
  group: id,
  eligibilityVersion: id,
  engagementVersion: id,
  verifiedThrough: z.iso.date(),
  rows: z.array(
    z
      .strictObject({
        ...interval,
        eligibilityId: id,
        patientId: person,
        subscriberId: person,
        individual: id,
        organization: id,
        group: id,
        plan: id,
        member: id,
        duplicate: z.boolean(),
        dependent: z.boolean(),
        status: z.enum(['covered', 'inactive', 'unknown']),
      })
      .refine(ordered),
  ),
  engagement: z.array(
    z
      .strictObject({
        ...interval,
        patientId: person,
        organization: id,
        group: id,
        location: id,
        engaged: z.boolean(),
      })
      .refine(ordered),
  ),
});
export type DatedEvidence = z.infer<typeof DatedEvidence>;

export const ComponentPolicy = z.strictObject({
  organization: id,
  group: id,
  plan: id,
  payer: id,
  system: id,
  location: id,
  revision: id,
  connector: id,
  funding: id,
  rules: z.array(
    z
      .strictObject({
        ...interval,
        form: z.enum(['837P', '837I']),
        facility: z.string().regex(/^\d{2}$/),
        service: z.string().regex(/^[A-Z0-9]{0,12}$/),
        revenue: z.string().regex(/^(?:\d{4})?$/),
        billing: z.string().regex(/^\d{10}$/),
        clinician: z.string().regex(/^\d{10}$/),
        decision: z.enum(['include', 'exclude', 'bundled']),
      })
      .refine(ordered)
      .refine((r) => !!(r.service || r.revenue)),
  ),
});
