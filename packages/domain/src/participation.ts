import { Participation } from '@rez-claims/contracts';
import { validNpiChecksum } from './intake.js';

type Claim = {
  form: string;
  group: string;
  billingNpi?: string;
  rendering?: string;
  attending?: string;
  issues: readonly string[];
  lines: readonly { number: string; dates: readonly string[]; rendering?: string }[];
};

// Conservative synthetic comparison profile. No network lookup or payment authority.
export function providerParticipation(claim: Claim, organization: string, source: unknown) {
  const roster = Participation.safeParse(source);
  const hold = (reason: string) => ({ reason, owner: 'Benefits', paymentAllowed: false }) as const;
  if (
    !roster.success ||
    roster.data.organization !== organization ||
    roster.data.group !== claim.group
  )
    return hold('Verify roster source');
  if (!['837P', '837I'].includes(claim.form) || claim.issues.length || !claim.lines.length)
    return hold('Verify submission');
  const { records, version, verifiedThrough } = roster.data;
  const findings = claim.lines.flatMap((line) => {
    const date =
      line.dates.length === 1 ? line.dates[0]?.replace(/^(....)(..)(..)$/, '$1-$2-$3') : undefined;
    const rendering = line.rendering ?? claim.rendering;
    const roles = [
      ['billing', claim.billingNpi],
      ...(claim.form === '837P' || rendering !== undefined
        ? [['rendering', rendering] as const]
        : []),
      ...(claim.form === '837I' ? [['attending', claim.attending] as const] : []),
    ] as const;
    return roles.map(([role, npi]) => {
      let periods: { start: string; end: string; participating: boolean }[] = [];
      const check = () => {
        if (
          !date ||
          !Number.isFinite(Date.parse(date)) ||
          new Date(date).toISOString().slice(0, 10) !== date
        )
          return 'Verify service date';
        if (!npi || !validNpiChecksum(npi)) return 'Verify provider identity';
        if (date > verifiedThrough) return 'Request current roster';
        const matches = records.filter(
          (r) => r.role === role && r.npi === npi && r.start <= date && date <= r.end,
        );
        periods = matches.map(({ start, end, participating }) => ({ start, end, participating }));
        if (matches.length > 1) return 'Clarify overlapping entries';
        if (!matches.length) return 'Request dated participation';
        return matches[0]!.participating ? 'Matched' : 'Review nonparticipation';
      };
      const result = check();
      return {
        role,
        line: line.number,
        result,
        periods,
        suffix: npi && validNpiChecksum(npi) ? npi.slice(-4) : null,
        override: role === 'rendering' && line.rendering !== undefined,
      };
    });
  });
  const passed = findings.every((f) => f.result === 'Matched');
  return {
    findings,
    version,
    owner: passed ? 'Claims Review' : 'Benefits',
    reason: passed ? 'Confirm dated findings' : 'Verify provider evidence',
    paymentAllowed: false,
  } as const;
}
