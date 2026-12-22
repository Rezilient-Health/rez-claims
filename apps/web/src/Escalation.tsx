import { BalanceComparison } from './BalanceEvidence.js';
import { PlanRuleReview, VerifiedPlan } from './PlanRuleReview.js';
import { absenceSummary, latestPlan, planProgress, planPending, type RosterRecord } from '@rez-claims/contracts';
import { requestReason } from './ZeroPayment.js';
import { useState, type ReactNode, type Ref } from 'react';
import { escalationTiming, reviewStatements } from '@rez-claims/contracts';
import { EscalationWait, useReviewTime } from './EscalationWait.js';
import { ProposalSummary } from './LineProposal.js';
import type { LocalCommand, LocalRuns } from '@rez-claims/contracts';
import { human } from './ReviewReason.js';

type Claim = LocalRuns[number]['claims'][number];
type Update = Extract<LocalCommand, { action: 'review_update' }>;
function validateNote(field: HTMLTextAreaElement) {
  field.setCustomValidity(/^[a-zA-Z .,!?'-]{3,240}$/.test(field.value.trim())
    ? '' : 'Use at least three characters, letters and basic punctuation only.');
}

export function Escalation({
  claim,
  manualZero,
  rosterFinding,
  guided,
  disabled,
  canResolve,
  submit,
  resolution,
  draft,
  saved,
  edit,
  noteRef,
}: {
  claim: Claim;
  manualZero: boolean;
  rosterFinding: RosterRecord['result'] | undefined;
  guided: boolean;
  disabled: boolean;
  canResolve: boolean;
  submit: (command: Update) => void;
  resolution: ReactNode;
  draft: Update | undefined;
  saved: Claim['updates'][number] | undefined;
  noteRef: Ref<HTMLTextAreaElement>;
  edit: (active: boolean) => void;
}) {
  const now = useReviewTime();
  const [openPlan, showPlan] = useState(false);
  const [manualNote, setManualNote] = useState('');
  const [leaving, setLeaving] = useState(false);
  const plan = planProgress(claim.updates);
  const absence = latestPlan(claim.updates)?.plan_record?.absence;
  const supporting = [...claim.updates].reverse().find(u=>u.support_record)?.support_record;
  const written = supporting?.step === 'CONFIRM' && supporting.reply?.balances ? supporting.reply : undefined;
  const benefitCheck = manualZero && claim.owner === 'BENEFITS';
  const needsRoster = rosterFinding && rosterFinding !== 'RECHECK_PROVIDER';
  const [outcome, selectOutcome] = useState(needsRoster ? 'NOTE' : 'RETURN');
  const [confirmed, confirm] = useState(false);
  const last = (action: string) => [...claim.updates].reverse().find((u) => u.action === action);
  const result = last('RETURN');
  const latest = last('ESCALATE');
  const request =
    claim.escalated && result && latest && latest.revision < result.revision ? undefined : latest;
  const other = claim.owner === 'PRICING' ? 'BENEFITS' : 'PRICING';
  if (!claim.escalated) {
    if (!result || !request || result.revision < request.revision) return null;
    return (
      <section className="case-resolution">
        <strong>
          {result.acting_role
            ? 'Returned by ' + human(result.acting_role)
            : 'Returned to review · Acting role unavailable'}{' '}
          · {new Date(result.at).toLocaleString()}
        </strong>
        <p>{result.note}</p>
        {request.proposal && <ProposalSummary proposal={request.proposal} />}
        {claim.claim === 'HELD' && (
          <p>The escalation is closed. The original hold still needs review.</p>
        )}
      </section>
    );
  }
  const comments = claim.updates.filter(
    (u) =>
      ['ASSIGN', 'NOTE'].includes(u.action) &&
      u.revision > (request?.revision ?? result?.revision ?? 0),
  );
  const handoff = comments.at(-1) ?? request;
  return (
    <section className="escalation-case" aria-label="Escalation request">
      {rosterFinding !== 'RECHECK_PROVIDER' && <>
      <h3>{manualZero ? (canResolve ? human(claim.owner!) + ' · Zero payment' :
        'Waiting for ' + human(claim.owner ?? 'REVIEWER')) : 'Why this was escalated'}</h3>
      <div className="escalation-wait">
        <EscalationWait
          now={now}
          timing={{
            owner: claim.owner,
            ...escalationTiming(claim.escalated, claim.owner, claim.updates),
          }}
        />
      </div>
      {(manualZero || (guided && !request?.proposal && !comments.length)) && handoff ? (
        <div className="manual-handoff">
          <strong>{handoff.action === 'NOTE' ? 'Latest note' : 'Request'} from {human(handoff.acting_role ?? 'REVIEWER')}</strong>
          <p>{requestReason(handoff.note)}</p>
          <small>{new Date(handoff.at).toLocaleString()} · Full history in Audit trail</small>
        </div>
      ) : <>
      <p className="escalation-reason">
        {request?.note ??
          'No request note was recorded. Confirm the reason with the reviewer before returning this claim.'}
      </p>
      {request?.proposal && <ProposalSummary proposal={request.proposal} />}
      {request && (
        <small>
          Sent to {human(request.owner)} · {new Date(request.at).toLocaleString()}
        </small>
      )}
      {comments
        .filter((u) => !canResolve || u !== saved)
        .map((u) => (
          <p key={u.revision}>
            <b>
              {u.action === 'ASSIGN' ? 'Transferred to ' : ''}
              {human(u.owner)}
              {u.action === 'ASSIGN' && u.acting_role ? ' from ' + human(u.acting_role) : ''} ·{' '}
            </b>
            {u.note}
          </p>
        ))}
      </>}
      </>}
      {claim.owner === 'PRICING' && written?.balances &&
        <details className="zero-decision"><summary>Written allowance · {written.source}</summary>
          <BalanceComparison value={written.balances} service={written.serviceDate} priced={claim.review?.total}/>
        </details>}
      {plan === 'CANCEL' && <p role="status">Request withdrawn. Payment stays on hold. Choose another review path or start a new request.</p> }
      {benefitCheck && plan==='NO_RULE' && <div className="zero-finding">
        <strong>Return for manual policy review</strong>
        {absence && <span>{absenceSummary(absence)}</span>}
        <p>Return this finding to Claims Review. Payment stays held.</p>
      </div>}
      {canResolve && benefitCheck && plan!=='NO_RULE' && !planPending(plan) && (
        plan === 'VERIFY' ? <VerifiedPlan claim={claim} />
          : leaving ? <section className="zero-finding" aria-label="Unsaved specialist note">
            <strong>Keep this note?</strong>
            <p>The plan request won’t include your draft. Go back to save it as a note or discard it to continue.</p>
            <div className="run-actions">
              <button type="button" className="run-button" onClick={() => setLeaving(false)}>
                Back to specialist note
              </button>
              <button type="button" className="claim-button" disabled={disabled} onClick={() => {
                setManualNote('');
                setLeaving(false);
                edit(false);
                selectOutcome('RETURN');
                showPlan(true);
              }}>Discard draft and check plan</button>
            </div>
          </section> : <button className="claim-button" type="button" disabled={disabled} onClick={() => {
            confirm(false);
            if (!openPlan && manualNote.trim()) setLeaving(true);
            else showPlan(!openPlan);
          }}>
            {openPlan ? 'Back to specialist review' : 'Check with plan administrator'}
          </button>
      )}
      {leaving ? null : canResolve && benefitCheck && ((openPlan && plan!=='NO_RULE') || planPending(plan)) ?
        <PlanRuleReview key={claim.version} claim={claim} disabled={disabled} submit={submit} /> :
        !canResolve ? (
        <p>
          Waiting for {human(claim.owner ?? 'REVIEWER')}. Only the assigned role can add findings
          and return this claim to review.
        </p>
      ) : (
        <>
          {draft || saved ? (
            <>
              <h3>{saved ? 'Follow-up recorded' : 'Review the draft'}</h3>
              {saved && saved !== claim.updates.at(-1) && (
                <small>
                  Recorded {new Date(saved.at).toLocaleString()} · Later updates appear above.
                </small>
              )}
              <label htmlFor="specialist-response">Specialist note</label>
              <textarea id="specialist-response" value={saved?.note ?? draft?.note} rows={6} readOnly />
              {resolution || <p>
                {saved ? 'Saved to claim history. ' : 'Not saved yet. '}Keep this escalation open
                until {human(claim.owner!)} verifies the finding. Only a specialist can transfer or
                return it.
              </p>}
              {!resolution && <div className="run-actions">
                {draft && !saved && (
                  <button
                    type="button"
                    className="run-button"
                    disabled={disabled}
                    onClick={() => submit(draft)}
                  >
                    Save specialist note
                  </button>
                )}
                <button
                  type="button"
                  className="claim-button"
                  disabled={disabled}
                  onClick={() => edit(false)}
                >
                  {saved ? 'Write follow-up' : 'Discard draft and write my own'}
                </button>
              </div>}
            </>
          ) : (
            <>
              {rosterFinding ? <h3>Benefits follow-up</h3> : manualZero ? <p>{claim.owner === 'PRICING'
                ? 'Compare the submitted service with the effective schedule in Eligibility and rates.'
                : 'Check the plan rule on the service date. Record any missing policy evidence.'}</p> : <>
              <h3>Specialist review</h3>
              <p>
                {claim.owner === 'PRICING'
                  ? 'Check the service lines, rates and adjustments against the schedule.'
                  : 'Check the service date, coverage and provider roster.'}{' '}
                Use the evidence below.{' '}
                {claim.claim === 'HELD'
                  ? 'Returning this claim keeps the original hold in place.'
                  : 'The reviewer must still approve the claim separately.'}
              </p></>}
              <form
                key={claim.id + '/' + claim.version}
                onSubmit={(event) => {
                  event.preventDefault();
                  const operation = (event.nativeEvent as SubmitEvent).submitter?.getAttribute(
                    'value',
                  );
                  if (guided && operation !== outcome) return;
                  if (operation !== 'ASSIGN' && operation !== 'NOTE' && operation !== 'RETURN')
                    return;
                  const field = event.currentTarget.elements.namedItem('note');
                  if (!(field instanceof HTMLTextAreaElement)) return;
                  validateNote(field);
                  if (!field.reportValidity() || (operation === 'RETURN' && !confirmed)) return;
                  const note = field.value.trim();
                  submit({
                    action: 'review_update',
                    operation,
                    ...(operation === 'RETURN' && { confirmedReview: 'CLAIM_EVIDENCE' as const }),
                    owner:
                      operation === 'RETURN'
                        ? 'REVIEWER'
                        : operation === 'ASSIGN'
                          ? other
                          : claim.owner!,
                    note,
                    id: claim.id,
                    version: claim.version,
                  });
                }}
              >
                <label htmlFor="specialist-response">Specialist note</label>
                <textarea
                  id="specialist-response"
                  ref={noteRef}
                  name="note"
                  defaultValue={rosterFinding === 'RECHECK_PROVIDER'
                    ? 'Benefits verified one active roster entry. Recheck the provider before releasing the hold.'
                    : benefitCheck && plan === 'NO_RULE'
                      ? 'Benefits confirmed no governing provision. Keep payment held for manual policy review.'
                    : benefitCheck && plan === 'VERIFY'
                      ? 'Benefits verified the dated plan provision. Check the supporting evidence before disposition. Keep payment on hold.'
                      : manualNote}
                  autoComplete="off"
                  required
                  minLength={3}
                  maxLength={240}
                  placeholder="What did you verify and what should the reviewer do?"
                  onChange={(e) => {
                    confirm(false);
                    if (benefitCheck) setManualNote(e.currentTarget.value);
                    edit(!!e.currentTarget.value);
                    validateNote(e.currentTarget);
                  }}
                />
                <small>
                  Synthetic notes only. Use letters and punctuation without patient details.
                </small>
                {guided && <label className="specialist-outcome">Next step
                  <select value={outcome} disabled={disabled}
                    onChange={e => { selectOutcome(e.target.value); confirm(false); }}>
                    {!needsRoster && <option value="RETURN">Return finding to Claims Review</option>}
                    <option value="NOTE">Keep with {human(claim.owner!)}</option>
                    {!rosterFinding && <option value="ASSIGN">Transfer to {human(other)}</option>}
                  </select>
                </label>}
                {(!guided || outcome === 'RETURN') && <label className="review-confirmation">
                  <input type="checkbox" checked={confirmed} disabled={disabled}
                    onChange={e => confirm(e.currentTarget.checked)} />
                  <span>{reviewStatements.CLAIM_EVIDENCE}</span>
                </label>}
                <div className="run-actions">
                  {(!guided || outcome === 'RETURN') && <button type="submit" className="run-button" value="RETURN" disabled={disabled || !confirmed}>
                    Resolve and return to review
                  </button>}
                  {(!guided || outcome === 'NOTE') && <button
                    type="submit"
                    className={guided ? 'run-button' : 'link'}
                    value="NOTE"
                    disabled={disabled || !claim.owner}
                  >
                    Add note and keep escalated
                  </button>}
                  {(!guided || outcome === 'ASSIGN') && <button type="submit" className={guided ? 'run-button' : 'link'} value="ASSIGN" disabled={disabled}>
                    Transfer to {human(other)}
                  </button>}
                </div>
              </form>
            </>
          )}
        </>
      )}
    </section>
  );
}
