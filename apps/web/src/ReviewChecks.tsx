import { demoResolution, type Claim, type LocalRuns } from '@rez-claims/contracts';
import { reviewReadiness } from '@rez-claims/domain/review-readiness';
import { useState, useEffect, useRef, type ReactNode } from 'react';
import { EvidenceCard } from './EvidenceCard.js';
import { Icon } from './Icon.js';
import { documents, money, totals } from './demoModel.js';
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
    rows(group: Group) {
      return (
        <EvidenceCard kind="review-checks" title="Review checks" finding={group.finding}>
          <strong>{group.heading}</strong>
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
  const intake = (
    <>
      {c.documents
        .filter((d) => d.kind !== '835')
        .map((d) => (
          <p key={d.id}>
            {d.kind} ·{' '}
            {d.failed
              ? 'Delivery failed'
              : !d.sent
                ? 'Delivery pending'
                : d.acknowledgment?.accepted
                  ? 'Accepted'
                  : 'Check acknowledgment'}
          </p>
        ))}
      <p>Receipt · {c.receipt}</p>
    </>
  );
  const pricing = (
    <>
      <p>
        {c.review?.eligible
          ? 'Member and provider verified'
          : 'Eligibility or provider verification incomplete'}
      </p>
      {c.review?.lines.map((l, i) => (
        <p key={i}>
          {l.code || 'Line ' + (i + 1)} × {l.units} · {money(l.billed)} billed ·{' '}
          {l.paid == null ? 'Pricing pending' : money(l.paid) + ' payable'}
        </p>
      ))}
      <p>Recorded total · {c.review?.total == null ? 'Pending' : money(c.review.total)}</p>
    </>
  );
  const history = (
    <>
      {c.events.map((e, i) => (
        <p key={i}>
          {e.action.replaceAll('_', ' ').toLowerCase()} · {e.actor} ·{' '}
          {new Date(e.at).toLocaleString()}
        </p>
      ))}
    </>
  );
  const rows: Check[] = row.issues.map((label) => ({
    label,
    detail: /intake|acknowledgment/i.test(label) ? (
      intake
    ) : /identity|patient/i.test(label) ? (
      <p>
        Check the patient link against the original submission before proceeding. Receipt ·{' '}
        {c.receipt}
      </p>
    ) : /history|duplicate/i.test(label) ? (
      history
    ) : (
      pricing
    ),
  }));
  if (row.candidate)
    rows.push(
      { label: 'Intake responses', detail: intake },
      { label: 'Eligibility and pricing', detail: pricing },
    );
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
  const intake = docs.length ? (
    <>
      {docs.map((d) => (
        <p key={d.kind}>
          {d.kind} · {d.status} · {new Date(d.at).toLocaleString()}
        </p>
      ))}
    </>
  ) : (
    <p>No intake responses recorded for this run.</p>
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
  const exception = claim.reason !== 'Manual review' || events.length > 0;
  const approval = history.find((e) => e.action === 'Approve claim');
  const finance = history.find((e) => e.action === 'Approve payment');
  const priced =
    history.some((e) => e.action === 'Price claim') &&
    !demoResolution(claim) &&
    claim.stage !== 'pricing';
  function record(e: Claim['history'][number]) {
    return (
      <p key={e.revision}>
        {e.action} · {eventRole(e)} · {new Date(e.at).toLocaleString()}
      </p>
    );
  }
  const amount = totals(claim);
  return {
    heading: 'Demo walkthrough · Run ' + claim.run,
    finding: approval
      ? 'Approval recorded'
      : !accepted
        ? 'Check intake'
        : exception
          ? 'Manual review needed'
          : 'Approval pending',
    rows: [
      { label: '999 and 277CA · ' + (accepted ? 'Accepted' : 'Check intake'), detail: intake },
      {
        label: 'Sample pricing · ' + (priced ? 'Recorded' : 'Pending'),
        detail: priced ? (
          <>
            {claim.pricedLines.map((l, i) => (
              <p key={i}>
                {l.label} · {money(l.billed)} billed · {money(l.adjustment)} adjusted ·{' '}
                {money(l.allowed)} allowed
              </p>
            ))}
            <p>Total allowed · {money(amount.allowed)}</p>
          </>
        ) : (
          <p>Pricing has not completed for this run. No final amount is available.</p>
        ),
      },
      {
        label:
          approval && exception
            ? 'Claim review complete. See the audit trail for earlier exceptions.'
            : exception
              ? 'Exception history requires manual review'
              : 'No exception recorded this run',
        detail: events.length ? (
          <>{events.map(record)}</>
        ) : (
          <p>
            {exception
              ? claim.reason + ' · ' + claim.evidence
              : 'No escalation appears in this run’s audit history.'}
          </p>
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
            No reviewer approval is recorded for this run. Resolve outstanding checks before
            approval.
          </p>
        ),
      },
    ],
    note: 'Automatic finalization is off. These steps use the Demo history. Operations checks the underlying claim evidence separately.',
  };
}
