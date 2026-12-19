import { useState } from 'react';
import { Link } from 'react-router-dom';
import { allowed, type LocalCommand, type LocalRuns, type Operator } from '@rez-claims/contracts';
import { ServiceEvidence } from './InvestigationEvidence.js';
import { investigationBlocker } from './InvestigationPlan.js';
import { human } from './ReviewReason.js';

type Run = LocalRuns[number];
type Claim = Run['claims'][number];

export function needsZeroDecision(c: Claim) {
  return c.claim === 'HELD' && c.reasons.length === 1 && c.reasons[0] === 'ZERO_PAY_REVIEW' &&
    c.review?.total === 0 && c.payment === 'NONE' && c.remit === 'NONE' &&
    c.updates.some(u => u.action === 'RETURN' && u.acting_role === 'PRICING') &&
    !investigationBlocker(c);
}

const routes = [
  { title: 'Check the plan policy', team: 'BENEFITS',
    note: 'Confirm the plan rule for this service and date. Document whether the zero rate is supported and cite the applicable policy.' },
  { title: 'Dispute the fee schedule entry', team: 'PRICING',
    note: 'Investigate a schedule mismatch. Identify the correct contract, service code, modifiers and effective entry before repricing.' },
  { title: 'Wait for missing evidence', team: 'REVIEWER',
    note: 'Manual review pending.' },
] as const;

export function ZeroPayment({ claim, batch, role, disabled, submit }: {
  claim: Claim;
  batch: Run;
  role: Operator;
  disabled: boolean;
  submit: (command: LocalCommand) => void;
}) {
  const [choice, choose] = useState('');
  const [reason, edit] = useState('');
  const [confirmed, check] = useState(false);
  const route = routes.find(r => r.team === choice);
  const last = claim.updates.at(-1);
  const findings = claim.updates.filter(u => u.action === 'RETURN');
  const pending = last?.action === 'NOTE' && last.note.startsWith(routes[2].note);
  const canRoute = allowed(role, 'approve') && claim.owner === 'REVIEWER';
  const valid = /^[a-zA-Z .,!?'-]{3,85}$/.test(reason.trim()) && /[a-zA-Z]{2}/.test(reason);
  const [changing, change] = useState(false);
  return (
    <section className="zero-decision" aria-label="Zero payment resolution">
      <strong>{pending && !changing ? 'Waiting for evidence' : 'Manual review · Zero payment'}</strong>
      <p>The schedule calculates $0.00. Verify the rate and plan rule before deciding this claim. Payment stays on hold.</p>
      <details>
        <summary>Service and schedule evidence</summary>
        <ServiceEvidence claim={claim} />
      </details>
      {findings.map(u => <details key={u.revision}>
        <summary>{human(u.acting_role ?? u.owner)} finding · {new Date(u.at).toLocaleDateString()}</summary>
        <p>{u.note}</p>
      </details>)}
      {pending && <p>{last.note}</p>}
      {!canRoute ? <p>Claims Review owns the next decision.</p> : pending && !changing ? (
        <button className="claim-button" disabled={disabled} onClick={() => change(true)}>Update manual review</button>
      ) : <>
        <label>What needs resolution?
          <select value={choice} disabled={disabled} onChange={e => {
            choose(e.target.value); edit(''); check(false);
          }}>
            <option value="">Choose a next step</option>
            {routes.map(r => <option key={r.team} value={r.team}>{r.title}</option>)}
          </select>
        </label>
        {route && <>
          <p>{route.note}</p>
          {route.team === 'PRICING' && <small>Operations can test a corrected schedule in a linked run. The original price stays unchanged.</small>}
          <label>{route.team === 'REVIEWER' ? 'What evidence is missing?' : 'Reason for referral'}
            <textarea rows={3} maxLength={85} disabled={disabled} value={reason}
              onChange={e => { edit(e.target.value); check(false); }} />
          </label>
          <small>Use synthetic details only. Letters and punctuation, up to 85 characters.</small>
          <label className="zero-confirm">
            <input type="checkbox" disabled={disabled || !valid} checked={confirmed}
              onChange={e => check(e.target.checked)} />
            I reviewed the findings.
          </label>
          <button className="run-button" disabled={disabled || !valid || !confirmed}
            onClick={() => submit({
              action: 'review_update', id: claim.id, version: claim.version,
              operation: route.team === 'REVIEWER' ? 'NOTE' : 'ESCALATE',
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
