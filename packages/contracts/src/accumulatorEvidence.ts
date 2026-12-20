import { z } from 'zod';

const cents = z.int().min(0).max(999999999);
export const AccumulatorEvidence = z.strictObject({
  start: z.iso.date(),
  end: z.iso.date(),
  asOf: z.iso.date(),
  design: z.enum(['INDIVIDUAL', 'EMBEDDED', 'AGGREGATE']),
  individual: cents.optional(),
  credited: cents.optional(),
  family: cents.optional(),
  familyCredited: cents.optional(),
  allowed: cents,
  memberBps: z.int().min(0).max(10000),
  reportedMember: cents,
});
export type AccumulatorEvidence = z.infer<typeof AccumulatorEvidence>;

// A comparison of written amounts only. No balance posting, account deduction or pricing.
export function compareAccumulator(a: AccumulatorEvidence, service: string) {
  if (a.start > service || a.end < service || a.asOf !== service)
    return { error: 'Use the benefit period covering service and the opening balance on that date.' };
  const individual = a.design !== 'AGGREGATE';
  const family = a.design !== 'INDIVIDUAL';
  if (individual ? a.individual == null || a.credited == null || a.credited > a.individual
    : a.individual != null || a.credited != null)
    return { error: 'Check the individual deductible and opening credit.' };
  if (family ? a.family == null || a.familyCredited == null || a.familyCredited > a.family
    : a.family != null || a.familyCredited != null)
    return { error: 'Check the family deductible and opening credit.' };
  if (a.design === 'EMBEDDED' && (a.familyCredited! < a.credited! || a.individual! > a.family!))
    return { error: 'Embedded family totals must include the individual amounts.' };
  const individualRemaining = individual ? a.individual! - a.credited! : undefined;
  const familyRemaining = family ? a.family! - a.familyCredited! : undefined;
  const deductible = Math.min(a.allowed, individualRemaining ?? a.allowed, familyRemaining ?? a.allowed);
  const coinsurance = Math.floor(((a.allowed - deductible) * a.memberBps + 5000) / 10000);
  const member = deductible + coinsurance;
  const plan = a.allowed - member;
  const issue = !a.allowed ? 'A zero allowance cannot establish a deductible payment. Check pricing.'
    : member !== a.reportedMember ? 'The reported member share differs from the comparison.'
    : plan > 0 ? 'The calculation leaves a positive plan share. Zero payment is unsupported.'
    : undefined;
  return { individualRemaining, familyRemaining, deductible, coinsurance, member, plan, issue };
}

export function accumulatorIssue(a: AccumulatorEvidence | undefined, service: string) {
  if (!a) return 'Dated balances are missing. Obtain a new written response.';
  const result = compareAccumulator(a, service);
  return 'error' in result ? result.error : result.issue;
}

export function balanceSummary(a: AccumulatorEvidence, service: string) {
  const r = compareAccumulator(a, service);
  return [
    'Benefit period '+a.start+' to '+a.end, 'Opening '+a.asOf, a.design,
    'Cents', ...(a.individual != null ? ['Individual '+a.credited+' of '+a.individual] : []),
    ...(a.family != null ? ['Family '+a.familyCredited+' of '+a.family] : []),
    'Allowed '+a.allowed, 'Member bps '+a.memberBps, 'Reported member '+a.reportedMember,
    ...('error' in r ? [r.error] : ['Deductible '+r.deductible, 'Coinsurance '+r.coinsurance,
      'Member '+r.member, 'Plan '+r.plan, r.issue ?? 'Matches written zero payment']),
  ].join(' · ');
}
