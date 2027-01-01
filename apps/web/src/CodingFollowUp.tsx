import { codingAge, pendingSourceCorrection, responseReady } from './scheduleQueue.js';
import { useState } from 'react';
import type { ScheduleCommand, ScheduleInbox } from '@rez-claims/contracts';
type Row = ScheduleInbox['rows'][number];
type Request = NonNullable<Row['codingHistory']>[number];
type Reply = Extract<ScheduleCommand, { action: 'CODING_REPLY' }>;
const labels = {
  INCOMPLETE: 'Incomplete response',
  CORRECTION_REQUIRED: 'Correction required',
  CODE_CONFIRMED: 'Coding confirmed',
  MAPPING_CONFIRMED: 'Mapping confirmed',
  CLOSED: 'Request closed',
};
export function EvidenceDraft({ id, kind }: {
  id: string;
  kind: 'coding' | 'correction' | 'terms';
}) {
  const terms = kind === 'terms';
  const message = {
    terms: 'Please confirm the applicable signed schedule entry and effective dates. If multiple entries apply, provide the signed precedence rule.',
    coding: 'Please verify the submitted code and modifiers against the original billing record. Confirm whether a correction is required.',
    correction: 'Please provide the separate corrected 837 through the agreed file exchange and confirm its submission reference.',
  }[kind];
  return (
    <details className="evidence-draft">
      <summary>{terms ? 'Schedule owner' : 'Revenue Integrity'} request template</summary>
      <p>Case {id} · {message} Return supporting evidence through the approved secure channel.</p>
      <small>Internal draft only. Verify the organization and recipient before sharing. No message sent.</small>
    </details>
  );
}

export function CodingFollowUp({
  row,
  request,
  disabled,
  save,
}: {
  row: Row;
  request: Request;
  disabled: boolean;
  save: (cmd: ScheduleCommand) => void;
}) {
  const [result, setResult] = useState<Reply['result'] | ''>('');
  const [received, date] = useState('');
  const [reference, ref] = useState('');
  const [confirmed, confirm] = useState(false);
  const [open, edit] = useState(false);
  const source = request.route === 'SOURCE_CODING';
  const last = request.events.at(-1);
  const entry =
    !request.mappingBlocked &&
    row.comparable &&
    row.matches.filter((m) => m.line === request.line).length === 1 &&
    row.revision > request.revision &&
    row.matches.find((m) => m.line === request.line);
  const closed = last?.result === 'CLOSED';
  const awaitingCorrection = pendingSourceCorrection(request);
  const ready = responseReady(row, request);
  const base = {
    taskId: row.taskId,
    fingerprint: row.fingerprint,
    requestId: request.requestId,
    sequence: request.events.length,
    confirmed: true as const,
  };
  const min = last?.received ?? request.requestedAt.slice(0, 10);
  const today = new Date().toISOString().slice(0, 10);
  const duplicate = request.events.some((event) => event.reference === reference);
  const valid =
    !!result &&
    received >= min &&
    received <= today &&
    /^SYN-[A-Z0-9]{4,24}$/.test(reference) &&
    !duplicate;
  return (
    <section className="coding-request" aria-label="Pricing follow-up">
      <b>
        Line {request.line} · {source ? 'Revenue Integrity' : 'Internal mapping'} · Revision{' '}
        {request.revision}
      </b>
      <span>
        {request.service} · {request.modifiers.join(', ') || 'No modifier'} ·{' '}
        <time>{request.date}</time>
      </span>
      <small>
        Recorded {new Date(request.requestedAt).toLocaleString()} ·{' '}
        {closed ? 'Closed' : codingAge(request)}
      </small>
      {last && (
        <strong>
          {labels[last.result]}
          {last.reference && ' · ' + last.reference + ' · ' + last.received}
        </strong>
      )}
      {request.events.length > 0 && (
        <details>
          <summary>Response history · {request.events.length}</summary>
          {request.events.map((event, i) => (
            <p key={i}>
              {labels[event.result]}
              {event.reference && ' · ' + event.reference + ' · Received ' + event.received}
              <small>
                Recorded {new Date(event.recordedAt).toLocaleString()} · Revision {event.revision}
              </small>
            </p>
          ))}
        </details>
      )}
      {closed ? (
        <span>Only this request is closed. Payment stays on hold.</span>
      ) : (
        <>
          <span>
            {ready
              ? 'Verify the response against the service line before closing this request. Payment stays on hold.'
              : source
                ? awaitingCorrection
                  ? 'Await a separate corrected 837 through the approved channel. Keep the original intact.'
                  : 'Awaiting coding evidence. A schedule change cannot correct the submitted 837.'
                : request.mappingBlocked
                  ? 'Pricing requested a correction to this entry. Wait for a changed mapping or a revised signed schedule, then recheck this line.'
                  : entry
                    ? 'Rechecked against entry ' +
                      entry.entry +
                      '. Verify the new mapping before confirming.'
                    : 'Awaiting a mapping revision. Pricing must verify the site and service against signed terms.'}
          </span>
          {!ready && !open && source && (
            <>
              <small>Claims Review coordinates with WakeMed Revenue Integrity. Pricing verifies the reply.</small>
              <EvidenceDraft id={request.requestId} kind={awaitingCorrection ? 'correction' : 'coding'} />
            </>
          )}
          {open ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (result && valid && confirmed && !disabled)
                  save({ ...base, action: 'CODING_REPLY', result, reference, received });
              }}
            >
              <label>
                Response received (UTC)
                <input
                  type="date"
                  min={min}
                  max={today}
                  required
                  value={received}
                  onChange={(e) => {
                    date(e.target.value);
                    confirm(false);
                  }}
                />
              </label>
              <label>
                Evidence reference
                <input
                  placeholder="SYN-ABCD"
                  required
                  maxLength={28}
                  value={reference}
                  onChange={(e) => {
                    ref(e.target.value.toUpperCase());
                    confirm(false);
                  }}
                />
              </label>
              <small>
                {duplicate
                  ? 'This reference is already recorded.'
                  : 'Use SYN- followed by 4–24 letters or digits. No patient details.'}
              </small>
              <label>
                Response finding
                <select
                  required
                  value={result}
                  onChange={(e) => {
                    setResult(e.target.value as Reply['result']);
                    confirm(false);
                  }}
                >
                  <option value="">Select a finding</option>
                  <option value="INCOMPLETE">{labels.INCOMPLETE}</option>
                  <option value="CORRECTION_REQUIRED">{labels.CORRECTION_REQUIRED}</option>
                  {source ? (
                    <option value="CODE_CONFIRMED">{labels.CODE_CONFIRMED}</option>
                  ) : (
                    entry && <option value="MAPPING_CONFIRMED">{labels.MAPPING_CONFIRMED}</option>
                  )}
                </select>
              </label>
              <label className="schedule-check">
                <input
                  type="checkbox"
                  checked={confirmed}
                  onChange={(e) => confirm(e.target.checked)}
                />
                {awaitingCorrection && result === 'CODE_CONFIRMED'
                  ? 'I verified the new dated response confirms the original code and modifiers despite the earlier correction request.'
                  : 'I verified the dated response for this request and service line.'}
              </label>
              <button className="run-button" disabled={disabled || !confirmed || !valid}>
                Save response
              </button>
              <button
                className="claim-button"
                type="button"
                onClick={() => {
                  edit(false);
                  confirm(false);
                }}
              >
                Cancel
              </button>
            </form>
          ) : (
            <>
              {ready && (
                <>
                  <label className="schedule-check">
                    <input
                      type="checkbox"
                      checked={confirmed}
                      onChange={(e) => confirm(e.target.checked)}
                    />
                    I verified the finding and confirm only this request can close.
                  </label>
                  <button
                    className="run-button"
                    disabled={disabled || !confirmed}
                    onClick={() => save({ ...base, action: 'CLOSE_REQUEST' })}
                  >
                    Close request
                  </button>
                </>
              )}
              <button
                className="claim-button"
                disabled={disabled}
                onClick={() => {
                  edit(true);
                  confirm(false);
                }}
              >
                {last ? 'Record another response' : 'Record response'}
              </button>
            </>
          )}
        </>
      )}
    </section>
  );
}
