import { z } from 'zod';
import { EdiVersion } from './ediTemplates.js';

// Narrow test allowlist only. A listed code never establishes partner permission.
export const responseCatalog = {
  revision: 'SYN-5010-1',
  TA1: { source: '00501', interchange: ['000', '001', '025'] },
  '999': { source: '005010X231A1', transaction: ['A', 'R'], group: ['A', 'P', 'R'] },
  '277CA': {
    source: '005010X214',
    receipt: 'A1:19:PR',
    accepted: 'A2:20:PR',
    missingId: 'A6:755:IL',
    wrongPayer: 'A3:116',
  },
  '835': {
    source: '005010X221A1',
    contract: 'CO:45',
    deductible: 'PR:1',
    coinsurance: 'PR:2',
    copay: 'PR:3',
    excluded: 'CO:96',
    remark: 'N130',
  },
} as const;

const key = z.string().regex(/^SYN-[A-Z0-9-]{1,30}$/);
const time = z.int().positive();
const sha = z.string().regex(/^[0-9a-f]{64}$/);
const permission = z.strictObject({
  revision: key,
  issuer: z.literal('Rezilient'),
  ownership: z.literal(true),
  timing: z.literal(true),
  correction: z.literal(true),
  rerouting: z.literal(true),
  acceptedClaimPolicy: z.literal(true),
  code: z.literal(responseCatalog['277CA'].wrongPayer),
});
export const ReplyPolicy = z
  .strictObject({
    catalog: z.literal(responseCatalog.revision),
    edi: EdiVersion,
    revision: key,
    form: z.enum(['837P', '837I']),
    organization: key,
    group: key,
    validFrom: time,
    through: time,
    author: key,
    reviewer: key,
    decision: z.literal('test-only'),
    wrongPayer: permission.optional(),
    missingIdentifier: z.boolean(),
  })
  .refine(
    (v) =>
      v.author !== v.reviewer &&
      v.through >= v.validFrom &&
      v.edi.profile.environment === 'Test' &&
      v.edi.profile.employer === v.organization &&
      v.edi.profile.partner.startsWith('SYN-') &&
      (v.form === '837P' ? v.edi.profile.professional : v.edi.profile.institutional) &&
      (!v.wrongPayer || v.wrongPayer.revision === v.revision),
  );
export type ReplyPolicy = z.infer<typeof ReplyPolicy>;
export const ReplyReview = z.strictObject({
  receipt: z.uuid(),
  archive: sha,
  ordinal: z.int().positive(),
  reference: key,
  policy: key,
  profile: z.int().positive(),
  reviewer: key,
  role: z.enum(['reviewer', 'benefits']),
  confirmed: z.literal(true),
  at: time,
  stage: z.enum(['pending', 'accepted', 'rejected']),
  reason: z.enum(['accepted', 'wrong-payer', 'identifier']),
  source: key,
  eligibility: z.enum(['unverified', 'active', 'inactive', 'outside-all-groups']),
  feedCurrent: z.boolean(),
  dependentChecked: z.boolean(),
  routingVerified: z.boolean(),
  datedMembershipChecked: z.boolean(),
});
export type ReplyReview = z.infer<typeof ReplyReview>;
