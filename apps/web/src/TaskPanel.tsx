import type { LocalRuns, Operator } from '@rez-claims/contracts';
import { setupHold, routeTasks } from './paymentRouting.js';
import { usePaymentBoard } from './PaymentIntegrations.js';
import { Icon } from './Icon.js';
import { claimTasks, localLedgerHold, roleLabel, teamNames } from './claimTasks.js';
import { traceBlocked } from './ReservationGroups.js';
type Batch = LocalRuns[number];
export function TaskPanel({
  claim,
  batch,
  role,
  currentStep, paymentIntegrations,
}: {
  claim: Batch['claims'][number];
  batch: Batch;
  role: Operator;
  currentStep: string; paymentIntegrations?: boolean;
}) {
  const board = usePaymentBoard(['operations','payout',batch.id,claim.id],
    !!paymentIntegrations && !batch.s3Demo && ['admin','finance'].includes(role) &&
    claim.claim === 'APPROVED' && claim.payment === 'NONE');
  const hold = board.isSuccess && claim.payment === 'NONE' ? setupHold(board.data.rows, batch.id, claim.id) : undefined;
  const tasks = routeTasks(claimTasks(claim, traceBlocked(batch, claim.id), localLedgerHold(claim, batch)), hold);
  return (
    <div className="claim-tasks" role="group" aria-label={'Viewing as ' + roleLabel(role)}>
      {tasks.sort((a, b) => Number(b.team === role) - Number(a.team === role)).map((t) => {
        return (
          <div key={t.stage + t.title} className="flow-role" role="group" aria-label={t.stage + ' responsibility'}>
            {t.team && <>
              <span>{tasks.length === 1 ? 'Owning role' : t.stage}</span>
              <strong>
                <Icon name={t.team === 'automation' ? 'automation' : t.team === 'finance' ? 'bank' : 'person'} />
                {t.setup ? hold?.owner : teamNames[t.team]}
              </strong>
            </>}
            {t.title !== currentStep && <span>{t.title}</span>}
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
  const tasks = claimTasks(claim, traceBlocked(batch, claim.id), localLedgerHold(claim, batch));
  const mine = tasks.find(t => t.team === role);
  if (!mine) {
    const owners = [...new Set(tasks.flatMap(t => t.team ? [teamNames[t.team]] : []))];
    return owners.length ? <>
      <strong>Waiting for {owners.join(' and ')}</strong>
      <p>No action needed from you. You can still review the evidence and audit trail.</p>
    </> : <strong>Complete</strong>;
  }
  const instructions: Record<string, string> = {
    'Verify run ledger': 'Compare the payment register with the bank postings. Resolve any difference before moving funds.',
    'Reserve funds': 'Compare the approved amount with available funds before reserving payment.',
    'Review payout': 'Check the reserved amount and provider before initiating the payout.',
    'Verify settlement': 'Match the bank confirmation to the payment trace and approved amount.',
    'Reconcile payment': 'Compare the settlement with the acknowledged 835 before reconciling.',
    'Follow up on return': 'Check the return reference in Payments. Keep the original settlement and 835 on file.',
    'Match 835 response': 'Select the simulated clearinghouse response for this 835. A rejection blocks reconciliation.',
    'Confirm archived 835 reply': 'Compare the archived response with the published 835 before recording it.',
    'Investigate rejected 835': 'Review the rejection and original file. Do not repeat the bank payment.',
    'Await corrected 835 instructions': 'Keep the original file on hold until correction instructions arrive.',
  };
  return <>
    <strong>{mine.title}</strong>
    <p>{instructions[mine.title] ?? (tasks.length === 1 ? fallback : 'Check the evidence for your team before continuing.')}</p>
  </>;
}
