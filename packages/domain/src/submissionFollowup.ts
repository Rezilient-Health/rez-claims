// Trusted, already-scoped prior adjudications. F8 is a payer control, never CLM01.
// No reversal or repayment is posted by a recommendation.
type History = {
  organization: string;
  group: string;
  form: string;
  payerControl: string;
  claimId: string;
  payment: 'NONE' | 'PENDING' | 'SETTLED' | 'RETURNED';
  remit: 'NONE' | 'SENT' | 'ACKNOWLEDGED';
  verified: boolean;
};
export function correctionReview(
  item: {
    frequency: string;
    group: string;
    form: string;
    prior: readonly string[];
    issues: readonly string[];
  },
  scope: { organization: string; group: string },
  history: readonly History[],
) {
  const hold = (step: string, role = 'reviewer') => ({
    step,
    role,
    paymentAllowed: false as const,
  });
  if (!['7', '8'].includes(item.frequency)) return;
  if (!scope.organization || !scope.group || item.group !== scope.group || item.issues.length)
    return hold('VERIFY_SOURCE');
  if (item.prior.length !== 1 || !item.prior[0]?.trim()) return hold('REQUEST_ORIGINAL_CONTROL');
  const matches = history.filter(
    (h) =>
      h.organization === scope.organization &&
      h.group === scope.group &&
      h.form === item.form &&
      h.payerControl === item.prior[0],
  );
  const match = matches[0];
  if (
    !match ||
    matches.length !== 1 ||
    match.verified !== true ||
    !match.claimId?.trim() ||
    history.some(
      (h) =>
        h !== match &&
        h.organization === scope.organization &&
        h.group === scope.group &&
        h.form === item.form &&
        h.claimId === match.claimId,
    )
  )
    return hold('VERIFY_ORIGINAL');
  const result =
    match.payment === 'PENDING'
      ? hold('CHECK_PENDING_PAYMENT', 'finance')
      : match.payment === 'RETURNED'
        ? hold('RECONCILE_RETURN', 'finance')
        : match.payment !== 'NONE' || match.remit !== 'NONE'
          ? hold('REVIEW_REVERSAL_AND_835', 'finance')
          : item.frequency === '7'
            ? hold('COMPARE_REPLACEMENT', 'pricing')
            : hold('CONFIRM_VOID');
  return { ...result, original: match.claimId };
}

// Settlement and remittance are independent evidence. Review remains human-owned.
export function financeReview(
  report: {
    issues: readonly string[];
    evidence: { trace: string | undefined; payment: number; paid: number } | null;
  },
  bank: { trace: string; amount: number; state: 'SETTLED' | 'PENDING' | 'RETURNED' } | null,
  expected: number,
  acknowledged: boolean,
) {
  const result = (step: string) => ({ step, role: 'finance', paymentAllowed: false as const });
  const e = report.evidence;
  if (
    !e ||
    report.issues.length ||
    !e.trace?.trim() ||
    !Number.isSafeInteger(expected) ||
    expected < 0 ||
    e.paid !== expected ||
    e.payment !== expected
  )
    return result('REVIEW_835');
  if (expected === 0) return result(bank ? 'CHECK_UNEXPECTED_PAYMENT' : 'VERIFY_ZERO_POLICY');
  if (!bank || bank.trace !== e.trace || bank.amount !== expected)
    return result('MATCH_BANK_TRACE');
  if (bank.state === 'RETURNED') return result('RECONCILE_RETURN');
  if (bank.state !== 'SETTLED') return result('AWAIT_SETTLEMENT');
  return result(acknowledged ? 'CONFIRM_RECONCILIATION' : 'AWAIT_ACKNOWLEDGMENT');
}

export type FollowupEvidence = {
  history: readonly History[];
  settlement?: {
    correctionFiles?: import('@rez-claims/contracts').CorrectionFiles;
    posting?: import('@rez-claims/contracts').PostingEvidence;
    original: string;
    report: Parameters<typeof financeReview>[0];
    bank: Parameters<typeof financeReview>[1];
    expected: number;
    acknowledged: boolean;
  };
};

// A matching settlement never authorizes a reversal. Keep the original work item.
export function followupRoute(
  item: Parameters<typeof correctionReview>[0],
  scope: Parameters<typeof correctionReview>[1],
  source: FollowupEvidence,
) {
  const route = correctionReview(item, scope, source.history);
  const entry = source.settlement;
  if (!route || !('original' in route)) return route;
  const hold = (step: string) => ({ step, role: 'finance', paymentAllowed: false as const });
  if (!entry)
    return route.role === 'finance' ? hold('VERIFY_PRIOR_FINANCES') : route;
  if (entry.original !== route.original || route.role !== 'finance')
    return hold('VERIFY_PRIOR_FINANCES');
  const original = source.history.find(
    (h) =>
      h.organization === scope.organization &&
      h.group === scope.group &&
      h.form === item.form &&
      h.claimId === route.original,
  );
  if (
    !original ||
    original.payment !== (entry.bank?.state ?? 'NONE') ||
    (original.remit === 'ACKNOWLEDGED') !== entry.acknowledged ||
    (original.remit === 'NONE' && entry.report.evidence)
  )
    return hold('VERIFY_PRIOR_FINANCES');
  const next = financeReview(entry.report, entry.bank, entry.expected, entry.acknowledged);
  // A bank status alone cannot establish which payment is pending or returned.
  if (route.step === 'CHECK_PENDING_PAYMENT' && next.step === 'AWAIT_SETTLEMENT') return route;
  if (route.step === 'RECONCILE_RETURN' && next.step === 'RECONCILE_RETURN') return route;
  if (next.step !== 'CONFIRM_RECONCILIATION') return next;
  return item.frequency === '7' ? hold('REVIEW_PAID_REPLACEMENT') : route;
}
