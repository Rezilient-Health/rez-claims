import { useState } from 'react';
import { MixedReply, type MixedWork, type MixedStage } from '@rez-claims/contracts';
export const stages: Record<MixedStage, string> = {
  respond: 'Record written response',
  review: 'Review response',
  clarify: 'Obtain clarification',
  correct: 'Correct the source and recheck',
  manual: 'Manual review required',
};
const findings = {
  matches: 'Source agrees',
  correction: 'Correction needed',
  inconclusive: 'Inconclusive',
};
const reasons = {
  dates: 'Dates do not match',
  source: 'Source needs verification',
  conflict: 'Conflicting information',
  superseded: 'Superseded request',
  incorrect: 'Incorrect request',
};
export function replyText(d: MixedReply) {
  switch (d.action) {
    case 'record_reply':
      return (
        findings[d.finding] +
        ' · ' +
        d.source +
        ' · Received ' +
        d.received +
        ' · Applies ' +
        d.start +
        ' to ' +
        d.end
      );
    case 'clarify_reply':
      return 'Clarification requested · ' + reasons[d.reason];
    case 'withdraw_reply':
      return 'Withdrawn · ' + reasons[d.reason];
    case 'accept_reply':
      return 'Response accepted · Hold retained';
  }
}
export function MixedResponse({
  work,
  request,
  disabled,
  onSave,
  claim,
  receipt,
}: {
  claim: string;
  receipt: string;
  work: MixedWork;
  request: MixedWork['requests'][number];
  disabled: boolean;
  onSave: (cmd: MixedReply) => void;
}) {
  const [choice, select] = useState('');
  const [confirmed, set] = useState(false);
  const [invalid, error] = useState(false);
  const latest = request.replies.at(-1)?.decision;
  const review = work.stage === 'review';
  const eligible =
    latest?.action === 'record_reply' &&
    latest.finding !== 'inconclusive' &&
    work.dates.every((day) => day >= latest.start && day <= latest.end);
  if (!work.stage) return null;
  return (
    <>
      <strong>{stages[work.stage]}</strong>
      {latest && <span>{replyText(latest)}</span>}
      {work.stage === 'manual' && (
        <span>
          Keep this claim on hold. Review the original exception with the responsible team before
          rechecking the source.
        </span>
      )}
      {work.canRespond && (
        <form
          onChange={(e) => {
            if ((e.target as HTMLInputElement).type !== 'checkbox') set(false);
            error(false);
          }}
          onSubmit={(e) => {
            e.preventDefault();
            if (!confirmed) return;
            const fields = Object.fromEntries(new FormData(e.currentTarget));
            const parsed = MixedReply.safeParse({
              ...fields,
              claim,
              receipt,
              fingerprint: work.fingerprint,
              requestId: request.id,
              revision: request.replies.length,
              confirmed: true,
            });
            if (
              !parsed.success ||
              (parsed.data.action === 'record_reply' && parsed.data.end < parsed.data.start)
            ) {
              error(true);
              return;
            }
            onSave(parsed.data);
          }}
        >
          <fieldset disabled={disabled}>
            <legend>Service dates · {work.dates.join(', ')}</legend>
            {review ? (
              <>
                {!eligible && <small>Clarify the dates or finding before acceptance.</small>}
                <label>
                  Response decision
                  <select
                    required
                    name="action"
                    value={choice}
                    onChange={(e) => select(e.target.value)}
                  >
                    <option value="">Choose a decision</option>
                    {eligible && (
                      <option value="accept_reply">Accept response and keep hold</option>
                    )}
                    <option value="clarify_reply">Request clarification</option>
                    <option value="withdraw_reply">Withdraw request and keep hold</option>
                  </select>
                </label>
                {(choice === 'clarify_reply' || choice === 'withdraw_reply') && (
                  <label>
                    Reason
                    <select key={choice} required name="reason" defaultValue="">
                      <option value="">Choose a reason</option>
                      {Object.entries(reasons)
                        .filter(
                          ([k]) =>
                            ['incorrect', 'superseded'].includes(k) ===
                            (choice === 'withdraw_reply'),
                        )
                        .map(([k, v]) => (
                          <option key={k} value={k}>
                            {v}
                          </option>
                        ))}
                    </select>
                  </label>
                )}
              </>
            ) : (
              <>
                <input type="hidden" name="action" value="record_reply" />
                <label>
                  Written source reference
                  <input
                    name="source"
                    placeholder="SYN-LETTER"
                    required
                    pattern="SYN-[A-Z0-9][A-Z0-9\\-]{0,30}"
                    maxLength={35}
                  />
                </label>
                <label>
                  Received on
                  <input
                    name="received"
                    type="date"
                    required
                    max={new Date().toISOString().slice(0, 10)}
                  />
                </label>
                <label>
                  Effective from
                  <input name="start" type="date" required />
                </label>
                <label>
                  Effective through
                  <input name="end" type="date" required />
                </label>
                <label>
                  Finding
                  <select name="finding" required defaultValue="">
                    <option value="">Choose a finding</option>
                    {Object.entries(findings).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </label>
              </>
            )}
            <label className="site-confirm">
              <input type="checkbox" checked={confirmed} onChange={(e) => set(e.target.checked)} />
              <span>I checked the source and service dates. Payment stays on hold.</span>
            </label>
            {invalid && <small role="alert">Check the source reference and effective dates.</small>}
            <button
              className="run-button"
              type="submit"
              disabled={!confirmed || (review && !choice)}
            >
              {review ? 'Record decision' : 'Record response'}
            </button>
          </fieldset>
        </form>
      )}
    </>
  );
}
