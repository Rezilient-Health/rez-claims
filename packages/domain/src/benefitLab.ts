import { percentageCents } from './percentage.js';
import { LabPlan, LabOpening, LabEvent } from '@rez-claims/contracts';

// Fictional two-person calendar-year family. Rebuild from the opening snapshot
// so that late and reversed events cannot leave later allocations stale.
export function simulateBenefits(
  plan: LabPlan | null,
  opening: LabOpening[],
  events: LabEvent[],
  sameDay: 'entered' | 'opposite' = 'entered',
) {
  const policy = LabPlan.safeParse(plan);
  if (!policy.success) return { hold: 'Plan unavailable or invalid' } as const;
  const { individual, family, memberBps } = policy.data;
  const aggregate = policy.data.design === 'AGGREGATE';
  const balances = new Map<number, LabOpening>();
  for (const input of opening) {
    const parsed = LabOpening.safeParse(input);
    if (!parsed.success) return { hold: 'Invalid opening balance' } as const;
    const b = parsed.data;
    if (
      balances.has(b.year) ||
      (!aggregate && (b.Subscriber > individual || b.Dependent > individual)) ||
      b.Subscriber + b.Dependent > family
    )
      return { hold: 'Conflicting opening balances' } as const;
    balances.set(b.year, b);
  }
  const seen = new Map<string, LabEvent>();
  const reversed = new Set<string>();
  let replays = 0;
  for (const input of events) {
    const parsed = LabEvent.safeParse(input);
    if (!parsed.success) return { hold: 'Invalid service or reversal' } as const;
    const e = parsed.data;
    const prior = seen.get(e.id);
    if (prior) {
      if (JSON.stringify(e) !== JSON.stringify(prior))
        return { hold: 'Different records share an event ID' } as const;
      replays++;
      continue;
    }
    if (e.kind === 'reverse') {
      if (seen.get(e.target)?.kind !== 'service' || reversed.has(e.target))
        return { hold: 'Original service missing or already reversed' } as const;
      reversed.add(e.target);
    }
    seen.set(e.id, e);
  }
  const services = [...seen.values()].filter((e) => e.kind === 'service');
  // Preserve arrival order while validating replays and reversals. Change only
  // the order of active services that tie in the stable date sort.
  if (sameDay === 'opposite') services.reverse();
  services.sort((a, b) => a.date.localeCompare(b.date));
  // Identify every active service without a starting balance before allocating
  // anything. Missing evidence is different from a verified zero at rollover.
  const missing = new Map<number, string[]>();
  for (const service of services) {
    const year = Number(service.date.slice(0, 4));
    if (reversed.has(service.id) || balances.has(year)) continue;
    const ids = missing.get(year) ?? [];
    ids.push(service.id);
    missing.set(year, ids);
  }
  if (missing.size)
    return {
      hold: 'Opening balance unavailable for the service year',
      missingYears: Array.from(missing, ([year, services]) => ({ year, services })),
    } as const;
  const rows = [];
  for (const service of services) {
    const { id, member, date, allowed } = service;
    if (reversed.has(id)) continue;
    const b = balances.get(Number(date.slice(0, 4)))!;
    const deductible = Math.min(
      allowed,
      aggregate ? allowed : individual - b[member],
      family - b.Subscriber - b.Dependent,
    );
    // Fictional service-level example only. Copays never increase deductible credits.
    const copay = Math.min(policy.data.copay ?? 0, allowed - deductible);
    const coinsurance = Number((BigInt(allowed - deductible - copay) * BigInt(memberBps) + 5000n) / 10000n);
    const responsibility = deductible + copay + coinsurance;
    b[member] += deductible;
    rows.push({
      id,
      date,
      member,
      allowed,
      deductible,
      copay,
      coinsurance,
      responsibility,
      planShare: allowed - responsibility,
      individualRemaining: aggregate ? null : individual - b[member],
      familyRemaining: family - b.Subscriber - b.Dependent,
    });
  }
  return { rows, replays, reversed: [...reversed], balances: [...balances.values()] };
}

// Family totals can stay fixed while a reversal moves credit between people.
// Compare only years with verified balances on both sides.
function creditChanges(before: LabOpening[], after: LabOpening[]) {
  const changes = [];
  for (const to of after) {
    const from = before.find(b => b.year === to.year);
    if (from && (from.Subscriber !== to.Subscriber || from.Dependent !== to.Dependent))
      changes.push({ from, to });
  }
  return changes;
}

// Change only tie order. Replays and reversed services never create a tie.
export function sameDayComparison(plan: LabPlan, opening: LabOpening[], events: LabEvent[]) {
  const result = simulateBenefits(plan, opening, events);
  const dates = new Set<string>();
  const ties = new Set<string>();
  for (const row of result.rows ?? []) {
    if (dates.has(row.date)) ties.add(row.date);
    dates.add(row.date);
  }
  if (!result.rows || !ties.size) return { result };
  const opposite = simulateBenefits(plan, opening, events, 'opposite');
  if (!opposite.rows) return { result };
  const byId = new Map(opposite.rows.map(row => [row.id, row]));
  const services = [];
  let memberDelta = 0;
  let planDelta = 0;
  for (const row of result.rows) {
    const alternative = byId.get(row.id);
    if (!alternative) return { result };
    memberDelta += alternative.responsibility - row.responsibility;
    planDelta += alternative.planShare - row.planShare;
    if (ties.has(row.date)) services.push({ row, alternative });
  }
  const credits = creditChanges(result.balances, opposite.balances);
  return { result, comparison: { services, credits, memberDelta, planDelta } };
}

// Recompute both sides with identical plan inputs. Compare by service ID because
// late events can change the ordering and reversals remove a service entirely.
export function benefitImpact(plan: LabPlan | null, opening: LabOpening[], events: LabEvent[]) {
  const event = events.at(-1);
  if (!event) return;
  const before = simulateBenefits(plan, opening, events.slice(0, -1));
  const after = simulateBenefits(plan, opening, events);
  if (!before.rows || !after.rows) return;
  const prior = new Map(before.rows.map((row) => [row.id, row]));
  const current = new Map(after.rows.map((row) => [row.id, row]));
  const changes = [];
  let memberDelta = 0,
    planDelta = 0;
  const affected = event.kind === 'reverse' ? event.target : event.id;
  if (after.replays > before.replays)
    return { event, changes: [], credits: [], memberDelta, planDelta, replay: true };
  for (const id of new Set([affected, ...prior.keys(), ...current.keys()])) {
    const from = prior.get(id);
    const to = current.get(id);
    if (from && to && from.deductible === to.deductible && from.copay === to.copay && from.coinsurance === to.coinsurance)
      continue;
    memberDelta += (to?.responsibility ?? 0) - (from?.responsibility ?? 0);
    planDelta += (to?.planShare ?? 0) - (from?.planShare ?? 0);
    changes.push({ id, from, to });
  }
  return { event, changes, credits: creditChanges(before.balances, after.balances), memberDelta, planDelta, replay: false };
}

// Keep the event history fixed when isolating a correction to the opening credit.
export function openingImpact(
  plan: LabPlan,
  original: LabOpening[],
  corrected: LabOpening[],
  events: LabEvent[],
) {
  const before = simulateBenefits(plan, original, events);
  const after = simulateBenefits(plan, corrected, events);
  if (!before.rows || !after.rows) return;
  const prior = new Map(before.rows.map((row) => [row.id, row]));
  const changes = [];
  let memberDelta = 0;
  for (const to of after.rows) {
    const from = prior.get(to.id)!;
    if (from.deductible === to.deductible && from.copay === to.copay && from.coinsurance === to.coinsurance) continue;
    memberDelta += to.responsibility - from.responsibility;
    changes.push({ from, to });
  }
  return { changes, credits: creditChanges(before.balances, after.balances), memberDelta, planDelta: memberDelta === 0 ? 0 : -memberDelta };
}

// Single-claim scenario. No registry, pricing or payment writes. Same-day
// services use original line order and coinsurance rounds once per line.
export type ExampleLine = { date?: string | undefined; allowed: number | null };
export function claimCostShare(
  plan: LabPlan,
  opening: LabOpening[],
  member: 'Subscriber' | 'Dependent',
  lines: ExampleLine[],
  total: number,
) {
  if (!Number.isSafeInteger(total) || total <= 0 || !lines.length) return;
  const services: LabEvent[] = [];
  let sum = 0;
  for (const [index, line] of lines.entries()) {
    if (!line.date || line.allowed === null) return;
    services.push({
      kind: 'service',
      id: 'SYN-' + (index + 1),
      date: line.date,
      member,
      allowed: line.allowed,
    });
    sum += line.allowed;
  }
  if (sum !== total) return;
  const result = simulateBenefits(plan, opening, services);
  if (!result.rows) return;
  const responsibility = result.rows.reduce((n, r) => n + r.responsibility, 0);
  const planShare = result.rows.reduce((n, r) => n + r.planShare, 0);
  if (responsibility + planShare !== total) return;
  return { rows: result.rows, responsibility, planShare };
}

// A temporary alternative to the recorded allowance. Never apply a partial estimate.
export function percentagePreview(lines: (ExampleLine & { billed: number })[], percent: string) {
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(percent) || !lines.length) return;
  const [whole, fraction = ''] = percent.split('.');
  const bps = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  if (bps < 1 || bps > 10000) return;
  let total = 0;
  const preview: ExampleLine[] = [];
  for (const line of lines) {
    if (
      !Number.isSafeInteger(line.billed) ||
      line.billed <= 0 ||
      line.allowed === null ||
      !Number.isSafeInteger(line.allowed) ||
      line.allowed < 0 ||
      line.allowed > line.billed
    )
      return;
    const allowed = Number(percentageCents(line.billed, bps));
    total += allowed;
    if (!allowed || !Number.isSafeInteger(total)) return;
    preview.push({ date: line.date, allowed });
  }
  return { lines: preview, total };
}
