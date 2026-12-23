import { createHash } from 'node:crypto';
import { activeRosterUpdate, planComparison, reviewDecision, rosterOutcome,
  RosterRecord, RosterStep, type CanonicalClaim, type LocalReview } from '@rez-claims/contracts';

// Persisted single-line instructions are independent of the multi-line lab protocol.
const rosterInstruction = 'claims-comparison-v1';

// Called inside the locked local claim transaction, after rechecking the original
// submission, eligibility and assignment. This comparison never calls a model.
export function checkRosterReply(step: RosterStep, history: { revision: number; action: string; roster_record: unknown }[], review: LocalReview,
  canonical: CanonicalClaim, claim: string, revision: number, actor: string, event: string, employee: string | null) {
  step = RosterStep.parse(step);
  const line = canonical.lines[0];
  if (canonical.lines.length !== 1 || !line)
    throw Error('INVALID_REVIEW_UPDATE');
  const prior = history.flatMap(u => u.roster_record ? [RosterRecord.parse(u.roster_record)] : []);
  const active = activeRosterUpdate(history);
  const last = active && RosterRecord.parse(active.roster_record);
  if (step.step === 'RECEIVED') {
    if (step.provider !== canonical.billingNpi || last?.step === 'RECEIVED' ||
        last?.result === 'RECHECK_PROVIDER' ||
        prior.some(r => JSON.stringify(r.periods) === JSON.stringify(step.periods))) throw Error('STALE');
  } else if (last?.step !== 'RECEIVED' || last.version !== step.version ||
      last.provider !== canonical.billingNpi || last.source !== canonical.source.sha256 || last.roster !== review.roster ||
      last.instruction !== rosterInstruction) throw Error('STALE');
  const periods = step.step === 'RECEIVED' ? step.periods : last!.periods;
  const method = step.step === 'RECEIVED' ? step.method : last!.method;
  const version = step.step === 'RECEIVED' ? 'SYN-ROSTER-' +
    createHash('sha256').update(JSON.stringify([step.provider,periods])).digest('hex') : step.version;
  const decision = reviewDecision({submitted:canonical.lines, reasons:['PROVIDER_NOT_ON_LIST'],
    owner:'BENEFITS', escalated:true, review, authorized:true, blocked:false,
    hasWork:false, pricingReturned:false});
  const plan = planComparison({decision, organization:'SYN-TEST', workspace:'local',
    employee:employee ?? actor, role:'BENEFITS', claim, revision, session:actor, policy:'synthetic-only', enabled:true,
    available:[{read:'UPDATED_ROSTER',version}],
    inspected:prior.filter(r=>r.step==='CHECKED').map(r=>({read:'UPDATED_ROSTER',version:r.version}))});
  if (!plan || plan.lines.length !== 1 || plan.lines[0] !== line.lineNo) throw Error('STALE');
  return RosterRecord.parse({...step, version, method, source:canonical.source.sha256, roster:review.roster,
    event, employee, provider:canonical.billingNpi, instruction:rosterInstruction, line:line.lineNo, date:line.serviceDate, periods,
    result: step.step === 'CHECKED' ? rosterOutcome(periods,line.serviceDate) : 'PENDING'});
}
