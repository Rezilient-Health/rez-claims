import { LabPlan, LabOpening, LabEvent } from '@rez-claims/contracts';

// Fictional two-person calendar-year family. Rebuild from the opening snapshot
// so that late and reversed events cannot leave later allocations stale.
export function simulateBenefits(plan: LabPlan | null, opening: LabOpening[], events: LabEvent[]) {
  const policy = LabPlan.safeParse(plan);
  if (!policy.success) return { hold: 'Plan unavailable or invalid' } as const;
  const { individual, family, memberBps } = policy.data;
  const balances = new Map<number, LabOpening>();
  for (const input of opening) {
    const parsed = LabOpening.safeParse(input);
    if (!parsed.success) return { hold: 'Invalid opening balance' } as const;
    const b = parsed.data;
    if (
      balances.has(b.year) ||
      b.Subscriber > individual ||
      b.Dependent > individual ||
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
  const services = [...seen.values()]
    .filter((e) => e.kind === 'service')
    .sort((a, b) => a.date.localeCompare(b.date));
  const rows = [];
  for (const service of services) {
    const { id, member, date, allowed } = service;
    if (reversed.has(id)) continue;
    const b = balances.get(Number(date.slice(0, 4)));
    if (!b) return { hold: 'Opening balance unavailable for the service year' } as const;
    const deductible = Math.min(
      allowed,
      individual - b[member],
      family - b.Subscriber - b.Dependent,
    );
    const coinsurance = Number((BigInt(allowed - deductible) * BigInt(memberBps) + 5000n) / 10000n);
    const responsibility = deductible + coinsurance;
    b[member] += deductible;
    rows.push({
      id,
      date,
      member,
      allowed,
      deductible,
      coinsurance,
      responsibility,
      planShare: allowed - responsibility,
      individualRemaining: individual - b[member],
      familyRemaining: family - b.Subscriber - b.Dependent,
    });
  }
  return { rows, replays, reversed: [...reversed], balances: [...balances.values()] };
}
