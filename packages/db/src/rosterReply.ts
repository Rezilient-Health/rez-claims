import { comparisonVersion, planComparison, replies, reviewDecision, rosterOutcome,
  RosterRecord, type RosterStep, type CanonicalClaim, type LocalReview } from '@rez-claims/contracts';

// Called inside the locked local claim transaction, after rechecking the original
// submission, eligibility and assignment. This comparison never calls a model.
export function checkRosterReply(step: RosterStep, history: unknown[], review: LocalReview,
  canonical: CanonicalClaim, claim: string, revision: number, actor: string, event: string, employee: string | null) {
  const line = canonical.lines[0];
  if (canonical.billingNpi !== '1234567893' || canonical.lines.length !== 1 || !line)
    throw Error('INVALID_REVIEW_UPDATE');
  const prior = history.map(r => RosterRecord.parse(r));
  const last = prior.at(-1);
  const pending = last?.step === 'RECEIVED';
  if (step.step === 'RECEIVED' ? pending || last?.result === 'RECHECK_PROVIDER' || prior.some(r => r.version === step.version)
    : !pending || last.version !== step.version || last.source !== canonical.source.sha256 ||
      last.roster !== review.roster || last.instruction !== comparisonVersion) throw Error('STALE');
  const decision = reviewDecision({submitted:canonical.lines, reasons:['PROVIDER_NOT_ON_LIST'],
    owner:'BENEFITS', escalated:true, review, authorized:true, blocked:false,
    hasWork:false, pricingReturned:false});
  const plan = planComparison({decision, organization:'SYN-TEST', workspace:'local',
    role:'BENEFITS', claim, revision, session:actor, policy:'synthetic-only', enabled:true,
    available:[{read:'UPDATED_ROSTER',version:step.version}],
    inspected:prior.filter(r=>r.step==='CHECKED').map(r=>({read:'UPDATED_ROSTER',version:r.version}))});
  if (!plan || plan.lines.length !== 1 || plan.lines[0] !== line.lineNo) throw Error('STALE');
  const periods = pending ? last.periods :
    replies[step.version].map(end => ({start:'2026-01-01',end}));
  return RosterRecord.parse({...step, source:canonical.source.sha256, roster:review.roster,
    event, employee, provider:canonical.billingNpi, instruction:comparisonVersion, line:line.lineNo, date:line.serviceDate, periods,
    result: pending ? rosterOutcome(periods,line.serviceDate) : 'PENDING'});
}
