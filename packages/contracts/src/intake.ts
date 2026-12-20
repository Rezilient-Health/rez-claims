import { z } from 'zod';

import { CanonicalClaim } from './claim.js';
import { PatientLinkProblem, scenarios } from './localRun.js';

// The same fixed examples drive the worker generator and the comparison view.
// Example IDs and recorded decision evidence cross the API. No payload fields are exposed.
export const controlCases = ['initial', 'repeat', 'changed', 'distinct'] as const;
export const controlExamplesById = {
  initial: { control: '000800001', facility: 'SECOND' },
  repeat: { control: '000800001', facility: 'SECOND' },
  changed: { control: '000800001', facility: 'CHANGE' },
  distinct: { control: '000800002', facility: 'FOURTH' },
} as const;

// List only receipt metadata. Never return source names, archive keys, hashes or claim payloads.
export const IntakeResponse = z.object({
  receipts: z.array(
    z.object({
      id: z.uuid(),
      receivedAt: z.iso.datetime(),
      size: z.int().nonnegative(),
      duplicateOf: z.uuid().nullable(),
      controlExample: z.enum(controlCases).optional(),
      preview: z.enum(['STRUCTURE', 'REUSE', 'DUPLICATE', 'PENDING', 'UNVERIFIED']).optional(),
      previewIssue: z.enum(['ARCHIVE', 'CONTROL', 'AUDIT', 'ORDER', 'LINK', 'ORIGINAL']).optional(),
      receiptHistory: z.array(z.object({
        step: z.enum(['ARCHIVED', 'RESEND', 'REGISTERED', 'REUSED']),
        at: z.iso.datetime(),
      })).min(1).max(2).optional(),
      testControl: z.object({ conflictWith: z.uuid().nullable() }).optional(),
    }),
  ),
});
export type IntakeResponse = z.infer<typeof IntakeResponse>;

export const ReceiptId = z.uuid();
const SingleFile = z.object({
  claimId: z.uuid().optional(),
  claimsPatientId: z.uuid().nullable().optional(),
  patientLinkProblems: z.array(PatientLinkProblem).nonempty().optional(),
  recordedClaimDiffers: z.literal(true).optional(),
  scenario: z.enum(scenarios),
  format: z.enum(['JSON', '837']),
  text: z.string().max(32768),
  state: z.string(),
  reasons: z.array(z.string()),
  claim: z
    .object({
      ...CanonicalClaim.shape,
      source: z.object({ interchange: z.string(), group: z.string(), transaction: z.string() }),
    })
    .nullable(),
});
export const MixedEligibility = z.object({
  outcome: z.enum(['History unavailable', 'Missing identity', 'Overlapping coverage', 'No coverage',
    'Group or plan changed', 'Group conflict', 'Roster unavailable', 'Eligibility check failed',
    'No dated route', 'Site required']),
  owner: z.enum(['Benefits', 'Admin', 'Pricing']),
  lines: z.array(z.object({
    lineNo: z.int().positive(),
    date: z.iso.date(),
    issue: z.string().optional(),
    group: z.string().optional(),
    plan: z.string().optional(),
    roster: z.string().optional(),
    routes: z.int().nonnegative().optional(),
    evidence: z.object({
      covered: z.boolean(), engaged: z.boolean(), raleigh: z.boolean(),
      employerActive: z.boolean(), providerListed: z.boolean(),
    }).optional(),
  })).nonempty(),
});
export type MixedEligibility = z.infer<typeof MixedEligibility>;

const MixedFile = z.object({
  format: z.literal('MIXED_837'),
  envelope: z.string().max(32768),
  claims: z
    .array(
      z.object({
        type: CanonicalClaim.shape.type,
        claimReference: CanonicalClaim.shape.claimReference,
        transaction: z.string().min(1),
        segment: z.int().positive(),
        claimId: z.uuid(),
        claimsPatientId: z.uuid(),
        eligibility: MixedEligibility.optional(),
        syntheticParties: CanonicalClaim.shape.syntheticParties,
        intake: z.object({
          status: z.enum(['passed', 'held', 'rejected']),
          reasons: z.array(
            z.enum([
              'INVALID_CLAIM',
              'PAYER_MISMATCH',
              'INVALID_FILING_INDICATOR',
              'INVALID_NPI_CHECKSUM',
              'CHARGE_MISMATCH',
              'EXACT_DUPLICATE',
              'POTENTIAL_DUPLICATE',
            ]),
          ),
          matchedSegment: z.int().positive().nullable(),
        }),
        billedCents: CanonicalClaim.shape.billedCents,
        lines: CanonicalClaim.shape.lines,
      }),
    )
    .min(2),
});
export const ReceivedFile = z.union([SingleFile, MixedFile]);
export type ReceivedFile = z.infer<typeof ReceivedFile>;
