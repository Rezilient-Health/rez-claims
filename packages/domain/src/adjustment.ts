import { Adjustment, PostingEvidence } from '@rez-claims/contracts';
import type { FollowupEvidence } from './submissionFollowup.js';

// An acknowledged 835 is not a posting record. Only the independently linked
// posting, a final bank trace and a complete signed comparison can be used.
export function compareAdjustment(
  financial: NonNullable<FollowupEvidence['settlement']>,
  contract: string,
  entries: Adjustment['entries'],
): Adjustment | undefined {
  const { original, report, bank, acknowledged } = financial;
  const post = PostingEvidence.safeParse(financial.posting).data;
  const remit = report.evidence;
  if (
    !post ||
    post.original !== original ||
    !bank ||
    bank.state !== 'SETTLED' ||
    !remit ||
    !remit.trace ||
    report.issues.length ||
    acknowledged !== true ||
    !Number.isSafeInteger(financial.expected) ||
    // A zero obligation or zero bank entry needs Finance review before a
    // replacement can be treated as an adjustment to a paid claim.
    financial.expected <= 0 ||
    !Number.isSafeInteger(bank.amount) ||
    bank.amount <= 0 ||
    // A disagreement alone cannot establish that the 835 is wrong.
    (bank.amount !== remit.paid && bank.amount !== financial.expected) ||
    post.trace !== bank.trace ||
    bank.trace !== remit.trace ||
    remit.paid !== remit.payment ||
    !entries.length ||
    new Set(entries.map((e) => e.line)).size !== entries.length
  )
    return;
  const expected = entries.reduce((s, e) => s + e.allowedCents, 0);
  const paid = bank.amount,
    remitted = remit.paid,
    posted = post.amount;
  // Resolve a contradictory record first. Never infer an additional payout
  // from a posting discrepancy or from an unconfirmed bank result.
  const [kind, amount] =
    remitted !== paid
      ? ['CORRECT_835', Math.abs(remitted - paid)]
      : posted !== remitted
        ? ['CORRECT_POSTING', Math.abs(posted - remitted)]
        : expected > paid
          ? ['SUPPLEMENT', expected - paid]
          : expected < paid
            ? ['RECOVERY', paid - expected]
            : ['BALANCED', 0];
  return Adjustment.safeParse({
    original,
    trace: bank.trace,
    contract,
    posting: post.reference,
    expected,
    paid,
    remitted,
    posted,
    kind,
    amount,
    entries,
  }).data;
}
