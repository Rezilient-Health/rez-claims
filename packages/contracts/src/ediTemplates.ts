import { z } from 'zod';

export const ediGuides = {
  '837P': '005010X222A1',
  '837I': '005010X223A2',
  '835': '005010X221A1',
  '999': '005010X231A1',
  '277CA': '005010X214',
} as const;

const name = z.string().trim().min(1).max(64).regex(/^[A-Za-z0-9][A-Za-z0-9 .&'()-]*$/);
const code = (max: number) => z.string().trim().max(max).regex(/^[A-Za-z0-9._-]*$/);
const qualifier = z.string().regex(/^([A-Z0-9]{2})?$/);
export const responseIssuers = ['Confirm', 'Rezilient', 'Trading partner'] as const;
const issuer = z.enum(responseIssuers).optional();
const minutes = z.string().regex(/^([1-9][0-9]{0,3})?$/);
export const intakeResponses = [
  { key: 'ta1', label: 'TA1', issuer: 'ta1Issuer', window: 'ta1Minutes' },
  { key: 'syntax', label: '999', issuer: 'syntaxIssuer', window: 'syntaxMinutes' },
  { key: 'claim', label: '277CA', issuer: 'claimIssuer', window: 'claimMinutes' },
] as const;
const response = z.enum(['Confirm', 'Required', 'On error', 'Not requested']);
export const ediEnvironment = z.enum(['Test', 'Production']);
export const EdiProfile = z.strictObject({
  guides: z.strictObject({
    '837P': z.literal(ediGuides['837P']), '837I': z.literal(ediGuides['837I']),
    '835': z.literal(ediGuides['835']), '999': z.literal(ediGuides['999']),
    '277CA': z.literal(ediGuides['277CA']),
  }),
  partner: name,
  environment: ediEnvironment,
  employer: name,
  payerId: code(35),
  partnerQualifier: qualifier, partnerIsa: code(15), partnerGs: code(15),
  rezQualifier: qualifier, rezIsa: code(15), rezGs: code(15),
  professional: z.boolean(), institutional: z.boolean(), remittance: z.boolean(),
  transport: z.enum(['Confirm', 'S3', 'SFTP', 'HTTPS']),
  routeAlias: code(40),
  ta1: response, syntax: response, claim: response, remitReply: response,
  deadline: minutes,
  ta1Issuer: issuer, syntaxIssuer: issuer, claimIssuer: issuer,
  ta1Minutes: minutes.optional(), syntaxMinutes: minutes.optional(), claimMinutes: minutes.optional(),
  release: z.enum(['Confirm', 'Initiation', 'Settlement']),
  batching: z.enum(['Confirm', 'By payee', 'By payment', 'One claim']),
  duplicate: z.enum(['Confirm', 'Link and suppress', 'Manual review']),
  reused: z.enum(['Confirm', 'TA1 rejection', 'Manual review']),
}).refine((x) => x.professional || x.institutional || x.remittance,
  { message: 'Select at least one transaction.' })
  .refine((x) => !x.partnerIsa || x.partnerIsa !== x.rezIsa ||
    x.partnerQualifier !== x.rezQualifier, { message: 'Check the two interchange IDs.' });
export type EdiProfile = z.infer<typeof EdiProfile>;
export const EdiChange = z.strictObject({ profile: EdiProfile, base: z.int().min(0).max(1000000) });
export type EdiChange = z.infer<typeof EdiChange>;
export const EdiVersion = z.strictObject({
  profile: EdiProfile, version: z.int().positive(), at: z.iso.datetime(),
  author: z.enum(['admin', 'sandbox']),
});
export type EdiVersion = z.infer<typeof EdiVersion>;
export const EdiLibrary = z.array(EdiVersion);

export function blankEdiProfile(): EdiProfile {
  return {
    guides: { ...ediGuides },
    partner: '', employer: '', environment: 'Test', payerId: '',
    partnerQualifier: '', partnerIsa: '', partnerGs: '', rezQualifier: '', rezIsa: '', rezGs: '',
    professional: true, institutional: true, remittance: true,
    transport: 'Confirm', routeAlias: '', ta1: 'Confirm', syntax: 'Confirm', claim: 'Confirm',
    remitReply: 'Confirm', deadline: '', release: 'Confirm', batching: 'Confirm',
    duplicate: 'Confirm', reused: 'Confirm',
  };
}

export function wakeMedDraft(): EdiProfile {
  return { ...blankEdiProfile(), partner: 'FinThrive', employer: 'WakeMed', transport: 'S3' };
}

export function ediKey(p: EdiProfile) {
  return [p.partner, p.employer, p.environment]
    .map((v) => v.trim().replace(/ +/g, ' ').toLowerCase()).join('|');
}

// Common policy for draft guides, offline exercises and certification.
// No saved response window starts a live clock.
export function intakePolicy(profile: EdiProfile) {
  if (!profile.professional && !profile.institutional) return [];
  return intakeResponses.map(({ label, key, issuer, window }) => ({
    label, rule: profile[key], issuer: profile[issuer] ?? 'Confirm',
    window: profile[window] || profile.deadline,
  }));
}

export const intakeCases = {
  accepted: 'File and claims accepted',
  interchange: 'Interchange rejected',
  syntax: 'File syntax rejected',
  claim: 'One claim rejected',
  duplicate: 'Identical file received again',
  reused: 'Control reused with different content',
} as const;

export function previewIntake(profile: EdiProfile, scenario: keyof typeof intakeCases, elapsed: number) {
  if (!Number.isSafeInteger(elapsed) || elapsed < 0) throw Error('INVALID_ELAPSED_MINUTES');
  const hold = (reason: string) => ({ reason, responses: [] });
  if (profile.environment !== 'Test' || !(profile.professional || profile.institutional))
    return hold('Choose a Test template with an inbound transaction.');
  if (scenario === 'duplicate')
    return hold(profile.duplicate === 'Link and suppress'
      ? 'Link to the original receipt. Suppress the repeat file.'
      : 'Operations must verify the original receipt and duplicate handling.');
  if (scenario === 'reused' && (profile.reused !== 'TA1 rejection' || profile.ta1 === 'Not requested'))
    return hold('Operations must confirm the reused control and TA1 rule before proceeding.');
  const failed = { accepted: null, interchange: 'TA1', reused: 'TA1', syntax: '999', claim: '277CA' }[scenario];
  const responses = [];
  for (const reply of intakePolicy(profile)) {
    const rejected = failed === reply.label;
    if (reply.rule !== 'Not requested' && (reply.rule !== 'On error' || rejected)) {
      const pending = reply.rule === 'Confirm' || reply.issuer === 'Confirm' || !reply.window;
      const remaining = Number(reply.window) - elapsed;
      responses.push({
        ...reply, rejected,
        status: pending ? 'Confirm response terms' : remaining < 0 ? 'Overdue' :
          remaining === 0 ? 'Due now' : 'Within window',
        remaining: pending ? null : remaining,
      });
    }
    if (rejected) break;
  }
  return { responses, reason: responses.length ? '' : 'No response requested for this outcome.' };
}
