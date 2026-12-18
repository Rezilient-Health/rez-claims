import { demoResolution } from '@rez-claims/contracts';
import { EvidenceCard } from './EvidenceCard.js';
import type { Claim, LocalRuns } from '@rez-claims/contracts';
import { reviewReadiness } from '@rez-claims/domain/review-readiness';
import { documents } from './demoModel.js';

export function LocalReviewChecks({ batch, id }: { batch: LocalRuns[number]; id: string }) {
  const row = reviewReadiness(batch).rows.find((r) => r.claim.id === id);
  return (
    <EvidenceCard
      kind="review-checks"
      title="Review checks"
      finding={
        !row
          ? 'Results unavailable'
          : row.candidate
            ? 'Checks passed'
            : row.accepted
              ? 'Manual review needed'
              : 'Stopped at intake'
      }
    >
      {!row ? (
        <p>Run incomplete or inconsistent. Rule checks are unavailable.</p>
      ) : (
        <>
          <strong>
            {row.candidate
              ? 'Rule checks passed'
              : row.accepted
                ? 'Manual review required'
                : 'Excluded at intake'}
          </strong>
          {row.candidate ? (
            <p>
              Identity, intake responses, eligibility, service pricing and balances passed the
              recorded checks.
            </p>
          ) : (
            <ul>
              {row.issues.map((issue) => (
                <li key={issue}>{issue}</li>
              ))}
            </ul>
          )}
          <p>Recorded outcome · {row.observed}</p>
          <p>
            Automatic finalization is off. A reviewer must approve a payable claim before Finance
            can release funds.
          </p>
        </>
      )}
    </EvidenceCard>
  );
}

export function DemoReviewChecks({ claim }: { claim: Claim }) {
  const start = claim.history.reduce(
    (last, e, index) =>
      e.action === 'Restart demo' || e.action === 'Resubmit correction' ? index : last,
    -1,
  );
  const history = claim.history.slice(start + 1);
  const docs = documents(claim).filter((d) => d.run === claim.run);
  const accepted = ['999', '277CA'].every((kind) =>
    docs.some((d) => d.kind === kind && d.status === 'Accepted'),
  );
  if (['duplicateClosed', 'rejected', 'quarantine'].includes(claim.stage)) {
    const envelope = claim.stage === 'quarantine';
    return (
      <EvidenceCard
        kind="review-checks"
        title="Review checks"
        finding={envelope ? 'Interchange rejected' : 'Duplicate rejected'}
      >
        <strong>Stopped at intake · Run {claim.run}</strong>
        <p>
          {envelope
            ? 'TA1 rejection recorded. The file did not reach claim intake.'
            : 'The 999 accepted the file. The 277CA rejected the duplicate claim.'}
        </p>
        <p>Pricing, approval and payment do not apply to this submission.</p>
      </EvidenceCard>
    );
  }
  const exception =
    claim.reason !== 'Manual review' ||
    history.some((e) =>
      ['Escalate', 'Escalate review', 'Simulate patient mismatch', 'Resolve hold'].includes(
        e.action,
      ),
    );
  const approved = history.some((e) => e.action === 'Approve claim');
  return (
    <EvidenceCard
      kind="review-checks"
      title="Review checks"
      key={claim.id + ':' + claim.run}
      finding={
        approved
          ? 'Approval recorded'
          : !accepted
            ? 'Check intake'
            : exception
              ? 'Manual review needed'
              : 'Approval pending'
      }
    >
      <strong>Demo walkthrough · Run {claim.run}</strong>
      <ul>
        <li>999 and 277CA · {accepted ? 'Accepted' : 'Check intake'}</li>
        <li>
          Sample pricing ·{' '}
          {history.some((e) => e.action === 'Price claim') &&
          !demoResolution(claim) &&
          claim.stage !== 'pricing'
            ? 'Recorded'
            : 'Pending'}
        </li>
        <li>
          {approved && exception
            ? 'Claim review complete. See the audit trail for earlier exceptions.'
            : exception
              ? 'Exception history requires manual review'
              : 'No exception recorded this run'}
        </li>
        <li>Reviewer approval · {approved ? 'Recorded' : 'Pending'}</li>
      </ul>
      <p>
        Automatic finalization is off. These steps use the Demo history. Operations checks the
        underlying claim evidence separately.
      </p>
    </EvidenceCard>
  );
}
