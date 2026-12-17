import type { Reference, ScheduleLines } from '@rez-claims/contracts';
import { priceLines } from './localPricing.js';

function schedule(r: Reference) {
  return {
    id: r.version,
    effective_from: new Date(r.effectiveFrom),
    effective_through: new Date(r.effectiveThrough),
    entries: r.entries.map((e) => ({
      entry_id: e.id,
      code_system: e.codeSystem,
      code_start: e.codeStart,
      code_end: e.codeEnd,
      modifiers: e.modifiers,
      setting: e.setting,
      basis: e.basis,
      rate_cents: e.rateCents,
      percent_bps: e.percentBps,
    })),
  };
}

// Compare only fully priced claims without a pricing hold on either side.
// A zero-pay review is a hold even though the arithmetic produced a number.
export function comparePricing(source: Reference, draft: Reference, input: ScheduleLines) {
  const a = schedule(source),
    b = schedule(draft);
  const totals = { count: 0, source: 0, draft: 0 };
  const rows = input.claims.map((claim) => {
    const before = priceLines(claim, a),
      after = priceLines(claim, b);
    let delta: number | null = null;
    if (!before.holds.size && !after.holds.size && before.total !== null && after.total !== null) {
      totals.count++;
      totals.source += before.total;
      totals.draft += after.total;
      delta = after.total - before.total;
    }
    const lines = claim.lines.map((line, i) => {
      const from = before.lines[i]!,
        to = after.lines[i]!;
      return {
        line,
        from,
        to,
        changed:
          from.paid !== to.paid ||
          from.hold !== to.hold ||
          from.entryId !== to.entryId ||
          from.rate !== to.rate ||
          from.basis !== to.basis,
      };
    });
    return {
      id: claim.id,
      scenario: claim.scenario,
      lines,
      before,
      after,
      delta,
      changed: lines.some((l) => l.changed),
    };
  });
  if (!Number.isSafeInteger(totals.source) || !Number.isSafeInteger(totals.draft))
    throw Error('UNSAFE_TOTAL');
  return { totals, rows };
}
