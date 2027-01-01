import type { Handoff } from './ExchangeHandoff.js';
import { RecoveryOptions } from './RecoveryOptions.js';
import type { LocalRuns, Operator } from '@rez-claims/contracts';
import { projectedHold, setupHold, routeTasks } from './paymentRouting.js';
import { usePaymentBoard } from './PaymentIntegrations.js';
import { Icon } from './Icon.js';
import { useState } from 'react';
import { taskView } from './OperationsTeams.js';
import { label } from './ReviewReason.js';
import { decisions } from './decisionLibrary.js';
import { exchangeReview, referralStatus, investigationStep, taskDecision, blocksProgress, claimTasks, localLedgerHold, roleLabel, teamNames } from './claimTasks.js';
import { traceBlocked } from './ReservationGroups.js';
type Batch = LocalRuns[number];
type Responsibility = ReturnType<typeof claimTasks>[number];
function ownerName(t: Responsibility) {
  if (t.team === 'pricing') return 'Finance · Pricing';
  return taskView(t) ?? (t.team ? teamNames[t.team] : '');
}

function CopyFollowUp({ message }: { message: string }) {
  const [result, setResult] = useState<'copied' | 'manual'>();
  async function copy() {
    try {
      await navigator.clipboard.writeText(message);
      setResult('copied');
    } catch {
      setResult('manual');
    }
  }
  return <>
    <button type="button" className="claim-button" onClick={copy}>Copy follow-up</button>
    {result === 'copied' && <span role="status">Copied. No message sent.</span>}
    {result === 'manual' && <textarea readOnly aria-label="Follow-up to copy" value={message}
      onFocus={event => event.currentTarget.select()} />}
  </>;
}

export function TaskPanel({
  claim,
  batch,
  role,
  currentStep, paymentIntegrations, inspect, handoff,
}: {
  claim: Batch['claims'][number];
  batch: Batch;
  role: Operator;
  handoff?: Handoff | undefined; currentStep: string; paymentIntegrations?: boolean; inspect: () => void;
}) {
  const board = usePaymentBoard(['operations','payout',batch.id,claim.id],
    !!paymentIntegrations && !batch.s3Demo && ['admin','finance'].includes(role) &&
    claim.claim === 'APPROVED' && claim.payment === 'NONE');
  const hold = board.isSuccess && claim.payment === 'NONE' ? setupHold(board.data.rows, batch.id, claim.id) : undefined;
  const reservationBlocked = traceBlocked(batch, claim.id);
  const ledgerBlocked = localLedgerHold(claim, batch);
  const tasks = routeTasks(claimTasks(claim, reservationBlocked, ledgerBlocked),
    board.isSuccess ? hold : projectedHold(claim.setupOwner));
  return (
    <div className="claim-tasks" data-claim={claim.id} data-teams={tasks.map(t => t.team).filter(Boolean).join(' ')} role="group" aria-label={'Viewing as ' + roleLabel(role)}>
      {tasks.sort((a, b) => Number(b.team === role) - Number(a.team === role)).map((t) => {
        const routes = <RecoveryOptions key={[claim.id,claim.version,role,t.title].join('/')}
          handoff={handoff} task={t} owner={ownerName(t)} role={role} claim={claim} />;
        if (blocksProgress(t, claim, reservationBlocked || !!ledgerBlocked)) {
          const owner = ownerName(t);
          const referral = exchangeReview(claim,t.title)?.current;
          if (t.title === 'Review rejection')
            return <div key={t.stage} className="audit-owner" role="group" aria-label="Intake responsibility">
              <strong>Blocked pending {owner}</strong> · <span>{t.title}</span>
              {referral && <p role="status">{referralStatus[referral.stage]}</p>}
            </div>;
          if ((claim.approvalAuditIssue || (reservationBlocked && t.title==='Verify reservation evidence')) && t.stage === 'Payment')
            return <div key={t.stage} className="audit-owner" role="group" aria-label="Payment responsibility">
              <strong>Blocked pending {owner}</strong>
            </div>;
          const reason = t.setup ? hold?.reason :
            (t.stage === 'Escalation' || (t.stage === 'Review' && t.team === 'reviewer')) &&
            claim.reasons?.length ? claim.reasons.map(label).join(' · ') : undefined;
          const investigation = investigationStep(t.title, claim.reasons);
          const sourceCheck = ['Verify original 837','Check original 837','Verify acknowledgment','Verify 999 acceptance'].includes(t.title);
          const specialist = t.stage === 'Review' || t.stage === 'Escalation';
          const bankLookup = t.title === 'Check bank confirmation';
          const message = [owner, 'Claim ' + claim.id.slice(0, 8).toUpperCase(),
            t.stage + ' blocked', reason, t.title].filter(Boolean).join(' · ');
          const tools = <>
            {investigation && <button type="button" className="claim-button" onClick={inspect}>Inspect audit evidence</button>}
            {routes}
            <CopyFollowUp message={message} />
          </>;
          return <div className="claim-blocker" key={message} role="group" aria-label={t.stage + ' responsibility'}>
            <div>
              <strong>Blocked pending {owner}</strong>
              {t.title === currentStep
                ? reason && <p>{reason}</p>
                : <p>{reason && <>{reason} · </>}<span>{t.title}</span></p>}
              {referral ? <p role="status">{referralStatus[referral.stage]}</p> : investigation && <p>{investigation}</p>}
            </div>
            {sourceCheck ? routes : specialist || bankLookup ? <details className="handoff-tools">
              <summary>{bankLookup ? 'Bank follow-up' : 'Escalation details'}</summary>
              <div>{tools}</div>
            </details> : tools}
          </div>;
        }
        return (
          <div key={t.stage + t.title} className="flow-role" role="group" aria-label={t.stage + ' responsibility'}>
            {t.team && <>
              <span>{tasks.length === 1 ? 'Owning role' : t.stage}</span>
              <strong>
                <Icon name={t.team === 'automation' ? 'automation' : t.team === 'finance' ? 'bank' : 'person'} />
                {ownerName(t)}
              </strong>
            </>}
            {t.title !== currentStep && <span>{t.title}</span>}
            {(t.stage === 'Remittance' || t.team === 'automation' || t.stage === 'Reconciliation' ||
              t.title === 'Verify settlement') && <RecoveryOptions help key={[claim.id,claim.version,role,t.title].join('/')}
                handoff={handoff} task={t} owner={ownerName(t)} role={role} claim={claim} />}
          </div>
        );
      })}
    </div>
  );
}

export function RoleStep({ claim, batch, role, fallback }: {
  claim: Batch['claims'][number];
  batch: Batch;
  role: Operator;
  fallback: string;
}) {
  const tasks = routeTasks(claimTasks(claim, traceBlocked(batch, claim.id), localLedgerHold(claim, batch)),
    projectedHold(claim.setupOwner));
  const mine = tasks.find(t => t.team === role);
  if (!mine) {
    const owners = [...new Set(tasks.flatMap(t => t.team ? [ownerName(t)] : []))];
    return owners.length ? <>
      <strong>Waiting for {owners.join(' and ')}</strong>
      {role === 'observer' ? <p>No action needed from you. You can still review the evidence and audit trail.</p> :
        tasks.map(t => <p key={t.stage + t.title}>{ownerName(t)} · {t.title}</p>)}
    </> : <strong>Complete</strong>;
  }
  const key = taskDecision(mine);
  const check = key && decisions.instruction(key);
  const instructions: Record<string, string> = {
    'Review pricing': 'Compare the billed amount, adjustments and payable amount with the effective schedule before approval.',
    'Verify run ledger': 'Compare the payment register with the bank postings. Resolve any difference before moving funds.',
    'Reserve funds': 'Compare the approved amount with available funds before reserving payment.',
    'Review payment': 'Check the reserved amount and provider before initiating the payout.',
    'Verify settlement': 'Match the bank confirmation to the payment trace and approved amount.',
    'Reconcile payment': 'Compare the settlement with the acknowledged 835 before reconciling.',
    'Follow up on return': 'Check the return reference in Payments. Keep the original settlement and 835 on file.',
    'Match 835 response': 'Awaiting gateway evidence. Reconciliation stays on hold until the reply matches this 835.',
    'Confirm archived 835 reply': 'Compare the archived response with the published 835 before recording it.',
    'Investigate rejected 835': 'Review the rejection and original file. Do not repeat the bank payment.',
    'Await corrected 835 instructions': 'Keep the original file on hold until correction instructions arrive.',
  };
  return <>
    <strong>{mine.title}</strong>
    <p>{instructions[mine.title] ?? (tasks.length === 1 ? fallback : 'Check the evidence for your team before continuing.')}</p>
    {check && <div className="role-check" key={key}>
      {mine.title === 'Review pricing' && <strong>{check.question}</strong>}
      {mine.title !== 'Verify settlement' && <p>Compare {check.evidence.join(', ')}.</p>}
      <p>If evidence is missing · {check.missing}.</p>
    </div>}
  </>;
}
