import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { LocalRuns } from '@rez-claims/contracts';
import { pilotEvidence } from '@rez-claims/domain/review-readiness';
import { human, label } from './ReviewReason.js';
import { money } from './demoModel.js';

export function PilotEvidence({ batch }: { batch: LocalRuns[number] }) {
  const rows = pilotEvidence(batch);
  const [filter, select] = useState('all');
  const flagged = rows.filter((r) => r.issues.length);
  const approved = rows.filter((r) => r.c?.claim === 'APPROVED');
  const reconciled = approved.filter((r) => r.next === 'Reconciled');
  const visible =
    filter === 'issues'
      ? flagged
      : filter === 'approved'
        ? approved
        : filter === 'open'
          ? approved.filter((r) => r.next !== 'Reconciled')
          : rows;
  return (
    <section aria-label="Scenario evidence" className="pilot-evidence">
      <div className="op-line">
        <strong>{rows.filter((x) => x.status === 'Passed').length} of 14 passed</strong>
        <span>
          {rows.filter((x) => x.status === 'Failed').length} failed ·{' '}
          {rows.filter((x) => x.status === 'Pending').length} pending
        </span>
        <span>
          {reconciled.length} of {approved.length} approvals reconciled
        </span>
      </div>
      <p>
        Pass counts cover synthetic intake, expected prices or holds, and acknowledgments. Payment
        progress is tracked separately. Partner validation remains open.
      </p>
      <div className="tools">
        <select
          aria-label="Scenario evidence filter"
          value={filter}
          onChange={(e) => select(e.target.value)}
        >
          <option value="all">All scenarios</option>
          <option value="issues">Evidence issues ({flagged.length})</option>
          <option value="approved">Approved claims ({approved.length})</option>
          <option value="open">Open payments ({approved.length - reconciled.length})</option>
        </select>
      </div>
      {!visible.length && <p>No scenarios match this filter.</p>}
      {visible.map(({ c, status, target, scenario, next, issues }) => {
        const title = human(scenario.toUpperCase().replaceAll('-', '_'));
        const acknowledgments = c?.documents
          .filter((d) => d.kind !== '835' && d.sent && !d.failed)
          .map((d) => d.kind)
          .sort()
          .join(' + ');
        return (
          <article key={scenario}>
            <div>
              {c ? (
                <Link to={'/operations?tab=Claims&run=' + batch.id + '&claim=' + c.id}>
                  {title}
                </Link>
              ) : (
                <strong>{title}</strong>
              )}
              <span>Expected {typeof target === 'number' ? money(target) : label(target)}</span>
              <span className={'outcome ' + status}>Baseline · {status}</span>
            </div>
            <div>
              <span>
                Intake ·{' '}
                {c?.acknowledgmentIssue
                  ? 'Check documents'
                  : acknowledgments || 'Awaiting response'}
              </span>
              <span>
                Claim · {c ? human(c.claim) : 'Awaiting receipt'}{' '}
                {c?.review?.total != null
                  ? money(c.review.total)
                  : c?.reasons.map(label).join(', ')}
              </span>
              {c?.escalated && <span>Escalated · {human(c.owner ?? 'REVIEWER')}</span>}
            </div>
            <div>
              <span>
                Payment · {c && c.claim === 'APPROVED' ? human(c.payment) : 'No approval'}
              </span>
              <span>835 · {human(c?.remit ?? 'NONE')}</span>
              <strong className={issues.length ? 'outcome Failed' : ''}>{next}</strong>
            </div>
          </article>
        );
      })}
    </section>
  );
}
