import type { Overview } from './operations.js';
import { z } from 'zod';
import { intakePolicy, ediKey, type EdiVersion } from './ediTemplates.js';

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
export const CertificationRecord = z.discriminatedUnion('action', [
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
    original: ref.optional(),
    corrected: ref.optional(),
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
]).refine(entry => {
  if (entry.action !== 'test' || (!entry.original && !entry.corrected)) return true;
  return entry.scenario === 'Correction' && !!entry.original && !!entry.corrected &&
    new Set([entry.reference, entry.original, entry.corrected]).size === 3;
});

// Keep unpaired historical observations readable. New passing observations
// require both synthetic record IDs in addition to the independent result.
export const Certification = CertificationRecord.refine(entry =>
  entry.action !== 'test' || entry.scenario !== 'Correction' || entry.result !== 'Pass' ||
  !!entry.original);
export type Certification = z.infer<typeof Certification>;
export const CertificationLog = z.array(
  z.strictObject({
    entry: CertificationRecord,
    actor: z.enum(['admin', 'sandbox']),
    at: z.iso.datetime(),
  }),
);
export type CertificationLog = z.infer<typeof CertificationLog>;

export function progressFor(entries: Certification[]) {
  const results = new Map<string, string>();
  const evidence = new Map<string, Extract<Certification, { action: 'test' }>>();
  let response = '';
  for (const e of entries) {
    if (e.action === 'prepare') {
      results.clear();
      evidence.clear();
    }
    if (e.action === 'test') {
      results.set(e.scenario, e.result);
      evidence.set(e.scenario, e);
    }
    response = e.action === 'response' ? e.result : '';
  }
  const correction = evidence.get('Correction');
  const missingPair = correction?.result === 'Pass' && !correction.original;
  if (missingPair) {
    results.delete('Correction');
    if (response === 'Accepted') response = '';
  }
  const passed = certificationCases.filter((x) => results.get(x) === 'Pass').length;
  return { results, evidence, passed, response, missingPair, complete: passed === certificationCases.length };
}

// Plan documents and correction records may be shared across test plans.
// Neither can stand in for an independent result or written partner reply.
function supportingIds(entry: Certification): string[] {
  if (entry.action === 'prepare')
    return [entry.contact, entry.enrollment, entry.owner, entry.guide, entry.criteria, entry.pair];
  return entry.action === 'test' && entry.original && entry.corrected
    ? [entry.original, entry.corrected] : [];
}

// One stream per saved template version and direction. Old plans stay visible
// in history but cannot supply results after a configuration change.
export function certificationStream(
  history: CertificationLog,
  draft: EdiVersion,
  format: Certification['format'],
  settingsRevision: number,
) {
  const key = ediKey(draft.profile);
  const log = history.filter(({ entry: e }) =>
    e.key === key && e.version === draft.version && e.format === format);
  const previous = log.at(-1)?.entry;
  // Results and replies need independent proof across the profile's full
  // history. Preserve legacy conflicts for review without counting them.
  const references = new Set<string>();
  const supporting = new Set<string>();
  const duplicates = new Set<string>();
  for (const { entry } of history) {
    if (entry.key !== key) continue;
    for (const id of supportingIds(entry)) supporting.add(id);
    if (entry.action === 'prepare') continue;
    if (references.has(entry.reference)) duplicates.add(entry.reference);
    references.add(entry.reference);
  }
  let conflict = false;
  for (const { entry } of log) {
    if (entry.action === 'prepare') conflict = false;
    if (supportingIds(entry).some(id => references.has(id)) ||
        (entry.action !== 'prepare' && (duplicates.has(entry.reference) || supporting.has(entry.reference))))
      conflict = true;
  }
  const stale = conflict || (!!previous && previous.settingsRevision !== settingsRevision);
  const last = stale ? undefined : previous;
  const plan = stale ? undefined : log.slice().reverse().find(x => x.entry.action === 'prepare')?.entry;
  const state = progressFor(stale ? [] : log.map(({ entry }) => entry));
  const failed = certificationCases.filter(c => state.results.get(c) === 'Fail');
  const nextCase = failed[0] ?? certificationCases.find(c => !state.results.has(c));
  const summary = stale ? 'New plan needed'
    : !last ? 'Plan needed'
    : state.missingPair ? 'Correction proof needed'
    : state.response ? 'Reply ' + state.response.toLowerCase()
    : state.complete ? 'Awaiting reply'
    : failed.length ? failed.length + ' to retest'
    : state.passed + ' / ' + certificationCases.length + ' passed';
  return { log, previous, stale, conflict, references, supporting, last, state, nextCase, summary,
    plan: plan?.action === 'prepare' ? plan : undefined };
}

export function certificationIdIssue(stream: ReturnType<typeof certificationStream>, entry: Certification) {
  if (supportingIds(entry).some(id => stream.references.has(id)))
    return 'Use source IDs separate from recorded results and replies.';
  if (entry.action === 'prepare') return;
  if (stream.references.has(entry.reference))
    return 'This evidence ID was already recorded. Use a new ID for this result or reply.';
  if (stream.supporting.has(entry.reference))
    return 'This ID identifies a plan source or correction record. Use independent evidence for this result or reply.';
}

// Coordination is read-only. Only a dated, confirmed entry can change evidence.
export function certificationFollowUp(
  stream: ReturnType<typeof certificationStream>,
  today: string,
) {
  const { plan, stale, last, state, nextCase } = stream;
  if (stream.conflict) return 'Evidence ID reused. Record a new plan with independent evidence.';
  if (!plan) return stale ? 'Replace the plan for the current settings.' : 'Confirm enrollment and record a test plan.';
  if (plan.date > today) return 'Wait for the agreed test date or record a revised plan.';
  if (state.missingPair) return 'Retest Correction with the original and corrected records.';
  if (last?.action === 'response')
    return last.result === 'Declined'
      ? 'Review the decline and select the case to retest.'
      : 'Keep the written reply for separate launch review.';
  if (nextCase) return (state.results.get(nextCase) === 'Fail' ? 'Retest ' : 'Collect evidence for ') + nextCase + '.';
  return 'Obtain the written response for this direction.';
}

export function verifyEntry(
  draft: EdiVersion,
  entries: Certification[],
  next: Certification,
  today: string,
  mode: 'record' | 'history' = 'record',
) {
  if (mode === 'record' && !Certification.safeParse(next).success) throw Error('INVALID_EVIDENCE');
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
  if (next.action === 'response') {
    const state = progressFor(entries);
    const priorComplete = mode === 'history' && state.missingPair &&
      state.passed === certificationCases.length - 1;
    if (last.action !== 'test' || (next.result === 'Accepted' && !state.complete && !priorComplete))
      throw Error('INVALID_EVIDENCE');
  }
}

// Compare only the saved test template and saved connection settings. A written
// test response remains evidence even if configuration work is outstanding.
export function certificationPreparation(
  profile: EdiVersion['profile'],
  format: Certification['format'],
  settings: Overview['settings'],
) {
  if (profile.environment !== 'Test' || !profile[formats[format]]) throw Error('INVALID_DIRECTION');
  const outbound = format === '835';
  const route = settings.connections[outbound ? 'remit' : 'inbound'];
  const reply = settings.connections[outbound ? 'response' : 'outbound'];
  const missing = {
    Identifiers: [] as string[],
    Responses: [] as string[],
    Delivery: [] as string[],
    'Environment & defaults': [] as string[],
  };
  if (!profile.partnerQualifier || !profile.partnerIsa || !profile.partnerGs)
    missing.Identifiers.push('Partner interchange and application IDs');
  if (!profile.rezQualifier || !profile.rezIsa || !profile.rezGs)
    missing.Identifiers.push('Rezilient interchange and application IDs');
  if (!profile.payerId) missing.Identifiers.push('Payer ID');

  const replies = outbound
    ? [{ label: '835 acknowledgment', rule: profile.remitReply, issuer: 'Trading partner', window: profile.deadline }]
    : intakePolicy(profile);
  const active = replies.filter((r) => r.rule !== 'Not requested');
  for (const r of active)
    if (r.rule === 'Confirm') missing.Responses.push(r.label);
  for (const r of active) {
    if (r.issuer === 'Confirm') missing.Responses.push(r.label + ' issuer');
    if (!r.window) missing.Responses.push(outbound ? 'Response window' : r.label + ' response window');
  }
  const expectsReply = active.some((r) => outbound || r.issuer !== 'Trading partner');
  if (profile.duplicate === 'Confirm') missing.Responses.push('Duplicate handling');
  if (profile.reused === 'Confirm') missing.Responses.push('Reused control handling');
  if (!outbound && profile.reused === 'TA1 rejection' && profile.ta1 === 'Not requested')
    missing.Responses.push('Resolve conflicting TA1 instructions');
  if (profile.transport === 'Confirm' || profile.transport !== route.transport)
    missing.Delivery.push('Match the saved ' + route.transport + ' transport');
  if (expectsReply && route.transport !== reply.transport)
    missing.Delivery.push('Confirm separate reply transport · ' + reply.transport + ' for replies to ' + route.transport + ' files');
  if (!profile.routeAlias || profile.routeAlias !== settings.partner)
    missing.Delivery.push('Match the saved partner alias');
  if (outbound) {
    if (profile.release === 'Confirm' || profile.release.toUpperCase() !== settings.trigger)
      missing.Delivery.push('Match the saved 835 release timing');
    if (profile.batching === 'Confirm') missing.Delivery.push('835 grouping');
  }
  if (settings.environment !== 'test-preview')
    missing['Environment & defaults'].push('Select Test preview');
  return {
    route: route.path,
    reply: expectsReply ? reply.path : null,
    gaps: Object.entries(missing).filter(([, items]) => items.length),
    liveAllowed: false as const,
  };
}
