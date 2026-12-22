import { z } from 'zod';
import { ediKey, type EdiVersion } from './ediTemplates.js';

export const formats = {
  '837P': 'professional',
  '837I': 'institutional',
  '835': 'remittance',
} as const;
export const certificationCases = [
  'Acceptance',
  'Rejection',
  'Missing file',
  'Duplicate',
  'Correction',
  'Pickup',
  'Replay',
] as const;
const ref = z.string().regex(/^SYN-[A-Z0-9][A-Z0-9-]{0,35}$/);
const scope = {
  key: z.string().min(1).max(150),
  version: z.int().positive(),
  format: z.enum(['837P', '837I', '835']),
  base: z.int().nonnegative(),
  confirmed: z.literal(true),
  // Only historical evidence may omit the settings revision.
  settingsRevision: z.int().nonnegative().optional(),
};
export const Certification = z.discriminatedUnion('action', [
  z.strictObject({
    ...scope,
    action: z.literal('prepare'),
    enrollment: ref,
    contact: ref,
    owner: ref,
    guide: ref,
    pair: ref,
    criteria: ref,
    date: z.iso.date(),
  }),
  z.strictObject({
    ...scope,
    action: z.literal('test'),
    scenario: z.enum(certificationCases),
    result: z.enum(['Pass', 'Fail']),
    reference: ref,
    date: z.iso.date(),
  }),
  z.strictObject({
    ...scope,
    action: z.literal('response'),
    result: z.enum(['Accepted', 'Declined']),
    reference: ref,
    date: z.iso.date(),
  }),
]);
export type Certification = z.infer<typeof Certification>;
export const CertificationLog = z.array(
  z.strictObject({
    entry: Certification,
    actor: z.enum(['admin', 'sandbox']),
    at: z.iso.datetime(),
  }),
);
export type CertificationLog = z.infer<typeof CertificationLog>;

export function progressFor(entries: Certification[]) {
  const results = new Map<string, string>();
  let response = '';
  for (const e of entries) {
    if (e.action === 'prepare') results.clear();
    if (e.action === 'test') results.set(e.scenario, e.result);
    response = e.action === 'response' ? e.result : '';
  }
  const passed = certificationCases.filter((x) => results.get(x) === 'Pass').length;
  return { results, passed, response, complete: passed === certificationCases.length };
}

export function verifyEntry(
  draft: EdiVersion,
  entries: Certification[],
  next: Certification,
  today: string,
) {
  if (
    draft.profile.environment !== 'Test' ||
    !draft.profile[formats[next.format]] ||
    ediKey(draft.profile) !== next.key ||
    next.version !== draft.version ||
    entries.length !== next.base ||
    entries.some(
      (e) => e.key !== next.key || e.version !== next.version || e.format !== next.format,
    )
  )
    throw Error('STALE_EDI_DRAFT');
  if (next.action === 'prepare') return;
  if (entries.length && entries.at(-1)?.settingsRevision !== next.settingsRevision) throw Error('STALE_EDI_DRAFT');
  const last = entries.at(-1);
  if (
    !last ||
    next.date < last.date ||
    next.date > today ||
    entries.some((e) => e.action !== 'prepare' && e.reference === next.reference)
  )
    throw Error('INVALID_EVIDENCE');
  if (
    next.action === 'response' &&
    (last.action !== 'test' || (next.result === 'Accepted' && !progressFor(entries).complete))
  )
    throw Error('INVALID_EVIDENCE');
}
