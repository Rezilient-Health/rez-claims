import { ConfigureMailbox, MailboxSetup, ReceiptReview, ReviewReceipt, contactCommands, ContactView, TestMailbox } from './correspondence.js';
import { FinanceHost } from './payee.js';
import { Participation } from './participation.js';
import { z } from 'zod';

// Loaded by a trusted test worker. A client, a claim or a model cannot set flags.
const key = z.string().regex(/^[A-Za-z0-9_.:-]{1,80}$/);
export const ProcessingPolicy = z.strictObject({
  organization: key,
  group: key,
  revision: z.int().positive(),
  providerRoster: Participation.optional(),
  professional: z.boolean().default(false),
  outpatient: z.boolean().default(false),
  correctionStaging: z.literal(true).optional(),
  postingConfirmation: z.literal(true).optional(),
  adjustmentReview: z.literal(true).optional(),
  replacementComparison: z.literal(true).optional(),
  assistance: z.boolean().default(false),
  scheduleVersion: key,
  sourceSha256: z.string().regex(/^[a-f0-9]{64}$/),
  // Explicit mappings from approved contract context. No implied fallback between sites.
  mappings: z
    .array(
      z.strictObject({
        setting: z.enum(['PROFESSIONAL', 'OUTPATIENT']),
        location: z.string().regex(/^\d{2}$/),
        revenue: z
          .string()
          .regex(/^\d{4}$/)
          .nullable(),
        entry: key,
      }),
    )
    .default([]),
});
export type ProcessingPolicy = z.infer<typeof ProcessingPolicy>;

// Compare the exact line and signed schedule entry across task revisions.
// A partial reply or a policy-only refresh cannot release a rejected mapping.
const mappingEvidence = z.object({
  schedule: key,
  gate: z.object({ matches: z.array(z.object({ line: key, entry: key })) }),
});
export type MappingEvidence = z.infer<typeof mappingEvidence>;

export function rejectedMapping(line: string, current: MappingEvidence, history: unknown[]) {
  const match = current.gate.matches.find((m) => m.line === line);
  if (!match) return false;
  return history.some((value) => {
    const previous = mappingEvidence.safeParse(value);
    if (!previous.success) return true;
    return previous.data.schedule === current.schedule &&
      previous.data.gate.matches.some((m) => m.line === line && m.entry === match.entry);
  });
}

export const codingRoutes = ['SOURCE_CODING', 'INTERNAL_MAPPING'] as const;
export const scheduleOutcomes = [
  'CONFIRM_COMPARISON',
  'CONFIRM_PROVIDER',
  'REQUEST_EVIDENCE',
  'DISPUTE',
  ...codingRoutes,
] as const;

const fingerprint = z.string().regex(/^[a-f0-9]{64}$/);
const profile = ProcessingPolicy.omit({
  mappings: true,
  sourceSha256: true,
  providerRoster: true,
}).extend({
  rosterVersion: key.optional(),
  fingerprint,
});
export const ScheduleStep = z.enum([
  'INSPECT',
  'ACCEPT_GUIDANCE',
  'DECLINE_GUIDANCE',
  'MATCH_SETTLEMENT',
  'REVERSE',
  'STAGE_835',
  'VOID_UNPAID',
]);
const codingRequest = {
  taskId: z.uuid(),
  fingerprint,
  requestId: z.uuid(),
  sequence: z.int().nonnegative(),
  confirmed: z.literal(true),
};
export const codingResults = [
  'INCOMPLETE',
  'CORRECTION_REQUIRED',
  'CODE_CONFIRMED',
  'MAPPING_CONFIRMED',
] as const;
const reference = z.string().regex(/^SYN-[A-Z0-9]{4,24}$/);
export const DisputeOpening = z.strictObject({
  reason: z.enum(['RATE', 'CODING', 'PAYMENT', 'REMITTANCE']),
  amount: z.int().min(0).max(99999999999),
  deadline: z.iso.date(),
  reference,
});
export const PostingEvidence = z.strictObject({
  original: key,
  trace: key,
  reference,
  amount: z.int().nonnegative(),
  verified: z.literal(true),
});
export type PostingEvidence = z.infer<typeof PostingEvidence>;
export const Adjustment = z.strictObject({
  original: key,
  trace: key,
  posting: reference,
  contract: key,
  kind: z.enum(['SUPPLEMENT', 'RECOVERY', 'CORRECT_835', 'CORRECT_POSTING', 'BALANCED']),
  amount: z.int().nonnegative(),
  expected: z.int().nonnegative(),
  paid: z.int().nonnegative(),
  remitted: z.int().nonnegative(),
  posted: z.int().nonnegative(),
  entries: z
    .array(z.strictObject({ line: key, entry: key, allowedCents: z.int().positive() }))
    .min(1),
});
export type Adjustment = z.infer<typeof Adjustment>;
const correctionFile = z.strictObject({
  document: z.string().max(32000),
  approvedDigest: fingerprint,
});
export const CorrectionFiles = z.strictObject({
  submittedReference: key,
  provider: key,
  billed: z.int().positive(),
  original: correctionFile,
  reversal: correctionFile,
  subsequent: correctionFile,
});
export type CorrectionFiles = z.infer<typeof CorrectionFiles>;
const correctionLink = z.strictObject({
  document: z.string().max(32000),
  trace: key,
  control: key,
  reference: key,
  amount: z.int(),
});
export const CorrectionChain = z.strictObject({
  original: correctionLink,
  reversal: correctionLink,
  subsequent: correctionLink,
});
export type CorrectionChain = z.infer<typeof CorrectionChain>;
const inquiryReason=z.enum(['STATUS','DELAY','CORRECTION']);
const inquiryEvent=z.enum(['OPEN','FOLLOW_UP','LEAD','CLOSE']);
export const ScheduleCommand = z.discriminatedUnion('action', [
  z.strictObject({
    action:z.literal('EMPLOYER_INQUIRY'), policy:fingerprint, reference, confirmed:z.literal(true),
    request:z.discriminatedUnion('kind',[
      z.strictObject({kind:z.literal('OPEN'),reason:inquiryReason,claim:z.string().regex(/^SYN-[a-zA-Z0-9-]{1,34}$/),receipt:z.uuid().optional()}),
      z.strictObject({kind:z.enum(['FOLLOW_UP','LEAD','CLOSE']),id:z.uuid(),sequence:z.int().positive(),task:z.uuid().nullable()}),
    ]),
  }),
  ConfigureMailbox, ReviewReceipt, ...contactCommands,
  z.strictObject({ ...codingRequest, action: z.literal('CONFIRM_POSTING') }),
  z.strictObject({ ...codingRequest, action: z.literal('STAGE_CORRECTION') }),
  z.strictObject({
    ...codingRequest,
    action: z.literal('ADJUSTMENT'),
    decision: z.enum(['PROPOSE', 'AUTHORIZE', 'DECLINE']),
    reference,
  }),
  z.strictObject({
    ...codingRequest,
    action: z.literal('DISPUTE_DECISION'),
    decision: z.enum(['ESCALATE', 'APPEAL', 'NO_CHANGE']),
    reference,
  }),
  z.strictObject({
    ...codingRequest,
    action: z.literal('CODING_REPLY'),
    result: z.enum(codingResults),
    reference,
    received: z.iso.date(),
  }),
  z.strictObject({ ...codingRequest, action: z.literal('CLOSE_REQUEST') }),
  z.strictObject({
    action: z.literal('STEP'),
    taskId: z.uuid(),
    fingerprint,
    step: ScheduleStep,
    confirmed: z.literal(true),
  }),
  z.strictObject({
    action: z.literal('ACTIVATE'),
    previous: z.int().nonnegative(),
    fingerprint,
    confirmed: z.literal(true),
  }),
  z.strictObject({
    action: z.literal('RECORD'),
    taskId: z.uuid(),
    fingerprint,
    confirmed: z.literal(true),
    outcome: z.enum(scheduleOutcomes),
    dispute: DisputeOpening.optional(),
  }),
]);
export type ScheduleCommand = z.infer<typeof ScheduleCommand>;
export const PricingGuide = z.strictObject({
  version: z.literal('guided-claims-v1'),
  provider: z.string().regex(/^[A-Za-z0-9 ._-]{1,32}$/),
  signed: z.strictObject({
    citations: z.tuple([
      z.literal('service code'),
      z.literal('modifiers'),
      z.literal('dated schedule'),
    ]),
    gaps: z.tuple([]),
    kind: z.literal('HUMAN_REVIEW'),
    action: z.literal('Compare the cited amendment in a linked recheck'),
  }),
  missing: z.strictObject({
    citations: z.tuple([z.literal('service code'), z.literal('modifiers')]),
    gaps: z.tuple([z.literal('dated schedule')]),
    kind: z.literal('INSUFFICIENT'),
    action: z.literal('Obtain a signed entry from the schedule owner'),
  }),
});
const correctionLine = z.strictObject({
  control: key,
  service: key,
  modifiers: z.array(key),
  date: z.iso.date(),
  location: z.string().regex(/^\d{2}$/),
  revenue: z
    .string()
    .regex(/^\d{4}$/)
    .nullable(),
  units: z.int().positive(),
  billed: z.int().nonnegative(),
});
const correctionDiff = z.strictObject({
  kind: z.enum(['Added', 'Removed', 'Changed', 'Unchanged']),
  before: correctionLine.nullable(),
  after: correctionLine.nullable(),
  allowed: z.int().nonnegative().nullable(),
});
const rosterProof = z.strictObject({
  version: key,
  through: z.iso.date(),
  matched: z.boolean(),
  findings: z
    .array(
      z.strictObject({
        line: key,
        suffix: z
          .string()
          .regex(/^\d{4}$/)
          .nullable(),
        override: z.boolean(),
        periods: z.array(
          z.strictObject({
            start: z.iso.date(),
            end: z.iso.date(),
            participating: z.boolean(),
          }),
        ),
        role: z.enum(['billing', 'rendering', 'attending']),
        result: z.enum([
          'Verify service date',
          'Verify provider identity',
          'Request current roster',
          'Clarify overlapping entries',
          'Request dated participation',
          'Matched',
          'Review nonparticipation',
        ]),
      }),
    )
    .min(1),
});
export const ScheduleInbox = z.strictObject({
  heldInquiryCount:z.int().nonnegative().optional(),
  inquiries:z.array(z.strictObject({
    intake:z.strictObject({receipt:z.uuid(),ordinal:z.int().positive(),reason:z.enum(['DUPLICATE','REUSED_CONTROL'])}).optional(),
    id:z.uuid(),task:z.uuid().nullable(),sequence:z.int().positive(),opened:z.iso.datetime(),reason:inquiryReason,
    owner:z.enum(['admin','reviewer','pricing','finance','benefits']), lead:z.boolean(),
    events:z.array(z.strictObject({kind:inquiryEvent,at:z.iso.datetime(),reference,revision:z.int().positive()})),
  })).optional(),
  mailboxSetup:MailboxSetup.optional(),
  receiptReview:z.array(ReceiptReview).optional(),
  sourceRequests: z.array(z.strictObject({
    contact: ContactView,
    requestId: z.uuid(),
    external:z.enum(['SETTLEMENT','DELIVERY']).optional(),
    line: z.string().regex(/^(all|\d+)$/),
    revision: z.int().positive(),
    correction: z.boolean(),
  }).refine(v=>v.external ? v.line==='all' && !v.correction : v.line!=='all')).optional(),
  outstanding: z.int().nonnegative(),
  active: profile.nullable(),
  choices: z.array(profile),
  rows: z.array(
    z.strictObject({
      taskId: z.uuid(),
      fingerprint,
      ordinal: z.int().positive(),
      revision: z.int().positive(),
      form: key,
      reason: key,
      line: z.string().nullable(),
      comparable: z.boolean(),
      handoffTeam: z.enum(['finance','reviewer','pricing','benefits','admin']).optional(),
      participation: rosterProof.optional(),
      providerHistory: z
        .array(
          z.strictObject({
            revision: z.int().positive(),
            recordedAt: z.iso.datetime(),
            outcome: z.enum(['REQUEST_EVIDENCE', 'CONFIRM_PROVIDER']),
            participation: rosterProof,
          }),
        )
        .optional(),
      confirmedRoster: key.optional(),
      replacement: z
        .strictObject({
          original: key,
          payerControl: key,
          changes: z.array(correctionDiff).optional(),
          comparisonHold: z.enum([
            'MISSING_LINES', 'DUPLICATE_CONTROL', 'REVENUE', 'ORIGINAL_SETTING', 'TOTAL',
            'REPLACEMENT_CONTROL', 'REPLACEMENT_LINE',
          ]).optional(),
          originalIssues: z.array(z.strictObject({
            control: key,
            issue: z.enum(['PROCEDURE', 'MODIFIER', 'REPEATED_MODIFIER']),
          })).optional(),
          billed: z.int().nonnegative(),
          reason: key,
        })
        .optional(),
      unpaidVoid: z
        .strictObject({ original: key, payerControl: key, billed: z.int().nonnegative() })
        .optional(),
      steps: z.array(ScheduleStep),
      inspected: z.boolean(),
      termsContact:ContactView.optional(),
      rosterContact:ContactView.optional(),
      rateEvidence: z
        .strictObject({
          line: key,
          service: key,
          modifiers: z.array(key),
          location: z.string(),
          date: z.iso.date(),
          schedule: key,
          from: z.iso.date(),
          through: z.iso.date(),
          setting: z.enum(['PROFESSIONAL', 'OUTPATIENT']),
          basis: z.enum(['APPLICABLE', 'CONFLICT', 'MISSING', 'COMPETING']),
          candidates: z
            .array(
              z.strictObject({
                id: key,
                basis: z.enum(['PER_UNIT', 'FLAT', 'PER_DIEM', 'PERCENT_OF_CHARGES', 'DRG']),
                rateCents: z.int().nonnegative().nullable(),
                percentBps: z.int().nonnegative().nullable(),
              }),
            )
            .optional(),
        })
        .optional(),
      archiveCheck: z.enum(['VERIFIED', 'UNAVAILABLE']).optional(),
      guidance: z.union([
        z.strictObject({ provider: PricingGuide.shape.provider, action: z.null() }),
        ...[PricingGuide.shape.signed, PricingGuide.shape.missing].map((result) =>
          result.extend({ provider: PricingGuide.shape.provider, question: z.string().endsWith('?') }),
        ),
      ]).nullable(),
      amendment: z
        .strictObject({
          document: key,
          from: z.iso.date(),
          through: z.iso.date(),
          matches: z.boolean(),
          differences: z
            .array(z.enum(['setting', 'location', 'service', 'modifiers', 'effective dates', 'revenue code']))
            .optional(),
          submitted: key,
          submittedModifiers: z.array(key),
          location: key,
          submittedLocation: key,
          revenue: z.string().regex(/^\d{4}$/).optional(),
          service: key,
          modifier: key.nullable(),
        })
        .nullable(),
      exposure: z
        .strictObject({
          postingCandidate: z.uuid().optional(),
          chain: CorrectionChain.optional(),
          adjustment: Adjustment.optional(),
          kind: z.enum(['Replacement', 'Void']),
          expected: z.int().nonnegative(),
          bank: z.enum(['PENDING', 'SETTLED', 'RETURNED']).nullable(),
          bankAmount: z.int().nonnegative().nullable(),
          paid: z.int().nonnegative().nullable(),
          acknowledged: z.boolean(),
        })
        .optional(),
      settlement: z
        .strictObject({
          original: key,
          trace: key,
          amount: z.int().positive(),
          authorized: z.boolean(),
          correctionTrace: key.nullable(),
          payee: key.nullable(),
        })
        .nullable(),
      submittedCoding: z.array(z.strictObject({
        service: z.string().regex(/^[A-Z0-9]{5}$/),
        modifiers: z.array(z.string().regex(/^[A-Z0-9]{2}$/)).max(4),
        location: z.string().regex(/^\d{2}$/),
        revenue: z.string().regex(/^\d{4}$/).nullable(),
      })).optional(),
      lines: z.array(
        z.strictObject({
          line: z.string(),
          billedCents: z.int(),
          units: z.string(),
          dates: z.array(z.string()),
        }),
      ),
      matches: z.array(
        z.strictObject({ line: z.string(), entry: key, allowedCents: z.int().positive() }),
      ),
      outcome: z.enum(scheduleOutcomes).nullable(),
      requestedAt: z.iso.datetime().optional(),
      disputes: z
        .array(
          DisputeOpening.extend({
            postingConfirmation: z.strictObject({
              reference, amount: z.int().nonnegative(), current: z.boolean(), recordedAt: z.iso.datetime()
            }).nullish(),
            staged: z
              .strictObject({ chain: CorrectionChain, recordedAt: z.iso.datetime() })
              .nullable(),
            requestId: z.uuid(),
            contract: key,
            owner: key,
            events: z
              .array(
                z.strictObject({
                  mine: z.boolean(),
                  decision: z.enum([
                    'OPEN',
                    'ESCALATE',
                    'APPEAL',
                    'NO_CHANGE',
                    'PROPOSE',
                    'AUTHORIZE',
                    'DECLINE',
                  ]),
                  adjustment: Adjustment.nullable(),
                  current: z.boolean(),
                  reference,
                  recordedAt: z.iso.datetime(),
                }),
              )
              .min(1),
          }),
        )
        .optional(),
      pricingHistory: z.array(z.strictObject({
        revision: z.int().positive(),
        outcome: z.enum(['REQUEST_EVIDENCE', 'CONFIRM_COMPARISON']),
        entries: z.array(z.strictObject({ line: key, entry: key, allowedCents: z.int().positive() })),
        recordedAt: z.iso.datetime(),
        schedule: key,
        reason: key,
        line: key.nullable(),
        service: key.nullable(),
        date: z.iso.date().nullable(),
      })).optional(),
      codingHistory: z
        .array(
          z.strictObject({
            service: key,
            modifiers: z.array(key),
            date: z.iso.date(),
            requestId: z.uuid(),
            events: z.array(
              z.strictObject({
                result: z.enum([...codingResults, 'CLOSED']),
                reference: reference.nullable(),
                received: z.iso.date().nullable(),
                recordedAt: z.iso.datetime(),
                revision: z.int().positive(),
              }),
            ),
            route: z.enum(codingRoutes),
            mappingBlocked: z.boolean(),
            revision: z.int().positive(),
            line: key,
            requestedAt: z.iso.datetime(),
          }),
        )
        .optional(),
    }),
  ),
});
export type ScheduleInbox = z.infer<typeof ScheduleInbox>;

// Private, server-side test configuration. A receipt must be assigned independently
// of the employer identifier submitted by a trading partner.
const cents = z.int().nonnegative();
const snapshot = z.strictObject({
  correctionFiles: CorrectionFiles.optional(),
  posting: PostingEvidence.optional(),
  original: key,
  payerControl: key,
  submittedReference: key,
  provider: key,
  billed: cents,
  form: z.enum(['837P', '837I']),
  trace: key,
  expected: cents,
  paid: cents,
  payment: cents,
  bank: z.strictObject({
    trace: key,
    amount: cents,
    state: z.enum(['PENDING', 'SETTLED', 'RETURNED']),
  }),
  acknowledged: z.boolean(),
  issues: z.array(key),
  correction: z
    .strictObject({
      reference: key,
      payee: key,
      trace: key,
      billed: cents,
      approvedDigest: fingerprint,
      document: z.string().max(32000),
    })
    .optional(),
});
// Read-only test transport receipts pinned by the workspace administrator.
// Response and pickup evidence are independent of processing assignments.
const TestIntakeEvidence = z.strictObject({
  receipt:z.uuid(), archive:fingerprint, policy:fingerprint,
  control:z.string().regex(/^\d{9}$/), response:fingerprint,
  generated:z.iso.datetime(), published:z.iso.datetime(), publication:fingerprint,
  pickup:z.strictObject({at:z.iso.datetime(),digest:fingerprint}).optional(),
});
export const ManagedSettings = z
  .strictObject({
    finance: FinanceHost.optional(),
    testMailbox: TestMailbox.optional(),
    intakeResends: z.array(z.strictObject({
      rejected:z.uuid(),replacement:z.uuid(),policy:fingerprint,
    })).max(10000).optional(),
    intakeEvidence: z.array(TestIntakeEvidence).max(10000).optional(),
    profiles: z.array(ProcessingPolicy).min(1),
    guidance: PricingGuide.optional().catch(undefined),
    receipts: z.array(
      z.strictObject({
        id: z.uuid(),
        sha256: fingerprint,
        ordinal: z.int().positive(),
        prior: snapshot.optional(),
        unpaidOriginal: z
          .strictObject({
            original: key,
            payerControl: key,
            form: z.enum(['837P', '837I']),
            billed: cents,
            comparison: z
              .strictObject({
                stableControls: z.literal(true),
                lines: z.array(correctionLine).min(1),
              })
              .optional(),
            payment: z.literal('NONE'),
            remit: z.literal('NONE'),
          })
          .optional(),
        amendment: z
          .strictObject({
            document: key,
            digest: fingerprint,
            service: key,
            modifier: key.nullable(),
            setting: z.enum(['PROFESSIONAL', 'OUTPATIENT']),
            revenue: z.string().regex(/^\d{4}$/).optional(),
            location: z.string().regex(/^\d{2}$/),
            from: z.iso.date(),
            through: z.iso.date(),
          })
          .optional(),
      }),
    ),
  })
  .superRefine(({ profiles, receipts }, ctx) => {
    // One employer/group per runtime. A single original cannot back two
    // assignments, even when one describes it as unpaid.
    const originals = new Set<string>();
    const controls = new Set<string>();
    for (const { prior, unpaidOriginal } of receipts) {
      const entry = prior ?? unpaidOriginal;
      if (!entry) continue;
      const control = entry.form + '/' + entry.payerControl;
      if ((prior && unpaidOriginal) || originals.has(entry.original) || controls.has(control))
        ctx.addIssue({ code: 'custom', message: 'Ambiguous original claim assignment' });
      originals.add(entry.original);
      controls.add(control);
    }
    if (
      profiles.some(
        (p) => p.organization !== profiles[0]?.organization || p.group !== profiles[0]?.group,
      ) ||
      new Set(profiles.map((p) => p.revision)).size !== profiles.length ||
      new Set(receipts.map((r) => r.id + '/' + r.ordinal)).size !== receipts.length
    )
      ctx.addIssue({ code: 'custom', message: 'Duplicate or mixed scope' });
  });
export type ManagedSettings = z.infer<typeof ManagedSettings>;
// UUIDs identify the same database record regardless of letter case.
// Issuer subjects are opaque strings and retain their original case.
export const ManagedSessions = z
  .array(
    z.strictObject({
      tokenId: z.uuid(),
      sub: key,
      employeeId: z.uuidv4(),
      workspaceKey: z.uuidv4(),
      grantId: z.uuidv4(),
      expectedRole: z.enum(['admin', 'benefits', 'pricing', 'finance', 'reviewer', 'observer']),
    }),
  )
  .refine(
    (rows) =>
      new Set(rows.map((r) => r.tokenId.toLowerCase())).size === rows.length &&
      new Set(rows.map((r) => r.workspaceKey.toLowerCase())).size === rows.length,
  );

export const EmployeeGrants = z
  .array(
    z.strictObject({
      grantId: z.uuidv4(),
      employeeId: z.uuidv4(),
      sub: key,
      organization: key,
      group: key,
      role: z.enum(['admin', 'benefits', 'pricing', 'finance', 'reviewer', 'observer']),
    }),
  )
  .refine(
    (rows) =>
      new Set(rows.map((r) => r.grantId.toLowerCase())).size === rows.length &&
      new Set(rows.map((r) => r.sub)).size === rows.length &&
      new Set(rows.map((r) => r.employeeId.toLowerCase())).size === rows.length,
  );

// Read-only managed intake. A control registration does not prove that a response was sent.
export const IntakeRejections = z.strictObject({
  policy: fingerprint,
  organization: key,
  group: key,
  partner: key,
  withheld: z.int().nonnegative(),
  rows: z.array(z.strictObject({
    receipt: z.uuid(),
    received: z.iso.datetime(),
    reason: z.enum(['DUPLICATE', 'REUSED_CONTROL']),
    level: z.literal('INTERCHANGE'),
    claims: z.array(z.int().positive()).nonempty(),
    resend:z.strictObject({receipt:z.uuid(),received:z.iso.datetime()}).optional(),
    acknowledgment: z.enum(['UNVERIFIED','TEST_PUBLISHED','TEST_PICKED_UP']),
    response: z.strictObject({
      control:z.string().regex(/^\d{9}$/), digest:fingerprint, published:z.iso.datetime(),
      pickedUp:z.iso.datetime().optional(),
    }).optional(),
  })),
});
export type IntakeRejections = z.infer<typeof IntakeRejections>;
