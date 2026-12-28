import { DemoAnalysis, DemoRemittanceAnalysis } from './ReceiptExplorer.js';
import { RejectionFacts } from './RejectionFacts.js';
import { WorkflowPanel } from './WorkflowPanel.js';
import { demoRole, responsibility } from './demoRoles.js';
import { paymentRoute } from './demoModel.js';
import { ClaimAudit } from './ClaimAudit.js';
import { DemoResolution } from './DemoResolution.js';
import { EscalationWait } from './EscalationWait.js';
import { demoTiming } from './demoTiming.js';
import { ManualReview } from './ManualReview.js';
import { DemoServiceEvidence } from './InvestigationEvidence.js';
import { EvidenceCard } from './EvidenceCard.js';
import { EvidenceGrid } from './EvidenceGrid.js';
import { useCheckPanel, demoChecks } from './ReviewChecks.js';
import { DemoDuplicate, ConfirmEncounter } from './DuplicateReview.js';
import { ClaimCostShare } from './ClaimCostShare.js';
import { DemoIdentity } from './DemoIdentity.js';
import { useState, type ReactNode } from 'react';
import { Investigation, useAssistance } from './Investigation.js';
import { Link, useLocation } from 'react-router-dom';
import {
  rejectionKind,
  rejectionStages,
  demoRemainingChecks,
  demoResolution,
  demoCompanionVisit,
  demoDelivery,
  disputedDelivery,
  type Action,
  type Claim,
  type Command,
  type DemoStage,
} from '@rez-claims/contracts';
import { DemoBank } from './DemoBank.js';
import {
  reviewUrl,
  returnReference,
  documents,
  money,
  paymentStatus,
  stageLabel,
  totals,
  trace,
} from './demoModel.js';
import { Icon } from './Icon.js';
import './flow.css';

const steps: [string, Action][] = [
  ['Receive 837', 'Archive file'],
  ['Validate file', 'Accept interchange'],
  ['Accept claim', 'Accept claim'],
  ['Verify coverage', 'Check eligibility'],
  ['Price services', 'Price claim'],
  ['Review claim', 'Approve claim'],
  ['Prepare payment', 'Prepare payment run'],
  ['Check funds', 'Confirm funding'],
  ['Approve payment', 'Approve payment'],
  ['Initiate payout', 'Record initiation'],
  ['Send 835', 'Send remittance'],
  ['Match response', 'Match 999'],
  ['Settle funds', 'Confirm settlement'],
  ['Reconcile', 'Reconcile payment'],
];
const stepIndex: Record<DemoStage, number> = {
  receipt: 0,
  gateway: 1,
  quarantine: 1,
  intake: 2,
  rejected: 2,
  duplicateClosed: 2,
  eligibility: 3,
  pricing: 4,
  held: 5,
  review: 5,
  approved: 6,
  funding: 7,
  shortfall: 7,
  approval: 8,
  initiation: 9,
  remittance: 10,
  acknowledgment: 11,
  rejected835: 11,
  reviewed835: 11,
  settledRejected835: 11,
  awaitingCorrection: 11,
  replyMismatch: 11,
  settlement: 12,
  bankMismatch: 12,
  bankCorrection: 12,
  reconciliation: 13,
  returned: 13,
  returnReviewed: 13,
  returnResolved: 14,
  complete: 14,
};
const resolutions: Record<string, string> = {
  'Potential duplicate':
    'The specialist compared the prior submission and confirmed a separate encounter.',
  'Rate missing': 'The contract specialist supplied the missing sample schedule entry.',
  'Eligibility gap': 'An updated roster confirms coverage on the service date.',
  'Provider unmatched': 'The specialist verified the provider against an updated WakeMed roster.',
  'Manual review': 'A second reviewer verified the service lines and cleared the question.',
};
function describe(c: Claim): [string, string, string] {
  const amount = money(totals(c).allowed);
  const payee = paymentRoute(c)?.payee ?? 'the verified provider';
  if (c.stage === 'held' && c.reason === 'Check duplicate evidence')
    return [
      'Operations',
      c.evidence,
      'Restore the earlier sample 837, then compare the two encounters. Restoring the file leaves the hold in place.',
    ];
  if (c.stage === 'held' && c.reason === 'Check patient link') {
    return [
      'Operations',
      c.evidence,
      c.flowActions.includes('Compare 837 and registry')
        ? 'Compare the individual member and submitted payer on the original 837 with the synthetic registry for this service date.'
        : 'The individual details match the original record. Discard the proposed link and return this claim to the reviewer. Approval is still required.',
    ];
  }
  if (c.stage === 'held' && c.reason === 'Potential duplicate')
    return [
      'Claims specialist',
      c.evidence,
      'Compare the visit records below. Confirm only if the two submissions represent separate visits. Otherwise keep the hold.',
    ];
  const resolution =
    c.history.at(-1)?.action === 'Confirm original patient link'
      ? 'Operations verified the original patient link.'
      : resolutions[c.reason]!;
  switch (c.stage) {
    case 'receipt':
      return [
        'EDI gateway',
        'FinThrive dropped an ' +
          (c.type === 'Professional' ? '837P' : '837I') +
          ' claim in S3 for Rezilient to process on behalf of WakeMed. The file is waiting to be archived.',
        'Archive the original ' +
          (c.type === 'Professional' ? '837P' : '837I') +
          ' from FinThrive and verify the copy before validating the file.',
      ];
    case 'gateway':
      return [
        'EDI gateway',
        'The simulated archive copy is verified. The envelope and transaction checks determine whether the file can enter claim intake.',
        'Accept to return a 999, or simulate an interchange failure to return a TA1 and quarantine the file.',
      ];
    case 'quarantine':
      return [
        'Operations',
        'A TA1 reports the interchange error. The file is quarantined. No claim entered pricing.',
        'Resubmit a corrected 837 as a new delivery. The original rejection stays in Outbound.',
      ];
    case 'intake':
      return [
        'Claim intake',
        'The 999 accepted the transaction set. Check required fields, identifiers, totals and exact duplicates for this individual claim.',
        'Return the claim result in a 277CA. An exact duplicate stops here. A possible duplicate goes to review.',
      ];
    case 'rejected':
      return [
        'Operations',
        'The 277CA reports an exact duplicate. This submission cannot produce a payment or an 835.',
        'Compare the references below. Close a confirmed duplicate. Submit a corrected 837 only if the submitter supplies a distinct corrected claim.',
      ];
    case 'duplicateClosed':
      return [
        'Intake review complete',
        'The duplicate was closed without payment. The original 277CA rejection is preserved.',
        'Return to the queue to review another claim.',
      ];
    case 'eligibility':
      return [
        'Eligibility checks',
        'The 277CA accepted the claim. Check the submitted facility, active employer coverage and billing provider on the service date.',
        ['Eligibility gap', 'Provider unmatched'].includes(c.reason)
          ? 'This example will stop for a specialist to verify missing evidence.'
          : 'A successful match sends both service lines to pricing.',
      ];
    case 'pricing':
      return [
        'Pricing service',
        c.resolved
          ? resolution
          : 'Member, employer and provider checks passed. The service date selects the sample schedule.',
        c.reason === 'Rate missing' && !c.resolved
          ? 'The missing entry will stop pricing and send the claim to a specialist.'
          : 'Calculate the sample allowed amounts and contractual adjustments, then send the claim to a reviewer.',
      ];
    case 'held':
      return [
        'Claims specialist',
        c.reason + ' · ' + c.evidence + ' Payment and remittance are blocked.',
        'Sample finding · ' +
          resolution +
          (c.history.at(-1)?.action === 'Escalate review' ||
          c.history.at(-1)?.action === 'Restore earlier 837'
            ? ' Resolve to return to the reviewer for a separate approval.'
            : ' Resolve to resume pricing before reviewer approval.'),
      ];
    case 'review':
      return [
        'Claims reviewer',
        c.resolved
          ? resolution + ' The hold is cleared. The claim still requires approval.'
          : c.evidence,
        c.flowActions.includes('Approve claim')
          ? 'Approve the balanced amount or escalate for a second opinion. Approval alone does not release funds.'
          : 'Escalate to a specialist, or clear the hold with this finding. ' + resolution,
      ];
    case 'approved':
      return [
        'Payment preparer',
        'The reviewer approved ' + amount + ' under the sample fee schedule for ' + payee + '.',
        'Rezilient will prepare a payment to ' +
          payee +
          ' from WakeMed’s funded account. The transfer and 835 will share one trace.',
      ];
    case 'funding':
      return [
        'Payment preparer',
        'Check WakeMed’s available balance against the ' + amount + ' due to ' + payee + '.',
        'Confirm sufficient funds or simulate a shortfall. Only a funded run can go to the approver.',
      ];
    case 'shortfall':
      return [
        'WakeMed funding team',
        'Demo Bank reports insufficient funds. The full run is waiting. No partial payment or 835 is released.',
        'Simulate replenishment, then repeat the funding check before approval.',
      ];
    case 'approval':
      return [
        'Payment approver',
        'The funding check passed. You are now acting as the second person in the demo, separate from the preparer.',
        'Reserve ' + amount + ' from WakeMed’s account for ' + payee + '.',
      ];
    case 'initiation':
      return [
        'Demo Bank',
        'WakeMed’s account has ' +
          amount +
          ' reserved for ' +
          payee +
          '. The transfer has not started.',
        'Authorize Demo Bank to transfer the reserved amount to ' + payee + ' on WakeMed’s behalf.',
      ];
    case 'remittance':
      return [
        'Remittance service',
        'Demo Bank accepted the payment instruction. Line and claim totals balance. This example sends the 835 at initiation.',
        'Rezilient will place the 835 in outbound S3 for FinThrive to pick up. The 835 reports the payment to ' +
          payee +
          '.',
      ];
    case 'acknowledgment':
      return [
        'EDI gateway',
        'FinThrive picked up the 835 from S3. Choose the simulated gateway response for this delivery.',
        'Match the control reference to the 835. Bank settlement is still outstanding.',
      ];
    case 'rejected835':
    case 'settledRejected835':
      return [
        'Operations',
        c.evidence,
        'Match the rejection to the original delivery and payment trace. Record the review without repeating the transfer.',
      ];
    case 'reviewed835':
      return [
        'Demo Bank',
        c.evidence,
        'Operations recorded the review. Confirm the original bank settlement independently.',
      ];
    case 'awaitingCorrection':
      return [
        'Operations',
        c.evidence,
        'Review recorded. Obtain correction instructions from FinThrive before any new delivery. The settled payment must not be repeated.',
      ];
    case 'replyMismatch':
      return [
        'Operations',
        c.evidence,
        'Compare the reply references below. Select the matching 999 without resending the 835 or payment.',
      ];
    case 'settlement':
      return [
        'Demo Bank',
        'The 999 acknowledges the 835. Funds remain reserved until the bank confirms the transfer.',
        'Simulate settlement to credit ' + payee + ' and record a bank reference.',
      ];
    case 'bankMismatch':
      return [
        'Finance reviewer',
        c.evidence,
        'Keep the full amount reserved. Request a corrected bank notice for this payment. Do not send another payment or 835.',
      ];
    case 'bankCorrection':
      return [
        'Finance reviewer',
        'Demo Bank returned a corrected notice. Funds are still reserved.',
        'Check the corrected amount and trace against the acknowledged 835 below. Confirm settlement only when both match.',
      ];
    case 'reconciliation':
      return [
        'Finance reviewer',
        'Demo Bank confirmed the payout. Compare the settled amount, payment trace and 835 total.',
        'Reconcile the matching records to close the claim.',
      ];
    case 'returned':
      return [
        'Finance reviewer',
        c.evidence,
        'Compare the settlement reference, payment trace and returned amount below. Record the review without sending a replacement payment.',
      ];
    case 'returnReviewed':
      return [
        'Finance reviewer',
        'Return review recorded. The original 835 remains acknowledged and the net payment is zero.',
        'Confirm that ' +
          returnReference(c) +
          ' returned the full ' +
          amount +
          ' for ' +
          trace(c) +
          '. Resolving closes the Finance escalation. The claim stays unpaid.',
      ];
    case 'returnResolved':
      return [
        'Finance review complete',
        'Demo Bank returned ' +
          amount +
          '. Net paid is $0.00. The original 835 remains acknowledged.',
        'Review the return in Payments or continue to the next claim. Any replacement payment needs separate Finance approval.',
      ];
    case 'complete':
      return [
        'Finance reviewer',
        payee +
          ' received ' +
          amount +
          ' from WakeMed’s funded account. Rezilient matched the bank settlement to the 835 acknowledged by FinThrive.',
        'Inspect the payment or outbound documents, or restart the walkthrough with a new run.',
      ];
  }
}
const buttonText: Partial<Record<Action, string>> = {
  'Accept interchange': 'Accept & return 999',
  'Reject interchange': 'Reject with TA1',
  'Accept claim': 'Accept & return 277CA',
  'Check eligibility': 'Verify member & provider',
  'Record initiation': 'Pay provider via Demo Bank',
  'Confirm settlement': 'Simulate bank settlement',
  'Send remittance': 'Send simulated 835',
  'Match 999': 'Match 999 response',
  'Report shortfall': 'Simulate shortfall',
  'Approve payment': 'Approve & reserve funds',
  'Restore funding': 'Replenish account',
  'Resubmit correction': 'Submit corrected 837',
};
export function ClaimFlow({
  now,
  claims,
  id,
  choose,
  run,
  busy,
  notice,
}: {
  now: number;
  claims: Claim[];
  id: string | null;
  choose: (id: string) => void;
  run: (command: Command, onSuccess: () => void) => void;
  busy: boolean;
  notice: (id: string) => ReactNode;
}) {
  const { state } = useLocation();
  const assistance = useAssistance(true);
  const c =
    claims.find((row) => row.id === id) ??
    claims.find((row) => row.reason === 'Manual review') ??
    claims[0]!;
  const otherVisit = demoCompanionVisit(c, claims);
  const [drawer, setDrawer] = useState(false);
  const checks = demoChecks(c);
  const checkPanel = useCheckPanel(c.id + ':' + c.history.length, () => setDrawer(true));
  const [showSteps, toggleSteps] = useState(false);
  const issue = demoResolution(c);
  const pending = demoRemainingChecks(c);
  const escalatedReceipt =
    pending.length > 0 || (c.status === 'Escalated' && c.stage === 'receipt');
  const canInvestigate = c.stage === 'held' || c.stage === 'review';
  const [owner, summary, next] = issue
    ? [issue.team, c.evidence, '']
    : escalatedReceipt
      ? [
          'Claims reviewer',
          c.evidence,
          pending.length
            ? 'Continue this Demo at the existing checkpoint. Run only the remaining simulated checks before reviewing the exception. No claim or payment is approved.'
            : 'Reopen this claim for intake checks.',
        ]
      : describe(c);
  const { role, closed, automated } = responsibility(c);
  const action = c.history.at(-1)?.action;
  const index = issue
    ? issue.team === 'Pricing'
      ? 4
      : 3
    : c.stage === 'held'
      ? action === 'Check eligibility'
        ? 3
        : action === 'Price claim'
          ? 4
          : 5
      : stepIndex[c.stage];
  const held =
    escalatedReceipt ||
    rejectionStages.includes(c.stage) ||
    [
      'held',
      'returned',
      'returnReviewed',
      'replyMismatch',
      'bankMismatch',
      'bankCorrection',
      'shortfall',
      'quarantine',
      'rejected',
    ].includes(c.stage);
  const send = (command: Command) => run(command, () => setDrawer(false));
  const submit = (action: Action, replyDelivery?: string) =>
    send({
      id: c.id,
      revision: c.history.length,
      action,
      ...(action === 'Simulate unmatched 999'
        ? { replyDelivery: disputedDelivery(c) }
        : rejectionKind(action)
          ? { replyDelivery: demoDelivery(c) }
          : replyDelivery
            ? { replyDelivery }
            : {}),
    });
  const total = totals(c);
  const priced = index >= 5;
  const docs = documents(c).filter((d) => d.run === c.run);
  const rejected = docs.find((d) => d.rejection);
  const remit = index >= 10;
  const payment = paymentStatus(c);
  const returned = payment === 'Returned';
  const amountLabel = returned ? 'On 835' : remit ? 'Paid' : 'Allowed';
  const stage =
    c.stage === 'duplicateClosed'
      ? 'Closed · Duplicate'
      : c.stage === 'returnResolved'
        ? 'Resolved · Unpaid'
        : c.stage === 'complete'
          ? 'Complete'
          : held
            ? 'On hold'
            : 'Step ' + (index + 1) + ' of ' + steps.length;
  const comparison = otherVisit && c.flowActions.includes('Confirm original patient link') && (
    <div className="link-comparison">
      <strong>Original 837 · {c.serviceDate}</strong>
      <p>
        {c.patient.name} · {c.member} · {c.submittedPayerId}
      </p>
      <strong>Demo registry · {otherVisit.patient.id}</strong>
      <p>
        {otherVisit.patient.name} · {otherVisit.member} · {otherVisit.submittedPayerId}
      </p>
      <p>
        Other visit · {otherVisit.id} · {otherVisit.serviceDate}
      </p>
      <small>Simulated match · MPI disconnected · Payer unverified</small>
    </div>
  );
  const renderAction = (a: Action) =>
    a === 'Record 835 rejection review' ? (
      <ConfirmRejection
        key={c.id + '-' + c.history.length}
        disabled={busy}
        submit={() => submit(a, demoDelivery(c))}
      />
    ) : a === 'Verify replacement 999' ? (
      <ReplyComparison
        key={c.id + '-' + c.run}
        claim={c}
        disabled={busy}
        onMatch={(ref) => submit(a, ref)}
      />
    ) : a === 'Resolve hold' && c.reason === 'Potential duplicate' ? (
      <ConfirmEncounter key={c.id + c.history.length} disabled={busy} onConfirm={() => submit(a)} />
    ) : (
      <button key={a} disabled={busy} onClick={() => submit(a)}>
        {(a === 'Confirm settlement' && c.stage === 'rejected835' ? 'Bank · ' : '') +
          (buttonText[a] ?? a)}
      </button>
    );
  // Only offer the current human review gate. Simulations and financial actions stay outside.
  const reviewAction = c.flowActions.find(
    (a) =>
      a === 'Resolve hold' ||
      a === 'Approve claim' ||
      a === 'Restore earlier 837' ||
      a === 'Compare 837 and registry' ||
      (a === 'Confirm original patient link' && !!otherVisit),
  );
  const actions = (
    <div className="actions">
      {c.flowActions.filter((a) => a !== 'Restart demo').map(renderAction)}
      {['duplicateClosed', 'returnResolved'].includes(c.stage) && (
        <Link className="claim-button primary" to="/demo/queue" state={state}>
          Back to review queue
        </Link>
      )}
      {['complete', 'returned', 'returnReviewed', 'returnResolved', 'awaitingCorrection'].includes(
        c.stage,
      ) && (
        <Link className="claim-button" to={'/demo/pipeline?view=payments&claim=' + c.id}>
          View payments
        </Link>
      )}
    </div>
  );
  return (
    <>
      <div className="flow-picker">
        <Link className="claim-button" to="/demo/queue" state={state}>
          <Icon name="back" />
          Review queue
        </Link>
        <button
          type="button"
          className="claim-button primary launch-workflow"
          aria-haspopup="dialog"
          aria-expanded={drawer}
          onClick={() => setDrawer(true)}
        >
          Claim actions <Icon name="next" />
        </button>
        <select
          aria-label="Choose demo claim"
          value={c.id}
          disabled={busy}
          onChange={(e) => choose(e.target.value)}
        >
          {claims.map((row) => (
            <option key={row.id} value={row.id}>
              {row.id} · {row.reason === 'Manual review' ? 'Standard claim' : row.reason}
            </option>
          ))}
        </select>
        {c.flowActions.includes('Restart demo') && (
          <button
            disabled={busy}
            className="claim-button"
            onClick={() => {
              if (
                window.confirm(
                  'Start a fresh demo run? Previous actions and documents stay in history.',
                )
              )
                submit('Restart demo');
            }}
          >
            Restart demo
          </button>
        )}
      </div>
      <div className="flow-layout demo-flow-layout">
        <section className="panel flow-steps">
          <h2>Claim flow</h2>
          <button
            type="button"
            className="flow-toggle"
            aria-controls="flow-stages"
            aria-expanded={showSteps}
            onClick={() => toggleSteps(!showSteps)}
          >
            <span>
              Claim flow ·{' '}
              {c.stage === 'duplicateClosed'
                ? 'Closed at intake'
                : index === steps.length
                  ? 'Complete'
                  : index + 1 + ' of ' + steps.length}
            </span>
            <span>{showSteps ? 'Hide steps' : 'View steps'}</span>
          </button>
          <ol id="flow-stages">
            {steps.map(([label, stepAction], i) => (
              <li
                key={label}
                aria-current={c.stage !== 'duplicateClosed' && index === i ? 'step' : undefined}
                className={
                  c.stage === 'duplicateClosed' && i === index
                    ? 'closed'
                    : index > i || (i === 12 && rejected?.settledAt)
                      ? 'done'
                      : index === i
                        ? 'current'
                        : ''
                }
              >
                <span>
                  {c.stage === 'duplicateClosed' && i === index
                    ? '×'
                    : index > i || (i === 12 && rejected?.settledAt)
                      ? '✓'
                      : i + 1}
                </span>
                <div>
                  {c.stage === 'duplicateClosed' && i === index ? 'Duplicate closed' : label}
                  {!(c.stage === 'duplicateClosed' && i > index) && (
                    <small>{i === index ? role : demoRole(stepAction)}</small>
                  )}
                </div>
              </li>
            ))}
          </ol>
        </section>
        <section className="panel flow-detail">
          <div className="row case-caption">
            <div className="claim-id-tools">
              <span className="eyebrow">{c.id} · Run {c.run}</span>
              <ClaimAudit key={c.id} demo={c} />
            </div>
            <span className={'badge ' + (held ? 'tone0' : index === 14 ? 'tone3' : 'tone1')}>
              {stage}
            </span>
          </div>
          <div aria-live="polite">
            <h2>
              {escalatedReceipt || c.stage === 'held'
                ? 'Escalated · ' + c.reason
                : stageLabel(c.stage)}
            </h2>
            <div className="flow-role" aria-label="Action responsibility" role="group">
              <span>{closed ? 'Completed by' : 'Acting role'}</span>
              <strong>
                <Icon name={automated ? 'automation' : role === 'Demo Bank' ? 'bank' : 'person'} />
                {role ?? 'Awaiting assignment'}
              </strong>
              {automated && !escalatedReceipt && <span>{owner}</span>}
            </div>
            {c.status === 'Escalated' && (
              <div className="escalation-wait">
                <EscalationWait timing={demoTiming(c)} now={now} />
              </div>
            )}
            <p>{summary}</p>
          </div>
          {assistance.control}
          {(payment || c.stage === 'approved') && <DemoBank claim={c} />}
          <section className="claim-evidence" aria-label="Claim evidence" key={c.id + ':' + c.run}>
            <div className="evidence-heading">
              <h3>Claim evidence</h3>
              <div className="file-options">
                {docs.some(d => d.kind === '835') && <DemoRemittanceAnalysis claim={c} run={c.run} />}
              </div>
            </div>
            <DemoDuplicate claim={c} />
            <EvidenceGrid demo>
              {checks && checkPanel.rows(checks, <DemoAnalysis claim={c} />)}
              <EvidenceCard
                kind="identity"
                title="Patient and coverage"
                finding={c.patient.name + ' · ' + c.employer}
              >
                <DemoIdentity claim={c} claims={claims} />
              </EvidenceCard>
              <EvidenceCard
                kind="rates"
                title="Services and rates"
                finding={
                  priced ? money(total.allowed) + ' allowed · Demo' : 'Sample pricing pending'
                }
              >
                <div className="service-evidence">
                  <DemoServiceEvidence claim={c} priced={priced} />
                </div>
              </EvidenceCard>
            </EvidenceGrid>
          </section>
          <h3>
            {returned ? 'Original 835 · Payment returned' : remit
              ? '835 remittance summary'
              : priced
                ? 'Pricing breakdown'
                : 'Incoming ' + (c.type === 'Professional' ? '837P' : '837I')}
          </h3>
          <p>
            {c.facility} · {c.employer} · Service {c.serviceDate}
          </p>
          <Link className="claim-button" to={reviewUrl(c)}>
            Review 837
          </Link>
          <div className={priced ? 'flow-lines priced-lines' : 'flow-lines'}>
            <div>
              <strong>Service</strong>
              <strong>Billed</strong>
              {priced && (
                <>
                  <strong>Adjusted</strong>
                  <strong>{amountLabel}</strong>
                </>
              )}
            </div>
            {c.pricedLines.map((l) => (
              <div key={l.label}>
                <span>{l.label}</span>
                <span><b>Billed</b>{money(l.billed)}</span>
                {priced && (
                  <>
                    <span><b>Adjusted</b>{money(l.adjustment)}</span>
                    <span><b>{amountLabel}</b>{money(l.allowed)}</span>
                  </>
                )}
              </div>
            ))}
            <div>
              <strong>Total</strong>
              <strong><b>Billed</b>{money(total.billed)}</strong>
              {priced && (
                <>
                  <strong><b>Adjusted</b>{money(total.adjustment)}</strong>
                  <strong><b>{amountLabel}</b>{money(total.allowed)}</strong>
                </>
              )}
            </div>
          </div>
          {returned ? (
            <p className="hint">The bank returned {money(total.allowed)} in full. Net paid is $0.00.</p>
          ) : priced && (
            <p className="hint">
              Illustrative amounts · {money(total.billed)} billed = {money(total.allowed)} payable +{' '}
              {money(total.adjustment)} adjusted. No member responsibility in this example.
            </p>
          )}
          {priced && c.reason !== 'Check patient link' && (
            <ClaimCostShare
              key={c.id + '-' + c.run}
              total={total.allowed}
              lines={c.pricedLines.map((l) => ({
                date: c.serviceDate,
                billed: l.billed,
                allowed: l.allowed,
              }))}
            />
          )}
          {remit && (
            <aside>
              Payee · {paymentRoute(c)?.payee} <br />
              835 · Rezilient → S3 → FinThrive <br />
              CLP01 · {c.id} <br />
              TRN · {trace(c)} <br />
              BPR02 · {money(total.allowed)} <br />
              Delivery · {demoDelivery(c)}
            </aside>
          )}
          {!!docs.length && (
            <>
              <h3>Outbound this run</h3>
              {docs.map((d) => (
                <div className="row line" key={d.kind}>
                  <Link className="claim-button" to={reviewUrl(c, d.kind)}>
                    {d.kind === '835' ? 'Review 835' : d.kind}
                  </Link>
                  {d.status}
                </div>
              ))}
            </>
          )}
          <small>Simulated workflow only · No external transmissions or transfers</small>
        </section>
        <WorkflowPanel
          key={c.id}
          open={drawer}
          setOpen={setDrawer}
          evidence={checks && checkPanel.detail(checks)}
          clearCheck={checkPanel.clear}
          revision={c.history.length}
          notice={notice(c.id)}
          title={stageLabel(c.stage)}
          role={role ?? 'Awaiting assignment'}
          context={c.id + ' · Run ' + c.run}
        >
          <div className={'next-step ' + (held ? 'caution' : '')}>
            {issue ? (
              <DemoResolution claim={c} assisted={assistance.enabled} submit={submit} busy={busy} />
            ) : escalatedReceipt ? (
              <div
                className={assistance.enabled ? 'ai-next intake-next' : 'intake-next'}
                aria-live="polite"
              >
                <div>
                  <strong>{assistance.enabled ? 'AI recommendation' : 'What happens next'}</strong>
                  <p>{next}</p>
                </div>
                <button
                  type="button"
                  className={assistance.enabled ? 'ai-launch' : 'run-button'}
                  disabled={busy}
                  onClick={() => submit(pending[0] ?? 'Reopen')}
                >
                  {pending.length
                    ? 'Continue to ' +
                      (c.reason === 'Provider unmatched'
                        ? 'provider'
                        : c.reason === 'Eligibility gap'
                          ? 'coverage'
                          : c.reason === 'Rate missing'
                            ? 'pricing'
                            : 'duplicate') +
                      ' review'
                    : 'Reopen for review'}
                </button>
              </div>
            ) : assistance.enabled && canInvestigate ? (
              <Investigation
                key={c.id + '-' + c.history.length}
                context={{
                  kind: 'demo',
                  claim: c,
                  disabled: busy,
                  notice: notice(c.id),
                  manualEscalation: c.flowActions.includes('Escalate review')
                    ? renderAction('Escalate review')
                    : null,
                  leaveOnHold: c.stage === 'held' && (
                    <Link className="claim-button" to="/demo/queue" state={state}>
                      Keep on hold and return to queue
                    </Link>
                  ),
                  review: reviewAction && {
                    proposal:
                      reviewAction === 'Approve claim'
                        ? (c.resolved
                            ? 'Verify the recorded finding and decide whether to approve '
                            : 'Check the service lines and decide whether to approve ') +
                          money(total.allowed) +
                          '. Payment requires separate authorization.'
                        : next,
                    comparison,
                    control: renderAction(reviewAction),
                  },
                  escalate: () =>
                    send({
                      id: c.id,
                      revision: c.history.length,
                      action: 'Escalate review',
                      assisted: true,
                    }),
                }}
                reasons={[c.resolved ? 'Manual review' : c.reason]}
              />
            ) : assistance.enabled ? (
              <div className="ai-next" aria-live="polite">
                <div>
                  <strong>AI recommendation</strong>
                  <p>{next}</p>
                </div>
              </div>
            ) : (
              <>
                <strong>What happens next</strong>
                <p>{next}</p>
              </>
            )}
            {!issue &&
              assistance.enabled &&
              c.flowActions.includes('Escalate review') &&
              c.flowActions.includes('Resolve hold') && <p>{next}</p>}
            {comparison}
            {c.history.at(-1)?.assisted && <small>AI-assisted referral · Confirmed in Demo</small>}

            {rejected?.rejection && <RejectionFacts doc={rejected} claim={c} />}
            {!issue &&
              !escalatedReceipt &&
              (canInvestigate && !assistance.enabled ? (
                <ManualReview key={c.id + ':' + c.run + ':' + c.history.length}>
                  <strong>
                    {c.reason} · {owner}
                  </strong>
                  {actions}
                </ManualReview>
              ) : (
                actions
              ))}
          </div>
        </WorkflowPanel>
      </div>
    </>
  );
}

function ConfirmRejection({ disabled, submit }: { disabled: boolean; submit: () => void }) {
  const [checked, set] = useState(false);
  return (
    <div className="encounter-check">
      <label>
        <input
          type="checkbox"
          disabled={disabled}
          checked={checked}
          onChange={(e) => set(e.target.checked)}
        />
        I compared the reply, 835 delivery and payment trace.
      </label>
      <button className="run-button" disabled={!checked || disabled} onClick={submit}>
        Record 835 rejection review
      </button>
    </div>
  );
}

function ReplyComparison({
  claim,
  disabled,
  onMatch,
}: {
  claim: Claim;
  disabled: boolean;
  onMatch: (ref: string) => void;
}) {
  const [selected, choose] = useState('');
  const sent = demoDelivery(claim);
  const disputed = claim.history.at(-1)?.replyDelivery;
  if (!disputed) return <p role="alert">Original reply unavailable. Verification paused.</p>;
  return (
    <div className="reply-comparison">
      <strong>835 delivery · {sent}</strong>
      <p>Disputed 999 · {disputed}</p>
      <label htmlFor="reply-choice">Inbound 999 reference</label>
      <select
        id="reply-choice"
        value={selected}
        disabled={disabled}
        onChange={(e) => choose(e.target.value)}
      >
        <option value="">Choose a reply</option>
        <option>{disputed}</option>
        <option>{sent}</option>
      </select>
      <p role="status">
        {!selected
          ? ''
          : selected === sent
            ? 'Delivery matches. Settlement is still pending.'
            : 'Different delivery. Keep this reply on hold.'}
      </p>
      <button disabled={disabled || selected !== sent} onClick={() => onMatch(selected)}>
        Verify replacement 999
      </button>
    </div>
  );
}
