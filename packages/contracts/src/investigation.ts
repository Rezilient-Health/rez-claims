// Only these deterministic claim checks may become an assisted review entry.
// The offline guide and any text from the claim remain display-only.
export const investigationPrefix = 'Investigation plan accepted. ';
const checks = new Map<string, readonly ['PRICING' | 'BENEFITS', string]>([
  [
    'NOT_ELIGIBLE_ON_DOS',
    ['BENEFITS', 'Verify member coverage and employer eligibility on the service dates.'],
  ],
  [
    'PROVIDER_NOT_ON_LIST',
    ['BENEFITS', 'Check the billing provider against the roster on the service dates.'],
  ],
  [
    'CODE_NOT_ON_SCHEDULE',
    ['PRICING', 'Compare the billed service and modifiers with the effective fee schedule.'],
  ],
  [
    'BILLED_LESS_THAN_ALLOWED',
    ['PRICING', 'Check the billed amount against the scheduled allowance and applicable policy.'],
  ],
  [
    'ZERO_PAY_REVIEW',
    ['PRICING', 'Check the proposed zero amount against the service lines and schedule.'],
  ],
  [
    'AMBIGUOUS_CODE_MATCH',
    ['PRICING', 'Compare the matching rules and verify which schedule entry applies.'],
  ],
  [
    'BALANCE_ERROR',
    ['PRICING', 'Verify the service amounts and adjustments against the claim totals.'],
  ],
]);

export function investigationDraft(
  reasons: readonly string[],
  escalated: boolean,
  owner: string | null,
) {
  const primary = reasons.filter((r) => r !== 'PRICING_REQUIRED');
  const item = primary.length === 1 ? checks.get(primary[0]!) : undefined;
  const operation = escalated ? 'NOTE' : 'ESCALATE';
  if (item && (!escalated || owner === item[0])) {
    return { operation, owner: item[0], note: investigationPrefix + item[1] } as const;
  }
  if (!reasons.length && escalated && (owner === 'PRICING' || owner === 'BENEFITS')) {
    return {
      operation,
      owner,
      note:
        investigationPrefix +
        (owner === 'PRICING'
          ? 'Verify the service lines and amounts against the effective schedule.'
          : 'Verify the service dates against coverage and provider records.'),
    } as const;
  }
}
