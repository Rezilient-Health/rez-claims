import {
  ComparisonTerms,
  ContractEncounter,
  ScheduleReview,
  type ScheduleRow,
} from '@rez-claims/contracts';
import { claimCostShare } from './benefitLab.js';

type Rule = ComparisonTerms['rules'][number];
type Line = ContractEncounter['lines'][number];
type Section = ScheduleRow['section'];
class Review extends Error {}
function stop(message: string): never {
  throw new Review(message);
}
function round(n: bigint, d: bigint) {
  const value = (2n * n + d) / (2n * d);
  if (value > 100000000n) stop('Verify amount range');
  return Number(value);
}
function decimal(text: string | undefined, fraction: boolean) {
  const match = /^(\d{1,12})(?:\.(\d{1,24}))?( \(percentage fraction\))?$/.exec(text ?? '');
  if (!match || !!match[3] !== fraction) stop('Verify rate format');
  const digits = match[2] ?? '';
  return { n: BigInt(match[1] + digits), d: 10n ** BigInt(digits.length) };
}
function calculate(t: ComparisonTerms, c: ContractEncounter, review: ScheduleReview) {
  if (
    t.sourceHashes.some((hash, i) => hash !== review.sources[i]) ||
    t.organization !== c.organization ||
    t.group !== c.group ||
    t.schedule !== c.schedule ||
    t.plan !== c.plan ||
    t.setting !== c.setting ||
    t.revision !== c.revision ||
    t.planRevision !== c.planRevision
  )
    stop('Verify version and scope');
  const total = c.lines.reduce((sum, l) => sum + l.billed, 0);
  if (total > 100000000) stop('Verify billed amount');
  const sources = new Set<string>();
  const lookup = (section: Section, row: number, method: string) => {
    const matches = review.rows.filter((r) => r.section === section && r.row === row);
    const value = matches[0];
    if (matches.length !== 1 || !value) stop('Verify unique source row');
    if (
      value.flags.some(
        (f) => f !== 'Rounding policy needed' && !(method === '' && f === 'Missing methodology'),
      )
    )
      stop('Resolve source warnings');
    if (
      (section === 'OP' || section === 'IP') &&
      (value.fields[1] !== section || value.fields[3] !== method)
    )
      stop('Verify payment method');
    sources.add(section + '-' + row);
    return value.fields;
  };
  function fixed(text: string | undefined, units: number) {
    const { n, d } = decimal(text, false);
    return t.rounding === 'unit-half-up'
      ? round(BigInt(round(n * 100n, d)) * BigInt(units), 1n)
      : round(n * 100n * BigInt(units), d);
  }
  function percent(text: string | undefined, base: number) {
    const { n, d } = decimal(text, true);
    return round(BigInt(base) * n, d);
  }
  const active = (r: { start: string; end: string }, l: Line) => r.start <= l.date && r.end >= l.date;
  function select(l: Line) {
    if (!active(t, l)) stop('Verify contract period');
    const candidates = t.rules.filter(
      (r) =>
        active(r, l) &&
        r.site === l.site &&
        r.code === l.code &&
        r.revenue === l.revenue &&
        r.drg === l.drg &&
        r.modifiers.join('|') === l.modifiers.join('|'),
    );
    if (candidates.some((r) => r.method.kind === 'exclude'))
      stop('Excluded service requires correction');
    const eligible = candidates.filter((r) => !r.fallback);
    if (
      !eligible.length &&
      candidates.length &&
      t.rules.some(
        (r) => !r.fallback && r.site === l.site && r.code === l.code && r.revenue === l.revenue,
      )
    )
      stop('Verify specific terms before fallback');
    const options = eligible.length ? eligible : candidates;
    if (!options.length) stop('Missing rate');
    if (options.length !== 1) stop('Overlapping terms');
    const rule = options[0]!;
    if (rule.fallback && (t.setting !== 'OP' || rule.method.kind !== 'line-percent'))
      stop('Verify fallback scope');
    if ((rule.method.kind === 'asp') !== l.carveOut) stop('Verify drug carve-out');
    return rule;
  }
  const chosen = c.lines.map(select);
  if (t.setting === 'IP') {
    if (new Set(c.lines.map((l) => l.drg)).size > 1) stop('Verify principal DRG');
    const days = new Set<number>();
    for (const line of c.lines) {
      if (line.basis === 'days') {
        const first = Date.parse(line.date) / 86400000;
        if (line.units > 366 || line.units > (c.days ?? 366)) stop('Verify stay dates');
        for (let i = first; i < first + line.units; i++) {
          if (days.has(i)) stop('Verify overlapping stay dates');
          days.add(i);
        }
        const last = new Date((first + line.units - 1) * 86400000).toISOString().slice(0, 10);
        if (last > t.end || last > chosen[line.line - 1]!.end) stop('Verify contract period');
      } else if (line.basis !== 'units' || line.units !== 1) stop('Verify inpatient units');
    }
    if (c.days && days.size > c.days) stop('Verify stay dates');
  }
  const methodTrace = new Set<string>();
  function amount(rule: Rule, l: Line, billed: number) {
    const m = rule.method;
    if (m.kind === 'exclude') stop('Excluded');
    if (t.setting === 'PB') {
      if (m.kind === 'anesthesia') {
        if (l.basis !== 'minutes' || l.units % m.minutesPerUnit) stop('Verify anesthesia time');
        const code = review.rows.filter((r) => r.section === 'Professional' && r.row === m.row);
        if (
          code.length !== 1 ||
          code[0]!.fields[0] !== l.code ||
          code[0]!.fields[1] !== l.modifiers.join('') ||
          !code[0]!.fields.slice(3, 5).every((v) => v === 'Anesthesia Conversion Factor') ||
          code[0]!.fields.length !== 5 ||
          code[0]!.flags.some((f) => f !== 'Non-numeric rate')
        )
          stop('Verify anesthesia method');
        sources.add('Professional-' + m.row);
        methodTrace.add(m.source);
        return round(BigInt(m.conversionCents) * BigInt(m.baseUnits + l.units / m.minutesPerUnit), 1n);
      }
      if (m.kind !== 'professional' || l.basis !== 'units') stop('Verify professional method');
      const cells = lookup('Professional', m.row, 'professional');
      if (cells[0] !== l.code || (cells[1] !== '' && !l.modifiers.includes(cells[1] ?? '')))
        stop('Verify professional mapping');
      return fixed(cells[m.column === 'facility' ? 4 : 3], l.units);
    }
    if (t.setting === 'OP') {
      if (l.basis !== 'units') stop('Verify outpatient units');
      if (m.kind === 'asp') {
        if (!active(m, l)) stop('Verify ASP dates');
        const cells = lookup('ASP', m.row, 'asp');
        if (cells[0] !== l.code) stop('Verify ASP mapping');
        return fixed(cells[2], l.units * m.unitsPerDose);
      }
      if (m.kind === 'medicare') {
        if (!active(m, l)) stop('Verify Medicare dates');
        methodTrace.add(m.source);
        return percent(lookup('OP', m.row, '% of Medicare')[5], m.benchmarkCents);
      }
      if (m.kind === 'line-percent' || m.kind === 'encounter-percent')
        return percent(
          lookup('OP', m.row, m.kind === 'line-percent' ? 'POC' : 'POC Per Case')[5],
          billed,
        );
      if (m.kind === 'case' || m.kind === 'visit')
        return fixed(lookup('OP', m.row, m.kind === 'case' ? 'Per Case' : 'Per Visit')[5], 1);
      stop('Verify outpatient method');
    }
    if (m.kind === 'per-diem' && l.basis === 'days')
      return fixed(lookup('IP', m.row, 'Per Diem')[5], l.units);
    if (m.kind === 'stay' && c.days && l.drg) {
      const base = fixed(lookup('IP', m.row, 'Per Case')[5], 1);
      return (
        base + fixed(lookup('IP', m.extraDayRow, 'Per Diem')[5], Math.max(0, c.days - m.includedDays))
      );
    }
    if (m.kind === 'drg' && l.drg) {
      const base = lookup('IP', m.row, '');
      if (base[2] !== 'Base Rate') stop('Verify base rate');
      methodTrace.add(m.source);
      const { n, d } = decimal(base[5], false);
      return round(n * 100n * BigInt(m.weightMillionths), d * 1000000n);
    }
    stop('Verify inpatient method');
  }
  // Never let a higher-ranked service conceal missing or unusable terms.
  const allowed = chosen.map((rule, i) => amount(rule, c.lines[i]!, c.lines[i]!.billed));
  const principal = chosen.map((r, i) => ({ r, i })).filter(({ r }) => r.method.kind !== 'asp');
  const bundled = principal.filter(({ r }) =>
    ['visit', 'case', 'encounter-percent', 'stay', 'drg'].includes(r.method.kind),
  );
  function distribute(indices: number[], cents: number) {
    const billed = indices.reduce((sum, i) => sum + c.lines[i]!.billed, 0);
    if (!billed) stop('Verify allocation basis');
    if (cents > billed && t.aboveBilled === 'hold') stop('Review amount above billed');
    let cumulative = 0,
      allocated = 0;
    for (const i of indices) {
      cumulative += c.lines[i]!.billed;
      const next = round(BigInt(Math.min(cents, billed)) * BigInt(cumulative), BigInt(billed));
      allowed[i] = next - allocated;
      allocated = next;
    }
  }
  let basis = 'lines';
  if (bundled.length) {
    if (principal.some(({ i }) => allowed[i] === 0)) stop('Verify zero allowance');
    if (t.setting === 'OP' && new Set(principal.map(({ i }) => c.lines[i]!.date)).size > 1)
      stop('Verify separate visits');
    const best = Math.min(...bundled.map(({ r }) => r.rank));
    const winners = bundled.filter(({ r }) => r.rank === best);
    if (new Set(winners.map(({ r }) => r.id)).size !== 1) stop('Confirm encounter precedence');
    const winner = winners[0]!;
    const subtotal = principal.reduce((sum, { i }) => sum + c.lines[i]!.billed, 0);
    distribute(
      principal.map(({ i }) => i),
      amount(winner.r, c.lines[winner.i]!, subtotal),
    );
    basis = winner.r.id;
  }
  if (t.stopLoss !== 'disabled') {
    if (t.setting !== 'IP') stop('Verify stop loss scope');
    const threshold = lookup('IP', t.stopLoss.thresholdRow, '');
    const ratio = lookup('IP', t.stopLoss.percentRow, '');
    if (threshold[2] !== 'Stop Loss Threshold' || ratio[2] !== 'Stop Loss POC')
      stop('Verify stop loss terms');
    const { n, d } = decimal(threshold[5], false);
    if (BigInt(total) * d > 100n * n) {
      if (allowed.includes(0)) stop('Verify zero allowance');
      distribute(
        principal.map(({ i }) => i),
        percent(ratio[5], total),
      );
      basis = 'whole-claim';
    }
  }
  const lines = c.lines.map((l, i) => {
    const value = allowed[i]!;
    if (value > l.billed && t.aboveBilled === 'hold') stop('Review amount above billed');
    const final = Math.min(value, l.billed);
    return {
      line: l.line,
      rule: chosen[i]!.id,
      date: l.date,
      billed: l.billed,
      adjusted: l.billed - final,
      allowed: final,
    };
  });
  const sum = lines.reduce((a, l) => a + l.allowed, 0);
  const evidence = {
    claim: c.claim,
    schedule: t.schedule,
    revision: t.revision,
    planRevision: t.planRevision,
    hashes: t.sourceHashes,
    rows: [...sources],
    inputs: [...methodTrace],
    basis,
  };
  if (lines.some((l) => !l.allowed))
    return { status: 'held', reason: 'Verify zero allowance', lines, evidence } as const;
  const share = claimCostShare(t.benefits, c.opening, c.member, lines, sum);
  if (!share) stop('Verify benefit and accumulator evidence');
  const results = lines.map((l, i) => {
    const row = share.rows.find((r) => r.id === 'SYN-' + (i + 1));
    if (!row || row.planShare + row.responsibility + l.adjusted !== l.billed)
      stop('Reconcile service balance');
    return { ...l, member: row.responsibility, payable: row.planShare };
  });
  const payableLines = results.every((r) => r.payable > 0);
  return {
    status: payableLines ? 'comparison' : 'held',
    reason: payableLines ? 'Review calculation' : 'Verify zero payment',
    billed: total,
    allowed: sum,
    adjusted: total - sum,
    member: share.responsibility,
    payable: share.planShare,
    lines: results,
    benefits: share.rows,
    evidence,
  } as const;
}

export function compareContract(terms: unknown, claim: unknown, source: unknown) {
  const policy = ComparisonTerms.safeParse(terms).data;
  const input = ContractEncounter.safeParse(claim).data;
  const staged = ScheduleReview.safeParse(source).data;
  const hold = (reason: string) => ({ status: 'held', reason, paymentAllowed: false }) as const;
  if (!policy || !input || !staged) return hold('Confirm schedule, plan and method inputs');
  try {
    return { ...calculate(policy, input, staged), paymentAllowed: false as const };
  } catch (error) {
    if (error instanceof Review) return hold(error.message);
    throw error;
  }
}
