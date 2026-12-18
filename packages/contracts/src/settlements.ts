import { z } from 'zod';
export const settlementHeader = 'trace,bankReference,amountCents';
type Payment = {
  trace: string;
  approvedCents: number;
  payment: string;
  reference: string;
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
export function matchSettlements(csv: string, payments: Payment[], used: string[]) {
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
  const traces = duplicate('trace'),
    refs = duplicate('bankReference'),
    known = new Set(used.map((r) => r.toLowerCase()));
  return input.map(({ trace, bankReference, amountCents }, i) => {
    const payment = payments.find((p) => p.trace === trace);
    const status = traces.has(trace)
      ? 'Repeated trace'
      : refs.has(bankReference)
        ? 'Repeated reference'
        : !payment
          ? 'Unknown trace'
          : payment.approvedCents !== amountCents
            ? 'Amount mismatch'
            : payment.expectedReference && payment.expectedReference !== bankReference
              ? 'Bank reference mismatch'
              : payment.reference === bankReference
                ? 'Already posted'
                : known.has(bankReference)
                  ? 'Reference in use'
                  : payment.payment !== 'INITIATED'
                    ? 'Not awaiting settlement'
                    : 'Matched';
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
