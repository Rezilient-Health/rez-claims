import { LedgerFindings } from './LedgerFindings.js';
import { ledgerGaps, confirmedReviewWrite, localFundingExample } from '@rez-claims/contracts';
import { initialZeroReview, needsZeroDecision, ZeroPayment } from './ZeroPayment.js';
import { ClaimAnalysis } from './ReceiptExplorer.js';
import { PatientLinkEvidence, patientLinkSummary, receiptOnHold } from './PatientLinkEvidence.js';
import { canComparePrior, PriorClaims } from './PriorClaims.js';
import { RecoveryOptions } from './RecoveryOptions.js';
import { claimTasks, localLedgerHold, needsPricingRecovery, serviceLabels } from './claimTasks.js';
import { returnedReferral, ownsEscalation, ledgerMatches, payoutReview, registerHoldReason, remittanceLinesAgree } from '@rez-claims/contracts';
import { ClaimFinance, LedgerPreview } from './ClaimFinance.js';
import { WorkflowPanel } from './WorkflowPanel.js';
import { RoutingFields, ReplyChoice } from './RoleControls.js';
import { remittanceTeam } from '@rez-claims/contracts';
import { TaskPanel, RoleStep } from './TaskPanel.js';
import { ReservationReview } from './ReservationReview.js';
import { approvalRoute, exchangeReview } from './claimTasks.js';
import { handoffOnly } from './ApprovalRecovery.js';
import { ApprovalReview, ClaimAudit } from './ClaimAudit.js';
import { ManualReview } from './ManualReview.js';
import { ServiceEvidence } from './InvestigationEvidence.js';
import { EvidenceCard } from './EvidenceCard.js';
import { QueueNavigation } from './queueNavigation.js';
import { InvestigationHistory } from './InvestigationHistory.js';
import { EvidenceGrid } from './EvidenceGrid.js';
import { useCheckPanel, localChecks } from './ReviewChecks.js';
import { comparisonWarning } from './ComparisonEvidence.js';
import { LocalDuplicate, ConfirmEncounter } from './DuplicateReview.js';
import { ClaimCostShare } from './ClaimCostShare.js';
import { ReplayWarning } from './ReplayComparison.js';
import { PatientHistoryLink } from './Patients.js';
import { LocalGuidance } from './LocalGuidance.js';
import { IntakeResponses } from './IntakeResponses.js';
import { CommandAlert, useCommandFailure } from './CommandAlert.js';
import { traceBlocked } from './ReservationGroups.js';
import { LineProposalForm, ProposalSummary } from './LineProposal.js';
import { UnconfirmedCommand, immediateCommand, useWorkspaceEvidence, useWorkspaceSubmit, postCommand } from './commandAccess.js';
import { useAssistance } from './Investigation.js';
import { useContext, useRef, useEffect } from 'react';
import { JourneySteps, JourneyHeader, journey } from './ClaimJourney.js';
import { notes, suggestedRoles, label as reasonLabel } from './ReviewReason.js';
import './flow.css';
import { AlertPanel } from './AlertPanel.js';
import { Register } from './Register.js';
import { References } from './References.js';
import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  reviewTeams,
  Operator,
  allowed,
  WorkPage,
  exchangeReport,
  workKinds,
  serviceWorkKinds,
  LocalRuns,
  scenarios,
  type IntakeStage,
  type LocalCommand,
} from '@rez-claims/contracts';
import { money } from './demoModel.js';
import { Icon } from './Icon.js';
import './localRun.css';
import './journey.css';

const recovery: Record<IntakeStage, string> = {
  REPLAY_CHECK:
    'Reprocessing paused. Ask Operations to verify the original exception and the replay start in Audit before retrying.',
  SOURCE_CHECK:
    'The generated input could not be prepared or verified. Check the original fixture and folder permissions.',
  LIST_INPUT: 'The worker could not list inbound files. Check the inbound connection.',
  READ_INPUT: 'The worker could not read an inbound file. Check access and availability.',
  WRITE_ARCHIVE: 'The archive write failed. Check storage capacity and write access.',
  VERIFY_ARCHIVE:
    'The archived copy failed verification. Preserve both copies and ask engineering to compare them.',
  SAVE_RECEIPT:
    'The archive was verified but the receipt could not be saved. Check database availability.',
  READ_ARCHIVE:
    'The worker could not verify the archived copy before processing. Check archive access and integrity.',
  LINK_CLAIM:
    'The worker stopped while linking a receipt to a claim. Check processing and database health.',
  PRICE_BATCH:
    'The worker stopped during pricing. Check the pinned schedule, eligibility snapshot and pricing jobs.',
  EXCHANGE: 'The test exchange stopped. Check the transfer log and verified copies.',
};
type Row = LocalRuns[number]['claims'][number];
type Step = Exclude<
  LocalCommand['action'],
  | 'refer_exchange'
  | 'flag_audit'
  | 'review_payout'
  | 'propose_line'
  | 'review_update'
  | 'investigation_step'
  | 'start'
  | 'retry'
  | 'acknowledge'
  | 'retry_exchange'
>;
function options(c: Row, funded: boolean, ledgerBlocked: boolean): [Step, string][] {
  if (
    (c.scenario === 'possible-duplicate' && !c.duplicateOf) ||
    c.bankIssue ||
    c.acknowledgmentIssue ||
    c.referenceIssues?.length ||
    c.escalated ||
    c.events.some((e) => e.action === 'PAYMENT_RETURNED')
  )
    return [];
  if (c.documents.some((d) => !d.sent && d.kind !== '835')) return [];
  if (c.claim === 'HELD' && c.reasons.length === 1 && c.reasons[0] === 'POTENTIAL_DUPLICATE')
    return [['resolve', 'Confirm separate encounter']];
  if (c.claim === 'REVIEW') return [['approve', 'Approve as priced']];
  if (c.claim !== 'APPROVED' || ledgerBlocked) return [];
  if (c.payment === 'NONE') return [['reserve', 'Reserve funds']];
  if (c.payment === 'AWAITING_FUNDS')
    return funded
      ? [['reserve', 'Recheck and reserve']]
      : [['replenish', 'Add $5,000 to account']];
  if (c.payment === 'RESERVED') {
    if (c.bankDispatch?.state === 'REJECTED') return [];
    return [['initiate', c.bankDispatch ? 'Check bank confirmation' : 'Initiate payout']];
  }
  const steps: [Step, string][] = [];

  if (c.payment === 'INITIATED')
    steps.push(['settle', c.bankDispatch ? 'Verify and record settlement' : 'Record settlement']);
  if (!c.responseIssue && c.payment === 'SETTLED' && c.remit === 'ACKNOWLEDGED')
    steps.push(['reconcile', 'Reconcile payment']);
  return steps;
}
const readable = (text: string) =>
  Object.hasOwn(serviceLabels, text) ? serviceLabels[text as keyof typeof serviceLabels] :
  text === 'COMPARISON_UNVERIFIED' ||
  text === 'DUPLICATE_EVIDENCE_MISMATCH' ||
  text === 'PATIENT_LINK_MISMATCH' ||
  text === 'SUBMISSION_MISMATCH' ||
  text === 'BANK_CONFIRMATION_PENDING' ||
  text === 'BANK_PAYOUT_REVIEWED' ||
  text === 'BANK_PAYOUT_REJECTED' ||
  text === 'APPROVAL_AUDIT_CONFLICT' ||
  text === 'BANK_HISTORY_CONFLICT' ||
  text === 'REMITTANCE_MISMATCH' ||
  text === 'ACKNOWLEDGMENT_MISMATCH'
    ? reasonLabel(text)
    : text
        .toLowerCase()
        .replaceAll('_', ' ')
        .replaceAll('-', ' ')
        .replace(/^./, (s) => s.toUpperCase());
const key = ['local-runs'];
export function LocalRunPage({ signedAdmin, paymentIntegrations }: { signedAdmin: boolean; paymentIntegrations?: boolean }) {
  const { back, returnTo } = useContext(QueueNavigation);
  const { read: readEvidence } = useWorkspaceEvidence();
  const session = useQuery({
    queryKey: ['operator'],
    ...immediateCommand,
    queryFn: async () => {
      const response = await readEvidence('/api/operator', { cache: 'no-store' });
      if (!response.ok) throw Error('Operator unavailable');
      return Operator.parse((await response.json()).role);
    },
    refetchInterval: 15000,
  });
  const role = session.isError ? 'observer' : (session.data ?? 'observer');
  const picker = useRef<HTMLDetailsElement>(null);
  const submitAction = useWorkspaceSubmit();
  const client = useQueryClient();
  const entry = useLocation();
  const navigate = useNavigate();
  const [drawer, setDrawer] = useState(() => {
    const claim = new URLSearchParams(entry.search).get('claim');
    return claim && entry.state?.openReply === claim ? { claim } : null;
  });
  const drawerClaim = drawer?.claim;
  const showActions = (claim: string) => setDrawer(claim ? { claim } : null);
  const [referenceVersion, setReference] = useState('');
  const [target, setTarget] = useState(new URLSearchParams(location.search).get('batch') ?? '');
  const [auditClaim, setAuditClaim] = useState('');
  const [tools, toggle] = useState(false);
  const [showWork, show] = useState(false);
  const [work, setWork] = useState({ kind: 'ALL', hours: '0', page: '0' });
  const worklist = useQuery({
    queryKey: [...key, 'work', work],
    enabled: showWork,
    refetchInterval: 10000,
    queryFn: async () => {
      const res = await readEvidence('/api/local-work?' + new URLSearchParams(work));
      if (!res.ok) throw new Error();
      return WorkPage.parse(await res.json());
    },
  });
  const [empty, setEmpty] = useState(false);
  const [pages, setPages] = useState<string[]>([]);
  const before = pages.at(-1);
  function browse(next: string[]) {
    setTarget('');
    setPages(next);
    setRun('');
    select('');
    filter(defaults);
    if (!mutation.isPending) mutation.reset();
  }
  const [run, setRun] = useState('');
  const defaults = { owner: '', search: '', status: '', reason: '', age: '', employer: '' };
  const [filters, filter] = useState(defaults);
  const [selected, select] = useState(new URLSearchParams(location.search).get('claim') ?? '');
  const [trigger, change] = useState<'SETTLEMENT' | 'INITIATION'>('INITIATION');
  const query = useQuery({
    queryKey: [...key, before, target],
    ...immediateCommand,
    queryFn: async () => {
      const response = await readEvidence(
        '/api/local-runs' + (target ? '?batch=' + target : before ? '?before=' + before : ''),
        { cache: 'no-store' },
      );
      if (!response.ok) throw new Error();
      return LocalRuns.parse(await response.json());
    },
    refetchInterval: 3000,
  });
  const failure = useCommandFailure<LocalCommand>();
  const mutation = useMutation({
    ...immediateCommand,
    onError: failure.onError,
    // A delayed response must not dismiss a drawer opened after submission.
    onMutate: () => {
      failure.clear();
      return drawer;
    },
    mutationFn: async (command: LocalCommand) => {
      if (query.isError || session.isError)
        throw Error('Refresh the run and role before continuing.');
      if ('version' in command) select(command.id);
      const res = await postCommand(submitAction, 'local-runs', command);
      if (!res.ok) throw Error('Action unavailable. Review the refreshed status before retrying.');
    },
    onSuccess: (_, command, submittedDrawer) => {
      if (submittedDrawer?.claim === command.id)
        setDrawer((current) => current === submittedDrawer ? null : current);
      if (command.action === 'start') {
        setTarget('');
        setPages([]);
        toggle(false);
        setRun(command.id);
        filter(defaults);
        select('');
      }
    },
    onSettled: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: key }),
        client.invalidateQueries({ queryKey: ['operations'] }),
      ]),
  });
  const commandError = mutation.isPending
    ? failure.duringRefresh(mutation.variables)
    : mutation.error;
  const batch = run ? query.data?.find((r) => r.id === run) : query.data?.[0];
  const rows = [...(batch?.claims ?? [])].sort(
    (a, b) => scenarios.indexOf(a.scenario) - scenarios.indexOf(b.scenario),
  );
  const groups = Array.from(
    new Set(rows.flatMap((r) => (r.coverageLabel ? [r.coverageLabel] : []))),
  ).sort();
  const visible = rows.filter((row) => {
    const age = Date.now() - Date.parse(row.events[0]?.at ?? batch!.createdAt);
    return (
      (!filters.age || (filters.age === 'Under 24 hours' ? age < 86400000 : age >= 86400000)) &&
      (!filters.status || [row.claim, row.payment, row.remit].includes(filters.status)) &&
      (!filters.reason || row.reasons.includes(filters.reason)) &&
      (!filters.owner ||
        (filters.owner === 'ESCALATED'
          ? row.escalated
          : filters.owner === (row.owner ?? 'UNASSIGNED'))) &&
      (!groups.length || !filters.employer || filters.employer === row.coverageLabel) &&
      [
        row.id,
        row.receipt,
        row.scenario,
        readable(row.scenario),
        row.submission?.claimReference,
      ].some((v) => v?.toLowerCase().includes(filters.search.trim().toLowerCase()))
    );
  });
  const c = selected ? visible.find((r) => r.id === selected) : visible[0];
  // The drawer traps focus. Mount the command alert in one place, including during its exit.
  const alertInDrawer = !!batch?.ready && !!c && drawerClaim === c.id;
  const attempted = mutation.variables;
  const handoff = attempted?.action === 'flag_audit' && attempted.id === c?.id && c.approvalAuditIssue;
  const reviewNotice = handoff ? null : commandError instanceof UnconfirmedCommand && !query.isError && !session.isError &&
    c && attempted?.action === 'review_update' && confirmedReviewWrite(c, attempted)
    ? <p className="panel review-saved" role="status">{attempted.operation === 'ESCALATE'
        ? 'Escalation saved. ' + readable(attempted.owner) + ' now owns this review.'
        : 'Specialist note saved. The escalation remains open.'}</p>
    : commandError && <CommandAlert error={commandError} grouped={false} />;
  const assistance = useAssistance(false, c && [c.id, c.version, role].join('/'));
  const linesMatch = c && remittanceLinesAgree(c);
  const unmatchedBank = c?.events.find((e) => e.action === 'BANK_AUTHORIZATION_MISSING');
  const checks = batch && c ? localChecks(batch, c.id) : undefined;
  const checkPanel = useCheckPanel(c?.id + ':' + c?.version + ':' + role, () =>
    showActions(c?.id ?? ''),
  );
  const sourceHold = c?.referenceIssues?.includes('SUBMISSION_MISMATCH');
  const suggested = suggestedRoles([...(c?.referenceIssues ?? []), ...(c?.reasons ?? [])]);
  const pricingRecovery = c && needsPricingRecovery(c);
  const canAssist = c && (c.escalated ? ownsEscalation(role, c.owner) : allowed(role, 'approve'));
  const manualZero = !!c && needsZeroDecision(c);
  const followUpTeam = c && !manualZero && !c.escalated && c.claim === 'HELD'
    && returnedReferral(c.reasons, c.updates);
  // Identity and reference holds can appear after pricing without a new adjudication reason.
  const reviewException = c?.claim === 'REVIEW' &&
    (c.escalated || c.reasons.length > 0 || !!c.referenceIssues?.length);
  const showAssistance = !followUpTeam && !!canAssist && !pricingRecovery && !!c && (!manualZero || initialZeroReview(c)) &&
    (c.claim === 'HELD' || reviewException);
  const finance = role === 'finance' || role === 'sandbox';
  const operations = role === 'admin' || role === 'sandbox';
  const reviewerHold = c?.claim === 'HELD' && !c.escalated && !manualZero && !pricingRecovery && allowed(role, 'approve');
  const teamForm = c && !manualZero &&
    !pricingRecovery &&
    allowed(role, 'approve') &&
    !c.escalated &&
    ['REVIEW', 'HELD'].includes(c.claim) && (
      <form
        key={c.id + '/' + c.version}
        className="run-controls"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          const op = (e.nativeEvent as SubmitEvent).submitter?.getAttribute('value');
          if (op !== 'ASSIGN' && op !== 'NOTE' && op !== 'ESCALATE') return;
          const team = reviewTeams.find((v) => v === f.get('team')) ?? 'REVIEWER';
          const note = e.currentTarget.querySelector('input')!;
          if (
            (op === 'ESCALATE' && team === 'REVIEWER') ||
            (op === 'ASSIGN' && team === c.owner) ||
            note.value.trim().length < 3
          ) {
            note.setCustomValidity(
              note.value.trim().length < 3
                ? 'Enter at least three characters.'
                : op === 'ASSIGN'
                  ? 'Choose a different team.'
                  : 'Choose Benefits or Pricing to escalate.',
            );
            note.reportValidity();
            note.setCustomValidity('');
            return;
          }
          mutation.mutate({
            id: c.id,
            version: c.version,
            action: 'review_update',
            operation: op,
            owner: op === 'NOTE' ? c.owner! : team,
            note: String(f.get('note')).trim(),
          });
        }}
      >
        {role !== 'sandbox' ? <RoutingFields owner={c.owner} suggested={suggested}
          disabled={mutation.isPending || query.isError} /> : <>
        <p>
          Choose Benefits or Pricing and explain what needs investigation to escalate this claim.
        </p>
        {!!suggested.length && (
          <p>
            Suggested review · {suggested.join(' and ')}. Choose the team that should investigate
            first.
          </p>
        )}
        <label>
          Assign to role
          <select name="team" defaultValue={c.owner ?? 'REVIEWER'}>
            {reviewTeams.map((t) => (
              <option key={t} value={t}>
                {readable(t)}
              </option>
            ))}
          </select>
        </label>

        <label>
          Internal note · synthetic only, letters and punctuation
          <input
            required
            name="note"
            minLength={3}
            maxLength={240}
            pattern="[a-zA-Z .,!?'\x2D]{3,240}"
            placeholder="No patient details or IDs"
          />
        </label>
        <fieldset
          style={{ border: 0, padding: 0, minWidth: 0 }}
          disabled={mutation.isPending || query.isError}
          className="run-actions"
        >
          <button className="run-button" value="ASSIGN">
            Assign
          </button>

          {c.owner && (
            <button className="link" value="NOTE">
              Add note
            </button>
          )}
          <button className="link" value="ESCALATE">
            Escalate to selected specialist
          </button>
        </fieldset></>}
      </form>
    );
  useEffect(() => {
    if (!batch?.ready || !c) return;
    const url = '/runs?batch=' + batch.id + '&claim=' + c.id;
    if (location.pathname + location.search !== url)
      window.history.replaceState(window.history.state, '', url);
  }, [batch?.id, batch?.ready, c?.id]);
  const update = (field: keyof typeof defaults, value: string) => {
    filter({ ...filters, [field]: value });
    select('');
    if (!mutation.isPending) mutation.reset();
  };
  const controls: [keyof typeof defaults, string, string[]][] = [
    [
      'status',
      'Status',
      [...new Set([...rows.flatMap((r) => [r.claim, r.payment, r.remit]), filters.status])].filter(
        (s) => !!s && s !== 'NONE',
      ),
    ],
    ['reason', 'Hold or rejection', [...new Set(rows.flatMap((r) => r.reasons))]],
    ['owner', 'Owner', ['UNASSIGNED', 'ESCALATED', ...reviewTeams]],
    ['age', 'Age', ['Under 24 hours', '24 hours or more']],
  ];
  if (groups.length)
    controls.push([
      'employer',
      'Employer coverage',
      Array.from(new Set([...groups, ...(filters.employer ? [filters.employer] : [])])),
    ]);
  const mismatch = c?.payment === 'INITIATED' && c.events.some((e) => e.action === 'BANK_MISMATCH');
  const rejection = operations && c?.claim === 'REJECTED' && batch
    ? claimTasks(c, traceBlocked(batch, c.id), localLedgerHold(c, batch)).find(t => t.title === 'Review rejection')
    : undefined;
  const ledgerBlocked = !!batch && !ledgerMatches(batch);
  const balances = batch?.ledger?.balances;
  const holdReason = query.isError || session.isError ? 'the latest account data'
    : batch && (registerHoldReason(batch) ?? (!balances ? 'ledger availability' : null));
  const report = batch?.s3Demo ? exchangeReport(batch) : null;
  return (
    <main className="runs">
      {returnTo ? (
        <button className="link" onClick={() => navigate(-1)}>
          <Icon name="back" /> Back to {returnTo}
        </button>
      ) : (
        <Link className="link" to={back}>
          <Icon name="back" /> Review queue
        </Link>
      )}
      <div className="row case-heading">
        <h1>{c ? 'Claim review' : 'Local claims'}</h1>
        <div className="case-actions">
          <span>{paymentIntegrations ? 'Sandbox payments' : 'Test environment · No money moves'}</span>
          <button className="link" aria-expanded={tools} onClick={() => toggle(!tools)}>
            {tools ? 'Close tools' : 'Run tools'}
          </button>
        </div>
      </div>
      <div hidden={!tools}>
        <div className="case-bar">
          {target && (
            <button className="link" onClick={() => browse([])}>
              All runs
            </button>
          )}
          {before && (
            <button
              disabled={mutation.isPending}
              className="link"
              onClick={() => browse(pages.slice(0, -1))}
            >
              Newer runs
            </button>
          )}
          {before && query.data?.length === 0 && <span>No older runs</span>}
          {run && query.data && !batch && (
            <button className="link" onClick={() => browse([])}>
              Return to latest runs
            </button>
          )}
          {batch && (
            <label>
              Run
              <select
                value={batch.id}
                onChange={(e) => {
                  setRun(e.target.value);
                  filter(defaults);
                  select('');
                  if (!mutation.isPending) mutation.reset();
                }}
              >
                {query.data?.map((b) => (
                  <option value={b.id} key={b.id}>
                    {b.s3Demo ? 'S3 demo' : 'Local'} · {new Date(b.createdAt).toLocaleString()} ·{' '}
                    {b.id.slice(0, 6)}
                  </option>
                ))}
              </select>
            </label>
          )}
          {query.data?.length === 10 && (
            <button
              disabled={mutation.isPending}
              className="link"
              onClick={() => browse([...pages, query.data!.at(-1)!.id])}
            >
              Older runs
            </button>
          )}
        </div>
        {/* Preserve an opened alert panel while a deep-linked batch is loading. */}
        <AlertPanel
          key={batch?.id ?? (run || target)}
          batch={batch?.id}
          open={(id, claim) => {
            browse([]);
            setTarget(id);
            setRun(id);
            select(claim ?? '');
            show(false);
            toggle(false);
          }}
        />
        <section className="panel worklist">
          <button className="claim-button" aria-expanded={showWork} onClick={() => show(!showWork)}>
            {showWork ? 'Hide worklist' : 'Open worklist'} · All runs
          </button>
          {showWork && (
            <>
              <div className="run-controls">
                <label>
                  Needs attention
                  <select
                    value={work.kind}
                    onChange={(e) => setWork({ ...work, page: '0', kind: e.target.value })}
                  >
                    {['ALL', ...workKinds].map((k) => (
                      <option key={k} value={k}>
                        {readable(k)}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Age since intake
                  <select
                    value={work.hours}
                    onChange={(e) => setWork({ ...work, page: '0', hours: e.target.value })}
                  >
                    {['0', '1', '24', '48', '72'].map((h) => (
                      <option key={h} value={h}>
                        {h === '0' ? 'Any age' : h + '+ hours'}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              {work.kind === 'CONFIRM_835_REPLY' && (
                <p>Open the claim to compare the archived reply with its 835. An administrator records the result.</p>
              )}
              {work.kind === 'APPROVAL_AUDIT_CONFLICT' && (
                <p>{notes.APPROVAL_AUDIT_CONFLICT![2]}</p>
              )}
              {work.kind === 'BANK_HISTORY_CONFLICT' && <p>{notes.BANK_HISTORY_CONFLICT![2]}</p>}
              {work.kind === 'SERVICE_REVIEW_REQUIRED' && <p>Operations should compare the 837 and approved pricing before recording a correction.</p>}
              {work.kind === 'SERVICE_CORRECTION_PENDING' && <p>Operations has reviewed these services. Keep reconciliation on hold until the correction is verified.</p>}
              {work.kind === 'SERVICE_AUDIT_REQUIRED' && <p>Operations should verify the prior review against the claim audit trail.</p>}
              {work.kind === 'REMITTANCE_MISMATCH' && <p>{notes.REMITTANCE_MISMATCH![2]}</p>}
              {work.kind === 'COMPARISON_UNVERIFIED' && <p>{notes.COMPARISON_UNVERIFIED![2]}</p>}
              {work.kind === 'DUPLICATE_EVIDENCE_MISMATCH' && (
                <p>{notes.DUPLICATE_EVIDENCE_MISMATCH![2]}</p>
              )}
              {work.kind === 'SUBMISSION_MISMATCH' && <p>{notes.SUBMISSION_MISMATCH![2]}</p>}
              {work.kind === 'PATIENT_LINK_MISMATCH' && <p>{notes.PATIENT_LINK_MISMATCH![2]}</p>}
              {work.kind === 'ACKNOWLEDGMENT_MISMATCH' && (
                <p>{notes.ACKNOWLEDGMENT_MISMATCH![2]}</p>
              )}
              {work.kind === 'SCHEDULE_MISMATCH' && (
                <p>Ask Pricing to verify the original schedule and rates before retrying.</p>
              )}
              {work.kind === 'ROSTER_MISMATCH' && (
                <p>Ask Benefits to verify the roster for the service dates before retrying.</p>
              )}
              {work.kind === 'REFERENCE_MISMATCH' && (
                <p>Ask an administrator to check the saved reference version before retrying.</p>
              )}
              {worklist.isError ? (
                <p role="alert">
                  Worklist unavailable.{' '}
                  <button className="claim-button" onClick={() => worklist.refetch()}>
                    Retry
                  </button>
                </p>
              ) : worklist.data ? (
                <>
                  <small>{worklist.data.total} matching items · Oldest first</small>
                  {worklist.data.items.map((item) => (
                    <button
                      className="work-item"
                      disabled={mutation.isPending}
                      key={item.claim ?? item.batch}
                      onClick={() => {
                        if (item.claim && serviceWorkKinds.some(kind => item.flags.includes(kind)) &&
                            Object.hasOwn(serviceLabels, work.kind)) {
                          navigate('/operations?tab=Exceptions&run=' + item.batch + '&claim=' + item.claim);
                          return;
                        }
                        browse([]);
                        setTarget(item.batch);
                        setRun(item.batch);
                        select(item.claim ?? '');
                        show(false);
                        toggle(false);
                      }}
                    >
                      <span>
                        <b>{item.scenario ? readable(item.scenario) : 'Stopped run'}</b>
                        <small>
                          Run {item.batch.slice(0, 6)} · {new Date(item.since).toLocaleString()}
                        </small>
                      </span>
                      <span>{item.flags.map(flag => flag === 'PATIENT_LINK_MISMATCH'
                        ? 'Operations · ' + patientLinkSummary(item) : readable(flag)).join(' · ')}</span>
                      <strong>Open →</strong>
                    </button>
                  ))}
                  {!worklist.data.items.length && <p>No items on this page.</p>}
                  <div className="run-actions">
                    {[-1, 1].map((n) => (
                      <button
                        key={n}
                        className="claim-button"
                        disabled={
                          n < 0
                            ? work.page === '0'
                            : (Number(work.page) + 1) * 10 >= worklist.data!.total
                        }
                        onClick={() => setWork({ ...work, page: String(Number(work.page) + n) })}
                      >
                        {n < 0 ? 'Previous' : 'Next'} page
                      </button>
                    ))}
                  </div>
                </>
              ) : (
                <p role="status">Loading worklist…</p>
              )}
            </>
          )}
        </section>
        <References value={referenceVersion} choose={setReference} />
        <section className="panel run-controls">
          <label>
            New run · send 835
            <select
              value={trigger}
              onChange={(e) =>
                change(e.target.value === 'SETTLEMENT' ? 'SETTLEMENT' : 'INITIATION')
              }
            >
              <option value="INITIATION">At initiation</option>
              <option value="SETTLEMENT">At settlement</option>
            </select>
          </label>
          <label>
            New run · balance
            <select
              value={empty ? 'empty' : 'full'}
              onChange={(e) => setEmpty(e.target.value === 'empty')}
            >
              <option value="full">$5,000</option>
              <option value="empty">$0 · test shortfall</option>
            </select>
          </label>
          <button
            className="run-button"
            disabled={
              !query.data ||
              query.isError ||
              mutation.isPending ||
              (batch?.ready === false && !batch.problem)
            }
            onClick={() =>
              mutation.mutate({
                action: 'start',
                id: crypto.randomUUID(),
                empty,
                trigger,
                ...(referenceVersion ? { referenceVersion } : {}),
              })
            }
          >
            Start local run
          </button>
        </section>
      </div>
      {query.data?.length === 0 && !before && (
        <p className="panel empty">
          {target
            ? 'Run unavailable. Select All runs to continue.'
            : 'Open Run tools to start a local run.'}
        </p>
      )}
      {query.isPending && <p role="status">Loading local claims…</p>}
      {query.isError && (
        <p role="alert">
          Local database unavailable. Actions are paused until the run refreshes.{' '}
          <button className="link" onClick={() => query.refetch()}>
            Retry
          </button>
        </p>
      )}
      {!alertInDrawer && reviewNotice}
      {batch?.replayIssue && <ReplayWarning issue={batch.replayIssue} />}
      {tools && batch?.referenceVersion && !batch.replayIssue && (
        <p>
          Run pinned to synthetic version <b>{batch.referenceVersion}</b>
        </p>
      )}
      {batch?.s3Demo &&
        !tools &&
        (!batch.exchangeTick || Date.now() - Date.parse(batch.exchangeTick) > 90000) && (
          <p role="status">Exchange paused. Open Run tools for connection details.</p>
        )}
      {batch?.s3Demo && tools && (
        <section className="panel run-detail">
          <h2>S3 demo · {batch.id.slice(0, 6)}</h2>
          <p>
            Test exchange · {batch.objects.filter((o) => o.verified).length} of{' '}
            {batch.objects.length} objects verified ·{' '}
            {batch.exchangeTick
              ? 'Worker last seen ' + new Date(batch.exchangeTick).toLocaleString()
              : 'Waiting for worker'}
          </p>
          {(!batch.exchangeTick || Date.now() - Date.parse(batch.exchangeTick) > 90000) && (
            <aside>
              Demo worker offline or waiting. Resume this run to process new transfers.
              <code>npm run s3:worker -- --resume {batch.id}</code>
            </aside>
          )}
          <details>
            <summary>Exchange evidence</summary>
            {report && (
              <>
                <p>
                  Paid {money(report.paidCents)} · Reconciled {money(report.reconciledCents)} ·{' '}
                  {report.issues.length
                    ? report.issues.map(readable).join(' · ')
                    : 'Recorded checks passed'}
                </p>
                <a
                  className="link"
                  download={'synthetic-' + report.batch + '.json'}
                  href={
                    'data:application/json;charset=utf-8,' +
                    encodeURIComponent(JSON.stringify(report, null, 2))
                  }
                >
                  Download synthetic report
                </a>
              </>
            )}
            <small>Run · {batch.id}</small>
            {batch.objects
              .slice()
              .sort((a, b) => a.key.localeCompare(b.key))
              .map((o) => (
                <p key={o.key}>
                  {o.verified ? 'Verified' : 'Pending'} · {o.key}
                  <small>SHA-256 · {o.sha256}</small>
                </p>
              ))}
          </details>
        </section>
      )}
      {batch?.problem && (
        <div role="alert" className="panel run-detail">
          <h3>Run stopped · {readable(batch.problem)}</h3>
          <p>
            {batch.failureStage
              ? recovery[batch.failureStage]
              : 'Check storage and worker health before retrying.'}
          </p>
          <p>
            {batch.claims.length} of {batch.expectedClaims} submissions linked. Retry after
            resolving the issue. Original files stay unchanged.
          </p>
          <div className="run-actions">
            {session.data && !session.isError && ['admin', 'observer', 'sandbox'].includes(role) && (
              <Link className="claim-button" to={'/operations?tab=Audit&run=' + batch.id}>
                Review run audit
              </Link>
            )}
            <button
              className="run-button"
              disabled={mutation.isPending || query.isError || !allowed(role, 'retry')}
              onClick={() => mutation.mutate({ action: 'retry', id: batch.id })}
            >
              Retry run
            </button>
          </div>
        </div>
      )}
      {batch && !batch.ready && !batch.problem && (
        <p role="status">
          Worker processing · {rows.length} of {batch.expectedClaims} receipts linked. Waiting for
          validation and pricing.
        </p>
      )}
      {batch && batch.ready && (
        <>
          <div hidden={!tools}>
            <Register
              key={batch.id}
              batch={batch}
              active={tools && !query.isError && !session.isError}
              refresh={() => void query.refetch()}
              open={(id) => {
                filter(defaults);
                select(id);
                if (!mutation.isPending) mutation.reset();
                requestAnimationFrame(() =>
                  document.querySelector('.run-layout')?.scrollIntoView(),
                );
              }}
            />
            {holdReason || !balances ? (
              <div className="run-bank" role="alert">
                Bank totals paused · Verify {holdReason}.
              </div>
            ) : (
              <section className="run-bank" aria-label="Test funding account">
                <header className="funding-parties">
                  <div>Funded by<b>{localFundingExample.employer}</b></div>
                  <div>Administered by<b>{localFundingExample.administrator}</b></div>
                  <div>Test payee<b>{localFundingExample.payee}</b></div>
                </header>
                <div>
                  Local bank<b>Simulated</b>
                </div>
                <div>
                  Available<b>{money(balances.available)}</b>
                </div>
                <div>
                  Reserved<b>{money(balances.reserved)}</b>
                </div>
                <div>
                  Net paid<b>{money(balances.netPaid)}</b>
                </div>
                <div>
                  Returned<b>{money(balances.returned)}</b>
                </div>
                <div>
                  835 timing<b>{readable(batch.trigger)}</b>
                </div>
              </section>
            )}
          </div>
          <details className="case-picker panel" ref={picker}>
            <summary>
              <strong>
                {c ? readable(c.scenario) : 'Choose claim'}{' '}
                {c && '· ' + c.id.slice(0, 8).toUpperCase()}
              </strong>
              <span>Submissions · {visible.length}</span>
            </summary>
            <section aria-label="Filter submissions" className="panel run-controls run-filters">
              <label>
                Search
                <input
                  type="search"
                  placeholder="Claim, receipt or trace"
                  value={filters.search}
                  onChange={(e) => update('search', e.target.value)}
                />
              </label>
              {controls.map(([field, title, values]) => (
                <label key={field}>
                  {title}
                  <select value={filters[field]} onChange={(e) => update(field, e.target.value)}>
                    <option value="">All</option>
                    {values.map((v) => (
                      <option key={v} value={v}>
                        {field === 'employer' ? v : readable(v)}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
              <button
                className="link"
                onClick={() => {
                  filter(defaults);
                  select('');
                }}
              >
                Clear filters
              </button>
            </section>
            <section className="run-list">
              {visible.map((r) => (
                <button
                  key={r.id}
                  aria-pressed={c?.id === r.id}
                  onClick={() => {
                    select(r.id);
                    if (picker.current) picker.current.open = false;
                    if (!mutation.isPending) mutation.reset();
                  }}
                >
                  <span>{readable(r.scenario)}</span>
                  <small>
                    {readable(
                      r.events.some((e) => e.action === 'PAYMENT_RETURNED')
                        ? 'RETURNED'
                        : r.payment !== 'NONE'
                          ? r.payment
                          : r.claim,
                    )}
                  </small>
                </button>
              ))}
            </section>
          </details>
          <div className="run-layout flow-layout">
            {c && <JourneySteps claim={c} batch={batch} />}
            {!c ? (
              <section className="panel run-detail" role="status">
                {visible.length
                  ? 'Selection changed. Choose a submission.'
                  : 'No matching submissions.'}
              </section>
            ) : (
              <section key={c.id} className="panel run-detail flow-detail">
                <div className="claim-summary">
                  <section aria-label="Claim responsibilities">
                    <JourneyHeader claim={c} batch={batch}>
                      {session.isError && (
                        <p role="alert">Role unavailable. Claim actions are paused.</p>
                      )}
                      {session.data && !session.isError && (
                        <TaskPanel handoff={c.exchangeReferrals && !batch.s3Demo && (role==='admin' || role==='sandbox') ? {
                          submit:cmd=>mutation.mutate(cmd),
                          pending:mutation.isPending || query.isError || session.isError,
                          failed:attempted?.action==='refer_exchange' && attempted.id===c.id && !!commandError,
                        } : undefined} inspect={() => setAuditClaim(c.id)} paymentIntegrations={paymentIntegrations} claim={c} batch={batch} role={role} currentStep={journey(c, batch).title} />
                      )}
                    </JourneyHeader>
                    {c.claim === 'APPROVED' && (finance || role === 'admin') &&
                      <LedgerPreview connected={!!paymentIntegrations && role === 'finance' && !batch.s3Demo} batch={batch} claim={c} blocked={!!holdReason || traceBlocked(batch,c.id)} />}
                  </section>
                </div>
                <button
                  type="button"
                  aria-haspopup="dialog"
                  aria-expanded={drawerClaim === c.id}
                  className="claim-button primary local-launch"
                  onClick={() => showActions(c.id)}
                >
                  Claim actions
                </button>
                <WorkflowPanel
                  local
                  open={drawerClaim === c.id}
                  setOpen={(open) => showActions(open ? c.id : '')}
                  evidence={checks && checkPanel.detail(checks)}
                  clearCheck={checkPanel.clear}
                  context={readable(c.scenario) + ' · ' + c.id.slice(0, 8)}
                  title={journey(c, batch).title}
                  role={readable(role)}
                  revision={c.version}
                  notice={
                    reviewNotice && alertInDrawer ? (
                      reviewNotice
                    ) : query.isError || session.isError ? (
                      <p role="alert">Refresh the claim and role before continuing.</p>
                    ) : null
                  }
                >
                  <ClaimFinance
                    enabled={!!paymentIntegrations}
                    role={role} batch={batch} claim={c}
                    blocked={query.isError || session.isError || ledgerBlocked || traceBlocked(batch,c.id)}
                    can={action => !mutation.isPending && allowed(role,action)}
                    send={input => mutation.mutate(input)}
                  >
                  <div
                    role="region"
                    aria-label="Claim actions"
                    className={'next-step ' + (c.approvalAuditIssue || traceBlocked(batch,c.id) || rejection ? 'audit-step' : journey(c, batch).paused ? 'caution' : '')}
                  >
                    <LedgerFindings gaps={ledgerGaps(batch.ledger, c.id)} />
                    {c.approvalAuditIssue ? <ApprovalReview batch={batch.id}
                      key={[c.id, c.version, role, c.auditReferredAt, approvalRoute(c)?.audit].join('/')}
                      route={c.exchangeReferrals && !batch.s3Demo && (role==='admin' || role==='sandbox')
                        ? stage=>mutation.mutate({id:c.id,receipt:c.receipt,version:c.version,action:'refer_exchange',
                            stage,issue:'APPROVAL',confirmed:true,document:null,previous:approvalRoute(c)?.audit??null})
                        : undefined}
                      claim={c} role={role} inspect={() => setAuditClaim(c.id)}
                      disabled={mutation.isPending || query.isError || session.isError}
                      assisted={assistance.enabled && !batch.s3Demo}
                      error={handoff ? commandError : undefined}
                      refresh={async () => {
                        const result = await query.refetch();
                        if (handoff && result.isSuccess) mutation.reset();
                        return result.isSuccess;
                      }}
                      flag={() => mutation.mutate({ id: c.id, version: c.version, action: 'flag_audit', confirmed: true })}
                    /> : <LocalGuidance
                      key={[
                        c.id,
                        c.version,
                        role,
                        c.referenceIssues?.join(),
                        c.patientLinkProblems?.join(),
                        c.acknowledgmentIssue,
                        c.bankIssue,
                        c.approvalAuditIssue,
                        c.payment,
                        c.responseIssue,
                        c.reasons.join(),
                        c.owner,
                        c.escalated,
                        c.duplicateOf,
                        c.personId,
                        c.claim,
                        c.submission?.source.sha256,
                        JSON.stringify(c.submission?.lines),
                        JSON.stringify(c.updates),
                        c.documents.map((d) => [d.id, d.sent, d.failed].join()).join(),
                        JSON.stringify(c.review),
                      ].join('-')}
                      manualZero={!!manualZero}
                      guidedZero={manualZero && !showAssistance && !!canAssist && assistance.enabled}
                      enabled={showAssistance && assistance.enabled}
                      continueManually={assistance.continueManually}
                      refreshClaim={async () => {
                        const result = await query.refetch({ throwOnError: true });
                        return result.data?.find(run => run.id === batch.id)?.claims.find(row => row.id === c.id);
                      }}
                      claim={c}
                      earlier={rows.find((r) => r.id === c.duplicateOf)}
                      role={role}
                      disabled={mutation.isPending || query.isError || session.isError}
                      submit={(command) => mutation.mutate(command)}
                      batch={batch.id}
                    >
                      {followUpTeam && allowed(role, 'approve') ? (
                        <section className="zero-finding" aria-label="Specialist follow-up">
                          <strong>Claims Review · Check the returned finding</strong>
                          <p>{followUpTeam === 'BENEFITS'
                            ? c.reasons.includes('PROVIDER_NOT_ON_LIST')
                              ? 'Compare the dated provider roster with the billing provider on the 837.'
                              : 'Compare dated enrollment with each service date.'
                            : c.reasons.includes('BALANCE_ERROR')
                              ? 'Compare the billed amount with the payment and adjustments on each line.'
                              : 'Check the signed schedule for the service, modifiers and effective dates.'}</p>
                          <span>Use the exception to compare updated references. If evidence is missing, keep the hold and record what you need in manual review.</span>
                        </section>
                      ) : manualZero ? (!c.escalated && <ZeroPayment claim={c} batch={batch} role={role}
                        disabled={mutation.isPending || query.isError || session.isError}
                        submit={command => mutation.mutate(command)} />) : role !== 'sandbox' ? (
                        !c.escalated && <RoleStep claim={c} batch={batch} role={role} fallback={journey(c, batch).next} />
                      ) : <>
                      <strong>
                        {pricingRecovery
                          ? assistance.enabled ? 'Operations · Technical hold' : 'Operations · Pricing recovery'
                          : journey(c, batch).finished ? 'Complete' : 'What happens next'}
                      </strong>
                      <p>{journey(c, batch).next}</p>
                      {pricingRecovery && assistance.enabled && (
                        <p>The failure is technical. No pricing result is available for a specialist to verify.</p>
                      )}
                      </>}
                    </LocalGuidance>}
                    {!reviewerHold && (showAssistance || (manualZero && canAssist)) && assistance.control}
                    {!holdReason && balances && c.payment === 'NONE' && c.claim === 'APPROVED' && (
                      <p>
                        Available funds · <b>{money(balances.available)}</b>
                      </p>
                    )}
                    {!manualZero && c.reasons.length > 0 && (
                      <aside>
                        {c.reasons.map((r) => (
                          <div key={r}>
                            <strong>{reasonLabel(r)}</strong> · {notes[r]?.[1] ?? readable(r)}
                            {r !== c.reasons[0] && notes[r] && <p>{notes[r][2]}</p>}
                          </div>
                        ))}
                        <p>
                          {c.claim === 'REJECTED'
                            ? 'Stopped before the pricing queue.'
                            : 'Payment is blocked pending review.'}
                        </p>
                      </aside>
                    )}
                    {c.payment === 'AWAITING_FUNDS' && (
                      <aside>
                        {batch.funded
                          ? 'Funds added. Recheck the balance before payout.'
                          : 'Insufficient funds. No money reserved or sent.'}
                      </aside>
                    )}
                    {c.remit === 'REJECTED' && (
                      <aside>
                        Response rejected. Reconciliation is blocked. Preserve the published file
                        for investigation.
                      </aside>
                    )}
                    {c.bankDispatch && (
                      <aside className="dispatch-status">
                        <strong>
                          {c.bankDispatch.state === 'PENDING'
                            ? 'Bank confirmation pending'
                            : c.bankDispatch.state === 'REJECTED'
                              ? payoutReview(c)
                                ? 'Rejection reviewed · Funds on hold'
                                : 'Bank payout rejected'
                              : 'Bank accepted the instruction'}
                        </strong>
                        <p>Authorized {new Date(c.bankDispatch.authorizedAt).toLocaleString()}</p>
                        {sourceHold && (
                          <p role="alert">
                            Operations must verify the original 837 before Finance can continue.
                            Do not submit another payout.
                          </p>
                        )}
                        {c.bankDispatch.state === 'PENDING' ? (
                          !sourceHold && <p>Check the existing instruction only. No second payout will be sent.</p>
                        ) : (
                          <p>Bank reference · {c.bankDispatch.reference}</p>
                        )}
                        {c.bankDispatch.state === 'REJECTED' && (
                          <>
                            <p>
                              {payoutReview(c)
                                ? 'Finance recorded the rejection review.'
                                : sourceHold ? 'Payout review paused.'
                                : 'Finance must compare the rejection with the original instruction.'}{' '}
                              Funds remain reserved. No payout or 835 was issued.
                            </p>
                            {role === 'finance' &&
                              c.bankDispatch.rejectedAt &&
                              !c.bankIssue &&
                              !c.referenceIssues?.length &&
                              !payoutReview(c) &&
                              c.payment === 'RESERVED' &&
                              c.remit === 'NONE' &&
                              !!c.review?.total && (
                                <>
                                  <p>
                                    Rejected {new Date(c.bankDispatch.rejectedAt).toLocaleString()}{' '}
                                    · Reserved {money(c.review.total)}
                                  </p>
                                  <button
                                    className="run-button"
                                    disabled={
                                      traceBlocked(batch, c.id) ||
                                      mutation.isPending ||
                                      query.isError
                                    }
                                    onClick={() => {
                                      if (c.bankDispatch?.state !== 'REJECTED' || !c.review?.total)
                                        return;
                                      if (
                                        window.confirm(
                                          'Confirm you compared the rejected bank reference and reserved amount with the original instruction. Funds will stay on hold.',
                                        )
                                      )
                                        mutation.mutate({
                                          action: 'review_payout',
                                          id: c.id,
                                          version: c.version,
                                          bankReference: c.bankDispatch.reference,
                                          amount: c.review.total,
                                        });
                                    }}
                                  >
                                    Record payout review
                                  </button>
                                </>
                              )}
                          </>
                        )}
                        {!sourceHold && c.bankDispatch.state === 'ACCEPTED' && c.payment === 'INITIATED' && (
                          <p>Settlement still needs bank confirmation.</p>
                        )}
                      </aside>
                    )}
                    {c.bankIssue && (!c.approvalAuditIssue || unmatchedBank) && (
                      <aside role="alert">
                        {unmatchedBank ? (
                          <>
                            <strong>Bank instruction found without local authorization</strong>
                            <p>
                              Finance must compare the original authorization and bank statement.
                              Keep funds reserved and do not repeat the payout.
                            </p>
                            <p>Bank reference · {unmatchedBank.evidence_ref}</p>
                          </>
                        ) : (
                          'Check bank history. Ask Finance to compare the original bank statement, amount and return reference with the payment history before continuing.'
                        )}
                      </aside>
                    )}
                    {mismatch && (
                      <aside>
                        Bank amount differs from the approved payment. Settlement and reconciliation
                        require a corrected confirmation.
                      </aside>
                    )}
                    {finance && c.approvalAuditIssue && !handoffOnly(c) && traceBlocked(batch,c.id) && (
                      <Link className="claim-button" to={'/operations?tab=Payments&run='+batch.id+'#reservation-checks'}>
                        Review batch evidence
                      </Link>
                    )}
                    {(finance || role==='admin') && !c.approvalAuditIssue && traceBlocked(batch,c.id) && (
                      <ReservationReview key={[c.id,c.version,role,exchangeReview(c,'Verify reservation evidence')?.current?.audit].join('/')}
                        batch={batch} claim={c} role={role} disabled={mutation.isPending || query.isError || session.isError}
                        submit={cmd=>mutation.mutate(cmd)} />
                    )}
                    {finance && !handoffOnly(c) && ledgerBlocked && c.claim === 'APPROVED' && !traceBlocked(batch, c.id) && (
                      <Link className="claim-button" to={'/operations?tab=Payments&run=' + batch.id}>
                        Review run ledger
                      </Link>
                    )}
                    <div className="run-actions">
                      {role === 'sandbox' && !ledgerBlocked && !c.acknowledgmentIssue &&
                        !c.referenceIssues?.length &&
                        !c.bankIssue &&
                        !c.bankDispatch &&
                        allowed(role, 'settle') &&
                        c.payment === 'INITIATED' &&
                        !mismatch && (
                          <button
                            className="link"
                            disabled={
                              traceBlocked(batch, c.id) || mutation.isPending || query.isError
                            }
                            onClick={() =>
                              mutation.mutate({
                                action: 'settle',
                                id: c.id,
                                version: c.version,
                                bankReference: crypto.randomUUID(),
                                confirmedCents: c.review!.total! - 1,
                              })
                            }
                          >
                            Simulate one cent short
                          </button>
                        )}
                      {c.documents.some((d) => d.requested) && (
                        <aside role="status">
                          {c.documents.some((d) => d.responseFailed)
                            ? 'Response verification failed. Check the demo worker. Reconciliation remains blocked.'
                            : 'Waiting for the S3 demo worker to archive and verify the response.'}
                        </aside>
                      )}
                      {!c.acknowledgmentIssue &&
                        !c.referenceIssues?.length &&
                        !c.responseIssue &&
                        allowed(role, 'acknowledge') &&
                        (!c.pendingReply || (signedAdmin && role === 'admin')) &&
                        c.remit === 'SENT' &&
                        c.documents
                          .filter((d) => d.kind === '835' && d.sent && !d.requested)
                          .map((doc) => (
                            <div key={doc.id} className="run-actions reply-options">
                              <ReplyChoice key={c.version} pending={c.pendingReply?.response} sandbox={role === 'sandbox'}>
                                {response => (
                                  <button
                                    key={response}
                                    className="run-button"
                                    disabled={
                                      traceBlocked(batch, c.id) ||
                                      mutation.isPending ||
                                      query.isError
                                    }
                                    onClick={() => {
                                      if (
                                        response !== '999_ACCEPTED' &&
                                        !window.confirm(
                                          'Record a rejection? This blocks reconciliation for this synthetic submission.',
                                        )
                                      )
                                        return;
                                      mutation.mutate({
                                        action: 'acknowledge',
                                        id: c.id,
                                        version: c.version,
                                        documentId: doc.id,
                                        ...(c.pendingReply && { receiptId: c.pendingReply.receiptId }),
                                        response,
                                      });
                                    }}
                                  >
                                    {c.pendingReply
                                      ? 'Record ' + response.replace('_', ' ').toLowerCase().replace('ta1', 'TA1')
                                      : response === '999_ACCEPTED'
                                      ? 'Simulate matching 999'
                                      : 'Reject with ' + response.split('_')[0]}
                                  </button>
                                )}
                              </ReplyChoice>
                            </div>
                          ))}
                      {options(c, batch.funded, ledgerBlocked)
                        .filter(([action]) => allowed(role, action))
                        .map(([action, label]) =>
                          action === 'resolve' && comparisonWarning(c) ? (
                            <div key={action} className="duplicate-review" role="status">
                              <strong>{c.comparisonIssue ? 'Verify comparison history' : 'Earlier claim changed'}</strong>
                              <p>{comparisonWarning(c)}</p>
                              {c.reassessmentPending && canComparePrior(c, role) && (
                                <Link className="claim-button" to={'/operations?tab=Exceptions&claim=' + c.id + '&evidence=comparison'}>
                                  Review changes
                                </Link>
                              )}
                            </div>
                          ) : action === 'resolve' ? (
                            <ConfirmEncounter
                              key={c.id + c.version}
                              disabled={
                                traceBlocked(batch, c.id) || mutation.isPending || query.isError
                              }
                              onConfirm={() =>
                                mutation.mutate({ id: c.id, version: c.version, action })
                              }
                            />
                          ) : (
                            <button
                              className="run-button"
                              key={action}
                              disabled={
                                traceBlocked(batch, c.id) || mutation.isPending || query.isError
                              }
                              onClick={() =>
                                mutation.mutate(
                                  action === 'settle'
                                    ? {
                                        action,
                                        id: c.id,
                                        version: c.version,
                                        bankReference:
                                          c.bankDispatch?.state === 'ACCEPTED'
                                            ? c.bankDispatch.reference
                                            : crypto.randomUUID(),
                                        confirmedCents: c.review!.total!,
                                      }
                                    : action === 'initiate' && c.bankDispatch
                                      ? { id: c.id, version: c.version, action, lookupOnly: true }
                                      : { id: c.id, version: c.version, action },
                                )
                              }
                            >
                              {action === 'settle' && mismatch
                                ? 'Confirm corrected settlement'
                                : label}
                            </button>
                          ),
                        )}
                    </div>
                    {rejection ? (
                      <RecoveryOptions key={[c.id, c.version, role].join('/')} claim={c} role={role}
                        task={rejection} owner={rejection.operationsReferral ? "Operations" : "Integration"}
                        handoff={c.exchangeReferrals && !batch.s3Demo && (role==='admin' || role==='sandbox') ? {
                          submit:cmd=>mutation.mutate(cmd),
                          pending:mutation.isPending || query.isError || session.isError,
                          failed:attempted?.action==='refer_exchange' && attempted.id===c.id && !!commandError,
                        } : undefined}
                        review={{href:'/operations?tab=Exceptions&run=' + batch.id + '&claim=' + c.id,
                          assisted: assistance.enabled && !batch.s3Demo && !query.isError && !session.isError}} />
                    ) : ((pricingRecovery && operations && !manualZero && c.claim === 'HELD' && !c.escalated) ||
                      (c.responseIssue ? (remittanceTeam(c.responseProblem, c.missingAcceptance) === 'Finance' ? finance : operations)
                        : operations && c.remit === 'REJECTED')) && (
                      <Link
                        className="claim-button"
                        to={'/operations?tab=Exceptions&run=' + batch.id + '&claim=' + c.id}
                      >
                        {c.responseIssue ? 'Review 835 evidence' : c.remit === 'REJECTED' ? 'Review 835 rejection' : 'Review exception'}
                      </Link>
                    )}
                    {c.events.some((e) => e.action === 'PAYMENT_RETURNED') ? (
                      <>
                        <strong>
                          {c.bankIssue
                            ? c.approvalAuditIssue
                              ? 'Check the approval audit before reviewing this return.'
                              : 'Check bank history before reviewing this return.'
                            : c.events.some((e) => e.action === 'RETURN_REVIEWED')
                              ? 'Return reviewed · Unpaid. Finance follow-up remains open.'
                              : 'Bank returned this payment. Finance review required.'}
                        </strong>
                        {finance && <Link className="claim-button"
                          to={'/operations?tab=Payments&run=' + batch.id + '&claim=' + c.id}>
                          View payments
                        </Link>}
                      </>
                    ) : (
                      !c.responseIssue &&
                      !c.acknowledgmentIssue &&
                      !c.approvalAuditIssue && c.payment === 'RECONCILED' && (
                        <strong>Settlement and remittance matched.</strong>
                      )
                    )}

                    {!manualZero && !pricingRecovery && (followUpTeam || !assistance.enabled) &&
                      allowed(role, 'approve') && !c.escalated && ['HELD', 'REVIEW'].includes(c.claim) && (
                      <ManualReview exception={reviewerHold} key={c.id + ':' + c.version} expanded={assistance.continuing}>
                        {teamForm || <p>A reviewer must assign or escalate this claim. You can inspect the evidence below.</p>}
                      </ManualReview>
                    )}
                    {reviewerHold && ((showAssistance && assistance.control) || c.scenario !== 'possible-duplicate') && (
                      <details className="review-options" key={[c.id, c.version, role].join('/')}>
                        <summary>Review options</summary>
                        <div>
                          {showAssistance && assistance.control}
                          {c.scenario !== 'possible-duplicate' && (
                            <Link className="claim-button" to={'/operations?tab=Exceptions&run=' + batch.id + '&claim=' + c.id}>
                              Open exception records
                            </Link>
                          )}
                        </div>
                      </details>
                    )}
                  </div>
                  </ClaimFinance>
                </WorkflowPanel>
                <div className="claim-record">
                  <section className="claim-evidence" aria-label="Claim evidence">
                    <div className="evidence-heading">
                      <h3>Claim evidence</h3>
                    </div>
                    <LocalDuplicate claim={c} rows={rows} />
                    <EvidenceGrid>
                      {checks && checkPanel.rows(checks, c.submission && !receiptOnHold(c) && (
                        <ClaimAnalysis key={c.id} receipt={c.receipt} claimId={c.id}
                          reference={c.submission.claimReference} />
                      ))}
                      <EvidenceCard
                        kind="identity"
                        title="Patient and coverage"
                        finding={
                          c.referenceIssues?.includes('PATIENT_LINK_MISMATCH')
                            ? patientLinkSummary(c)
                            : !c.personId
                            ? 'Claims identity unavailable'
                            : c.coverageLabel
                              ? c.coverageLabel === 'No coverage'
                                ? 'No matching enrollment'
                                : 'Employer · ' + c.coverageLabel
                              : 'Claims patient linked'
                        }
                      >
                        {c.referenceIssues?.includes('PATIENT_LINK_MISMATCH') ? (
                          <PatientLinkEvidence claim={c} />
                        ) : c.personId ? (
                          <>
                            {c.coverageLabel && (
                              <p>Simulated employer coverage · {c.coverageLabel}</p>
                            )}
                            <p>Claims patient ID · {c.personId}</p>
                            <p>Claim ID · {c.id}</p>
                            <p>Organization unassigned · MPI not linked</p>
                            <p>
                              {batch.claims.filter((other) => other.personId === c.personId).length}{' '}
                              submission(s) for this person in this run.
                            </p>
                            {canComparePrior(c, role) && (
                              <PriorClaims key={c.id + '/' + c.version} claim={c}
                                disabled={mutation.isPending || query.isError || session.isError}
                                send={(command) => mutation.mutate(command)} />
                            )}
                            {allowed(role, 'register_employer') && (
                              <PatientHistoryLink claimId={c.id} />
                            )}
                          </>
                        ) : (
                          <p>No verified synthetic person identifier was available at intake.</p>
                        )}
                      </EvidenceCard>
                      {c.review && (
                        <EvidenceCard
                          kind="rates"
                          title="Eligibility and rates"
                          finding={
                            c.referenceIssues?.length
                              ? 'Verification paused'
                              : !c.review.eligible
                                ? 'Coverage or provider check failed'
                                : c.review.total === null
                                  ? 'Pricing incomplete'
                                  : money(c.review.total) + ' calculated · Synthetic rates'
                          }
                        >
                          {c.referenceIssues?.length ? (
                            <p>
                              Recorded results only. Resolve the verification issue before using
                              them.
                            </p>
                          ) : null}
                          <ServiceEvidence claim={c} />
                          {c.payment !== 'NONE' && <p>Bank trace · {c.id}</p>}
                        </EvidenceCard>
                      )}
                    </EvidenceGrid>
                  </section>
                  {c.review && (
                    <>
                      <h3>Service breakdown</h3>
                      <p>
                        {c.referenceIssues?.length
                          ? 'Verification paused · Showing recorded evidence'
                          : c.review.eligible
                            ? 'Member and provider verified'
                            : 'Coverage or provider check failed'}{' '}
                        · Synthetic rates
                      </p>
                      <div className="run-lines">
                        <b>Service</b>
                        <b>Billed</b>
                        <b>Adjusted</b>
                        <b>Payable</b>
                        {c.review.lines.map((l, i) => (
                          <div className="run-line" key={i}>
                            <span>
                              {l.code} × {l.units}
                            </span>
                            <span><b>Billed</b>{money(l.billed)}</span>
                            <span><b>Adjusted</b>{l.adjustment === null ? '—' : money(l.adjustment)}</span>
                            <span><b>Payable</b>{l.paid === null ? '—' : money(l.paid)}</span>
                          </div>
                        ))}
                      </div>
                      {!!c.review.total &&
                        c.review.eligible &&
                        !c.referenceIssues?.length &&
                        c.personId &&
                        ['REVIEW', 'APPROVED'].includes(c.claim) && (
                          <ClaimCostShare
                            key={c.id + c.version}
                            total={c.review.total}
                            lines={c.review.lines.map((l) => ({
                              date: l.serviceDate,
                              billed: l.billed,
                              allowed: l.paid,
                            }))}
                          />
                        )}
                      {!batch.s3Demo &&
                        c.claim === 'REVIEW' &&
                        (c.scenario !== 'possible-duplicate' || !!c.duplicateOf) &&
                        !c.escalated &&
                        !c.reasons.length &&
                        !c.acknowledgmentIssue &&
                        !c.referenceIssues?.length &&
                        allowed(role, 'propose_line') && (
                          <LineProposalForm
                            key={c.id + c.version}
                            claim={c}
                            disabled={
                              mutation.isPending ||
                              query.isError ||
                              c.documents.some((d) => !d.sent)
                            }
                            send={(command) => mutation.mutate(command)}
                          />
                        )}
                    </>
                  )}
                  {((assistance.enabled && !followUpTeam && teamForm) || c.updates.length > 0) && (
                    <details className="claim-menu" key={c.escalated ? 'history' : 'review-team'}>
                      <summary>
                        Review team · {readable(c.owner ?? 'UNASSIGNED')}
                        {c.escalated ? ' · Escalated' : ''}
                      </summary>
                      {c.updates.map((u) => (
                        <div key={u.revision}>
                          <b>
                            {u.action === 'RETURN' ? 'Resolved and returned' : readable(u.action)} ·{' '}
                            {u.action === 'NOTE' ? 'Team ' : 'To '}
                            {readable(u.owner)}
                          </b>{' '}
                          {u.note}
                          <InvestigationHistory entry={u} />
                          {u.proposal && <ProposalSummary proposal={u.proposal} />}
                          <small>
                            {new Date(u.at).toLocaleString()} ·{' '}
                            {u.acting_role
                              ? 'Recorded by ' + readable(u.acting_role)
                              : 'Acting role unavailable'}
                          </small>
                        </div>
                      ))}
                      {assistance.enabled && !followUpTeam && teamForm}
                    </details>
                  )}

                  <details className="claim-menu">
                    <summary>Files and history · {c.documents.length} outbound</summary>
                    {receiptOnHold(c) ? (
                      <p role="alert">837 preview withheld. Verify the receipt and archive under Patient and coverage.</p>
                    ) : c.submission ? (
                      <details>
                        <summary>
                          Review {c.submission.type} · {money(c.submission.billedCents)}
                        </summary>
                        <p>
                          {c.submission.claimReference} · Interchange{' '}
                          {c.submission.source.interchange} · Group {c.submission.source.group} ·
                          Transaction {c.submission.source.transaction}
                        </p>
                        {c.submission.lines.map((l) => (
                          <p key={l.lineNo}>
                            {l.serviceDate} ·{' '}
                            {[l.revenueCode, l.code, ...l.modifiers].filter(Boolean).join(' / ')} ×{' '}
                            {l.units} · {money(l.billedCents)}
                          </p>
                        ))}
                        <small>SHA-256 · {c.submission.source.sha256}</small>
                      </details>
                    ) : (
                      <p>Unable to decode the 837 envelope.</p>
                    )}
                    <IntakeResponses
                      claim={c}
                      s3={batch.s3Demo}
                      disabled={
                        !allowed(role, 'retry_exchange') || mutation.isPending || query.isError
                      }
                      retry={(d) =>
                        mutation.mutate({
                          action: 'retry_exchange',
                          id: c.id,
                          version: c.version,
                          documentId: d.id,
                          failedAt: d.failedAt!,
                        })
                      }
                    />
                    {c.documents
                      .filter((d) => d.kind === '835')
                      .map((d) => (
                        <div key={d.id} className="row line">
                          <div>
                            <strong>835 · Remittance</strong>
                            {d.summary && !linesMatch && (
                              <p role="alert">835 service details do not match the submission and approval. Check the original claim before reconciling.</p>
                            )}
                            {d.summary && linesMatch && (
                              <details>
                                <summary>Review 835 · {money(d.summary.amount)}</summary>
                                <section
                                  className="remit-identity"
                                  aria-label="Claim and remittance match"
                                >
                                  <h4>837 and 835 matched</h4>
                                  <p>Submitted reference · {d.summary.claim}</p>
                                  <p>Claim ID and 835 trace · {d.summary.trace}</p>
                                  <p>835 document ID · {d.id}</p>
                                  <h4>Internal patient link</h4>
                                  {c.coverageLabel && (
                                    <p>Simulated employer coverage · {c.coverageLabel}</p>
                                  )}
                                  <p>Claims patient ID · {c.personId}</p>
                                  <p>
                                    The synthetic 835 carries the claim reference and trace. The
                                    patient link stays in the registry.
                                  </p>
                                  {c.personId && allowed(role, 'register_employer') && (
                                    <div>
                                      <PatientHistoryLink claimId={c.id} />
                                    </div>
                                  )}
                                  <Link
                                    className="claim-button"
                                    to={'/operations/intake?receipt=' + c.receipt}
                                  >
                                    Open original 837
                                  </Link>
                                  <Link
                                    className="claim-button"
                                    to={'/operations?tab=Payments&run=' + batch.id + '&claim=' + c.id}
                                  >
                                    Compare service payments
                                  </Link>
                                </section>
                                {d.summary.lines.map((l, i) => (
                                  <p key={i}>
                                    {l.code} · Billed {money(l.billed)} · Adjusted{' '}
                                    {money(l.adjustment!)} · Paid {money(l.paid!)}
                                  </p>
                                ))}
                                <small>
                                  {d.sentAt
                                    ? 'Published ' + new Date(d.sentAt).toLocaleString()
                                    : 'Pending publication'}
                                </small>
                              </details>
                            )}
                            {batch.s3Demo && d.failedAt && (
                              <button
                                className="link"
                                disabled={mutation.isPending || query.isError}
                                onClick={() =>
                                  mutation.mutate({
                                    action: 'retry_exchange',
                                    id: c.id,
                                    version: c.version,
                                    documentId: d.id,
                                    failedAt: d.failedAt!,
                                  })
                                }
                              >
                                {d.responseFailed ? 'Retry response verification' : 'Retry pickup'}
                              </button>
                            )}
                          </div>
                          <span>
                            {d.sent
                              ? batch.s3Demo
                                ? 'Pickup verified'
                                : 'Published'
                              : d.failed
                                ? batch.s3Demo
                                  ? 'Pickup failed · check worker'
                                  : 'Publication failed · retry pending'
                                : 'Awaiting worker'}
                          </span>
                        </div>
                      ))}
                    <h3>History</h3>
                    {c.events.map((e) => (
                      <div className="row line" key={e.action}>
                        <span>
                          {readable(e.action)} {e.amount !== null && money(e.amount)}
                          <small>
                            {e.actor}
                            {e.actor_id && ' · ' + e.actor_id}
                          </small>
                          {e.resolution && (
                            <small>
                              {readable(e.resolution)} · Receipt {e.evidence_ref}
                            </small>
                          )}
                          {['PAYMENT_RETURNED', 'RETURN_REVIEWED'].includes(e.action) && (
                            <small>Return reference · {e.evidence_ref ?? 'Missing'}</small>
                          )}
                          {e.bank_reference && <small>Confirmation · {e.bank_reference}</small>}
                        </span>
                        <span>{new Date(e.at).toLocaleTimeString()}</span>
                      </div>
                    ))}
                    {!receiptOnHold(c) && <small>Receipt · {c.receipt}</small>}
                    <small>
                      Pricing fixture SYN-E · Received{' '}
                      {new Date(c.events[0]?.at ?? batch.createdAt).toLocaleString()} · Manual
                      decision required
                    </small>
                  </details>
                  <div className="run-states">
                    {[
                      ['Claim', c.claim],
                      [
                        'Payment',
                        c.events.some((e) => e.action === 'PAYMENT_RETURNED')
                          ? 'RETURNED'
                          : c.payment,
                      ],
                      ['Remittance', c.remit],
                    ].map(([label, state]) => (
                      <div key={label}>
                        {label}
                        <b>{state === 'NONE' ? 'Not started' : readable(state!)}</b>
                      </div>
                    ))}
                    <ClaimAudit
                      {...((c.auditReferredAt ? role === 'admin' || role === 'sandbox' : role === 'finance') &&
                        !session.isError && {reviewHold: () => {
                          setAuditClaim('');
                          showActions(c.id);
                          requestAnimationFrame(() => {
                            const review = document.querySelector<HTMLElement>('.approval-review');
                            review?.scrollIntoView({block:'nearest'});
                            review?.focus({preventScroll:true});
                          });
                        }})}
                      control={{open: auditClaim === c.id, setOpen: show => setAuditClaim(show ? c.id : '')}} local={c} batch={batch} paymentIntegrations={!!paymentIntegrations} role={session.isError ? undefined : session.data} />
                  </div>
                </div>
              </section>
            )}
          </div>
        </>
      )}
    </main>
  );
}
