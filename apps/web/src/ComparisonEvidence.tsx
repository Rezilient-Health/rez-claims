import type { LocalRuns } from '@rez-claims/contracts';
import { PriorPair } from './PriorClaims.js';

type Claim = LocalRuns[number]['claims'][number];
type Entry = Claim['updates'][number];
type Record = Pick<Entry, 'comparisonStatus' | 'comparison' | 'reassessedBy'>;
const finding = {
  RELATED: 'Possibly related',
  DISTINCT: 'Appears separate',
  UNCERTAIN: 'More evidence needed',
};

export function comparisonWarning(claim: Claim) {
  if (claim.updates.some((u) => u.comparisonStatus === 'UNVERIFIED'))
    return 'Operations must verify the saved comparison against both 837s and the reviewer audit event.';
  if (claim.updates.some((u) => u.comparisonStatus === 'HISTORICAL' && !u.reassessedBy))
    return 'A claim or payment status changed after comparison. Check the latest claim history before deciding.';
}

export function comparisonAdvice(claim: Claim) {
  const entries = claim.updates.filter((u) => u.comparisonStatus === 'VERIFIED' && !u.reassessedBy && u.comparison);
  if (!entries.length) return;
  if (claim.scenario === 'possible-duplicate') {
    const match = entries.find((u) => u.comparison?.prior.id === claim.duplicateOf);
    switch (match?.comparison?.finding) {
      case 'DISTINCT':
        return 'The reviewer found separate visits likely. Verify the encounter times on the original pair before clearing the duplicate hold.';
      case 'RELATED':
        return 'The reviewer flagged a possible repeat of the original visit. Keep the hold and check for a corrected submission before considering another payment.';
      default:
        return 'The original encounter remains uncertain. Request visit records for both submissions and keep the duplicate hold.';
    }
  }
  if (claim.scenario === 'zero-pay')
    return 'The earlier submission cannot establish a zero-payment rule. Pricing must check the service and the rate effective on the service date.';
}

export function ComparisonEvidence({ entry, audit = false }: { entry: Record; audit?: boolean }) {
  const { comparison, comparisonStatus } = entry;
  if (!comparisonStatus && !comparison) return null;
  if (!comparison || !comparisonStatus || comparisonStatus === 'UNVERIFIED')
    return <p className="comparison-warning" role="alert">Comparison unverified. Check both receipts and the reviewer audit event with Operations.</p>;
  const { current, prior } = comparison;
  const fields = [
    ['provider', current.provider === prior.provider],
    ['837 reference', current.reference === prior.reference],
    ['service lines', JSON.stringify(current.services) === JSON.stringify(prior.services)],
    ['total billed', current.billed === prior.billed],
  ] as const;
  return (
    <details className="comparison-proof">
      <summary>{audit ? 'Reviewer comparison' : 'Saved comparison'} · {prior.id.slice(0, 8)}</summary>
      <p><b>Reviewer finding · {finding[comparison.finding]}</b></p>
      {comparison.reassesses && <p>Reassessment of review {comparison.reassesses}. The original finding remains in history.</p>}
      {entry.reassessedBy ? <p>Reassessed in review {entry.reassessedBy}.</p> : comparisonStatus === 'HISTORICAL' && <p>Historical snapshot. Claim or payment status has changed since confirmation.</p>}
      <p>At confirmation · {fields.map(([name, same]) => name + (same ? ' matches' : ' differs')).join(' · ')}</p>
      <PriorPair current={current} prior={prior} />
      {audit && <p>Current claim · {current.id}<br />Earlier claim · {prior.id}</p>}
    </details>
  );
}
