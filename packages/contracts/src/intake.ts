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
const siteCode = z.string().regex(/^SYN-[A-Z0-9][A-Z0-9-]{0,30}$/);
export const SiteAction = z.enum(['confirm_site', 'correct_site']);
export const SiteConfirmation = z.strictObject({
  action: SiteAction, receipt: z.uuid(), claim: z.uuid(), lineNo: z.int().positive(),
  date: z.iso.date(), revision: z.int().nonnegative(), context: z.string().regex(/^[0-9a-f]{64}$/),
  system: siteCode, location: siteCode, source: z.string().regex(/^SYN-[A-Z0-9-]{1,30}$/),
  confirmed: z.literal(true),
});
export type SiteConfirmation = z.infer<typeof SiteConfirmation>;
export const SiteEvidence = SiteConfirmation.extend({
  group: siteCode, plan: siteCode, schedule: siteCode, contract: siteCode,
});
export type SiteEvidence = z.infer<typeof SiteEvidence>;
const SiteReview = z.object({
  context: SiteConfirmation.shape.context,
  canConfirm: z.boolean(),
  needsRecheck: z.boolean().optional(),
  choices: z.array(z.object({ system: siteCode, location: siteCode })),
  history: z.array(z.object({
    system: siteCode, location: siteCode, source: SiteConfirmation.shape.source, at: z.iso.datetime(),
    actor: z.enum(['reviewer','benefits','sandbox']), event: z.uuid(), schedule: siteCode, contract: siteCode,
  })),
  comparison: z.object({
    schedule: siteCode, contract: siteCode, entry: z.string().nullable(),
    amount: z.int().nonnegative().nullable(), hold: z.string().nullable(),
  }).optional(),
});
export type SiteReview = z.infer<typeof SiteReview>;

export const MixedEligibility = z.object({
  outcome: z.enum(['Site history unavailable', 'Follow-up history unavailable', 'History unavailable', 'Missing identity', 'Overlapping coverage', 'No coverage',
    'Group or plan changed', 'Group conflict', 'Roster unavailable', 'Roster update required', 'Eligibility check failed',
    'No dated route', 'Site required', 'Check site', 'Funding conflict', 'Rate review', 'Rate comparison']),
  owner: z.enum(['Benefits', 'Admin', 'Pricing', 'Finance', 'Claims Review']),
  lines: z.array(z.object({
    lineNo: z.int().positive(),
    date: z.iso.date(),
    issue: z.string().optional(),
    verifiedThrough: z.iso.date().optional(),
    providerReview: z.literal(true).optional(),
    enrollmentGap: z.strictObject({
      matches: z.int().nonnegative(),
      previousEnd: z.iso.date().optional(),
      nextStart: z.iso.date().optional(),
    }).optional(),
    group: z.string().optional(),
    plan: z.string().optional(),
    roster: z.string().optional(),
    routes: z.int().nonnegative().optional(),
    site: SiteReview.optional(),
    evidence: z.object({
      covered: z.boolean(), engaged: z.boolean(), raleigh: z.boolean(),
      employerActive: z.boolean(), providerListed: z.boolean(),
    }).optional(),
  })).nonempty(),
});
export type MixedEligibility = z.infer<typeof MixedEligibility>;

// Specialist views never carry enrollment, source notes, account IDs or write tokens.
const SpecialistHold = z.strictObject({
  outcome: z.enum(['Funding conflict', 'No dated route', 'Rate review']),
  lines: z.array(z.strictObject({
    lineNo: z.int().positive(), date: z.iso.date(), system: siteCode.optional(),
    location: siteCode.optional(), schedule: siteCode.optional(), hold: z.string().optional(),
  })).nonempty(),
});
export type SpecialistHold = z.infer<typeof SpecialistHold>;

export const FollowupAction = z.enum(['verify_route','verify_site','verify_rate','verify_policy']);
export const MixedRequest = z.strictObject({
  receipt: z.uuid(), claim: z.uuid(), fingerprint: SiteConfirmation.shape.context,
  action: FollowupAction, confirmed: z.literal(true),
});
export type MixedRequest = z.infer<typeof MixedRequest>;
export const requestOwner = (action: MixedRequest['action']) =>
  action === 'verify_site' || action === 'verify_policy' ? 'benefits' : 'admin';
const mixedRole = z.enum(['pricing','finance','admin','benefits']);

const replyBase = MixedRequest.omit({action:true}).extend({
  requestId:z.uuid(), revision:z.int().nonnegative(),
});
export const MixedReply = z.discriminatedUnion('action', [
  replyBase.extend({
    action:z.literal('record_reply'), source:siteCode, received:z.iso.date(),
    start:z.iso.date(), end:z.iso.date(),
    finding:z.enum(['matches','correction','inconclusive']),
  }),
  replyBase.extend({
    action:z.literal('clarify_reply'), reason:z.enum(['dates','source','conflict']),
  }),
  replyBase.extend({action:z.literal('accept_reply')}),
  replyBase.extend({action:z.literal('withdraw_reply'),reason:z.enum(['superseded','incorrect'])}),
]);
export type MixedReply = z.infer<typeof MixedReply>;
export const MixedCommand = z.union([MixedRequest,MixedReply]);
export type MixedCommand = z.infer<typeof MixedCommand>;
const replyEvent = z.strictObject({
  id:z.uuid(), at:z.iso.datetime(), by:mixedRole, decision:MixedReply,
});
export type ReplyEvent = z.infer<typeof replyEvent>;
export const MixedStage = z.enum(['respond','review','clarify','correct','manual']);
export type MixedStage = z.infer<typeof MixedStage>;
export const MixedWork = z.strictObject({
  team: mixedRole, outcome: SpecialistHold.shape.outcome, fingerprint: SiteConfirmation.shape.context,
  options: z.array(FollowupAction),
  stage:MixedStage.optional(), canRespond:z.boolean(), dates:z.array(z.iso.date()),
  requests: z.array(z.strictObject({
    id: z.uuid(), action: FollowupAction, by: z.enum(['pricing','finance']), at: z.iso.datetime(),
    current: z.boolean(), outcome: SpecialistHold.shape.outcome, replies:z.array(replyEvent),
  })),
});
export type MixedWork = z.infer<typeof MixedWork>;
// Reviewers can read site assignments. Specialist requests and replies
// retain their narrower role schema.
export const MixedQueue = z.strictObject({
  role: mixedRole.or(z.literal('reviewer')),
  rows: z.array(z.strictObject({
    claim:z.uuid(), receipt:z.uuid(), reference:z.string(), received:z.iso.datetime(),
    outcome:MixedEligibility.shape.outcome.exclude(['Rate comparison']), action:FollowupAction.optional(), stage:MixedStage.optional(),
  })),
});
export type MixedQueue = z.infer<typeof MixedQueue>;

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
        specialistHold: SpecialistHold.optional(),
        work: MixedWork.optional(),
        priorRequests: MixedWork.shape.requests.optional(),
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

type IntakeReason = z.infer<typeof MixedFile>['claims'][number]['intake']['reasons'][number];

// Display and investigation routing only. The service still authorizes actions.
export function intakeRoute(reason: IntakeReason) {
  const duplicate = reason === 'POTENTIAL_DUPLICATE' || reason === 'EXACT_DUPLICATE';
  return {
    owner: duplicate ? 'Claims Review' : 'Operations',
    key: reason === 'POTENTIAL_DUPLICATE' ? 'hold/' + reason : 'intake/' + reason,
  };
}

// Generated mixed files only. Syntax, intake disposition and delivery are separate.
export function mixedResponsePreview(status: z.infer<typeof MixedFile>['claims'][number]['intake']['status']) {
  if (status === 'held') return { response: null, label: 'Awaiting reviewer decision' } as const;
  return {
    response: '277CA',
    label: status === 'passed' ? 'Intake passed' : 'Rejected at intake',
  } as const;
}
