import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { CaseRow, dailyReport, LocalRuns } from '@rez-claims/contracts';
import { money } from './demoModel.js';
import { human } from './ReviewReason.js';

type Evidence = ReturnType<typeof dailyReport>['evidence'];

function filterLabel(issue: string) {
  switch (issue) {
    case 'Approved amount exceeds billed charges':
      return 'Above billed charges';
    case 'Approval or reservation actor ID missing':
      return 'Missing actor ID';
    case 'Batch approval list missing':
      return 'Missing batch approval';
    case 'Approval and reservation':
      return 'Reservation discrepancy';
    case 'Approval audit':
      return 'Audit discrepancy';
    case '835 history':
      return '835 discrepancy';
    case '837 acknowledgments':
      return '837 discrepancy';
    default:
      return issue;
  }
}

export function PaymentEvidence({ evidence }: { evidence: Evidence }) {
  const [issue, select] = useState('');
  const counts = new Map<string, number>();
  for (const { reasons } of evidence)
    for (const reason of reasons) counts.set(reason, (counts.get(reason) ?? 0) + 1);
  const matches = issue ? evidence.filter(({ reasons }) => reasons.includes(issue)) : evidence;
  return (
    <section className="panel" aria-label="Payment evidence">
      <h2>Payment evidence</h2>
      <div className="tools">
        <select
          aria-label="Filter payment evidence"
          value={issue}
          onChange={(e) => select(e.target.value)}
        >
          <option value="">All issues · {evidence.length}</option>
          {issue && !counts.has(issue) && <option value={issue}>{filterLabel(issue)} · 0</option>}
          {[...counts]
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([reason, count]) => (
              <option key={reason} value={reason}>
                {filterLabel(reason)} · {count}
              </option>
            ))}
        </select>
        <span role="status">
          Showing {matches.length} of {evidence.length} {evidence.length === 1 ? 'claim' : 'claims'}
        </span>
      </div>
      <p>
        Finance checks approvals and reservations. Operations checks acknowledgments and 835
        history. Benefits checks eligibility rosters and Pricing checks fee schedules. Filtering
        this list leaves report totals and holds unchanged.
      </p>
      {!matches.length && <p>No remaining matches. Choose another issue or view all issues.</p>}
      {matches.map(({ row, reasons }) => (
        <div className="op-line" key={row.id}>
          <div className="evidence-reasons">
            <strong>{reasons.join(' · ')}</strong>
            {reasons.includes('Approved amount exceeds billed charges') &&
              row.billed !== null && row.amount !== null && (
                <div>
                  Billed {money(row.billed)} · Approved {money(row.amount)} · Excess{' '}
                  {money(row.amount - row.billed)}
                </div>
              )}
            <div>
              {human(row.scenario.replaceAll('-', ' '))} · Claim {row.id.slice(0, 8)} · Run{' '}
              {row.batch.slice(0, 8)}
            </div>
          </div>
          {row.claim === 'APPROVED' && (
            <Link
              className="claim-button"
              to={'/operations?tab=Payments&run=' + row.batch + '&claim=' + row.id}
            >
              Check payment
            </Link>
          )}
          <Link className="claim-button" to={'/runs?batch=' + row.batch + '&claim=' + row.id}>
            Review claim
          </Link>
        </div>
      ))}
    </section>
  );
}

export function ReservationReview({
  row,
  batch,
  claim,
}: {
  row: CaseRow;
  batch: LocalRuns[number];
  claim: LocalRuns[number]['claims'][number];
}) {
  if (
    !row.reservationIssue &&
    !row.approvalAuditIssue &&
    !row.missingBatchApproval &&
    !row.missingPaymentActor
  )
    return null;
  const postings = claim.events.filter((e) => e.action === 'APPROVE' || e.action === 'RESERVE');
  const groups = batch.reservationGroups?.filter(
    (g) => g.observed.includes(claim.id) || g.items.some((i) => i.id === claim.id),
  );
  return (
    <section className="reservation-review" aria-label="Finance evidence review">
      <h3>Finance review</h3>
      <p>
        Compare these postings with the claim audit trail. Keep payment on hold while evidence is
        missing or disputed.
      </p>
      {row.missingBatchApproval && (
        <p>
          <strong>Batch approval list missing.</strong> Check the original approval list for this
          run and reservation trace. An approval from another run cannot verify this batch.
        </p>
      )}
      {row.missingPaymentActor && (
        <p>
          <strong>Posting identity missing.</strong> Check the original record for the missing actor
          ID. Do not assign a replacement identity.
        </p>
      )}
      {postings.map((event, index) => (
        <div key={index} className="op-line">
          <strong>{event.action === 'APPROVE' ? 'Approval' : 'Reservation'}</strong>
          <span>{new Date(event.at).toLocaleString()}</span>
          <span>{event.amount === null ? 'Amount unavailable' : money(event.amount)}</span>
          <span>{event.actor_id ? 'Actor ID recorded' : 'Actor ID missing'}</span>
        </div>
      ))}
      {!postings.some((e) => e.action === 'APPROVE') && <p>No approval posting found.</p>}
      {!postings.some((e) => e.action === 'RESERVE') && <p>No reservation posting found.</p>}
      {groups?.map((group) => (
        <p key={group.trace}>
          Reservation trace · {group.trace} ·{' '}
          {group.verified ? 'Batch verified' : 'Batch unverified'}
        </p>
      ))}
    </section>
  );
}
