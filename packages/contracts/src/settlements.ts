import { z } from 'zod';
export const settlementHeader = 'trace,bankReference,amountCents';
type Payment = {
  trace: string;
  approvedCents: number;
  payment: string;
  reference: string;
  bankIssue?: boolean | undefined;
  expectedReference?: string | undefined;
};
const line = z.tuple([
  z.uuid(),
  z.uuid(),
  z
    .string()
    .regex(/^[1-9][0-9]*$/)
    .transform(Number)
    .pipe(z.int().max(2147483647)),
]);
export function matchSettlements(
  csv: string,
  payments: Payment[],
  used: string[],
  dispatches: {
    id: string;
    dispatchReference?: string | undefined;
    unmatchedReference?: string | undefined;
    dispatchOutcome?: string | undefined;
  }[] = [],
) {
  const [header, ...rows] = csv
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\n$/, '')
    .split('\n');
  if (header !== settlementHeader || !rows.length || rows.length > 500)
    throw Error('Use the settlement header and one to 500 rows.');
  const input = rows.map((s, i) => {
    const result = line.safeParse(s.toLowerCase().split(','));
    if (!result.success)
      throw Error(
        'Invalid settlement at row ' + (i + 2) + '. Use two UUIDs and positive integer cents.',
      );
    const [trace, bankReference, amountCents] = result.data;
    return { trace, bankReference, amountCents };
  });
  const duplicate = (k: 'trace' | 'bankReference') => {
    const seen = new Set<string>(),
      dup = new Set<string>();
    for (const r of input) {
      if (seen.has(r[k])) dup.add(r[k]);
      seen.add(r[k]);
    }
    return dup;
  };
  const claimTraces = new Set([
    ...payments.map(p => p.trace.toLowerCase()),
    ...dispatches.map(d => d.id.toLowerCase()),
  ]);
  const traces = duplicate('trace'),
    refs = duplicate('bankReference'),
    holds = new Set(
      dispatches.flatMap((d) => (d.unmatchedReference ? [d.unmatchedReference.toLowerCase()] : [])),
    ),
    known = new Set(used.map((r) => r.toLowerCase()));
  return input.map(({ trace, bankReference, amountCents }, i) => {
    const payment = payments.find((p) => p.trace === trace);
    function classify() {
      if (traces.has(trace)) return 'Repeated trace';
      if (refs.has(bankReference)) return 'Repeated reference';
      if (holds.has(bankReference)) return 'Authorization on hold';
      if (!payment) return 'Unknown trace';
      if (claimTraces.has(bankReference)) return 'Claim trace used as bank reference';
      if (payment.bankIssue) return 'Check bank history';
      if (payment.approvedCents !== amountCents) return 'Amount mismatch';
      if (payment.reference) {
        if (payment.reference !== bankReference) return 'Conflicting settlement';
        return payment.payment === 'RETURNED' ? 'Payment returned' : 'Already posted';
      }
      if (payment.expectedReference && payment.expectedReference !== bankReference)
        return 'Bank reference mismatch';
      if (
        known.has(bankReference) ||
        dispatches.some(
          (d) =>
            d.dispatchReference?.toLowerCase() === bankReference &&
            (d.id !== trace ||
              d.dispatchOutcome !== 'ACCEPTED' ||
              payment?.expectedReference !== bankReference),
        )
      )
        return 'Reference in use';
      if (
        payment.payment === 'SETTLED' ||
        payment.payment === 'RECONCILED' ||
        payment.payment === 'RETURNED'
      )
        return 'Check bank history';
      return payment.payment === 'INITIATED' ? 'Matched' : 'Not awaiting settlement';
    }
    const status = classify();
    return {
      trace,
      bankReference,
      amountCents,
      status,
      row: i + 2,
      expected: payment?.approvedCents,
    };
  });
}
