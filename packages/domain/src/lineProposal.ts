import type { LineProposal, LocalReview } from '@rez-claims/contracts';
import { assertBalanced } from './balance.js';

type Source = {
  claimReference: string;
  billedCents: number;
  lines: { lineNo: number; billedCents: number; code: string | null }[];
};

// Hypothetical arithmetic only. No adjustment codes or pricing rules are assigned.
export function previewLineProposal(
  source: Source,
  review: Pick<LocalReview, 'lines' | 'total'>,
  lineNo: number,
  proposed: number,
): LineProposal {
  const index = source.lines.findIndex((line) => line.lineNo === lineNo);
  const selected = review.lines[index];
  if (
    !selected ||
    selected.paid === null ||
    !review.total ||
    source.lines.length !== review.lines.length ||
    new Set(source.lines.map((l) => l.lineNo)).size !== source.lines.length ||
    !Number.isSafeInteger(proposed) ||
    proposed < 0 ||
    proposed > selected.billed ||
    proposed === selected.paid
  )
    throw Error('INVALID_LINE_PROPOSAL');
  const lines = review.lines.map((line, i) => {
    const input = source.lines[i]!;
    if (
      line.hold ||
      line.paid === null ||
      line.adjustment === null ||
      line.code !== input.code ||
      line.billed !== input.billedCents
    )
      throw Error('INVALID_LINE_EVIDENCE');
    return { billed: line.billed, paid: line.paid, adjustments: [line.adjustment] };
  });
  const check = (paid: number) =>
    assertBalanced({
      amount: paid,
      claims: [{ id: source.claimReference, billed: source.billedCents, paid, lines }],
    });
  check(review.total);
  const adjustment = selected.billed - proposed;
  lines[index] = { billed: selected.billed, paid: proposed, adjustments: [adjustment] };
  const proposedTotal = review.total - selected.paid + proposed;
  check(proposedTotal);
  return {
    lineNo,
    code: selected.code,
    billed: selected.billed,
    original: selected.paid,
    proposed,
    adjustment,
    originalTotal: review.total,
    proposedTotal,
  };
}
