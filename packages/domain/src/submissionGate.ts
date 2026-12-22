import { ProcessingPolicy, Schedule, type submissionTasks } from '@rez-claims/contracts';
import { scheduleHold } from './scheduleReadiness.js';

export const submissionHoldReasons = [
  'PROCESSING_DISABLED',
  'GROUP_MISMATCH',
  'NON_ORIGINAL',
  'INTAKE_REVIEW',
  'SPECIAL_REVIEW',
  'SCHEDULE_MISMATCH',
  'SCHEDULE_NOT_SIGNED',
  'SCHEDULE_NOT_EFFECTIVE',
  'LINE_REVIEW',
  'AMBIGUOUS_RATE',
  'RATE_MISSING',
  'SETTING_NOT_AUTHORIZED',
  'METHOD_UNCONFIRMED',
  'AMOUNT_REVIEW',
  'ZERO_PAY_REVIEW',
] as const;

type Input = {
  form: string;
  frequency: string;
  facility: string;
  group: string;
  drugDetail: boolean;
  issues: readonly string[];
  lines: readonly {
    number: string;
    pos: string;
    revenue: string;
    code: string;
    units: string;
    unitBasis: string;
    modifiers: readonly string[];
    dates: readonly string[];
    cents: number;
  }[];
};
type Plan = ReturnType<typeof submissionTasks>;
type Match = { line: string; entry: string; allowedCents: number };

function serviceEntries(signed: Schedule, setting: string, l: Input['lines'][number]) {
  return signed.entries.filter(
    (e) =>
      e.setting === setting &&
      e.codeSystem === 'HC' &&
      e.codeStart.length === l.code.length &&
      e.codeStart <= l.code &&
      l.code <= e.codeEnd &&
      JSON.stringify(e.modifiers) === JSON.stringify(l.modifiers),
  );
}

// Restrict displayed terms to entries mapped once to this exact site and revenue.
// No display filter can resolve the ambiguity detected by the comparison gate.
export function competingTerms(
  item: Input,
  line: string | null,
  policy: ProcessingPolicy,
  source: unknown,
) {
  const signed = Schedule.parse(source);
  const target = item.lines.find((l) => l.number === line);
  if (
    !target ||
    signed.version !== policy.scheduleVersion ||
    signed.sourceSha256 !== policy.sourceSha256 ||
    target.dates.length !== 1 ||
    scheduleHold(signed, [target.dates[0]!.replace(/^(....)(..)(..)$/, '$1-$2-$3')]) ||
    item.drugDetail ||
    !(item.form === '837P'
      ? policy.professional
      : item.form === '837I' && item.facility === '13' && policy.outpatient) ||
    item.group !== policy.group
  )
    throw Error('STALE_SCHEDULE');
  const setting = item.form === '837P' ? 'PROFESSIONAL' : 'OUTPATIENT';
  const location = setting === 'PROFESSIONAL' ? target.pos : item.facility;
  const entries = serviceEntries(signed, setting, target);
  if (entries.length < 2 || entries.some(e => e.codeStart !== e.codeEnd))
    throw Error('STALE_SCHEDULE');
  return entries
    .filter(
      (e) =>
        policy.mappings.filter(
          (m) =>
            m.setting === setting &&
            m.location === location &&
            m.revenue === (target.revenue || null) &&
            m.entry === e.id,
        ).length === 1,
    )
    .map(({ id, basis, rateCents, percentBps }) => ({ id, basis, rateCents, percentBps }));
}

// Test comparison only. Deterministic gates run before any optional assistance.
export function submissionGate(item: Input, plan: Plan, configuration: unknown, schedule: unknown) {
  return compareRates(item, plan, configuration, schedule, false);
}

// Invoked only after an authorized, unremitted original has been linked.
// Preserve frequency 7 and all other intake exceptions throughout comparison.
export function replacementGate(
  item: Input & { dependent: boolean },
  plan: Plan,
  configuration: unknown,
  schedule: unknown,
) {
  return compareRates(item, plan, configuration, schedule, true);
}

// The supported fee schedule subset applies to both versions of a correction.
// Unsupported syntax needs source review, even for a removed service.
export function serviceCodingIssue(code: string, modifiers: readonly string[]) {
  if (!/^[A-Z0-9]{5}$/.test(code)) return 'PROCEDURE';
  if (modifiers.length > 4 || modifiers.some(m => !/^[A-Z0-9]{2}$/.test(m))) return 'MODIFIER';
  if (new Set(modifiers).size !== modifiers.length) return 'REPEATED_MODIFIER';
  return null;
}

function compareRates(
  item: Input & { dependent?: boolean },
  plan: Plan,
  configuration: unknown,
  schedule: unknown,
  replacement: boolean,
) {
  const policy = ProcessingPolicy.safeParse(configuration).data;
  function stop(reason: (typeof submissionHoldReasons)[number], line?: string) {
    return {
      status: 'HELD' as const,
      reason,
      line: line ?? null,
      matches: [] as Match[],
      paymentAllowed: false as const,
    };
  }
  if (!policy || item.drugDetail !== false) return stop('PROCESSING_DISABLED');
  if (item.group !== policy.group) return stop('GROUP_MISMATCH');
  const setting =
    item.form === '837P'
      ? 'PROFESSIONAL'
      : item.form === '837I' && item.facility === '13'
        ? 'OUTPATIENT'
        : null;
  if (!setting || !(setting === 'PROFESSIONAL' ? policy.professional : policy.outpatient))
    return stop('PROCESSING_DISABLED');
  if (item.frequency !== (replacement ? '7' : '1')) return stop('NON_ORIGINAL');
  if (item.issues.length || !item.lines.length) return stop('INTAKE_REVIEW');
  const allowed = new Set([
    ...(replacement
      ? ['submission/replace']
      : ['submission/professional', 'submission/outpatient']),
    'submission/modifier',
    'submission/units',
  ]);
  if (replacement && !policy.replacementComparison) return stop('PROCESSING_DISABLED');
  if (replacement && (item.dependent !== false || plan.primary.key !== 'submission/replace'))
    return stop('SPECIAL_REVIEW');
  if ([plan.primary, ...plan.remaining].some((t) => !allowed.has(t.key)))
    return stop('SPECIAL_REVIEW');
  const signed = Schedule.safeParse(schedule).data;
  if (
    !signed ||
    signed.version !== policy.scheduleVersion ||
    signed.sourceSha256 !== policy.sourceSha256
  )
    return stop('SCHEDULE_MISMATCH');
  const matches: Match[] = [];
  for (const l of item.lines) {
    if (
      l.dates.length !== 1 ||
      !/^\d{8}$/.test(l.dates[0]!) ||
      l.unitBasis !== 'UN' ||
      !/^[1-9]\d{0,8}$/.test(l.units) ||
      serviceCodingIssue(l.code, l.modifiers) ||
      !Number.isSafeInteger(l.cents) || l.cents < 0 ||
      (setting === 'PROFESSIONAL' ? !/^\d{2}$/.test(l.pos) || !!l.revenue : !/^\d{4}$/.test(l.revenue))
    )
      return stop('LINE_REVIEW', l.number);
    const date = l.dates[0]!.replace(/^(....)(..)(..)$/, '$1-$2-$3');
    const hold = scheduleHold(signed, [date]);
    if (hold) return stop(hold, l.number);
    const location = setting === 'PROFESSIONAL' ? l.pos : item.facility;
    const entries = serviceEntries(signed, setting, l);
    // Range precedence is unapproved. Even an exact match cannot override a range.
    if (entries.some(e => e.codeStart !== e.codeEnd))
      return stop('METHOD_UNCONFIRMED', l.number);
    if (entries.length !== 1)
      return stop(entries.length ? 'AMBIGUOUS_RATE' : 'RATE_MISSING', l.number);
    const entry = entries[0]!;
    const applicable = policy.mappings.filter(
      (m) =>
        m.setting === setting &&
        m.location === location &&
        m.revenue === (l.revenue || null) &&
        m.entry === entry.id,
    );
    if (applicable.length !== 1) return stop('SETTING_NOT_AUTHORIZED', l.number);
    if (entry.basis !== 'PER_UNIT' || entry.rateCents === null)
      return stop('METHOD_UNCONFIRMED', l.number);
    const allowedCents = entry.rateCents * Number(l.units);
    if (!Number.isSafeInteger(allowedCents) || allowedCents > l.cents)
      return stop('AMOUNT_REVIEW', l.number);
    if (!allowedCents) return stop('ZERO_PAY_REVIEW', l.number);
    matches.push({ line: l.number, entry: entry.id, allowedCents });
  }
  return {
    status: 'REVIEW_REQUIRED' as const,
    reason: 'VERIFY_SCHEDULE',
    line: null,
    matches,
    paymentAllowed: false as const,
  };
}

// A missing fee needs new evidence before a comparison can help.
// The host supplies authorized evidence versions. Never forward raw attachments.
export function rateReviewTask(
  library: Parameters<typeof submissionTasks>[1],
  gate: ReturnType<typeof submissionGate>,
  policy: ProcessingPolicy,
  context: {
    role: string;
    current: boolean;
    pending: boolean;
    enabled: boolean;
    amendment: string | null;
    inspected: readonly string[];
  },
) {
  const key =
    gate.reason === 'RATE_MISSING'
      ? 'hold/CODE_NOT_ON_SCHEDULE'
      : gate.reason === 'AMBIGUOUS_RATE'
        ? 'hold/AMBIGUOUS_CODE_MATCH'
        : null;
  if (!key) return;
  const card = library.instruction(key);
  const version = context.amendment?.trim();
  const distinct =
    !!version && version !== policy.sourceSha256 && version !== policy.scheduleVersion;
  const decision = library.decide(key, {
    authorized: context.role === 'pricing',
    current: context.current,
    pending: context.pending,
    facts: card.evidence.map((_, i) =>
      i !== card.evidence.length - 1 ? 'confirmed' : distinct ? 'interpret' : 'missing',
    ),
  });
  if (
    policy.assistance !== true ||
    context.enabled !== true ||
    !distinct ||
    context.inspected.includes(version) ||
    !('canCompare' in decision) ||
    !decision.canCompare
  )
    return decision;
  return {
    kind: 'COMPARE' as const,
    key,
    manual: decision,
    question: card.question,
    sources: card.evidence,
  };
}
