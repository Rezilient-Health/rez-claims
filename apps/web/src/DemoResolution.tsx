import {
  demoReferenceInput,
  demoClinician,
  matchesDemoReference,
  type DemoReferenceSnapshot,
  demoResolution,
  type Claim,
  type Action,
} from '@rez-claims/contracts';
import { money } from './demoModel.js';
import './demoResolution.css';

export function ReferenceComparison({
  input,
  response,
  clinician,
}: {
  input: ReturnType<typeof demoReferenceInput>;
  response?: DemoReferenceSnapshot['response'];
  clinician?: ReturnType<typeof demoClinician>;
}) {
  return (
    <div className="resolution-records">
      <div>
        <b>Submitted 837</b>
        <span>{input.submitted.subject}</span>
        <span>{input.submitted.context}</span>
        {clinician && <span>{clinician.role} · {clinician.reference}</span>}
        <span>Service date · {input.serviceDate}</span>
      </div>
      <div>
        <b>Original {input.record}</b>
        <span>{input.original}</span>
      </div>
      {response && (
        <div>
          <b>Updated {input.record}</b>
          <span>{response.subject}</span>
          <span>{response.context}</span>
          {response.clinician && <span>{response.clinician.role} · {response.clinician.reference}</span>}
          <span>
            Effective {response.from} through {response.through}
          </span>
          {response.allowedCents !== null && (
            <span>Sample rate · {money(response.allowedCents)}</span>
          )}
        </div>
      )}
    </div>
  );
}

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
  const snapshot = issue.snapshot;
  const matches = snapshot && matchesDemoReference(c, snapshot);
  const expected = snapshot
    ? matches
      ? [issue.confirm, issue.reject]
      : [issue.reject]
    : [issue.request];
  if (!expected.every((action) => c.flowActions.includes(action)))
    return (
      <p role="alert">
        The review service has a different set of actions for this claim. Refresh the Demo after the
        service updates. The hold is still active.
      </p>
    );
  const input = snapshot ?? demoReferenceInput(c);
  const correction =
    input.record === 'provider roster'
      ? snapshot?.version === 2 ? 'The billing provider, clinician and facility match.' : 'The billing provider and facility match.'
      : input.record === 'coverage history'
        ? 'The member and employer match an active enrollment.'
        : 'The service, claim type and sample rate match.';
  return (
    <section
      className={assisted ? 'demo-resolution assisted' : 'demo-resolution'}
      aria-label="Exception resolution"
    >
      <strong>{assisted ? 'AI recommendation' : 'What happens next'}</strong>
      <p>
        {snapshot
          ? matches
            ? correction +
              ' The service date falls within the effective period. Confirm the match to resume pricing or reject it to keep the hold.'
            : 'The response does not match the current claim or effective dates. Reject it and request updated evidence. Pricing remains on hold.'
          : (issue.missing
              ? 'The earlier request has no saved response. '
              : issue.rejected
                ? 'The proposed match was rejected. '
                : '') +
            'Request updated ' +
            input.record +
            ' information for the service date. Pricing and payment remain on hold.'}
      </p>
      <ReferenceComparison input={input} response={snapshot?.response}
        clinician={input.record === 'provider roster' && snapshot?.version !== 1 ? demoClinician(c) : undefined} />
      <small>
        Demo · {issue.team} ·{' '}
        {issue.received ? 'Simulated response' : 'Requests use sample records only'}
      </small>
      <div className="actions">
        {issue.received ? (
          <>
            {matches && (
              <button disabled={busy} onClick={() => submit(issue.confirm)}>
                {issue.confirm}
              </button>
            )}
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
