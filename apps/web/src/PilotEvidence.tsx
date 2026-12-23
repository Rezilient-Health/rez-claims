import { PilotReviews, pilotReviews } from './PilotReviews.js';
import { PartnerChecks } from './PartnerChecks.js';
import { useRecoveryStatus } from './RecoveryStatusPanel.js';
import { Link, useSearchParams } from 'react-router-dom';
import { pendingRemittanceReply, remittanceTeam, type LocalRuns } from '@rez-claims/contracts';
import {
  manualRemittance,
  pilotEvidence,
  readinessSummary,
} from '@rez-claims/domain/review-readiness';
import { human, label } from './ReviewReason.js';
import { money } from './demoModel.js';

const recoveryChecks = [
  'archive recovery', 'simulated settlement and 835 publication', 'family history',
  'open escalation', 'bank instructions', 'specialist follow-up', 'prior claim comparison',
  'linked reassessment', '835 service review', 'queue ownership and service clocks',
  'payee enrollment history', 'review audit links', 'pilot records', 'failed jobs and controls',
  'employee sign-outs',
];

function PilotHandoff({
  run, claim, disputed,
}: {
  run: string;
  claim: LocalRuns[number]['claims'][number];
  disputed: boolean;
}) {
  const payment = '/operations?' + new URLSearchParams({ tab: 'Payments', run, claim: claim.id });
  const exception = '/operations?' + new URLSearchParams({ tab: 'Exceptions', run, claim: claim.id });
  const returned = claim.events.some((event) => event.action === 'PAYMENT_RETURNED');
  const financeIssue = claim.responseIssue &&
    remittanceTeam(claim.responseProblem, claim.missingAcceptance) === 'Finance';
  const pending = pendingRemittanceReply(claim);
  const finance = disputed ? 'Reservation evidence'
    : claim.bankIssue || claim.approvalAuditIssue || financeIssue ? 'Payment evidence'
    : returned ? 'Bank return' : null;
  const operations = claim.responseIssue ? (financeIssue ? null : '835 evidence')
    : claim.remit === 'REJECTED' ? '835 rejection' : null;
  return (
    <>
      {operations && (
        <Link className="claim-button" to={exception}>Operations · {operations}</Link>
      )}
      {pending && (
        <Link
          className="claim-button"
          to={'/runs?' + new URLSearchParams({ batch: run, claim: claim.id })}
          state={{ openReply: claim.id }}
        >
          Operations · Compare archived reply
        </Link>
      )}
      {finance && (
        <Link className="claim-button" to={payment}>Finance · {finance}</Link>
      )}
    </>
  );
}

export function PilotEvidence({
  batch,
  current,
}: {
  batch: LocalRuns[number];
  current: boolean;
}) {
  const manual = manualRemittance(batch);
  const rows = pilotEvidence(batch);
  const [params, navigate] = useSearchParams();
  const filter = params.get('evidence') ?? 'all';
  function select(value: string) {
    const next = new URLSearchParams(params);
    next.set('run', batch.id);
    if (value === 'all') next.delete('evidence');
    else next.set('evidence', value);
    navigate(next, { replace: true, preventScrollReset: true });
  }
  const flagged = rows.filter((r) => r.issues.length);
  const approved = rows.filter((r) => r.c?.claim === 'APPROVED');
  const grouped = rows.filter((r) => r.reservation);
  const reconciled = approved.filter((r) => r.next === 'Reconciled');
  const drill = useRecoveryStatus();
  async function download(button: HTMLButtonElement) {
    // A different run, lost access or a stale selection removes this keyed control.
    const fresh = await drill.refetch();
    if (!button.isConnected || fresh.data === null) return;
    const result = fresh.isError || !fresh.data ? { state: 'unavailable' } as const : fresh.data;
    const report = {
      format: 'synthetic-pilot-v1',
      scope: 'Local simulation only. Partner validation and release approval remain open.',
      exportedAt: new Date().toISOString(),
      run: batch.id,
      remitTrigger: batch.trigger,
      manualRemittance: manual,
      pilotReviews,
      reviewReadiness: readinessSummary(batch),
      approvals: approved.length,
      reconciled: reconciled.length,
      scenarios: rows.map(({ scenario, status, c, next, issues, reservation, reply }) => ({
        reservation,
        reply,
        scenario,
        baseline: status,
        claim: c?.claim ?? null,
        payableCents: c?.review?.total ?? null,
        payment: c?.payment ?? null,
        returned: !!c?.events.some((event) => event.action === 'PAYMENT_RETURNED'),
        replyToConfirm: c ? pendingRemittanceReply(c)?.response ?? null : null,
        remittance: c?.remit ?? null,
        next,
        issues,
      })),
      independentRecoveryDrill: {
        scope: result.state === 'verified'
          ? 'Separate synthetic backup. Verified ' + recoveryChecks.slice(0, result.version).join(', ') + '.'
          : 'Separate synthetic backup. No verified recovery evidence available.',
        result,
      },
    };
    const link = document.createElement('a');
    link.href =
      'data:application/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(report, null, 2));
    link.download = 'synthetic-pilot-' + batch.id + '.json';
    link.click();
  }
  const visible =
    filter === 'grouped' ? grouped : filter === 'issues'
      ? flagged
      : filter === 'approved'
        ? approved
        : filter === 'open'
          ? approved.filter((r) => r.next !== 'Reconciled')
          : rows;
  return (
    <>
      <section className="manual-remit" aria-label="Manual 835 review">
        <h3>Manual 835 review</h3>
        <div>
          {manual.cases.map((item) => {
            const claim = rows.find((row) => row.scenario === item.scenario)?.c;
            return (
              <section key={item.type}>
                <strong>
                  {item.type === '837P' ? 'Professional' : 'Facility'} · {item.type}
                </strong>
                <b>{item.status}</b>
                <span>{item.next}</span>
                <span>835 response · {item.reply}</span>
                {item.returned && <strong>Bank return recorded. Check the payment register for the net balance.</strong>}
                <table aria-label={item.type + ' sample comparison'}>
                  <thead>
                    <tr><th scope="col">Source</th><th scope="col">Expected</th><th scope="col">Observed</th></tr>
                  </thead>
                  <tbody>
                    {item.comparison.map((row) => (
                      <tr key={row.label}>
                        <th scope="row">{row.label}</th>
                        <td>{money(row.expectedCents)}</td>
                        <td>
                          {row.observedCents === null ? row.result : money(row.observedCents)}
                          {row.result === 'Mismatch' && <strong>Mismatch</strong>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {claim && (
                  <Link
                    className="claim-button"
                    to={'/runs?batch=' + batch.id + '&claim=' + claim.id}
                  >
                    Review {item.type}
                  </Link>
                )}
              </section>
            );
          })}
        </div>
        <PartnerChecks />
      </section>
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
        <PilotReviews />
        <div className="tools">
          <select
            aria-label="Scenario evidence filter"
            value={filter}
            onChange={(e) => select(e.target.value)}
          >
            <option value="all">All scenarios</option>
            <option value="issues">Evidence issues ({flagged.length})</option>
            <option value="grouped">Batch reservations ({grouped.length})</option>
            <option value="approved">Approved claims ({approved.length})</option>
            <option value="open">Open payments ({approved.length - reconciled.length})</option>
          </select>
          {current && drill.data !== null && (
            <button type="button" className="link" disabled={drill.isFetching} onClick={(event) => download(event.currentTarget)}>
              Download all scenarios (JSON)
            </button>
          )}
        </div>
        {!visible.length && <p>No scenarios match this filter.</p>}
        {visible.map(({ c, status, target, scenario, next, issues, reservation, reply }) => {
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
                  {c?.referenceIssues?.includes('PATIENT_LINK_MISMATCH')
                    ? 'Check patient link'
                    : c?.referenceIssues?.includes('SUBMISSION_MISMATCH') ? 'Check original 837'
                      : c?.referenceIssues?.includes('DUPLICATE_EVIDENCE_MISMATCH')
                      ? 'Check duplicate evidence'
                      : c?.acknowledgmentIssue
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
                  Payment · {c?.events.some((event) => event.action === 'PAYMENT_RETURNED')
                    ? 'Returned · Unpaid'
                    : c?.claim === 'APPROVED' ? human(c.payment) : 'No approval'}
                </span>
                {reservation && (
                  <span>
                    {reservation.verified
                      ? 'Batch ' + reservation.number + ' · ' + reservation.claims +
                        (reservation.claims === 1 ? ' claim' : ' claims') + ' · ' +
                        money(reservation.approvedCents) + ' approved'
                      : 'Batch reservation · Finance review required'}
                  </span>
                )}
                <span>835 · {human(c?.remit ?? 'NONE')}
                  {reply && ' · ' + (reply === '999_ACCEPTED' ? '999 accepted'
                    : reply === '999_REJECTED' ? '999 rejected' : 'TA1 rejected')}
                </span>
                <strong className={issues.length ? 'outcome Failed' : ''}>{next}</strong>
                {current && c?.claim === 'APPROVED' && (
                  <PilotHandoff run={batch.id} claim={c} disputed={reservation?.verified === false} />
                )}
              </div>
            </article>
          );
        })}
      </section>
    </>
  );
}
