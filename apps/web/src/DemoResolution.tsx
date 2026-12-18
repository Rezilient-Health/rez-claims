import {
  demoBillingProvider,
  demoResolution,
  type Claim,
  type Action,
} from '@rez-claims/contracts';
import { money } from './demoModel.js';
import './demoResolution.css';

export function DemoResolution({
  claim: c,
  assisted,
  submit,
  busy,
}: {
  claim: Claim;
  assisted: boolean;
  submit: (action: Action) => void;
  busy: boolean;
}) {
  const issue = demoResolution(c);
  if (!issue) return null;
  const expected = issue.received ? [issue.confirm, issue.reject] : [issue.request];
  if (!expected.every((action) => c.flowActions.includes(action)))
    return (
      <p role="alert">
        The review service has a different set of actions for this claim. Refresh the Demo after the
        service updates. The hold is still active.
      </p>
    );
  const provider = c.reason === 'Provider unmatched';
  const coverage = c.reason === 'Eligibility gap';
  const record = provider ? 'provider roster' : coverage ? 'coverage history' : 'fee schedule';
  const subject = provider ? demoBillingProvider(c) : coverage ? c.member : c.lines[0]!.label;
  const context = provider ? c.facility : coverage ? c.employer : c.type;
  const original = provider
    ? 'No active provider entry for this facility.'
    : coverage
      ? 'Coverage ended November 30, 2026, before this visit.'
      : 'No effective entry for the submitted service.';
  const correction = provider
    ? 'The billing provider and facility match.'
    : coverage
      ? 'The member and employer match an active enrollment.'
      : 'The service and claim type match a sample rate of ' +
        money(c.pricedLines[0]!.allowed) +
        '.';
  return (
    <section
      className={assisted ? 'demo-resolution assisted' : 'demo-resolution'}
      aria-label="Exception resolution"
    >
      <strong>{assisted ? 'AI recommendation' : 'What happens next'}</strong>
      <p>
        {issue.received
          ? correction +
            ' The service date falls within the effective period. Confirm the match to resume pricing or reject it to keep the hold.'
          : (issue.rejected ? 'The proposed match was rejected. ' : '') +
            'Request an updated ' +
            record +
            ' for the service date. Pricing and payment remain on hold.'}
      </p>
      <div className="resolution-records">
        <div>
          <b>Submitted 837</b>
          <span>{subject}</span>
          <span>{context}</span>
          <span>Service date · {c.serviceDate}</span>
        </div>
        <div>
          <b>Original {record}</b>
          <span>{original}</span>
        </div>
        {issue.received && (
          <div>
            <b>Updated {record}</b>
            <span>{subject}</span>
            <span>{context}</span>
            <span>Effective Dec 1–31, 2026</span>
          </div>
        )}
      </div>
      <small>
        Demo · {issue.team} ·{' '}
        {issue.received ? 'Simulated response' : 'Requests use sample records only'}
      </small>
      <div className="actions">
        {issue.received ? (
          <>
            <button disabled={busy} onClick={() => submit(issue.confirm)}>
              {issue.confirm}
            </button>
            <button disabled={busy} onClick={() => submit(issue.reject)}>
              {issue.reject}
            </button>
          </>
        ) : (
          <button disabled={busy} onClick={() => submit(issue.request)}>
            {issue.request}
          </button>
        )}
      </div>
    </section>
  );
}
