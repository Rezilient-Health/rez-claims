import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { LocalRuns } from '@rez-claims/contracts';
import { reviewReadiness } from '@rez-claims/domain/review-readiness';
import { human, label } from './ReviewReason.js';
export function ReviewReadiness({ batch }: { batch: LocalRuns[number] }) {
  const [view, choose] = useState('All submissions');
  const report = reviewReadiness(batch);
  const shown = report.rows.filter(
    (r) =>
      view === 'All submissions' ||
      (view === 'Rule candidates' && r.candidate) ||
      (view === 'Manual exceptions' && r.accepted && !r.candidate) ||
      (view === 'Evidence conflicts' && r.evidenceConflict) ||
      (view === 'Candidates awaiting review' && r.candidate && r.observed === 'Awaiting review') ||
      (view === 'Excluded' && !r.accepted) ||
      (view === 'Decision mismatch' && r.observed === view),
  );
  return (
    <section className="panel" aria-label="Review readiness">
      <div className="tools">
        <h2>Review readiness</h2>
        <select aria-label="Readiness filter" value={view} onChange={(e) => choose(e.target.value)}>
          {[
            'All submissions',
            'Rule candidates',
            'Candidates awaiting review',
            'Evidence conflicts',
            'Manual exceptions',
            'Excluded',
            'Decision mismatch',
          ].map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
      </div>
      <p>
        Read-only comparison of recorded synthetic evidence with reviewer outcomes. Checks identity,
        intake acknowledgment, eligibility, provider, service lines, rate math, balances and prior
        holds. Reference and acknowledgment conflicts require investigation. Recorded approvals are
        checked separately. No independent model check or automatic approval.
      </p>
      {!report.complete ? (
        <p>Run incomplete or inconsistent. Results are unavailable.</p>
      ) : (
        <>
          <div className="op-line">
            <strong>
              {report.candidates} of {report.accepted} accepted claims pass rule checks
            </strong>
            <span>{report.rows.length - report.accepted} excluded at intake</span>
          </div>
          <div className="op-line">
            <span>Approved as priced among candidates · {report.matched}</span>
            <span>Candidates awaiting review · {report.pending}</span>
            <span>Evidence conflicts · {report.evidenceConflicts}</span>
            <span>Decision mismatches · {report.conflicts}</span>
            <strong>Automatic finalization off</strong>
          </div>
          {shown.map((r) => (
            <div className="op-line" key={r.claim.id}>
              <Link to={'/runs?batch=' + batch.id + '&claim=' + r.claim.id}>
                Inspect {human(r.claim.scenario.toUpperCase().replaceAll('-', '_'))}
              </Link>
              <span>{r.candidate ? 'Rule candidate' : r.issues.join(' · ')}</span>
              {r.claim.reasons.length > 0 && (
                <small>{r.claim.reasons.map(label).join(' · ')}</small>
              )}
              <strong>{r.observed}</strong>
            </div>
          ))}
          {!shown.length && <p>No records match this filter.</p>}
        </>
      )}
    </section>
  );
}
