import { PlanRuleReview, VerifiedPlan, verifiedRule } from './PlanRuleReview.js';
import { SupportReview } from './SupportReview.js';
import { decisions } from './decisionLibrary.js';
import { singleZeroService, activeEvidenceUpdate, absenceSummary, latestPlan, planProgress, planPending, nextPlanEvidence } from '@rez-claims/contracts';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { allowed, type LocalCommand, type LocalRuns, type Operator } from '@rez-claims/contracts';
import { money } from './demoModel.js';
import { ServiceEvidence } from './InvestigationEvidence.js';
import { investigationBlocker } from './InvestigationPlan.js';
import { human } from './ReviewReason.js';

type Run = LocalRuns[number];
type Claim = Run['claims'][number];

export function needsZeroDecision(c: Claim) {
  return c.claim === 'HELD' && c.reasons.length === 1 && c.reasons[0] === 'ZERO_PAY_REVIEW' &&
    singleZeroService(c.review) && c.payment === 'NONE' && c.remit === 'NONE' &&
    !investigationBlocker(c);
}

export function initialZeroReview(c:Claim){
  return !planProgress(c.updates) && c.owner!=='BENEFITS' && !c.updates.some(u=>u.action==='RETURN' ||
    routes.some(r=>u.note.startsWith(r.note)));
}

const routes = [
  { title: 'Ask Benefits to verify policy', team: 'BENEFITS',
    note: 'Confirm the plan rule for this service and date. Document whether the zero rate is supported and cite the applicable policy.' },
  { title: 'Dispute the fee schedule entry', team: 'PRICING',
    note: 'Investigate a schedule mismatch. Identify the correct contract, service code, modifiers and effective entry before repricing.' },
  { title: 'Wait for missing evidence', team: 'REVIEWER',
    note: 'Manual review pending.' },
] as const;

export function awaitingEvidence(claim: Claim) {
  const last = claim.updates.at(-1);
  return !!activeEvidenceUpdate(claim.updates, claim.version)?.support_record || !!last && ['NOTE','ASSIGN'].includes(last.action) && last.note.startsWith(routes[2].note);
}

// The full submitted statement remains available in the claim audit trail.
export function requestReason(note: string) {
  for (const route of routes) {
    const prefix = route.note + ' I reviewed the findings. ';
    if (note.startsWith(prefix)) return note.slice(prefix.length);
  }
  return note;
}

type ZeroProps = {
  claim: Claim;
  batch: Run;
  role: Operator;
  disabled: boolean;
  submit: (command: LocalCommand) => void;
};

export function ZeroPayment(props: ZeroProps) {
  return <ZeroDecision key={props.claim.id + ':' + props.claim.version} {...props} />;
}

function ZeroDecision({ claim, batch, role, disabled, submit }: ZeroProps) {
  const plan = planProgress(claim.updates);
  const [choice, choose] = useState('');
  const [reason, edit] = useState('');
  const [confirmed, check] = useState(false);
  const route = routes.find(r => r.team === choice);
  const last = claim.updates.at(-1);
  const findings = claim.updates.filter(u => u.action === 'RETURN').reverse();
  const latest = findings[0];
  const verified = latestPlan(claim.updates)?.plan_record;
  const planEvent = verified?.step === 'VERIFY' && verified.reference ? verified.event : undefined;
  const reference = planEvent && plan === 'VERIFY' ? verifiedRule(claim) : undefined;
  const support = activeEvidenceUpdate(claim.updates, claim.version)?.support_record;
  const canReview = (role === 'reviewer' || role === 'sandbox') && claim.owner === 'REVIEWER' && !claim.escalated;
  const evidence = reference && nextPlanEvidence(reference);
  const pending = last && awaitingEvidence(claim);
  const canRoute = (!planEvent || canReview) && allowed(role, 'approve') && (!claim.owner || claim.owner === 'REVIEWER');
  const valid = /^[a-zA-Z .,!?'-]{3,85}$/.test(reason.trim()) && /[a-zA-Z]{2}/.test(reason);
  const [changing, change] = useState(false);
  if (support) {
    if (!reference || support.planEvent !== planEvent)
      return <p role="alert">The claim or plan changed. Refresh and verify the latest evidence before continuing.</p>;
    return <SupportReview record={support} claim={claim}
      disabled={disabled} canReview={canReview} submit={submit}/>;
  }
  return (
    <section className="zero-decision" aria-label="Zero payment resolution">
      <div className="zero-heading">
        <small>Claims Review · Payment on hold</small>
        <h3>{pending && !changing ? 'Waiting for evidence' : canRoute ? (evidence ? 'Check supporting evidence' : latest ? 'Review the latest finding' : 'Why is the payment zero?') : 'Zero payment review'}</h3>
        <p>{money(claim.submission!.billedCents)} billed · $0.00 calculated</p>
      </div>
      {latest && <div className="zero-finding">
        <strong>{human(latest.acting_role ?? latest.owner)} finding</strong>
        <p>{latest.note}</p>
      </div>}
      <details>
        <summary>Service and schedule evidence</summary>
        <ServiceEvidence claim={claim} />
      </details>
      {findings.slice(1).map(u => <details key={u.revision}>
        <summary>{human(u.acting_role ?? u.owner)} finding · {new Date(u.at).toLocaleDateString()}</summary>
        <p>{u.note}</p>
      </details>)}
      {pending && <p>{requestReason(last.note)}</p>}
      {plan === 'CANCEL' && <p role="status">Request withdrawn. Payment stays on hold. Choose another review path or start a new request.</p> }
      {plan === 'VERIFY' && <VerifiedPlan claim={claim} />}
      {plan==='NO_RULE' && <div className="zero-finding" role="status">
        <strong>Manual policy review</strong>
        {verified?.absence && <span>{absenceSummary(verified.absence)}</span>}
        <p>{decisions.instruction('lookup/No governing rule').missing}. Payment stays held.</p>
        {canRoute && !changing && <button type="button" className="claim-button" onClick={()=>change(true)}>Review new written evidence</button>}
      </div>}
      {plan==='NO_RULE' && !changing ? null : canRoute && (planPending(plan)||plan==='NO_RULE') ? <PlanRuleReview key={claim.version} claim={claim} disabled={disabled} submit={submit} />
        : !canRoute ? <p>{role === 'admin' && !batch.s3Demo && !batch.replayOf
        ? 'Compare a corrected schedule only when Pricing has identified a mismatch.'
        : 'Claims Review is checking the rate and plan rule. No action is needed from you.'}</p> : pending && !changing ? (
        <button className="claim-button" disabled={disabled} onClick={() => change(true)}>Update manual review</button>
      ) : <>
        {evidence && !choice && !pending && (
          <button className="claim-button" disabled={disabled} onClick={() => {
            choose('REVIEWER'); edit(evidence.draft); check(false);
          }}>{evidence.label}</button>
        )}
        <label>What needs resolution?
          <select value={choice} disabled={disabled} onChange={e => {
            choose(e.target.value); edit(''); check(false);
          }}>
            <option value="">Choose a next step</option>
            {plan !== 'VERIFY' && <option value="PLAN">Check with the plan administrator</option>}
            {routes.filter(r=>plan!=='VERIFY' || r.team!=='BENEFITS').map(r => <option key={r.team} value={r.team}>{r.title}</option>)}
          </select>
        </label>
        {choice === 'PLAN' && <PlanRuleReview claim={claim} disabled={disabled} submit={submit} />}
        {route && <>
          {route.team !== 'REVIEWER' && <div className="zero-finding">
            <strong>Request for {human(route.team)}</strong>
            <p>{route.note}</p>
          </div>}
          {route.team === 'PRICING' && <small>Operations can test a corrected schedule in a linked run. The original price stays unchanged.</small>}
          {route.team === 'REVIEWER' && evidence && <small>Save an internal request for Claims Review. No message will be sent externally.</small>}
          <label>{route.team === 'REVIEWER' ? 'What evidence is missing?' : 'Reason for referral'}
            <textarea rows={3} maxLength={85} disabled={disabled} value={reason}
              onChange={e => { edit(e.target.value); check(false); }} />
          </label>
          <small>Use synthetic details only. Letters and punctuation · {reason.length}/85</small>
          {reason && !valid && <small role="alert">Enter at least three characters using words and basic punctuation.</small>}
          <label className="zero-confirm">
            <input type="checkbox" disabled={disabled || !valid} checked={confirmed}
              onChange={e => check(e.target.checked)} />
            I reviewed the findings.
          </label>
          <button className="run-button" disabled={disabled || !valid || !confirmed}
            onClick={() => submit({
              action: 'review_update', id: claim.id, version: claim.version,
              operation: route.team === 'REVIEWER' ? (claim.owner ? 'NOTE' : 'ASSIGN') : 'ESCALATE',
              ...(route.team === 'REVIEWER' && planEvent && { supportCheck: { step:'REQUEST' as const, confirmed:true as const, planEvent } }),
              owner: route.team, note: route.note + ' I reviewed the findings. ' + reason.trim(),
            })}>
            {route.team === 'REVIEWER' ? 'Save and keep on hold' : 'Send to ' + human(route.team)}
          </button>
        </>}
      </>}
      {(choice === 'PRICING' || role === 'admin') && allowed(role, 'start') && !batch.s3Demo && !batch.replayOf &&
        <Link className="claim-button" state={{ compareSchedule: claim.id }}
          to={'/operations?tab=Exceptions&run=' + batch.id + '&claim=' + claim.id}>
          Test a corrected schedule
        </Link>}
    </section>
  );
}
