import { z } from 'zod';

const id = z.string().regex(/^SYN-[A-Z0-9-]+$/);
const period = { start: z.iso.date(), end: z.iso.date() };
const ordered = (v: { start: string; end: string }) => v.start <= v.end;
const enrollment = z
  .strictObject({
    ...period,
    issuer: id,
    group: id,
    eligibilityId: id,
    individual: id,
    person: id,
    // Individual token from the synthetic registry, distinct from family coverage.
    patientToken: id.optional(),
    plan: id,
    enrollment: id,
  })
  .refine(ordered);
const route = z
  .strictObject({
    ...period,
    group: id,
    plan: id,
    system: id,
    location: id,
    contract: id,
    schedule: id,
    funding: id,
  })
  .refine(ordered);

// Synthetic experiment only. Individual is a verified roster discriminator, never a family number.
export const SyntheticDirectory = z.strictObject({
  enrollments: z.array(enrollment),
  routes: z.array(route),
});
export const SyntheticEncounter = z.strictObject({
  group: id,
  issuer: id.optional(),
  eligibilityId: id,
  individual: id.optional(),
  verifiedPerson: id.optional(),
  system: id,
  location: id,
  serviceDates: z.array(z.iso.date()).min(1),
});
export const SyntheticSetup = z.strictObject({
  group: id,
  plan: id.optional(),
  roster: id.optional(),
  schedule: id.optional(),
  funding: id.optional(),
  reportingGroup: id.optional(),
});
