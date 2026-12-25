import { AccumulatorEvidence, balanceSummary } from './accumulatorEvidence.js';
import { z } from 'zod';

// Local rehearsal only. These entries document an internal review, never an
// active rule. A result has no authority over claim or benefit adjudication.
export const planPrefix = 'Plan evidence. ';
export const PlanStep = z.enum(['REQUEST','CLARIFY','MATCH','DRAFT','CORRECT','REJECT','VERIFY','CANCEL','NO_RULE']);
export type PlanStep = z.infer<typeof PlanStep>;
const legacyNotes: Record<PlanStep,string> = {
  NO_RULE: 'The plan administrator confirmed in writing that no provision governs this service date. Keep payment held for manual policy review.',
  REQUEST: 'I recorded the external request for the governing plan section and effective dates. Awaiting the plan administrator.',
  CLARIFY: 'The response is missing, expired or conflicting. I requested clarification from the plan administrator. Keep the hold.',
  MATCH: 'I compared the dated response with the existing sample rule in Plan Alpha, Section Blue. No change proposed.',
  DRAFT: 'I recorded the approved source for the missing sample rule. Draft Plan Alpha, Section Blue, effective April through December, twenty twenty six.',
  CORRECT: 'I compared the sample configuration with the administrator response. Replace Section Gray with Section Blue for Plan Alpha, effective April through December, twenty twenty six.',
  REJECT: 'I rejected the proposed rule reference. Obtain clarification from the plan administrator before another comparison.',
  VERIFY: 'I confirmed the sample plan, service date and Section Blue against the administrator response. Bundling evidence is still required. Payment remains held.',
  CANCEL: 'I withdrew this request. The plan question remains unresolved and payment stays on hold.',
};
export const planNotes = {
  ...legacyNotes,
  MATCH: 'I linked the existing provision from the dated plan response to this claim.',
  DRAFT: 'I recorded a missing provision from the dated plan response for verification.',
  CORRECT: 'I proposed a corrected reference from the dated plan response.',
  VERIFY: 'I verified the plan reference against the written response and service date. Payment remains held.',
};
const identifier = z.string().regex(/^[A-Z0-9][A-Z0-9.-]{0,19}$/);
export const PlanReference = z.strictObject({
  plan:identifier, section:identifier, version:identifier,
  kind:z.enum(['BUNDLE','EXCLUSION','COST_SHARE']),
  start:z.iso.date(), end:z.iso.date(),
}).refine(r => r.start <= r.end);
export type PlanReference = z.infer<typeof PlanReference>;
export const ruleTypes = {
  BUNDLE: ['Bundled service','Check for a related visit and evidence that this service was included.'],
  EXCLUSION: ['Coverage exclusion','Verify that the exclusion applies and check for exceptions.'],
  COST_SHARE: ['Member cost share','Check the deductible, accumulators and member responsibility.'],
} as const;
const wordingV1 = {
  DATES: 'Please confirm the effective dates for the service date shown.',
  VERSION: 'Please provide the governing plan ID, section and document version.',
  CONFLICT: 'Please reconcile the conflicting provisions and identify which applies.',
  ENROLLMENT: 'Please confirm the employer group and plan enrollment for this service date.',
} as const;
export const clarificationReasons = Object.freeze({...wordingV1});
export const withdrawalReasons = {
  DUPLICATE: 'Another request covers this question.',
  WRONG_SOURCE: 'The request went to the wrong source.',
  RATE: 'Pricing needs to review the rate first.',
} as const;
export const PlanReason = z.enum(['DATES','VERSION','CONFLICT','ENROLLMENT','DUPLICATE','WRONG_SOURCE','RATE']);
export const planReasons = { ...clarificationReasons, ...withdrawalReasons };
const responseId = z.string().regex(/^SYN-[A-Z0-9][A-Z0-9.-]{0,15}$/);
export const PolicyAbsence = z.strictObject({
  // Historical records predate authority capture. New commands require it.
  authority:responseId.optional(),
  source:responseId,
  received:z.iso.date(),
  serviceDate:z.iso.date(),
  service:identifier,
});
export type PolicyAbsence=z.infer<typeof PolicyAbsence>;
export function absenceSummary(a:PolicyAbsence) {
  return 'No governing rule · '+a.service+' · '+a.serviceDate+' · Authority '+(a.authority ?? 'not recorded')+' · '+a.source+' · Received '+a.received;
}
export function canRecordPolicyAbsence(status:string) {
  return ['Missing enrollment','Ambiguous enrollment','Missing version','Missing provision'].includes(status);
}
export function validPolicyAbsence(value:{step:PlanStep;absence?:PolicyAbsence | undefined}) {
  return (value.step==='NO_RULE') === !!value.absence;
}
export const WrittenReply = PolicyAbsence.pick({source:true, received:true}).extend({
  authority:PolicyAbsence.shape.source,
});
export function writtenSummary(reply:z.infer<typeof WrittenReply>){
  return 'Authority '+reply.authority+' · Reference '+reply.source+' · Received '+reply.received;
}
// Freeze this wording for v1. Future templates require their own version.
export function clarificationRequest(line:{code:string|null;serviceDate:string}, reason:z.infer<typeof PlanReason>) {
  if (!line.code || !Object.hasOwn(wordingV1, reason)) throw Error('INVALID_REVIEW_UPDATE');
  const prompt = wordingV1[reason as keyof typeof wordingV1];
  return {version:1 as const, service:line.code, serviceDate:line.serviceDate,
    text:'Service '+line.code+' on '+line.serviceDate+'. '+prompt+' Please respond in writing.'};
}
export const ClarificationRequest = z.strictObject({
  version:z.literal(1), service:identifier, serviceDate:z.iso.date(), text:z.string().max(240),
});
export const PlanRecord = z.strictObject({
  clarification:ClarificationRequest.optional(),
  written:WrittenReply.optional(),
  absence:PolicyAbsence.optional(),
  step:PlanStep, reference:PlanReference.optional(), confirmed:z.literal(true),
  reason:PlanReason.optional(), ruleId:z.uuid().optional(),
  event:z.uuid(), employee:z.uuid().nullable(),
}).refine(validPolicyAbsence).refine(({clarification,step,reason}) => !clarification ||
  (step==='CLARIFY' && !!reason && Object.hasOwn(wordingV1,reason) && !!clarification.service &&
   clarification.text===clarificationRequest({code:clarification.service,serviceDate:clarification.serviceDate},reason).text));
export type PlanRecord = z.infer<typeof PlanRecord>;
export function planSummary(r:PlanReference) {
  return ruleTypes[r.kind][0]+' · '+r.plan+' · Section '+r.section+' · Version '+r.version+' · '+r.start+' to '+r.end;
}
export function planReferenceApplies(r:PlanReference, lines:{serviceDate:string;code:string|null}[]) {
  return lines.length===1 && !!lines[0]?.code && lines[0].serviceDate >= r.start && lines[0].serviceDate <= r.end;
}
export function planNote(step:PlanStep) {
  return planPrefix + planNotes[step];
}
type Entry = { action:string; note:string; revision:number };
export function latestPlan<T extends Entry>(entries:T[]) {
  return entries.filter(e => ['ASSIGN','NOTE'].includes(e.action) && e.note.startsWith(planPrefix))
    .sort((a,b) => b.revision - a.revision)[0];
}
// Claim history can arrive in either order. A clarification or withdrawal
// does not erase the most recent recorded provision.
export function previousPlanReference(entries: readonly {revision:number; plan_record?: unknown}[]) {
  const history = [...entries].sort((a, b) => b.revision - a.revision);
  for (const entry of history) {
    const reference = PlanRecord.safeParse(entry.plan_record).data?.reference;
    if (reference) return reference;
  }
}

export function planProgress(entries:Entry[]) {
  const latest = latestPlan(entries);
  if (!latest) return;
  return PlanStep.options.find(step => planNote(step) === latest.note || planPrefix + legacyNotes[step] === latest.note);
}
// Older comparisons saved a sample note with no written provision. Resume at
// evidence entry without repeating the external request or verifying a sample.
export function planActions(entries:(Entry & {plan_record?:unknown})[]) {
  const step = planProgress(entries);
  return planChoices(step && ['MATCH','DRAFT','CORRECT'].includes(step) &&
    !latestPlan(entries)?.plan_record ? 'REQUEST' : step);
}
export function planPending(step:PlanStep | undefined) {
  return !!step && step !== 'VERIFY' && step !== 'CANCEL' && step !== 'NO_RULE';
}
export function planChoices(step:PlanStep | undefined): PlanStep[] {
  switch (step) {
    case 'REQUEST': case 'CLARIFY': case 'REJECT':
      return ['MATCH','DRAFT','CORRECT','NO_RULE','CLARIFY','CANCEL'];
    case 'NO_RULE': return ['MATCH','DRAFT','CORRECT','CLARIFY'];
    case 'MATCH': case 'DRAFT': case 'CORRECT':
      return ['VERIFY','REJECT'];
    case 'VERIFY': return [];
    default:
      return ['REQUEST'];
  }
}
export function sampleRuleApplies(lines: {serviceDate:string;code:string|null}[]) {
  return lines.length === 1 && lines[0]?.code === 'ZERO' &&
    lines[0].serviceDate >= '2026-04-01' && lines[0].serviceDate <= '2026-12-31';
}

// Both the fictional adapter and the reviewer workspace use these bounded actions.
// A verified provision establishes which evidence to check, never final liability.
export const provisionChecks = {
  BUNDLE: 'VERIFY_RELATED_VISIT',
  EXCLUSION: 'CHECK_EXCEPTIONS',
  COST_SHARE: 'CHECK_ACCUMULATORS',
  MISSING: 'REQUEST_DATED_PROVISION',
} as const;

export function nextPlanEvidence(rule: PlanReference) {
  const check = provisionChecks[rule.kind];
  const drafts = {
    VERIFY_RELATED_VISIT: ['Request visit evidence', 'Awaiting the related visit record and proof that this service was included.'],
    CHECK_EXCEPTIONS: ['Request exception evidence', 'Awaiting confirmation that the exclusion applies and any exceptions were checked.'],
    CHECK_ACCUMULATORS: ['Request accumulator evidence', 'Awaiting dated deductible balances and member responsibility evidence.'],
  } as const;
  const [label, draft] = drafts[check];
  return { check, label, draft, citation: planSummary(rule), instruction: ruleTypes[rule.kind][1] };
}

export const supportTypes = {
  BUNDLE: 'Related visit',
  EXCLUSION: 'Exclusion and exceptions',
  COST_SHARE: 'Accumulator balances',
} as const;
export const SupportStep = z.enum(['REQUEST','RECEIVE','CONFIRM','DISPUTE','PRICE_REVIEW','RATE_DISPUTE','SOURCE_DISPUTE']);
export const SupportReply = z.strictObject({
  balances: AccumulatorEvidence.optional(),
  source: z.string().regex(/^SYN-[A-Z0-9]{1,20}$/),
  serviceDate: z.iso.date(),
  received: z.iso.date(),
  kind: PlanReference.shape.kind,
  section: PlanReference.shape.section,
  version: PlanReference.shape.version,
  plan: PlanReference.shape.plan,
  outcome: z.enum(['SUPPORTS','CONFLICTS','INCOMPLETE']),
});
export type SupportReply = z.infer<typeof SupportReply>;
const supportBase = z.object({confirmed:z.literal(true), planEvent:z.uuid()});
export const SupportCheck = z.discriminatedUnion('step',[
  supportBase.extend({step:z.literal('REQUEST')}).strict(),
  supportBase.extend({step:z.literal('RECEIVE'), request:z.uuid(), reply:SupportReply}).strict(),
  supportBase.extend({step:z.enum(['CONFIRM','DISPUTE','PRICE_REVIEW','RATE_DISPUTE','SOURCE_DISPUTE']), request:z.uuid(), response:z.uuid()}).strict(),
]);
export type SupportCheck = z.infer<typeof SupportCheck>;
export const SupportRecord = z.strictObject({
  step:SupportStep, planEvent:z.uuid(), reference:PlanReference, event:z.uuid(), employee:z.uuid().nullable(),
  request:z.uuid(), requestRevision:z.int().positive(), serviceDate:z.iso.date(), response:z.uuid().optional(),
  reply:SupportReply.optional(), confirmed:z.literal(true),
  pricing:z.strictObject({schedule:z.uuid(), entry:z.string(), code:z.string(), priced:z.int().nonnegative()}).optional(),
});
export type SupportRecord = z.infer<typeof SupportRecord>;
export const supportNotes = {
  PRICE_REVIEW:'I compared the allowance and recorded price. Check the written allowance against the fee schedule. Keep payment on hold.',
  RATE_DISPUTE:'Pricing found a schedule discrepancy. Keep the claim held for a corrected schedule and comparison.',
  SOURCE_DISPUTE:'Pricing verified the rate against the schedule. Obtain a corrected written allowance before disposition.',
  RECEIVE:'Supporting evidence received. Compare the written response before disposition.',
  CONFIRM:'Supporting evidence reviewed. Payment remains held for policy disposition.',
  DISPUTE:'Supporting evidence disputed. Clarification is required before disposition.',
} as const;

export const supportStatus = {
  PRICE_REVIEW:'Sent to Pricing', RATE_DISPUTE:'Schedule correction pending', SOURCE_DISPUTE:'Written correction requested',
  REQUEST:'Requested', RECEIVE:'Received', CONFIRM:'Confirmed', DISPUTE:'Disputed',
} as const;
export function supportSummary(item:SupportRecord) {
  const r=item.reply;
  return [planSummary(item.reference),'Service date '+item.serviceDate,'Request revision '+item.requestRevision,
    ...(item.pricing ? ['Schedule '+item.pricing.schedule,'Entry '+item.pricing.entry,
      'Service '+item.pricing.code,'Recorded cents '+item.pricing.priced] : []),
    'Verified provision '+item.planEvent, ...(r ? [r.source,'Received '+r.received,
    {SUPPORTS:'Supports the provision',CONFLICTS:'Conflicting evidence',INCOMPLETE:'Incomplete evidence'}[r.outcome],
    ...(r.balances ? [balanceSummary(r.balances,r.serviceDate)] : []), 'Response '+item.response] : [])].join(' · ');
}

// Review notes and prior-claim comparisons preserve the current evidence task.
// Never infer continuity across a revision gap or a change of owner.
export function activeEvidenceUpdate<T extends {
  revision: number;
  action: string;
  owner: string;
  acting_role?: string | null;
  support_record?: unknown;
  plan_record?: unknown;
  investigation?: unknown;
  roster_record?: unknown;
  proposal?: unknown;
}>(updates: readonly T[], revision: number): T | undefined {
  const byRevision = new Map(updates.map(u => [u.revision, u]));
  if (byRevision.size !== updates.length) return;
  for (let n = revision; n > 0; n--) {
    const row = byRevision.get(n);
    if (!row) return;
    if (row.support_record || row.plan_record) return row;
    if (row.action !== 'NOTE' || row.owner !== 'REVIEWER' || row.acting_role !== 'REVIEWER' ||
        row.investigation || row.roster_record || row.proposal) return;
  }
}
