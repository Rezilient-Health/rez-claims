import { ResponseDecision } from './ResponseDecision.js';
import { Link } from 'react-router-dom';
import { DemoServiceEvidence, ServiceEvidence } from './InvestigationEvidence.js';
import { DemoDuplicate, LocalDuplicate } from './DuplicateReview.js';
import { ReferenceComparison } from './DemoResolution.js';
import { AcknowledgmentWarnings } from './IntakeResponses.js';
import { label as reasonLabel, notes, human } from './ReviewReason.js';
import {
  demoClinician,
  demoReferenceInput,
  demoResolution,
  type Claim,
  type LocalRuns,
} from '@rez-claims/contracts';
import { reviewReadiness } from '@rez-claims/domain/review-readiness';
import { useState, useEffect, useRef, type ReactNode } from 'react';
import { EvidenceCard } from './EvidenceCard.js';
import { Icon } from './Icon.js';
import { documents, money, totals, reviewUrl } from './demoModel.js';
import { eventRole } from './demoRoles.js';

type Check = { label: string; detail: ReactNode };
type Group = { heading: string; finding: string; rows: Check[]; note: string };
export function useCheckPanel(scope: string, show: () => void) {
  const [selection, select] = useState<{ scope: string; label: string }>();
  const active = selection?.scope === scope ? selection.label : undefined;
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!active) return;
    const frame = requestAnimationFrame(() => {
      ref.current?.focus({ preventScroll: true });
      ref.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    });
    return () => cancelAnimationFrame(frame);
  }, [selection, active]);
  const clear = () => select(undefined);
  return {
    clear,
    rows(group: Group, analysis: React.ReactNode) {
      return (
        <EvidenceCard kind="review-checks" title="Review checks" finding={group.finding}>
          <div className="check-source"><strong>{group.heading}</strong>{analysis}</div>
          {group.rows.map(({ label }) => (
            <button
              type="button"
              className="check-row"
              aria-pressed={active === label}
              key={label}
              onClick={() => {
                select({ scope, label });
                show();
              }}
            >
              <span>{label}</span>
              <Icon name="next" />
            </button>
          ))}
          <p>{group.note}</p>
        </EvidenceCard>
      );
    },
    detail(group: Group) {
      const check = group.rows.find((row) => row.label === active);
      return (
        check && (
          <section
            className="check-detail"
            aria-label="Review check details"
            tabIndex={-1}
            ref={ref}
          >
            <div>
              <strong>Review check</strong>
              <button type="button" aria-label="Close check details" onClick={clear}>
                <Icon name="close" />
              </button>
            </div>
            <b>{check.label}</b>
            {check.detail}
          </section>
        )
      );
    },
  };
}

export function localChecks(batch: LocalRuns[number], id: string): Group {
  const row = reviewReadiness(batch).rows.find((r) => r.claim.id === id);
  if (!row)
    return {
      finding: 'Results unavailable',
      heading: 'Run incomplete or inconsistent',
      rows: [],
      note: 'Rule checks are unavailable.',
    };
  const c = row.claim;
  const source = c.submission;
  const reasons = c.reasons.map((code) => (
    <p key={code}>
      <strong>{reasonLabel(code)}</strong> {notes[code]?.[1]}
    </p>
  ));
  const responses = c.documents.filter((d) => d.kind !== '835');
  const intake = (
    <>
      <AcknowledgmentWarnings claim={c} />
      {c.acknowledgmentIssue && <p>Response verification failed. Intake results are withheld.</p>}
      {!row.accepted && reasons}
      {source && (
        <p>
          {source.type} · {source.claimReference} · {money(source.billedCents)} billed
          <br />
          Interchange {source.source.interchange} · Group {source.source.group} · Transaction{' '}
          {source.source.transaction}
        </p>
      )}
      <p>Receipt · {c.receipt}</p>
      {row.accepted &&
        ['999', '277CA']
          .filter((kind) => !responses.some((d) => d.kind === kind))
          .map((kind) => <p key={kind}>{kind} · Missing response</p>)}
      {responses.map((d) => {
        const ack = c.acknowledgmentIssue ? undefined : d.acknowledgment;
        return (
          <section key={d.id}>
            <strong>
              {d.kind} · {ack ? (ack.accepted ? 'Accepted' : 'Rejected') : 'Unverified'}
            </strong>
            <p>
              {d.failed
                ? 'Delivery failed'
                : !d.sent
                  ? 'Delivery pending'
                  : d.sentAt
                    ? 'Published · ' + new Date(d.sentAt).toLocaleString()
                    : 'Publication time missing'}
            </p>
            {ack?.errors.map((code) => (
              <p key={code}>
                {reasonLabel(code)} · {notes[code]?.[1]}
              </p>
            ))}
          </section>
        );
      })}
      {!row.accepted && <LocalDuplicate claim={c} rows={batch.claims} />}
    </>
  );
  const pricing = (
    <>
      {reasons}
      <ServiceEvidence claim={c} />
      <p>Recorded total · {c.review?.total == null ? 'Pending' : money(c.review.total)}</p>
    </>
  );
  const history = (
    <>
      {reasons}
      <LocalDuplicate claim={c} rows={batch.claims} />
      {c.updates.map((u) => (
        <p key={u.revision}>
          {human(u.action)} · {human(u.owner)} · {u.note}
        </p>
      ))}
      {c.events.map((e, i) => (
        <p key={i}>
          {e.action.replaceAll('_', ' ').toLowerCase()} · {e.actor} ·{' '}
          {new Date(e.at).toLocaleString()}
          {e.amount != null && ' · ' + money(e.amount)}
        </p>
      ))}
    </>
  );
  const rows: Check[] = row.issues.map((label) => ({
    label,
    detail:
      label === 'Check intake history' ? (
        history
      ) : /intake|acknowledgment/i.test(label) ? (
        intake
      ) : /identity|patient/i.test(label) ? (
        <p>
          {c.personId ? 'Linked patient · ' + c.personId : 'No claims patient linked'}
          <br />
          Submitted claim · {source?.claimReference ?? 'Unavailable'}
          <br />
          Receipt · {c.receipt}
        </p>
      ) : /history|duplicate/i.test(label) ? (
        history
      ) : (
        pricing
      ),
  }));
  if (!row.issues.some((issue) => /intake responses|intake rejected|acknowledgment/i.test(issue)))
    rows.push({ label: 'Intake responses', detail: intake });
  rows.push({label:'Claim response and plan', detail:<>
    <ResponseDecision batch={batch} claim={c} />
    {row.accepted && pricing}
  </>});
  if (row.candidate) rows.push({ label: 'Eligibility and pricing', detail: pricing });
  rows.push({ label: 'Recorded outcome · ' + row.observed, detail: history });
  return {
    rows,
    heading: row.candidate
      ? 'Rule checks passed'
      : row.accepted
        ? 'Manual review required'
        : 'Excluded at intake',
    finding: row.candidate
      ? 'Checks passed'
      : row.accepted
        ? 'Manual review needed'
        : 'Stopped at intake',
    note: 'Automatic finalization is off. A reviewer must approve a payable claim before Finance can release funds.',
  };
}

export function demoChecks(claim: Claim): Group {
  const start = claim.history.reduce(
    (last, e, index) =>
      e.action === 'Restart demo' || e.action === 'Resubmit correction' ? index : last,
    -1,
  );
  const history = claim.history.slice(start + 1);
  const docs = documents(claim).filter((d) => d.run === claim.run && d.kind !== '835');
  const accepted = ['999', '277CA'].every((kind) =>
    docs.some((d) => d.kind === kind && d.status === 'Accepted'),
  );
  const archive = history.find((e) => e.action === 'Archive file');
  const rejected = docs.find((d) => d.status === 'Rejected');
  const syntax = docs.some((d) => d.kind === '999' && d.status === 'Accepted');
  const intake = (
    <>
      <p>
        {rejected
          ? claim.evidence
          : accepted
            ? 'File syntax passed and the claim was accepted for processing.'
            : syntax
              ? 'The file passed syntax checks. Claim intake is pending.'
              : archive
                ? 'The archived file is awaiting technical validation.'
                : 'Archive the received 837 before technical validation can begin.'}
      </p>
      <strong>
        {claim.type === 'Professional' ? '837P' : '837I'} · {claim.id} · Run {claim.run}
      </strong>
      <p>
        {claim.facility} · Service date {claim.serviceDate}
        <br />
        {money(claim.lines.reduce((sum, l) => sum + l.billed, 0))} billed
      </p>
      {archive && <p>Archived · {new Date(archive.at).toLocaleString()}</p>}
      <Link className="claim-button" to={reviewUrl(claim)}>
        Review submitted 837
      </Link>
      {docs.map((d) => (
        <section key={d.kind}>
          <p>
            {d.kind} · {d.status} · {new Date(d.at).toLocaleString()}
          </p>
          <Link className="claim-button" to={reviewUrl(claim, d.kind)}>
            Review {d.kind}
          </Link>
        </section>
      ))}
      {!rejected && !syntax && <p>999 · Pending technical validation</p>}
      {!rejected && !accepted && (
        <p>277CA · {syntax ? 'Awaiting claim intake' : 'Waiting for file acceptance'}</p>
      )}
      {rejected?.kind === '277CA' && <DemoDuplicate claim={claim} />}
    </>
  );
  if (['duplicateClosed', 'rejected', 'quarantine'].includes(claim.stage)) {
    const envelope = claim.stage === 'quarantine';
    return {
      heading: 'Stopped at intake · Run ' + claim.run,
      finding: envelope ? 'Interchange rejected' : 'Duplicate rejected',
      rows: [
        {
          label: envelope
            ? 'TA1 rejection recorded. The file did not reach claim intake.'
            : 'The 999 accepted the file. The 277CA rejected the duplicate claim.',
          detail: intake,
        },
      ],
      note: 'Pricing, approval and payment do not apply to this submission.',
    };
  }
  const events = history.filter(
    (e) =>
      e.transition?.status === 'Escalated' ||
      e.transition?.previousStatus === 'Escalated' ||
      ['Escalate', 'Escalate review', 'Simulate patient mismatch', 'Resolve hold'].includes(
        e.action,
      ),
  );
  const issue = demoResolution(claim);
  const finding =
    claim.reason !== 'Manual review' &&
    (claim.stage === 'held' || claim.stage === 'review' || claim.resolved);
  const exception = finding || events.length > 0;
  const snapshot = [...history]
    .reverse()
    .find((e) => e.snapshot?.claim === claim.id && e.snapshot.run === claim.run)?.snapshot;
  const approval = history.find((e) => e.action === 'Approve claim');
  const finance = history.find((e) => e.action === 'Approve payment');
  const priced =
    history.some((e) => e.action === 'Price claim') && !issue && claim.stage !== 'pricing';
  function record(e: Claim['history'][number], reason?: string) {
    return (
      <p key={e.revision}>
        {reason && <strong>{reason} · </strong>}
        {e.action} · {eventRole(e)} · {new Date(e.at).toLocaleString()}
      </p>
    );
  }
  const amount = totals(claim);
  return {
    heading:
      'Demo walkthrough · Run ' + claim.run + (claim.stage === 'held' ? ' · ' + claim.reason : ''),
    finding: approval
      ? 'Approval recorded'
      : !accepted
        ? 'Check intake'
        : exception
          ? 'Manual review needed'
          : 'Approval pending',
    rows: [
      {
        label:
          '999 and 277CA · ' +
          (accepted
            ? 'Accepted'
            : syntax
              ? 'Claim intake pending'
              : archive
                ? 'File validation pending'
                : 'Archive pending'),
        detail: intake,
      },
      {
        label: 'Sample pricing · ' + (priced ? 'Recorded' : 'Pending'),
        detail: (
          <>
            {!priced && (
              <p>
                {issue
                  ? claim.reason + ' · ' + claim.evidence
                  : !accepted
                    ? 'Pricing waits for intake acceptance.'
                    : claim.stage === 'eligibility'
                      ? 'Verify eligibility and the provider before pricing.'
                      : 'No pricing result recorded for this run.'}
              </p>
            )}
            <DemoServiceEvidence claim={claim} priced={priced} />
            {priced && <p>Total allowed · {money(amount.allowed)}</p>}
          </>
        ),
      },
      {
        label:
          approval && exception
            ? 'Claim review complete. See the audit trail for earlier exceptions.'
            : exception
              ? 'Exception history requires manual review'
              : 'No exception recorded this run',
        detail: (
          <>
            {finding && (
              <p>
                <strong>{claim.reason}</strong> · {claim.evidence}
              </p>
            )}
            {(snapshot || issue) && (
              <ReferenceComparison
                input={snapshot ?? demoReferenceInput(claim)}
                response={snapshot?.response}
                clinician={claim.reason === 'Provider unmatched' && snapshot?.version !== 1
                  ? demoClinician(claim) : undefined}
              />
            )}
            {finding && !claim.flowActions.includes('Restore earlier 837') && (
              <DemoDuplicate claim={claim} includeResolved />
            )}
            {!exception && <p>No escalation appears in this run’s audit history.</p>}
            {events.map((e) => record(e, e.transition?.reason))}
          </>
        ),
      },
      {
        label: 'Reviewer approval · ' + (approval ? 'Recorded' : 'Pending'),
        detail: approval ? (
          <>
            {record(approval)}
            <p>Approved amount · {money(amount.allowed)}</p>
            {finance ? record(finance) : <p>Finance approval pending.</p>}
          </>
        ) : (
          <p>
            No reviewer approval is recorded for this run.{' '}
            {!accepted
              ? 'Complete intake first.'
              : claim.stage === 'held'
                ? 'Resolve the hold · ' + claim.reason
                : !priced
                  ? 'Pricing is pending.'
                  : 'Awaiting claims reviewer decision · ' + money(amount.allowed)}
          </p>
        ),
      },
    ],
    note: 'Automatic finalization is off. These steps use the Demo history. Operations checks the underlying claim evidence separately.',
  };
}
