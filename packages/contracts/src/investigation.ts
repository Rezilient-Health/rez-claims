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

// A specialist records the unresolved finding, not a second referral or a
// statement that a human verified a correction. Never interpolate claim text.
const findings = new Map([
  [
    'NOT_ELIGIBLE_ON_DOS',
    'Coverage is unconfirmed for the service date. Benefits needs dated enrollment evidence. Keep the claim on hold.',
  ],
  [
    'PROVIDER_NOT_ON_LIST',
    'The provider has no effective roster match. Benefits needs an updated provider roster for the service date. Keep the claim on hold.',
  ],
  [
    'CODE_NOT_ON_SCHEDULE',
    'No applicable rate was found. Pricing needs the effective fee schedule entry for the service and modifiers. Keep the claim on hold.',
  ],
  [
    'BILLED_LESS_THAN_ALLOWED',
    'The billed amount is below the allowance. Pricing must verify the applicable payment rule before review can continue.',
  ],
  [
    'ZERO_PAY_REVIEW',
    'The calculated payable is zero. Pricing must verify the service and rate before a disposition is recorded.',
  ],
  [
    'AMBIGUOUS_CODE_MATCH',
    'More than one rate may apply. Pricing must confirm the effective entry for the service and modifiers.',
  ],
  [
    'BALANCE_ERROR',
    'The amounts do not balance. Pricing must reconcile the service lines and adjustments before review can continue.',
  ],
]);

type DatedCheck = { date: string; verifiedThrough?: string | undefined };
export function beyondRoster(check?: DatedCheck) {
  return !!check?.verifiedThrough && check.date > check.verifiedThrough;
}

export function investigationDraft(
  reasons: readonly string[],
  escalated: boolean,
  owner: string | null,
  evidence?: readonly DatedCheck[],
) {
  const primary = reasons.filter((r) => r !== 'PRICING_REQUIRED');
  const item = primary.length === 1 ? checks.get(primary[0]!) : undefined;
  const operation = escalated ? 'NOTE' : 'ESCALATE';
  if (item && (!escalated || owner === item[0])) {
    if (primary[0] === 'NOT_ELIGIBLE_ON_DOS' && evidence?.some(beyondRoster)) {
      const text = escalated
        ? 'The roster verification ends before service. Obtain an updated eligibility roster and recheck coverage. Keep the claim on hold.'
        : 'Obtain an updated eligibility roster covering the service dates and verify coverage with Benefits.';
      return { operation, owner: item[0], note: investigationPrefix + text } as const;
    }
    if (primary[0] === 'ZERO_PAY_REVIEW' && escalated && evidence && evidence.length > 1) {
      const note = investigationPrefix + 'At least one service priced at zero. Verify each affected rate against the dated schedule. Keep the full claim on hold.';
      return { operation, owner: item[0], note } as const;
    }
    const text = escalated ? findings.get(primary[0]!) : item[1];
    if (text) return { operation, owner: item[0], note: investigationPrefix + text } as const;
  }
  if (!reasons.length && escalated && (owner === 'PRICING' || owner === 'BENEFITS')) {
    return {
      operation,
      owner,
      note:
        investigationPrefix +
        (owner === 'PRICING'
          ? 'Pricing review remains open. Compare the submitted lines and amounts with the effective schedule before returning a finding.'
          : 'Benefits review remains open. Confirm coverage and provider records for the service dates before returning a finding.'),
    } as const;
  }
}

// Local submissions pin the original 837, roster and schedule for the life of
// the claim. A corrected reference is rechecked in a separate linked run.
export function returnedReferral(
  reasons: readonly string[],
  updates: readonly { action: string; acting_role?: string | null }[],
) {
  const target = investigationDraft(reasons, false, null)?.owner;
  const last = [...updates].reverse().find(u => u.action === 'ESCALATE' || u.action === 'RETURN');
  return target && last?.action === 'RETURN' && last.acting_role === target ? target : undefined;
}
