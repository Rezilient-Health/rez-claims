import { isDeepStrictEqual } from 'node:util';
import { createHash } from 'node:crypto';
import { LocalReview, parseCanonicalClaim } from '@rez-claims/contracts';
import { assertBalanced, reservationEvidence } from '@rez-claims/domain';

type Claim = {
  id: string;
  receipt_id: string;
  claim_state: string;
  payment_state: string;
  canonical: unknown;
  review: unknown;
  batch: { trigger_at: string };
  events: {
    actor_id: string | null;
    action: string;
    amount: number | null;
    consumed_at: Date | null;
  }[];
};

export function verifyRemittance(
  doc: { id: string; payload: unknown; sha256: string | null },
  row: Claim,
  published: boolean,
) {
  const input = parseCanonicalClaim(row.canonical);
  const review = LocalReview.parse(row.review);
  const amount = review.total;
  const matches = (action: string) =>
    row.events.some((e) => e.action === action && e.amount === amount);
  const trigger = row.batch.trigger_at;
  if (
    !amount ||
    row.claim_state !== 'APPROVED' ||
    input.source.receiptId !== row.receipt_id ||
    !reservationEvidence(
      row.payment_state,
      amount,
      row.events.map((e) => ({ ...e, consumedAt: e.consumed_at })),
    ).valid ||
    !matches('INITIATE') ||
    !(trigger === 'INITIATION' || (trigger === 'SETTLEMENT' && matches('SETTLE'))) ||
    !isDeepStrictEqual(doc.payload, {
      synthetic: true,
      kind: '835',
      documentId: doc.id,
      trace: row.id,
      claim: input.claimReference,
      amount,
      lines: review.lines,
    }) ||
    (published &&
      doc.sha256 !== createHash('sha256').update(JSON.stringify(doc.payload)).digest('hex')) ||
    input.lines.length !== review.lines.length
  )
    throw Error('INVALID_REMITTANCE');
  const lines = review.lines.map((line, i) => {
    const source = input.lines[i]!;
    if (
      line.hold ||
      line.paid === null ||
      line.adjustment === null ||
      line.billed !== source.billedCents ||
      line.units !== source.units ||
      line.code !== source.code ||
      (line.serviceDate !== undefined && line.serviceDate !== source.serviceDate) ||
      (line.modifiers !== undefined && !isDeepStrictEqual(line.modifiers, source.modifiers))
    )
      throw Error('INVALID_REMITTANCE_LINE');
    return { billed: line.billed, paid: line.paid, adjustments: [line.adjustment] };
  });
  assertBalanced({
    amount,
    claims: [{ id: input.claimReference, billed: input.billedCents, paid: amount, lines }],
  });
}
