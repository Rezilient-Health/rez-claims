import type { LocalRuns } from '@rez-claims/contracts';
import { assertBalanced } from './balance.js';

type Claim = LocalRuns[number]['claims'][number];
function check(c: Claim) {
  const gaps = new Set<string>();
  const has = (action: string) => c.events.some((e) => e.action === action);
  const approval = c.events.find((e) => e.action === 'APPROVE');
  const accepted = has('ACCEPTED_AND_QUEUED') && c.claim !== 'REJECTED';
  if (!accepted) gaps.add('Intake rejected or incomplete');
  if (accepted) {
    if (!c.personId) gaps.add('Missing claims identity');
    if (!['REVIEW', 'APPROVED'].includes(c.claim) || !has('REVIEW_REQUIRED'))
      gaps.add('Review hold or incomplete pricing');
    if (c.reasons.length || has('REVIEW_HELD') || has('RESOLVE')) gaps.add('Exception history');
    if (c.escalated || c.updates.some((u) => u.action === 'ESCALATE'))
      gaps.add('Escalation history');
    if (
      !['999', '277CA'].every((kind) =>
        c.documents.some(
          (d) =>
            d.kind === kind &&
            d.sent &&
            !d.failed &&
            d.acknowledgment?.accepted &&
            d.acknowledgment.receipt === c.receipt,
        ),
      )
    )
      gaps.add('Missing intake acknowledgment');
    const { submission: s, review: r } = c;
    if (!s || !r || !r.total) gaps.add('No positive priced total');
    else {
      if (
        !r.eligible ||
        !s.lines.every((line) =>
          r.evidence?.some(
            (e) =>
              e.date === line.serviceDate &&
              e.covered &&
              e.engaged &&
              e.raleigh &&
              e.employerActive &&
              e.providerListed,
          ),
        )
      )
        gaps.add('Eligibility or provider evidence');
      if (
        s.lines.length !== r.lines.length ||
        !r.lines.every((line, index) => {
          const source = s.lines[index];
          if (
            !source ||
            !line.entryId ||
            line.hold ||
            line.rate == null ||
            line.rate < 0 ||
            line.billed !== source.billedCents ||
            line.serviceDate !== source.serviceDate ||
            line.code !== (source.code ?? '') ||
            line.units !== source.units ||
            !/^\d{1,16}$/.test(line.units) ||
            Number(line.units) <= 0 ||
            JSON.stringify(line.modifiers) !== JSON.stringify(source.modifiers)
          )
            return false;
          const value =
            line.basis === 'PER_UNIT'
              ? BigInt(line.rate) * BigInt(line.units)
              : line.basis === 'PERCENT_OF_CHARGES'
                ? (BigInt(line.rate) * BigInt(line.billed) + 5000n) / 10000n
                : null;
          return value !== null && line.paid !== null && BigInt(line.paid) === value;
        })
      )
        gaps.add('Rate or line evidence');
      try {
        assertBalanced({
          amount: r.total,
          claims: [
            {
              id: c.id,
              billed: s.billedCents,
              paid: r.total,
              lines: r.lines.map((l) => ({
                billed: l.billed,
                paid: l.paid ?? -1,
                adjustments: [l.adjustment ?? -1],
              })),
            },
          ],
        });
      } catch {
        gaps.add('Balance check');
      }
    }
  }
  const observed =
    c.claim === 'APPROVED' || approval
      ? c.claim === 'APPROVED' && approval?.amount != null && approval.amount === c.review?.total
        ? 'Approved as priced'
        : 'Decision mismatch'
      : !accepted
        ? 'Excluded'
        : c.claim === 'REVIEW'
          ? 'Awaiting review'
          : 'Manual review needed';
  return { claim: c, accepted, issues: [...gaps], candidate: accepted && !gaps.size, observed };
}

// The decision is read only after deriving rule readiness. No live AI or action endpoint.
export function reviewReadiness(batch: LocalRuns[number]) {
  const rows = batch.claims.map(check);
  const candidates = rows.filter((r) => r.candidate);
  const accepted = rows.filter((r) => r.accepted).length;
  return {
    rows,
    accepted,
    candidates: candidates.length,
    matched: candidates.filter((r) => r.observed === 'Approved as priced').length,
    conflicts: rows.filter((r) => r.observed === 'Decision mismatch').length,
    complete: batch.ready && !batch.problem && batch.claims.length === batch.expectedClaims,
  };
}
export { pilotEvidence, pilotFollowUp } from './pilotEvidence.js';
