import { z } from 'zod';

// Local rehearsal only. These entries document an internal review, never an
// active rule. A result has no authority over claim or benefit adjudication.
export const planPrefix = 'Plan evidence. ';
export const PlanStep = z.enum(['REQUEST','CLARIFY','MATCH','DRAFT','CORRECT','REJECT','VERIFY','CANCEL']);
export type PlanStep = z.infer<typeof PlanStep>;
export const planNotes: Record<PlanStep,string> = {
  REQUEST: 'I recorded the external request for the governing plan section and effective dates. Awaiting the plan administrator.',
  CLARIFY: 'The response is missing, expired or conflicting. I requested clarification from the plan administrator. Keep the hold.',
  MATCH: 'I compared the dated response with the existing sample rule in Plan Alpha, Section Blue. No change proposed.',
  DRAFT: 'I recorded the approved source for the missing sample rule. Draft Plan Alpha, Section Blue, effective April through December, twenty twenty six.',
  CORRECT: 'I compared the sample configuration with the administrator response. Replace Section Gray with Section Blue for Plan Alpha, effective April through December, twenty twenty six.',
  REJECT: 'I rejected the proposed rule reference. Obtain clarification from the plan administrator before another comparison.',
  VERIFY: 'I confirmed the sample plan, service date and Section Blue against the administrator response. Bundling evidence is still required. Payment remains held.',
  CANCEL: 'I withdrew this request. The plan question remains unresolved and payment stays on hold.',
};
export function planNote(step:PlanStep) {
  return planPrefix + planNotes[step];
}
type Entry = { action:string; note:string; revision:number };
export function planProgress(entries:Entry[]) {
  const latest = entries.filter(e => ['ASSIGN','NOTE'].includes(e.action) && e.note.startsWith(planPrefix))
    .sort((a,b) => b.revision - a.revision)[0];
  if (!latest) return;
  return PlanStep.options.find(step => planNote(step) === latest.note);
}
export function planPending(step:PlanStep | undefined) {
  return !!step && step !== 'VERIFY' && step !== 'CANCEL';
}
export function planChoices(step:PlanStep | undefined): PlanStep[] {
  switch (step) {
    case 'REQUEST': case 'CLARIFY': case 'REJECT':
      return ['MATCH','DRAFT','CORRECT', ...(step === 'CLARIFY' ? [] : ['CLARIFY' as const]),'CANCEL'];
    case 'MATCH': case 'DRAFT': case 'CORRECT':
      return ['VERIFY','REJECT'];
    default:
      return ['REQUEST'];
  }
}
export function sampleRuleApplies(lines: {serviceDate:string;code:string|null}[]) {
  return lines.length === 1 && lines[0]?.code === 'ZERO' &&
    lines[0].serviceDate >= '2026-04-01' && lines[0].serviceDate <= '2026-12-31';
}
