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

function serviceDate(value: string | undefined) {
  if (!value || !/^\d{8}$/.test(value)) return;
  const date = value.slice(0, 4) + '-' + value.slice(4, 6) + '-' + value.slice(6);
  const time = Date.parse(date);
  if (Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === date) return date;
}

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
    const start = serviceDate(line.dates[0]);
    const end = line.dates.length === 1 ? start :
      line.dates.length === 2 ? serviceDate(line.dates[1]) : undefined;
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
        if (!start || !end || start > end) return 'Verify service date';
        if (!npi || !validNpiChecksum(npi)) return 'Verify provider identity';
        if (end > verifiedThrough) return 'Request current roster';
        periods = records
          .filter((r) => r.role === role && r.npi === npi && r.start <= end && start <= r.end)
          .map(({ start, end, participating }) => ({ start, end, participating }));
        // Preserve original ordering for single-day evidence fingerprints.
        if (start !== end) periods.sort((a, b) => a.start.localeCompare(b.start));
        let gap = !periods.length || periods[0]!.start > start || periods.at(-1)!.end < end;
        for (let i = 1; i < periods.length; i++) {
          const previous = periods[i - 1]!.end;
          const next = periods[i]!.start;
          if (next <= previous) return 'Clarify overlapping entries';
          // ISO dates parse at UTC midnight. Compare boundaries without expanding a long stay.
          if (Date.parse(next) - Date.parse(previous) > 86_400_000) gap = true;
        }
        if (gap) return 'Request dated participation';
        return periods.every((p) => p.participating) ? 'Matched' : 'Review nonparticipation';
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
