import { AllowanceReview } from './AllowanceReview.js';
import { ProviderReply } from './ProviderReply.js';
import { decisions } from './decisionLibrary.js';
import { awaitingEvidence } from './ZeroPayment.js';
import { verifiedRule } from './PlanRuleReview.js';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  nextPlanEvidence, ownsEscalation, reviewStatements, planProgress, planPending,
  savedSpecialistFinding, canReviewPricingReturn, activeRosterUpdate,
  type LocalCommand,
  type LocalRuns,
  type Operator,
} from '@rez-claims/contracts';
import { investigationBlocker, localReviewTask, RosterCutoff } from './InvestigationPlan.js';
import { Investigation } from './Investigation.js';
import guides from './investigationNotes.json';
import { Escalation } from './Escalation.js';
import { AcknowledgmentWarnings } from './IntakeResponses.js';
import { RemittanceReply } from './RemittanceReply.js';

type Local = LocalRuns[number]['claims'][number];
type Update = Extract<LocalCommand, { action: 'review_update' }>;

// Keyed to the selected claim, role and evidence in LocalRunPage. Only the
// confirmed command travels to the server. Manual text is never AI input.
export function LocalGuidance({
  claim,
  earlier,
  enabled,
  continueManually,
  refreshClaim,
  manualZero,
  guidedZero,
  role,
  disabled,
  submit,
  children,
  batch,
}: {
  claim: Local;
  earlier: Local | undefined;
  enabled: boolean;
  continueManually: () => void;
  refreshClaim: () => Promise<Local | undefined>;
  manualZero: boolean;
  guidedZero: boolean;
  role: Operator;
  disabled: boolean;
  submit: (command: Update) => void;
  children: ReactNode;
  batch: string;
}) {
  const [accepted, acceptNote] = useState<Update>();
  const [manual, setManual] = useState(false);
  const [editing, setEditing] = useState(false);
  const [writing, setWriting] = useState(false);
  const [followUp, setFollowUp] = useState('');
  const noteRef = useRef<HTMLTextAreaElement>(null);
  const plan = planProgress(claim.updates);
  const canResolve = ownsEscalation(role, claim.owner);
  const saved =
    claim.escalated && claim.owner && claim.submission && claim.review
      ? savedSpecialistFinding(claim.updates, claim.owner, {
          source: claim.submission.source.sha256,
          roster: claim.review.roster,
          schedule: claim.review.schedule,
        })
      : undefined;
  useEffect(() => {
    // A pending save disables actions but does not confirm the finding. The
    // workspace and claim keys discard the draft on handoff or new evidence.
    if (!enabled) acceptNote(undefined);
  }, [enabled]);
  const pending = enabled && !manual ? accepted : undefined;
  const resolution = enabled && saved && !editing && canResolve &&
    saved === claim.updates.at(-1) && canReviewPricingReturn(claim.owner, claim.reasons, claim.review) &&
    !investigationBlocker(claim) ? (onWrite: () => void) => (
      <PricingReturn onWrite={onWrite}
        disabled={disabled} onReturn={(note) => submit({
        action: 'review_update', operation: 'RETURN', owner: 'REVIEWER', confirmedReview: 'SERVICE_RATE',
        id: claim.id, version: claim.version, note,
      })} />
    ) : null;
  const billingNpi = claim.submission?.billingNpi;
  const rosterCase = !!billingNpi && claim.submission?.lines.length === 1 && claim.escalated &&
    claim.owner === 'BENEFITS' && canResolve && claim.claim === 'HELD' &&
    claim.reasons.length === 1 && claim.reasons[0] === 'PROVIDER_NOT_ON_LIST';
  const reply = rosterCase && activeRosterUpdate(claim.updates)?.roster_record;
  const reopened = rosterCase && !reply && claim.updates.some(u => u.roster_record);
  const blocked = rosterCase && investigationBlocker(claim);
  // Keep an optional draft only for this claim revision. A saved Benefits
  // finding needs a response, not another investigation of the same evidence.
  const rosterFlow = rosterCase && !blocked && !pending;
  const providerFinding = rosterFlow && [...claim.updates].reverse().find(u =>
    u.action === 'ESCALATE' || u.action === 'RETURN' || (u.action === 'NOTE' && u.owner === 'BENEFITS')
  )?.action === 'NOTE';
  const optionalNote = rosterFlow && (!reply || reply.result !== 'RECHECK_PROVIDER');
  const providerPanel = rosterFlow && billingNpi && <ProviderReply billingNpi={billingNpi} claim={claim} disabled={disabled}
    submit={submit} write={() => setWriting(true)} hasDraft={!!followUp.trim()} savedFinding={!!providerFinding} />;
  if (reply && reply.step === 'RECEIVED') return blocked ? <p role="alert">{blocked}</p> : providerPanel;
  if (optionalNote && writing) return <section className="zero-decision provider-reply" aria-label="Benefits follow-up">
    <strong>Optional follow-up</strong>
    <label htmlFor="provider-followup">Specialist note</label>
    <textarea id="provider-followup" ref={noteRef} rows={5} maxLength={240} disabled={disabled}
        value={followUp} onChange={e => setFollowUp(e.target.value)} />
    <small>Use letters and punctuation only. Saving keeps the claim with Benefits.</small>
    <button className="run-button" disabled={disabled || !/^[a-zA-Z .,!?'-]{3,240}$/.test(followUp.trim())}
      onClick={() => submit({action:'review_update', id:claim.id, version:claim.version,
        operation:'NOTE', owner:'BENEFITS', note:followUp.trim()})}>Save follow-up</button>
    <button type="button" className="claim-button" disabled={disabled} onClick={() => setWriting(false)}>
      Back to roster review
    </button>
    {followUp.trim() && <button type="button" className="claim-button" disabled={disabled}
      onClick={() => { setFollowUp(''); setWriting(false); }}>Discard draft</button>}
  </section>;
  const allowance = claim.updates.at(-1)?.support_record;
  if (claim.escalated && claim.owner === 'PRICING' && allowance &&
      (allowance.step === 'PRICE_REVIEW' || allowance.step === 'RATE_DISPUTE'))
    return <AllowanceReview key={claim.version+role} record={allowance}
      claim={claim} role={role} disabled={disabled} assisted={guidedZero} batch={batch} submit={submit}/>;
  const reference = verifiedRule(claim);
  const evidence = reference && nextPlanEvidence(reference);
  const reasons=claim.reasons.filter(r=>r!=='PRICING_REQUIRED');
  const holdKey='hold/'+reasons[0];
  const route = !manualZero && !reply && !providerFinding && claim.claim==='HELD'
    ? localReviewTask(claim,role,!!(editing || saved)).route : undefined;
  const rosterReview = route?.kind === 'MANUAL' ? route.rosterReview : undefined;
  const manualCheck=route?.kind==='PROPOSE' && reasons.length===1 && decisions.keys.includes(holdKey)
    ? decisions.instruction(holdKey) : undefined;
  const continueRoster = optionalNote && (reopened || providerFinding || !!followUp.trim() || !enabled);
  return (
    <>
      {claim.claim === 'HELD' && claim.reasons.includes('ZERO_PAY_REVIEW') &&
        claim.review && claim.review.lines.length > 1 && (
        <section className="zero-finding" aria-label="Zero-pay services">
          <strong>Review each zero-pay service</strong>
          {claim.review.lines.map((line, i) => line.paid === 0 &&
            <span key={i}>Line {claim.submission?.lines[i]?.lineNo ?? i + 1} · {line.code} · {line.serviceDate} · {line.entryId ?? 'Verify rate'}</span>)}
          <small>Pricing must check each rate against the effective schedule. Document the findings and reprice any corrections. The whole claim stays on hold.</small>
        </section>
      )}
      {rosterReview && <section className="zero-finding" aria-label="Roster and provider review">
        <strong>Benefits · Updated roster needed</strong>
        <RosterCutoff evidence={rosterReview.coverage} />
        <span>Provider check · {rosterReview.providerLines.length === 1 ? 'Line' : 'Lines'} {rosterReview.providerLines.join(', ')}</span>
        <small>Keep the claim on hold. Obtain a roster covering the service dates, then recheck coverage and provider participation.</small>
        {enabled && !claim.escalated && <button type="button" className="claim-button" disabled={disabled}
          onClick={continueManually}>Continue manual review</button>}
      </section>}
      {!enabled && manualCheck && <section className="zero-finding" aria-label="Manual evidence check">
        <strong>{route?.evidence?.question ?? manualCheck.question}</strong>
        {route?.evidence?.expired ? <>
          <RosterCutoff evidence={route.evidence} />
          <small>Benefits · Obtain an updated eligibility roster and recheck coverage. Keep the claim on hold.</small>
        </> : <>
          {route?.evidence && <span>Service lines · {route.evidence.lines.join(', ')}</span>}
          <span>{manualCheck.evidence.join(' · ')}</span>
          <small>{manualCheck.owner} · {manualCheck.missing}</small>
        </>}
      </section>}
      {guidedZero && !planPending(plan) && plan!=='NO_RULE' && !awaitingEvidence(claim) && <section className="zero-finding assisted-finding" aria-label="AI recommendation">
        <strong>AI recommendation</strong>
        <p>{plan === 'VERIFY' ? evidence?.instruction ?? 'Confirm the governing provision with Benefits before disposition.'
          : claim.escalated
          ? claim.owner === 'BENEFITS'
            ? 'Check the plan rule for this service date. If coverage is unclear, keep the hold and record which policy is missing.'
            : 'Compare the service and modifiers with the effective rate. If the entry is wrong, identify the correction before returning the finding.'
          : claim.updates.at(-1)?.acting_role === 'PRICING'
            ? 'A zero rate alone does not establish plan policy. If the rate is correct, ask Benefits to confirm the plan rule.'
            : guides.ZERO_PAY_REVIEW.check}</p>
        {evidence && <small>Source · {evidence.citation}</small>}
        <small>Recorded guidance</small>
      </section>}
      {reply || continueRoster || rosterReview ? null : enabled ? (
        <Investigation
          key={disabled ? 'disabled' : 'active'}
          context={{
            kind: 'local',
            claim,
            earlier,
            role,
            disabled,
            submit,
            batch,
            editing,
            saved: saved?.note,
            resolution,
            acceptNote,
            continueManually,
            refreshClaim,
            openSpecialist: () => {
              if (!claim.escalated || !canResolve || disabled) return;
              acceptNote(undefined);
              if (optionalNote) setWriting(true);
              else if (saved) setManual(true);
              requestAnimationFrame(() => {
                noteRef.current?.focus();
                noteRef.current?.scrollIntoView({ block: 'center' });
              });
            },
          }}
          reasons={claim.reasons.length ? claim.reasons : ['MANUAL_REVIEW']}
        />
      ) : null}
      {(manualZero || (!enabled && !reply && !continueRoster)) && children}
      <AcknowledgmentWarnings claim={claim} />
      {role !== 'sandbox' && role !== 'admin' && !claim.responseIssue &&
        !claim.pendingReply && claim.remit === 'SENT' && claim.documents.some(d => d.kind === '835' && !d.failed && !d.responseFailed)
        ? <details className="reply-evidence">
            <summary>835 evidence · Awaiting confirmation</summary>
            <RemittanceReply claim={claim} />
          </details>
        : <RemittanceReply claim={claim} />}
      {providerPanel}
      {!optionalNote && (!manualZero || claim.escalated) && <Escalation
        manualZero={manualZero}
        rosterFinding={reply ? reply.result : undefined}
        guided={!!reply || manualZero || role !== 'sandbox'}
        noteRef={noteRef}
        claim={claim}
        disabled={disabled}
        canResolve={canResolve}
        submit={submit}
        resolution={resolution?.(() => setManual(true))}
        draft={pending}
        saved={enabled && !manual && !reply ? saved : undefined}
        edit={(active) => {
          acceptNote(undefined);
          if (rosterCase && pending) setWriting(true);
          setEditing(active);
          setManual(active || !!saved);
        }}
      />}
    </>
  );
}


// This is a separate specialist decision. The assisted NOTE remains unchanged.
function PricingReturn({ disabled, onReturn, onWrite }: {
  onWrite: () => void;
  disabled: boolean;
  onReturn: (note: string) => void;
}) {
  const [verified, setVerified] = useState(false);
  const note = 'Pricing checked the service and rate. The calculated payment is zero. Keep the claim on hold for policy review.';
  return (
    <section className="specialist-finding pricing-return" aria-label="Pricing resolution">
      <strong>Follow-up for claims review</strong>
      <p>{note}</p>
      <label>
        <input type="checkbox" checked={verified} disabled={disabled}
          onChange={(event) => setVerified(event.currentTarget.checked)} />
        <span>{reviewStatements.SERVICE_RATE}</span>
      </label>
      <div className="pricing-actions">
        <button type="button" className="run-button" disabled={disabled || !verified}
          onClick={() => onReturn(note)}>
          Resolve and save follow-up
        </button>
        <button type="button" className="claim-button" disabled={disabled} onClick={onWrite}>
          Write follow-up
        </button>
      </div>
    </section>
  );
}
