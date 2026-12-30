import { z } from 'zod';
const code = z.string().regex(/^SYN-[A-Z0-9][A-Z0-9-]{0,30}$/);
export const EmployerGroupName = z.string().trim().min(1).max(80)
  .regex(/^[\p{L}\p{N}][\p{L}\p{N} .,&'’()/-]*$/u);
const base = { group: code, revision: z.int().nonnegative() };
const period = { start: z.iso.date(), end: z.iso.date() };
export const employerChanges = [
  z.strictObject({
    ...base,
    action: z.literal('register_employer'),
    revision: z.literal(0),
    groupName: EmployerGroupName.optional(),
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
    comparison: z.strictObject({
      network: code,
      forms: z.enum(['PB', 'HB_OUTPATIENT', 'BOTH']),
      confirmed: z.literal(true),
    }).optional(),
  }),
  z.strictObject({
    ...base,
    action: z.literal('add_coverage'),
    ...period,
    plan: code,
    // Match PostgreSQL UUID output on new requests and restored history.
    personId: z.uuid().toLowerCase(),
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

// Generated local registry only. A coverage record never assigns identity ownership.
export const RegistryClaimId = z.uuid().refine((id) => id === id.toLowerCase());
const encounter = z.object({
  id: RegistryClaimId,
  receipt: z.uuid(),
  receivedAt: z.iso.datetime(),
  batch: z.uuid().nullable(),
  state: z.string().min(1),
});
export const ClaimsPatients = z.array(
  z.object({
    id: z.uuid(),
    token: z.string().regex(/^SYN-M[0-9]+$/),
    name: z
      .string()
      .regex(/^[A-Za-z]+ Example$/)
      .nullable(),
    birthDate: z.iso.date().nullable(),
    coverage: z.array(employerChanges[2]),
    claims: z.array(
      encounter.extend({
        sourceUnverified: z.literal(false).optional(),
        relationship: z.enum(['Self','Child']).optional(),
        submittedPayerId: code,
        serviceDate: z.iso.date(),
        type: z.enum(['837P', '837I']),
      }).or(encounter.extend({ sourceUnverified: z.literal(true) })),
    ),
  }),
);
export type ClaimsPatients = z.infer<typeof ClaimsPatients>;

// Search terms stay in the body. Claim-linked requests cannot also browse a directory.
export const registryPageSize = 10;
const registryRevision = z.string().regex(/^[a-f0-9]{64}$/);
const pageNumber = z.int().min(0).max(1_000_000);
export const RegistryQuery = z
  .discriminatedUnion('mode', [
    z.strictObject({
      mode: z.literal('browse'),
      revision: registryRevision.optional(),
      search: z
        .string()
        .trim()
        .max(96)
        .regex(/^[^\x00-\x1f]*$/),
      directoryPage: pageNumber,
      selected: z.uuid().nullable(),
      historyPage: pageNumber,
    }),
    z.strictObject({
      mode: z.literal('claim'),
      claim: RegistryClaimId,
      historyPage: pageNumber,
      revision: registryRevision.optional(),
    }),
  ])
  .refine(
    (q) =>
      q.revision !== undefined ||
      (q.historyPage === 0 && (q.mode === 'claim' || q.directoryPage === 0)),
  );
export type RegistryQuery = z.infer<typeof RegistryQuery>;
const patient = ClaimsPatients.element;
export const RegistryPage = z.strictObject({
  revision: registryRevision.nullable(),
  total: z.int().nonnegative(),
  people: z
    .array(
      patient.pick({ id: true, token: true, name: true }).extend({
        count: z.int().nonnegative(),
      }),
    )
    .max(registryPageSize),
  profile: patient.extend({ claims: patient.shape.claims.max(registryPageSize) }).nullable(),
  historyTotal: z.int().nonnegative(),
});
export type RegistryPage = z.infer<typeof RegistryPage>;

// Reject stale selections and responses that widen an exact claim lookup.
export function checkedRegistryPage(query: RegistryQuery, data: unknown) {
  const result = RegistryPage.parse(data);
  const { profile, people, total, historyTotal } = result;
  const fail = () => {
    throw Error('REGISTRY_PAGE_MISMATCH');
  };
  if (
    (query.revision && query.revision !== result.revision) ||
    (total === 0) !== (result.revision === null)
  )
    fail();
  const start = query.mode === 'browse' ? query.directoryPage * registryPageSize : 0;
  if (
    people.length !== Math.max(0, Math.min(registryPageSize, total - start)) ||
    new Set(people.map((p) => p.id)).size !== people.length
  )
    fail();
  if (!profile) {
    if (people.length || historyTotal || total) fail();
    return result;
  }
  const row = people.find((p) => p.id === profile.id);
  if (
    !row ||
    row.token !== profile.token ||
    row.name !== profile.name ||
    historyTotal > row.count ||
    profile.coverage.some((c) => c.personId !== profile.id) ||
    profile.claims.length !==
      Math.max(
        0,
        Math.min(registryPageSize, historyTotal - query.historyPage * registryPageSize),
      ) ||
    new Set(profile.claims.map((c) => c.id)).size !== profile.claims.length
  )
    fail();
  if (query.mode === 'claim') {
    if (
      total !== 1 ||
      historyTotal !== row?.count ||
      (query.historyPage === 0 && profile.claims[0]?.id !== query.claim)
    )
      fail();
  } else if (profile.id !== (query.selected ?? people[0]?.id)) fail();
  return result;
}

// Internal synthetic boundary only. The authority must be supplied independently of claim fields.
export const IdentityScope = z.strictObject({
  authority: code,
  patientId: RegistryClaimId,
  revision: registryRevision,
  serviceDate: z.iso.date(),
});
export type IdentityScope = z.infer<typeof IdentityScope>;
export const IdentityEvidence = IdentityScope.extend({
  candidates:z.array(z.strictObject({
    reference: z.string().regex(/^SYN-MPI-[A-Z0-9-]{1,24}$/),
    start: z.iso.date(), end:z.iso.date(),
  }).refine(r=>r.start<=r.end)).max(100),
});

// Trusted site assignment for one archived test claim. This never enables a payout.
export const RouteComparison = z.strictObject({
  enabled: z.literal(true),
  organization: code,
  group: code,
  revision: z.int().positive(),
  receipt: z.uuid(),
  ordinal: z.int().positive(),
  plan: code,
  system: code,
  location: code,
  contract: code,
  funding: code,
  schedule: code,
  roster: code,
  network: code,
});
export type RouteComparison = z.infer<typeof RouteComparison>;
