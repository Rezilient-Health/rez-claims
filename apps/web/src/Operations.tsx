import { FinancePolicy } from './FinancePolicy.js';
import { StripeSummary } from './StripeSummary.js';
import { duplicateClosed, approvalRoute, exchangeReview, issueName, referralLabel, referralStatus } from './claimTasks.js';
import { TransactionHistory } from './TransactionHistory.js';
import { transactionOwner, financeOrganizations } from '@rez-claims/contracts';
import { FinanceSelection } from './FinanceSelection.js';
import { FundingRequests } from './FundingRequests.js';
import { PayerFunding } from './PayerFunding.js';
import { Queue } from './Queue.js';
import { FinanceQueue } from './ClaimFinance.js';
import { OperationsPayout } from './OperationsPayout.js';
import { setupHold, routeTasks } from './paymentRouting.js';
import { PaymentIntegrations, usePaymentBoard } from './PaymentIntegrations.js';
import { ClaimEvent, claimUrl as review } from './ClaimEvent.js';
import { EmployerFilter } from './EmployerFilter.js';
import { QueueNavigation } from './queueNavigation.js';
import { MixedAssignments, useMixedAssignments } from './MixedQueue.js';
import { PipelineFilters, PipelineWork, pipelineEntry } from './ClaimPipeline.js';
import { ReviewTabs, DemoSetting, OperationsTeams, workspaceTitle, teamView, teamCounts, taskView } from './OperationsTeams.js';
import { useContext, useEffect, useMemo, type MutableRefObject } from 'react';
import { PayeePanel } from './PayeePanel.js';
import { ServiceMonitor } from './ServiceMonitor.js';
import { ScheduleEnabled, SchedulePanel } from './SchedulePanel.js';
import { WorkflowLibrary } from './WorkflowLibrary.js';
import { ReviewLab } from './ReviewAnalysis.js';
import { PatientLinkEvidence, patientLinkSummary, receiptOnHold } from './PatientLinkEvidence.js';
import { EdiTemplates } from './EdiTemplates.js';
import { canComparePrior, PriorClaims } from './PriorClaims.js';
import { ReplayReference } from './ReplayReference.js';
import './evidenceCard.css';
import { LedgerSummary } from './LedgerSummary.js';
import { ReplayComparison } from './ReplayComparison.js';
import { SharedReference } from './BankLookup.js';
import { ReservationReview } from './PaymentEvidence.js';
import { ledgerMatches, paymentRecordsAgree, payoutReview } from '@rez-claims/contracts';
import { ServiceReview } from './ServiceReview.js';
import { RejectionReview } from './RejectionReview.js';
import { exceptionAction, exceptionTeam, exceptionTeams, claimTasks, reservationHold, needsPricingRecovery, taskLabel } from './claimTasks.js';
import type { ReactNode } from 'react';
import { InvestigationHistory } from './InvestigationHistory.js';
import { Patients } from './Patients.js';
import { MixedReceipt } from './MixedReceipt.js';
import { AlertPanel } from './AlertPanel.js';
import { RecoveryStatusPanel } from './RecoveryStatusPanel.js';
import { PilotEvidence } from './PilotEvidence.js';
import { StripeConnectPanel } from './StripeConnectPanel.js';
import { PaymentRehearsal } from './PaymentRehearsal.js';
import { ApprovalAuditHold, ClaimAudit } from './ClaimAudit.js';
import { RemittanceLines } from './RemittanceLines.js';
import { RemittanceReply } from './RemittanceReply.js';
import { AcknowledgmentWarnings, IntakeResponses } from './IntakeResponses.js';
import { CommandAlert, useCommandFailure } from './CommandAlert.js';
import { ScheduleDates } from './ScheduleDates.js';
import { HoldGuide } from './HoldGuide.js';
import { ReservationGroups, reservationProblem, traceBlocked } from './ReservationGroups.js';
import { reservationEvidence } from '@rez-claims/domain/reservation-evidence';
import { immediateCommand, useWorkspaceEvidence, useWorkspaceSubmit, postCommand } from './commandAccess.js';
import { EmployeeMapping } from './EmployeeMapping.js';
import { ReviewReadiness } from './ReviewReadiness.js';
import { PlanManager } from './PlanManager.js';
import { OrganizationSetup } from './OrganizationSetup.js';
import { Employers } from './Employers.js';
import { FundingReview } from './FundingReview.js';
import { RoutingPreview } from './RoutingPreview.js';
import { WorkbookReview } from './WorkbookReview.js';
import { Reports, Audit } from './Reporting.js';
import { SettlementReview } from './SettlementReview.js';
import { ReferenceAdmin } from './ReferenceAdmin.js';
import { ConnectionsEditor } from './Connections.js';
import { ReviewBadge, ReviewNote, human, label, reasons, notes } from './ReviewReason.js';
import { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  bankReferences,
  bankReferenceConflicts,
  Overview,
  exception,
  Settings,
  allowed,
  LocalRuns,
  IntakeResponse,
  Reference,
  type CaseRow,
  paymentRegister,
  type LocalCommand,
  type OpsCommand,
} from '@rez-claims/contracts';
import { money } from './demoModel.js';
import { FileDetail } from './Intake.js';
import { Icon } from './Icon.js';
import './operations.css';
const tabs = [
  'Activity',
  'Overview',
  'Claims',
  'Patients',
  'Files',
  'Exceptions',
  'Payments',
  'Reports',
  'Audit',
  'Reference data',
  'Employers',
  'Access',
  'Tests',
  'Benefits',
  'Settings',
];
const stamp = (at: string) =>
  new Date(at).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });
const short = (id: string) => id.slice(0, 8);
const operationsPath = (tab: string, run = '', claim = '') =>
  '/operations?' + new URLSearchParams({ tab, run, claim });
function ReturnReview({
  claim,
  send,
  disabled,
  authorized,
  blocked,
}: {
  claim: LocalRuns[number]['claims'][number];
  send: (action: Action) => void;
  disabled: boolean;
  authorized: boolean;
  blocked: boolean;
}) {
  const [confirmed, setConfirmed] = useState(false);
  if (claim.referenceIssues?.includes('SUBMISSION_MISMATCH'))
    return <p role="alert">Return review paused. Ask Operations to verify the original 837.</p>;
  const settled = claim.events.find((e) => e.action === 'SETTLE');
  const returned = claim.events.find((e) => e.action === 'PAYMENT_RETURNED');
  const reviewed = claim.events.find((e) => e.action === 'RETURN_REVIEWED');
  const settlementReference = settled?.bank_reference;
  const returnReference = returned?.evidence_ref;
  const amount = returned?.amount;
  if (
    blocked ||
    !settlementReference ||
    !returnReference ||
    !amount ||
    amount !== settled.amount ||
    amount !== claim.review?.total
  )
    return (
      <p role="alert">
        Return review paused. Verify the settlement, return and reservation history with Finance.
      </p>
    );
  return (
    <section className="return-review" aria-label="Bank return review">
      <strong>{reviewed ? 'Return reviewed' : 'Compare the bank return'}</strong>
      <div className="return-pair">
        <div>
          Settlement · {money(amount)}
          <small>{settlementReference}</small>
        </div>
        <div>
          Returned · {money(amount)}
          <small>{returnReference}</small>
        </div>
      </div>
      <p>
        Net paid $0.00 · Outstanding {money(amount)}. Finance follow-up remains open. This review
        leaves the original 835 unchanged.
      </p>
      {reviewed ? (
        <small>Recorded by Finance · {new Date(reviewed.at).toLocaleString()}</small>
      ) : !authorized ? (
        <small>Only an authorized Finance reviewer can confirm this return.</small>
      ) : (
        <>
          <label>
            <input
              type="checkbox"
              checked={confirmed}
              disabled={disabled}
              onChange={(e) => setConfirmed(e.target.checked)}
            />
            I verified the settlement and full return against the bank records.
          </label>
          <button
            className="run-button"
            disabled={disabled || !confirmed}
            onClick={() =>
              send({
                action: 'review_return',
                id: claim.id,
                version: claim.version,
                settlementReference,
                returnReference,
                amount,
              })
            }
          >
            Record return review
          </button>
        </>
      )}
    </section>
  );
}
function EvidenceSection({
  title, folded, icon, finding, expanded, children,
}: {
  title: string;
  folded: boolean;
  icon: 'history' | 'file' | 'automation';
  finding: string;
  expanded?: boolean;
  children: ReactNode;
}) {
  return folded ? (
    <details className="evidence-card" name="exception-evidence" open={expanded}>
      <summary>
        <span className="evidence-icon"><Icon name={icon} /></span>
        <span><b>{title}</b><small>{finding}</small></span>
      </summary>
      <div className="evidence-body">{children}</div>
    </details>
  ) : (
    <section>
      <h3>{title}</h3>
      {children}
    </section>
  );
}

export type ClaimsPosition = {
  key: string;
  workspace: string | undefined;
  page: number;
  query: string;
  status: string;
  pipelineState: string;
};
type Action = OpsCommand | LocalCommand;
export function Operations({ simulation, monitor, position, directTest = false, paymentIntegrations = false }: { directTest?: boolean; paymentIntegrations?: boolean; simulation: boolean; monitor?:boolean; position: MutableRefObject<ClaimsPosition | null> }) {
  const { read: readEvidence } = useWorkspaceEvidence();
  async function read(url: string, signal: AbortSignal) {
    const r = await readEvidence('/api/' + url, { signal });
    if (!r.ok) throw Error();
    return r.json();
  }
  const goTo = useNavigate();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const requestedView = params.get('view');
  const destination = (target: Record<string, string> | URLSearchParams) => {
    const next = new URLSearchParams(target);
    if (requestedView && !next.has('view')) next.set('view', requestedView);
    return next;
  };
  const navigate = (target: Record<string, string> | URLSearchParams) => setParams(destination(target));
  const path = (tab: string, run = '', claim = '') =>
    '/operations?' + destination({ tab, run, claim });
  const tab = params.get('tab') || 'Overview';
  const { workspace } = useContext(QueueNavigation);
  // Only a return to the same history entry in the same session restores filters.
  const [saved] = useState(() => position.current?.key === location.key &&
    position.current.workspace === workspace ? position.current : null);
  const [query, setQuery] = useState(saved?.query ?? '');
  const [status, filter] = useState(saved?.status ?? '');
  const [pipelineState, selectPipeline] = useState(saved?.pipelineState ?? '');
  const [page, turn] = useState(saved?.page ?? 0);
  useEffect(() => {
    if (tab === 'Claims' && !params.get('claim'))
      position.current = { key: location.key, workspace, page, query, status, pipelineState };
  }, [tab, params, location.key, workspace, position, page, query, status, pipelineState]);
  const [file, inspect] = useState<IntakeResponse['receipts'][number]>();
  const [note, showNote] = useState<CaseRow>();
  const submitAction = useWorkspaceSubmit();
  const client = useQueryClient();
  const index = useQuery({
    ...immediateCommand,
    queryKey: ['operations'],
    queryFn: async ({ signal }) => Overview.parse(await read('operations', signal)),
    refetchInterval: (q) => {
      const selected = q.state.data?.runs.find((item) => item.id === params.get('run'));
      if (selected?.replay && !selected.ready && !selected.problem && tab === 'Claims') return 2500;
      return (q.state.data?.settings.interval ?? 15) * 1000;
    },
  });
  const data = index.data;
  const rows = data?.rows ?? [];
  const referrals = tab !== 'Overview' ? [] : rows.flatMap(row => {
    const followUp = approvalRoute(row);
    const items = row.approvalAuditIssue && row.auditReferredAt
      ? [{row, at:followUp?.at ?? row.auditReferredAt, label:'Review approval evidence',
          from:followUp ? referralStatus[followUp.stage] : 'Flagged by Finance'}] : [];
    if (row.exchangeReferrals?.length) for (const task of claimTasks(row)) {
      const step = task.operationsReferral && exchangeReview(row,task.title)?.current;
      if (step) items.push({row, at:step.at, label:issueName[step.issue], from:referralLabel(step)});
    }
    return items;
  }).sort((a,b) => Date.parse(a.at) - Date.parse(b.at));
  const mixed = useMixedAssignments(data?.role);
  const mixedCount = mixed.allowed && mixed.query.isSuccess ? mixed.query.data.rows.length : 0;
  const managedConnections=useContext(ScheduleEnabled) && data?.role==='admin';
  const connectionPage = tab === 'Settings' && params.get('section') === 'payments' && paymentIntegrations &&
    (requestedView === 'Integration' || requestedView === 'Finance') &&
    (data?.role === 'admin' || (data?.role === 'finance' && !simulation));
  const checkSetup = paymentIntegrations && (data?.role === 'admin' || data?.role === 'finance') && (tab !== 'Settings' || connectionPage);
  const board = usePaymentBoard(['operations','payment-routing',data?.role ?? ''], checkSetup);
  const holds = useMemo(() => {
    const map = new Map<string, NonNullable<ReturnType<typeof setupHold>>>();
    if (!checkSetup || !board.isSuccess || !data) return map;
    const eligible = new Set(data.runs.filter(run => !run.s3).map(run => run.id));
    for (const r of data.rows) {
      if (r.claim !== 'APPROVED' || r.payment !== 'NONE' || !eligible.has(r.batch)) continue;
      const hold = setupHold(board.data.rows, r.batch, r.id);
      if (hold) map.set(r.id,hold);
    }
    return map;
  }, [checkSetup, board.isSuccess, board.data, data]);
  const tasksFor = (r: CaseRow) => routeTasks(claimTasks(r), holds.get(r.id));
  const counts = useMemo(() => {
    const result = teamCounts(data?.rows ?? [], tasksFor);
    if (data && mixedCount) {
      const home = teamView(data.role, null);
      result.set(home, (result.get(home) ?? 0) + mixedCount);
    }
    return result;
  }, [data, mixedCount, holds]);
  const focus = rows.find((c) => c.id === params.get('claim'));
  const paymentFocus =
    tab === 'Payments' && (!!params.get('claim') || params.getAll('claim').length > 1);
  useEffect(() => {
    if (paymentFocus) document.querySelector<HTMLElement>('.claim-payment')?.focus();
  }, [paymentFocus, location.key]);
  const requestedRun = params.get('run');
  const paid = (r: CaseRow) => r.claim === 'APPROVED' && !r.returned && ['SETTLED', 'RECONCILED'].includes(r.payment);
  const outstanding = rows.filter((r) => r.claim === 'APPROVED' && !paid(r));
  const financeHome = tab === 'Payments' && !paymentFocus && !requestedRun && requestedView === 'Finance';
  const organizations = financeOrganizations(financeHome ? rows : [],
    data?.role === 'finance' && checkSetup && board.isSuccess ? board.data.rows : []);
  if (financeHome && data?.role==='finance') {
    const connected=new Set(board.data?.rows.flatMap(r=>r.current && r.stripe ? [r.provisionedGroup] : []));
    for (const group of data.financeEmployers ?? []) {
      if (!connected.has(group.id)) organizations.labels.set('group/'+group.id,[group.name,group.id].filter(Boolean).join(' · '));
    }
  }
  const org = financeHome ? params.get('organization') ?? '' : '';
  const inScope = (r: CaseRow) => !org || organizations.keys.get(r.id) === org;
  const sources = organizations.sources.get(org) ?? [];
  const funding = sources.length === 1 && !params.has('ledger') ? sources[0]
    : sources.find(r => r.account === params.get('ledger'));
  useEffect(()=>{
    if (funding && location.hash==='#payer-account') document.getElementById('payer-account')?.scrollIntoView();
  },[location.key,funding?.id]);
  const ledgerRun = financeHome
    ? org ? funding?.account : data?.runs.find(r => r.id === params.get('ledger'))?.id ?? outstanding[0]?.batch
    : undefined;
  // Never substitute the latest run for a stale claim link.
  const run = paymentFocus
    ? focus &&
      params.getAll('claim').length === 1 &&
      params.getAll('run').length <= 1 &&
      (!requestedRun || requestedRun === focus.batch)
      ? focus.batch
      : undefined
    : financeHome ? ledgerRun ?? (!org ? data?.runs[0]?.id : undefined) : focus?.batch || requestedRun?.match(/^[a-f0-9-]{36}$/)?.[0] || data?.runs[0]?.id;
  const info = data?.runs.find((r) => r.id === run);
  const detail = useQuery({
    ...immediateCommand,
    queryKey: ['operations', run],
    enabled: !!run && (['Payments', 'Tests', 'Employers'].includes(tab) || !!focus),
    queryFn: async ({ signal }) => {
      const results = LocalRuns.parse(await read('local-runs?batch=' + run, signal));
      if (results.length > 1 || (results.length && results[0]?.id !== run))
        throw Error('Unexpected run response');
      return results[0] ?? null;
    },
    refetchInterval: 5000,
  });
  const batch = detail.data;
  const c = batch?.claims.find((x) => x.id === focus?.id);
  const comparePrior = canComparePrior(c, data?.role);
  const reservationWarning = batch && c && reservationProblem(batch, c.id);
  const receipts = useQuery({
    queryKey: ['intake', 'receipts'],
    enabled: tab === 'Files' || (!!focus && !paymentFocus),
    queryFn: async ({ signal }) => IntakeResponse.parse(await read('intake', signal)).receipts,
    refetchInterval: 15000,
  });
  const versions = useQuery({
    queryKey: ['local-references'],
    enabled: (!!focus && !paymentFocus) || tab === 'Reference data',
    queryFn: async ({ signal }) => Reference.array().parse(await read('local-references', signal)),
  });
  const stale = index.isError || (detail.isEnabled && detail.isError);
  const failure = useCommandFailure<Action>();
  const mutation = useMutation({
    ...immediateCommand,
    onError: failure.onError,
    onMutate: failure.clear,
    mutationFn: async (input: Action) => {
      if (stale) throw Error('Refresh the run before continuing.');
      const route = [
        'schedule',
        'configure',
        'access',
        'group',
        'select_payments',
        'release_payments',
        'return_payment',
        'review_return',
        'review_rejection',
        'review_services',
      ].includes(input.action)
        ? 'operations'
        : 'local-runs';
      const res = await postCommand(submitAction, route, input);
      if (res.status === 409 && input.action === 'review_update' && input.prior?.reassesses)
        throw Error('The comparison changed. Review the refreshed claim before saving again.');
      if (res.status === 409 && input.action === 'review_services')
        throw Error('The evidence changed or the review was already recorded. Check the refreshed claim history.');
      if (res.status === 409 && input.action === 'settle')
        throw Error(
          'Settlement could not be confirmed. Check the refreshed payment status and bank reference before retrying.',
        );
      if (!res.ok) throw Error('Unable to apply this change. Check the run and available funds.');
    },
    onSuccess: (_, input) => {
      if (input.action === 'start')
        navigate({ tab: input.replayOf ? 'Claims' : 'Tests', run: input.id });
    },
    onSettled: async () => {
      await client.invalidateQueries({ queryKey: ['operations'] });
      await client.invalidateQueries({ queryKey: ['local-runs'] });
      await client.invalidateQueries({ queryKey: ['intake'] });
    },
  });
  const commandError = mutation.isPending
    ? failure.duringRefresh(mutation.variables)
    : mutation.error;
  if (!data)
    return (
      <main>
        {index.isError ? (
          <button className="link" onClick={() => index.refetch()}>
            Unavailable · Retry
          </button>
        ) : (
          'Loading workspace…'
        )}
      </main>
    );
  const { settings, role, runs } = data;
  // Bookmarked alert pages predate team views. Keep their original owner and pagination.
  const view = teamView(role, requestedView ?? (params.has('alerts') ? 'All teams' : null));
  const showMixed = tab === 'Claims' && !requestedRun && !stale &&
    (view === 'All teams' || view === teamView(role, null));
  const scoped = tab === 'Claims' && !requestedRun && view !== 'All teams';
  if (tab === 'Claims' && (params.get('claim') || params.getAll('claim').length > 1)) {
    if (!focus || params.getAll('claim').length !== 1 || params.getAll('run').length > 1 ||
        (requestedRun && requestedRun !== focus.batch) || index.isError)
      return <main><p role="alert">Unable to verify this claim and run.</p>
        <Link className="claim-button" to="/operations?tab=Claims">Back to Claims</Link></main>;
    return <Navigate replace to={review(focus)} />;
  }
  const can = (action: string) => !stale && !mutation.isPending && allowed(role, action);
  const send = (input: Action) => mutation.mutate(input);

  const payment =
    paymentFocus &&
    batch &&
    c &&
    focus &&
    info &&
    run === batch.id &&
    c.receipt === focus.receipt &&
    c.claim === 'APPROVED' &&
    focus.claim === 'APPROVED'
      ? paymentRegister(batch).rows.find((r) => r.trace === c.id)
      : undefined;
  const conflicts = bankReferenceConflicts(tab === 'Payments' ? rows : []);
  const sharedReference =
    !stale && payment && focus && batch && c && paymentRecordsAgree(batch.id, c, focus)
      ? conflicts.get(focus.id)
      : undefined;
  const paymentCurrent =
    payment &&
    batch &&
    c &&
    focus &&
    !conflicts.has(c.id) &&
    paymentRecordsAgree(batch.id, c, focus) &&
    payment.approvedCents === focus.amount;
  const paymentRows = new Map(
    rows.filter((row) => row.batch === batch?.id).map((row) => [row.id, row]),
  );
  const overviewLedgerHold = [...paymentRows.values()].some((row) => row.ledgerIssue);
  const ledgerBlocked = !!batch && (!ledgerMatches(batch) || overviewLedgerHold);
  const ledgerStale = overviewLedgerHold && !!batch?.ledger?.balances;
  const paymentBlocked = (claim: LocalRuns[number]['claims'][number]) =>
    !batch ||
    !info ||
    stale ||
    ledgerBlocked ||
    conflicts.has(claim.id) ||
    !paymentRecordsAgree(batch.id, claim, paymentRows.get(claim.id)) ||
    !!paymentRows.get(claim.id)?.reservationIssue ||
    !!claim.bankIssue ||
    traceBlocked(batch, claim.id);
  const sum = (list: CaseRow[]) => money(list.reduce((n, r) => n + (r.amount ?? 0), 0));
  const issues = rows.filter(
    (row) =>
      row.submissionIssue || row.comparisonIssue || reservationHold(row) || row.approvalAuditIssue ||
      row.bankIssue ||
      row.pendingReply || row.serviceWork || row.responseIssue ||
      row.acknowledgmentIssue ||
      row.referenceIssues?.length ||
      (!duplicateClosed(row) && exception(row)),
  );
  const age = (r: CaseRow) => Math.max(0, Math.floor((Date.now() - Date.parse(r.at)) / 3600000));
  const days = Array.from({ length: 7 }, (_, i) =>
    new Date(Date.now() - i * 86400000).toISOString().slice(0, 10),
  );
  const volumes = days.map((day) => rows.filter((r) => r.at.startsWith(day)).length);
  const inExceptions = tab === 'Exceptions';
  const comparisonLink = inExceptions && params.get('evidence') === 'comparison';
  const changed = comparePrior && !!c?.reassessmentPending;
  const reassessed = mutation.isSuccess && mutation.variables.action === 'review_update' &&
    mutation.variables.id === c?.id && !!mutation.variables.prior?.reassesses;
  const fromQueue = inExceptions && location.state?.fromReviewQueue;
  const findings = focus ? reasons(focus).filter((code) => code !== 'Escalated') : [];
  const primary = findings[0];
  const owner = params.get('team') === 'Admin' ? 'Operations' : params.get('team');
  const action = inExceptions && focus ? exceptionAction(focus, owner) : undefined;
  const financeAction = action?.team === 'finance';
  const pipeline = tab === 'Claims' && view === 'All teams' && !requestedRun;
  const title = workspaceTitle(view, tab, connectionPage);
  const employer = pipeline ? params.get('employer') ?? '' : '';
  const candidates = (tab === 'Exceptions' ? issues : rows).filter(
    (r) =>
      (!employer || r.coverageLabel === employer) &&
      (!scoped || tasksFor(r).some(t => taskView(t) === view)) &&
      (tab !== 'Exceptions' || !owner || exceptionTeams(r).includes(owner)) &&
      (!params.get('run') || focus || r.batch === params.get('run')) &&
      (!status ||
        [r.claim, r.payment, r.remit, ...reasons(r), ...r.docs.map((d) => d.kind)].includes(
          status,
        )) &&
      [
        r.id,
        r.batch,
        r.receipt,
        r.reference,
        r.member,
        r.scenario,
        r.owner,
        r.claim,
        r.payment,
        r.remit,
        exception(r),
        ...reasons(r).map(label),
        ...bankReferences(r),
        ...r.docs.map((d) => d.id),
      ]
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  const entries = new Map(pipeline ? candidates.map(r => [r.id, pipelineEntry(r, tasksFor(r))] as const) : []);
  const list = pipeline && pipelineState ? candidates.filter(r => entries.get(r.id)?.state === pipelineState) : candidates;
  const selection = (
    <select
      aria-label="Select run"
      value={run ?? ''}
      onChange={(e) => {
        if (!mutation.isPending) mutation.reset();
        navigate({ tab, run: e.target.value });
      }}
    >
      {runs.map((r) => (
        <option key={r.id} value={r.id}>
          {r.s3 ? 'S3' : 'Local'} · {short(r.id)} ·{' '}
          {new Date(r.at).toLocaleString('en-US', {
            month: 'short',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
            hour12: false,
          })}
        </option>
      ))}
    </select>
  );
  const withheld = (row: CaseRow) => receiptOnHold(row) ||
    (c?.id === row.id && (c.receipt !== row.receipt || receiptOnHold(c)));
  const preview = (r: CaseRow) => {
    if (withheld(r)) return <span>837 verification required</span>;
    const receipt = receipts.data?.find((x) => x.id === r.receipt);
    return (
      <button className={inExceptions ? "claim-button" : "link"} disabled={!receipt || stale} onClick={() => inspect(receipt)}>
        View 837
      </button>
    );
  };
  const group =
    batch?.claims.filter(
      (x) => x.claim === 'APPROVED' && ['NONE', 'AWAITING_FUNDS'].includes(x.payment),
    ) ?? [];
  const missingApproval = [...paymentRows.values()].some(
    (row) =>
      row.claim === 'APPROVED' &&
      ['NONE', 'AWAITING_FUNDS'].includes(row.payment) &&
      !group.some((claim) => claim.id === row.id),
  );
  const incompleteGroup = missingApproval || group.some(paymentBlocked);
  const invalidAcknowledgment = group.some((x) => x.acknowledgmentIssue);
  const sourceHolds = group.filter(x => x.referenceIssues?.includes('SUBMISSION_MISMATCH'));
  const invalidReference = group.some(x => x.referenceIssues?.some(issue => issue !== 'SUBMISSION_MISMATCH'));
  const invalidResult = group.some(
    (x) => !reservationEvidence(x.payment, x.review?.total ?? null, x.events).valid,
  );
  const total = group.reduce((n, x) => n + (x.review?.total ?? 0), 0);
  const waiting = group.find((claim) => claim.payment === 'AWAITING_FUNDS');
  const batchBlocked = !can('group') || ledgerBlocked || !group.length || incompleteGroup ||
    invalidAcknowledgment || sourceHolds.length > 0 || invalidReference || invalidResult ||
    !batch || batch.s3Demo || !!info?.revoked.includes('payment_approver');
  const replayLinks = focus ? runs.filter((r) => r.replay === focus.id) : [];
  const isReplayTarget = info?.replay && focus &&
    rows.some((row) => row.id === info.replay && row.scenario === focus.scenario);
  const canBrowse = allowed(role, 'register_employer');
  const auditTarget = focus?.id ?? (requestedRun && !params.get('claim') &&
    params.getAll('run').length === 1 && info?.id === requestedRun ? requestedRun : '');
  const integrationAudit = params.get('section') === 'integration' && !requestedRun && !params.get('claim');
  const mayAudit = ['admin', 'observer', 'sandbox'].includes(role);
  const latest = new Map(data.transactions?.slice().reverse().map(t=>[t.claim,t]));
  const showHistory = (financeHome || tab==='Overview') && params.get('history')==='payments';
  const historyLink = data.transactions && <Link className="claim-button" to={'/operations?'+destination({
    tab,history:'payments', ...(org?{organization:org,txOrg:org}:{}),
  })}>Payment transactions</Link>;
  const stripeSummary = checkSetup && (role==='finance'||role==='admin');
  const stripePanel = (stripeSummary || financeHome) && <StripeSummary key={tab+org+stripeSummary}
    connected={stripeSummary} finance={financeHome} rows={rows.filter(inScope)}
    board={board.data?.rows ?? []} entries={data.transactions}
    unavailable={stale || (stripeSummary && !board.isSuccess)} />;
  const metrics = [
    {id:'received', title:'Received today', items:rows.filter(r=>r.at.startsWith(days[0]!)), cash:false},
    {id:'unpaid', title:'Approved unpaid', items:outstanding, cash:true},
    {id:'exceptions', title:'Exceptions', items:issues, cash:false},
    {id:'settled', title:'Net settled', items:rows.filter(paid), cash:true},
  ];
  const metric = metrics.find(item=>item.id===params.get('metric'));
  const metricValue = (item:typeof metrics[number])=>item.cash ? sum(item.items) : String(item.items.length);
  const metricPath = (id:string, index=0) => '/operations?' + destination({
    tab:'Overview', metric:id, ...(index ? {page:String(index+1)} : {}),
  });
  const lastMetricPage = Math.max(0, Math.ceil((metric?.items.length ?? 0)/12)-1);
  const metricPage = Math.min(lastMetricPage,Math.max(0, Math.floor(Number(params.get('page')) || 1)-1));
  const visibleTabs = tabs.filter(
    (t) =>
      (t !== 'Audit' || mayAudit) &&
      (!['Patients', 'Employers'].includes(t) || allowed(role, 'register_employer')),
  );
  const refresh = (
    <button
      className={scoped || financeHome ? "workspace-bell" : "link"} aria-label="Refresh" title="Refresh"
      onClick={() => {
        void client.invalidateQueries({ queryKey: ['operations'] });
        void client.invalidateQueries({ queryKey: ['local-runs', 'alerts'] });
        void client.invalidateQueries({ queryKey: ['mixed-queue'] });
      }}
    >
      {scoped || financeHome ? <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M20 10a8 8 0 1 0-1.2 6M20 4v6h-6"/>
      </svg> : 'Refresh'}
    </button>
  );
  const teamAlerts = (
    <AlertPanel
      key={view}
      view={view === 'All teams' ? undefined : view}
      batch={undefined}
      remember
      open={(id, claim) =>
        goTo(claim ? review({ batch: id, id: claim }) : '/runs?batch=' + id, {
          state: { workspace, source: 'alerts', fromAlerts: true },
        })
      }
    />
  );
  const targetConnection = params.get('connection');
  const selectedRoute = board.data?.rows.find(r => r.id === targetConnection);
  const holdId = params.get('holdClaim') ?? selectedRoute?.stripe?.claim;
  const activeHold = connectionPage && !stale && holdId ? holds.get(holdId) : undefined;
  const setupItems = [...holds.entries()].filter(([, h]) => h.owner === view);
  function resetTab() {
    selectPipeline('');
    turn(0);
    filter('');
    setQuery('');
    if (!mutation.isPending) mutation.reset();
  }
  return (
    <main className="ops">
      <div className="row run-heading">
        <div className="workspace-title">
          <h1>{title}</h1>
          {(scoped || tab === 'Overview') && teamAlerts}
          {(scoped || financeHome) && refresh}
        </div>
        {title === 'Review' &&
          <ReviewTabs active={tab === 'Activity' ? 'Activity' : 'Pipeline'} reset={resetTab} />}
        <OperationsTeams active={title} tab={tab} view={view} visible={visibleTabs} reset={resetTab}
          navigate={navigate} counts={counts} stale={index.isError}
          pendingTeam={mixed.allowed && !mixed.query.isSuccess ? teamView(role, null) : undefined} />
      </div>
      {view === 'Integration' && tab === 'Claims' && !requestedRun && (
        <div className="integration-heading">
          <h2>Integration work queue</h2>
          <div className="integration-actions">
          {checkSetup && <Link className="claim-button primary" to="/operations?tab=Settings&section=payments&view=Integration">Connections setup</Link>}
          {allowed(role, 'register_employer') && <Link className="claim-button" to="/operations?tab=Settings&section=onboarding&view=Integration">Onboard organization</Link>}
          </div>
        </div>
      )}
      {financeHome && role==='finance' && <SchedulePanel role={role}/>}
      {tab === 'Claims' && view === 'Integration' && <SchedulePanel role={role} integration={!requestedRun}/>}
      {checkSetup && board.isError && <p role="alert">Payment routing unavailable. Refresh before reviewing queue ownership.</p>}
      {!stale && !requestedRun && (tab === 'Claims' || tab === 'Payments') && setupItems.length > 0 &&
        <section className="panel connection-holds" aria-label="Payment connection queue">
          <div className="hold-heading">
            <h2>Payment holds</h2>
            <span>{setupItems.length} {setupItems.length === 1 ? 'claim' : 'claims'} on hold</span>
          </div>
          {setupItems.map(([id, h]) => {
            const item = rows.find(r => r.id === id);
            if (!item) return null;
            const mine = role === (h.owner === 'Integration' ? 'admin' : 'finance');
            return <div className="hold-item" key={id}>
              <div>
                <div className="hold-context">{h.payer} · {h.provider} · Sandbox</div>
                <h3>{h.title}</h3>
                <p>{h.reason} The claim stays approved.</p>
                <div className="hold-meta">
                  <span>Claim <b>{short(id).toUpperCase()}</b></span>
                  {item.amount != null && <span>Payable <b>{money(item.amount)}</b></span>}
                  <span>Owner <b>{h.owner}</b></span>
                </div>
              </div>
              <Link className="claim-button primary" to={mine ? h.url : review(item)}>
                {!mine ? 'View claim' : h.connection ? 'Review connection' : 'Review organization'}
              </Link>
            </div>;
          })}
        </section>}
      {!connectionPage && !scoped && !financeHome && <div className="op-line">
        <span>
          {settings.partner} · {role} · {runs.length} runs · {rows.length} claims in runs
        </span>
        {refresh}
      </div>}
      {pipeline && !stale && <PipelineFilters entries={entries} selected={pipelineState}
        choose={state => { selectPipeline(state); turn(0); }} />}
      {showMixed && <MixedAssignments key={role} {...mixed} />}
      {mutation.isPending && <p role="status">{commandError ? 'Refreshing records…' : 'Saving…'}</p>}
      {commandError && (
        <CommandAlert error={commandError} grouped={mutation.variables?.action === 'group'} />
      )}
      {mutation.isSuccess && (
        <p role="status">Saved · {mutation.variables.action.replaceAll('_', ' ')}</p>
      )}
      {(index.isError || detail.isError || receipts.isError) && (
        <p role="alert">
          Some records are unavailable. {stale && 'Actions are paused. '}Refresh to retry.
        </p>
      )}
      {note && <ReviewNote row={note} close={() => showNote(undefined)} />}
      {file && !stale && rows.some(row => row.receipt === file.id && !withheld(row)) && <FileDetail canBrowse={canBrowse} row={file} dismiss={() => inspect(undefined)} />}
      {tab === 'Patients' &&
        (canBrowse ? (
          <Patients key={params.get('fromClaim')} fromClaim={params.get('fromClaim')} />
        ) : (
          <p role="alert">Patient history requires registry access.</p>
        ))}
      {tab === 'Activity' && <Queue activity role={role} />}
      {showHistory && (data.transactions && !stale ?
        <TransactionHistory entries={data.transactions} claims={rows} refresh={()=>void index.refetch()} /> :
        <p role="alert">Payment history unavailable. Check access and refresh.</p>)}
      {tab === 'Overview' && !showHistory && (
        <>
          {!metric && <section className="panel" aria-label="Operations work queue" id="referrals">
            <div className="op-line"><h2>Flagged for Operations{!stale && ' · ' + referrals.length}</h2>{historyLink}</div>
            {stale ? <p>Refresh to verify outstanding referrals.</p> : !referrals.length
              ? <p>No referrals awaiting Operations.</p>
              : <div className="operations-claims">
                {referrals.map(({row,at,label,from}) => <ClaimEvent key={row.id+label} row={row} at={at}>
                  <span className="claim-event-title">{label}</span>
                  <span className="claim-event-work">{from} · {row.type} · Run {short(row.batch)}</span>
                </ClaimEvent>)}
              </div>}
          </section>}
          {!metric && stripePanel}
          <h3 className="ledger-scope">All claim records <small>Includes local test runs and settlements pending audit</small></h3>
          <div className="cards overview-metrics">
            {metrics.map((item, i) => (
              <Link className={'card tone' + [1, 0, 2, 3][i]} key={item.id} to={metricPath(item.id)}
                aria-current={metric===item ? 'page' : undefined}>
                <span className="tile">
                  <Icon name={i === 3 ? 'Reviewed' : i === 0 ? 'file' : 'history'} />
                </span>
                <span>{item.title}<b>{stale ? 'Unavailable' : metricValue(item)}</b></span>
              </Link>
            ))}
          </div>
          {metric ? <section className="panel metric-results" aria-label={metric.title}>
            <div className="tools">
              <h2>{metric.title}{!stale && <> · {metric.items.length} {metric.items.length===1?'claim':'claims'}
                {metric.cash && ' · '+metricValue(metric)}{metric.id==='received' && ' · '+days[0]+' UTC'}</>}</h2>
              <Link className="claim-button" to={path('Overview')}>Back to overview</Link>
            </div>
            {stale ? <p role="alert">Refresh to verify these claims.</p> : !metric.items.length ?
              <p>No matching claims.</p> : <>
              {metric.items.slice(metricPage*12,metricPage*12+12).map(r=>{
                const posting = metric.cash ? latest.get(r.id) : undefined;
                const owner = posting ? transactionOwner(posting).label : r.groupName || r.coverageLabel;
                return <ClaimEvent key={r.id} row={r} at={posting?.processedAt ?? r.at}
                  dateLabel={posting ? 'Processed ' : 'Received '}>
                  <span className="claim-event-title">{r.type ?? 'Invalid file'} · {metric.id==='exceptions'
                    ? reasons(r).map(label).join(' · ') || tasksFor(r).map(t=>t.title).join(' · ') || human(r.claim)
                    : metric.cash ? (r.returned?'Returned':r.payment==='NONE'?'Awaiting reservation':human(r.payment))
                    : human(r.claim)}</span>
                  <span className="claim-event-meta">Run {short(r.batch)}{owner ? ' · '+owner : ''}</span>
                  {metric.cash && <span className="metric-amount">{r.amount===null?'Amount unavailable':money(r.amount)}</span>}
                </ClaimEvent>
              })}
              {lastMetricPage>0 && <nav aria-label="Claim pages" className="metric-pages">
                {metricPage>0 && <Link className="claim-button" to={metricPath(metric.id,metricPage-1)}>Previous</Link>}
                <span>Page {metricPage+1} of {lastMetricPage+1}</span>
                {metricPage<lastMetricPage && <Link className="claim-button" to={metricPath(metric.id,metricPage+1)}>Next</Link>}
              </nav>}
            </>}
          </section> : <>
          {monitor && <ServiceMonitor />}
          {data.processing && <Processing data={data} send={send} disabled={!can('schedule')} />}
          <div className="op-grid">
            <section className="panel">
              <h2>Daily receipts · UTC</h2>
              {days.map((day, i) => (
                <div className="op-line" key={day}>
                  <span>{day}</span>
                  <progress value={volumes[i]} max={Math.max(...volumes, 1)} />
                  <b>{volumes[i]}</b>
                </div>
              ))}
            </section>
            <section className="panel">
              <h2>Review aging</h2>
              {['Under 24 hours', '24–72 hours', '72 hours or more'].map((label, i) => (
                <div className="op-line" key={label}>
                  {label}
                  <b>
                    {
                      rows.filter(
                        (r) =>
                          ['REVIEW', 'HELD'].includes(r.claim) &&
                          (age(r) < 24 ? 0 : age(r) < 72 ? 1 : 2) === i,
                      ).length
                    }
                  </b>
                </div>
              ))}
              <h2>Needs attention</h2>
              {issues.slice(0, 4).map((r) => (
                <Link className="op-line" key={r.id} to={path('Exceptions', r.batch, r.id)}>
                  {r.scenario}
                  <span>{reasons(r).map(label).join(' · ')}</span>
                </Link>
              ))}
              {!issues.length && <p>No exceptions.</p>}
            </section>
          </div>
          <section className="panel">
            <div className="tools">
              <h2>Recent runs</h2>
              <Link className="run-button" to={path('Tests')}>
                Run scenarios
              </Link>
            </div>
            {runs.slice(0, 6).map((r) => (
              <Link key={r.id} className="op-line" to={path('Claims', r.id)}>
                {short(r.id)} · {stamp(r.at)}{' '}
                <b>{r.problem || (r.ready ? 'Ready' : 'Processing')}</b>
              </Link>
            ))}
          </section>
          </>}
        </>
      )}
      {tab === 'Files' && simulation && !focus && <MixedReceipt />}
      {['Claims', 'Files', 'Exceptions'].includes(tab) && (
        <>
          {inExceptions && !focus && (
            <section className="panel exception-teams" aria-label="Filter exceptions by team">
              <h2>Review by team</h2>
              <div>
                {['', 'Reviewer', 'Benefits', 'Pricing', 'Operations', 'Finance', 'Automation'].map(
                  (team) => (
                    <button
                      key={team}
                      aria-pressed={team ? owner === team : !owner}
                      onClick={() => {
                        turn(0);
                        navigate(team ? { tab, team } : { tab });
                      }}
                    >
                      {team || 'All teams'}{' '}
                      <span>
                        ·{' '}
                        {team ? issues.filter((r) => exceptionTeams(r).includes(team)).length : issues.length}
                      </span>
                    </button>
                  ),
                )}
              </div>
            </section>
          )}
          {focus && (
            <section className={'panel op-detail' + (inExceptions ? ' exception-case' : '')}>
              {inExceptions ? (
                <>
                  <div className="exception-nav">
                    <button
                      className="claim-button"
                      onClick={() =>
                        fromQueue || location.state?.fromAlerts
                          ? goTo(-1)
                          : navigate(owner ? { tab, team: owner } : { tab })
                      }
                    >
                      {fromQueue ? 'Back to review queue' : location.state?.fromAlerts ? 'Back to alerts' : 'Back to exceptions'}
                    </button>
                    {preview(focus)}
                  </div>
                  <div className="exception-heading">
                    <span className="badge tone0">
                      {focus.escalated ? 'Escalated' : human(focus.claim)}
                    </span>
                    <h2>{primary ? label(primary) : 'Claim review'}</h2>
                    <p>
                      Claim {short(focus.id)} · {focus.member || (focus.patientLinkProblems ? 'Member hidden' : 'Member unavailable')} · Received {stamp(focus.at)}
                    </p>
                  </div>
                </>
              ) : (
                <>
                  <div className="tools">
                    <h2>
                      {focus.scenario} · {short(focus.id)}
                    </h2>
                    {location.state?.fromAlerts && (
                      <button className="link" onClick={() => goTo(-1)}>
                        Back to alerts
                      </button>
                    )}
                    {preview(focus)}
                    <Link className="claim-button" to={review(focus)}>
                      Open claim
                    </Link>
                    <button className="link" onClick={() => navigate({ tab })}>
                      Close details
                    </button>
                  </div>
                  <p>
                    {focus.reference || focus.receipt} · {focus.member || (focus.patientLinkProblems ? 'Member hidden' : 'Member unavailable')} ·{' '}
                    {focus.owner ?? 'Unassigned'} ·{' '}
                    {focus.submissionIssue || focus.comparisonIssue || reservationHold(focus) || focus.approvalAuditIssue || focus.bankIssue ||
                    focus.responseIssue ||
                    focus.acknowledgmentIssue ||
                    focus.referenceIssues?.length ||
                    exception(focus) ? (
                      <ReviewBadge row={focus} open={() => showNote(focus)} />
                    ) : (
                      human(focus.claim)
                    )}
                  </p>
                </>
              )}
              {c && batch && (
                <>
                  {c.patientLinkProblems?.length && <PatientLinkEvidence claim={c} />}
                  {c.responseIssue && <RemittanceReply claim={c} />}
                  {inExceptions && (c.serviceReviewKey || c.serviceReviewIssue) && (
                    <ServiceReview key={c.id + c.version + (c.serviceReviewKey ?? 'audit')}
                      claim={c} batch={batch} role={role} submit={send}
                      disabled={!can('review_services') || !!c.bankIssue || !!reservationWarning ||
                        !paymentRecordsAgree(batch.id, c, focus)} />
                  )}
                  {(c.approvalAuditIssue || focus.approvalAuditIssue) && (
                    <ApprovalAuditHold role={role} />
                  )}
                  {reservationWarning && (
                    <div className="op-line" role="alert">
                      <strong>Payment paused · Finance review</strong>
                      <span>
                        {reservationWarning} Verify the original approval and reservation history
                        before taking action.
                      </span>
                      <Link className="link" to={path('Payments', batch.id)}>
                        Review reservation details
                      </Link>
                    </div>
                  )}
                  {inExceptions && c.remit === 'REJECTED' && (
                    <RejectionReview
                      key={c.id + ':' + c.version}
                      claim={c}
                      blocked={
                        !!reservationWarning ||
                        stale ||
                        !paymentRecordsAgree(batch.id, c, focus) ||
                        !!focus.responseIssue ||
                        !!focus.bankIssue
                      }
                      authorized={allowed(role, 'review_rejection')}
                      busy={mutation.isPending}
                      submit={send}
                    />
                  )}
                  {inExceptions && (c.remit === 'REJECTED' || (c.pendingReply && !financeAction)) && focus.returned && (
                    <Link className="claim-button" to={path('Payments', batch.id, c.id)}>
                      Review bank return
                    </Link>
                  )}
                  {tab === 'Exceptions' && !c.serviceReviewKey && !c.serviceReviewIssue && c.remit !== 'REJECTED' && (
                    <div className="next-step caution exception-step">
                      <div>
                        <strong>What happens next · {action && exceptionTeam(action)}</strong>
                        {action && <p>{action.title}</p>}
                        {findings.filter((code) => !c.responseIssue || code !== 'REMITTANCE_MISMATCH').map((code) => (
                          <p key={code}>
                            <b>{label(code)}</b>
                            {notes[code] && ' · ' + notes[code][1]}
                          </p>
                        ))}
                        <p>
                          {financeAction && focus.returned
                            ? 'Review the returned payment and confirm the outstanding balance.'
                            : c.pendingReply && !c.responseIssue
                            ? 'Operations must compare the archived reply with the sent 835 before confirming it.'
                            : c.escalated && c.updates.length
                            ? c.updates.at(-1)?.note
                            : primary && primary !== 'REMITTANCE_MISMATCH' && notes[primary]?.[2]}
                        </p>
                      </div>
                      {focus.comparisonIssue && mayAudit && (
                        <Link className="claim-button" to={path('Audit', focus.batch, focus.id)}>
                          Check comparison history
                        </Link>
                      )}
                      {needsPricingRecovery(focus) && mayAudit && (
                        <Link className="claim-button" to={path('Audit', focus.batch, focus.id)}>
                          Review pricing attempts
                        </Link>
                      )}
                      <Link
                        className="run-button"
                        to={
                          financeAction ? path('Payments', focus.batch, focus.id) : review(focus)
                        }
                      >
                        {financeAction
                          ? 'Review payment'
                          : 'Review claim and evidence'}
                      </Link>
                    </div>
                  )}
                  {(isReplayTarget || replayLinks.length > 0) && (
                    <div className="tools">
                      {isReplayTarget && (
                        <Link className="claim-button" to={path('Claims', focus.batch)}>
                          Compare with original
                        </Link>
                      )}
                      {replayLinks.map((r) => (
                        <Link className="claim-button" key={r.id} to={path('Claims', r.id)}>
                          Compare replay {short(r.id)}
                        </Link>
                      ))}
                    </div>
                  )}
                  {inExceptions ? (
                    <div className="exception-facts">
                      <span>
                        Assigned to<b>{human(focus.owner ?? 'Unassigned')}</b>
                      </span>
                      <span>
                        Payable
                        <b>{c.review?.total != null ? money(c.review.total) : 'Pending pricing'}</b>
                      </span>
                      <span>
                        Payment<b>{focus.returned ? 'Returned' : human(c.payment)}</b>
                      </span>
                      <span>
                        Remittance<b>{human(c.remit)}</b>
                      </span>
                    </div>
                  ) : (
                    <div className="op-line">
                      Received {stamp(focus.at)}{' '}
                      <b>
                        {c.review?.total != null ? money(c.review.total) : 'Unpriced'} ·{' '}
                        {focus.returned ? 'RETURNED' : c.payment} · {c.remit}
                      </b>
                    </div>
                  )}
                  <div key={c.id} className={inExceptions ? 'claim-evidence' : undefined}>
                    {inExceptions && <h3>Claim evidence</h3>}
                    {comparisonLink && !changed && !stale && (
                      <p role="status">{reassessed
                        ? 'Reassessment saved. The original finding remains in History.'
                        : 'No reassessment is currently available for this claim and role.'}</p>
                    )}
                    <div className={inExceptions ? 'evidence-grid' : 'op-grid'}>
                      <EvidenceSection folded={inExceptions} title="History" icon="history"
                        expanded={comparisonLink && (changed || reassessed)}
                        finding={changed ? 'Prior claim changed' : comparePrior ? 'Compare prior claims' : c.events.length + ' events · ' + c.updates.length + ' notes'}>
                        {comparePrior && <PriorClaims key={c.version} claim={c} focusChanges={comparisonLink && changed} disabled={!can('review_update')} send={send} />}
                        {c.events.map((e, i) => (
                          <div className="op-line" key={i}>
                            {stamp(e.at)}{' '}
                            <span>
                              {human(e.action)} · {e.actor} {e.amount !== null && money(e.amount)}
                            </span>
                          </div>
                        ))}
                        {c.updates.map((u) => (
                          <div key={u.revision}>
                            <p>
                              {stamp(u.at)} · {u.owner} · {u.note}
                            </p>
                            <InvestigationHistory entry={u} />
                          </div>
                        ))}
                      </EvidenceSection>
                      <EvidenceSection folded={inExceptions} title="Archive and outbound files" icon="file"
                        finding={withheld(focus) ? '837 verification required' : 'Receipt ' + short(c.receipt)}>
                        {withheld(focus) ? <p>Verify the receipt link and archive before using this file.</p> : <>
                        <p>{focus.reference || focus.receipt}</p>
                        <p>Receipt · {c.receipt}</p>
                        <p>
                          Archive SHA-256 · {c.submission?.source.sha256 ?? 'See verified file text'}
                        </p>
                        </>}
                        <AcknowledgmentWarnings claim={c} />
                        {!c.responseIssue && <RemittanceReply claim={c} />}
                        <IntakeResponses
                          claim={c}
                          s3={batch.s3Demo}
                          disabled={!can('retry_exchange')}
                          retry={(d) =>
                            send({
                              action: 'retry_exchange',
                              documentId: d.id,
                              failedAt: d.failedAt!,
                              id: c.id,
                              version: c.version,
                            })
                          }
                        />
                        {c.documents
                          .filter((d) => d.kind === '835')
                          .map((d) => (
                            <details key={d.id}>
                              <summary>
                                {d.kind} ·{' '}
                                {d.failed || d.responseFailed ? 'Failed' : d.sent ? 'Sent' : 'Queued'}{' '}
                                {d.response}
                              </summary>
                              <p>
                                {d.id} · {d.sentAt && stamp(d.sentAt)}
                              </p>
                              <p>{d.sha256}</p>
                              {c.responseIssue ? (
                                <p>Verify the remittance and reply records before continuing.</p>
                              ) : c.acknowledgmentIssue ? (
                                <p>
                                  Response details paused until Operations verifies the intake
                                  acknowledgments.
                                </p>
                              ) : (
                                <pre>{JSON.stringify(d.summary ?? d.acknowledgment, null, 2)}</pre>
                              )}
                              {batch.s3Demo && d.failedAt && (
                                <button
                                  className="run-button"
                                  disabled={!can('retry_exchange')}
                                  onClick={() =>
                                    send({
                                      action: 'retry_exchange',
                                      documentId: d.id,
                                      failedAt: d.failedAt!,
                                      id: c.id,
                                      version: c.version,
                                    })
                                  }
                                >
                                  Retry exchange
                                </button>
                              )}
                            </details>
                          ))}
                        {batch.s3Demo && (
                          <details>
                            <summary>Run object verification</summary>
                            {batch.objects.map((o) => (
                              <p key={o.key}>
                                {o.verified ? 'Verified' : 'Pending'} · {o.key}
                              </p>
                            ))}
                          </details>
                        )}
                      </EvidenceSection>
                      {['HELD', 'REJECTED'].includes(c.claim) && c.scenario !== 'exact-duplicate' && !c.reasons.includes('EXACT_DUPLICATE') && (
                        <EvidenceSection folded={inExceptions} title="Reprocess in a fresh local run"
                          expanded={needsPricingRecovery(focus) || location.state?.compareSchedule === c.id} icon="automation" finding={replayLinks.length ? replayLinks.length + (replayLinks.length === 1 ? ' linked run' : ' linked runs') : 'Compare schedule and roster'}>
                          <ReplayReference
                            correction={location.state?.compareSchedule === c.id || c.updates.at(-1)?.support_record?.step === 'RATE_DISPUTE'
                              ? { claim: c, current: batch.referenceVersion } : undefined}
                            versions={versions.data}
                            failed={versions.isError}
                            lines={c.submission?.lines}
                            disabled={!can('start')}
                            label={['bad-isa', 'reused-control'].includes(c.scenario)
                              ? 'Correct envelope and replay' : 'Replay with references'}
                            replay={(revision) => {
                              turn(0);
                              setQuery('');
                              filter('');
                              send({
                                action: 'start',
                                id: crypto.randomUUID(),
                                replayOf: c.id,
                                ...(c.updates.at(-1)?.support_record?.step === 'RATE_DISPUTE'
                                  ? {disputeEvent:c.updates.at(-1)!.support_record!.event} : {}),
                                trigger: settings.trigger,
                                empty: settings.empty,
                                ...(revision ? { referenceVersion: revision } : {}),
                              });
                            }}
                          />
                          <small>
                            {needsPricingRecovery(focus) && 'Confirm worker recovery with Engineering and check previous runs before starting another replay. '}
                            Runs all 14 scenarios with the selected schedule and roster. The original
                            remains unchanged.
                          </small>
                        </EvidenceSection>
                      )}
                    </div>
                  </div>
                </>
              )}
            </section>
          )}
          {!focus && location.state?.replayAlert && (
            <div className="op-line">
              <button className="claim-button" onClick={() => goTo(-1)}>
                {location.state.replayAlert === 'alerts' ? 'Back to alerts' : 'Back to run'}
              </button>
              {index.isError || (!index.isPending && !info) ? (
                <span role="alert">Refresh to verify this run.</span>
              ) : info && !index.isFetching && info.replayIssue !== 'CONFLICT' ? (
                <span role="status">This replay conflict is no longer reported.</span>
              ) : null}
            </div>
          )}
          {!focus && params.get('run') && (
            <div className="op-line">
              Run {short(run ?? '')} · {info?.problem ?? (info?.ready ? 'Ready' : 'Processing')}{' '}
              <Link className="claim-button" to={path(tab)}>All runs</Link>
            </div>
          )}
          {!focus && !params.get('claim') && params.getAll('run').length === 1 &&
            requestedRun === info?.id && (info?.replay || info?.replayIssue) && (
            <ReplayComparison mayAudit={mayAudit} run={info} rows={rows} stale={index.isError} />
          )}
          {(!inExceptions || !focus) && (
            <>
              {tab === 'Exceptions' &&
                runs
                  .filter((r) => r.problem)
                  .map((r) => (
                    <div key={r.id} className="op-line panel">
                      {short(r.id)} · {r.problem}
                      <button
                        disabled={!can('retry')}
                        className="link"
                        onClick={() => send({ action: 'retry', id: r.id })}
                      >
                        Retry run
                      </button>
                    </div>
                  ))}
              <section className="panel">
                <div className={pipeline || tab === 'Files' ? 'tools pipeline-tools' : 'tools'}>
                  <h2>
                    {pipeline ? 'Claim pipeline' : showMixed && mixedCount ? 'Claims in runs' : scoped ? view + ' claims' : tab} <em>{list.length}</em>
                  </h2>
                  {pipeline && <EmployerFilter rows={rows} value={employer} change={value => {
                    const next = new URLSearchParams(params);
                    if (value) next.set('employer', value);
                    else next.delete('employer');
                    turn(0);
                    setParams(next, { replace: true, state: location.state });
                  }} />}
                  {pipeline && <Link className="claim-button" onClick={resetTab}
                    to="/operations?tab=Files&view=All+teams">Files</Link>}
                  {tab === 'Files' && <Link className="claim-button" onClick={resetTab}
                    to="/operations?tab=Claims&view=All+teams">Claim pipeline</Link>}
                  <input
                    type="search"
                    aria-label="Search across runs"
                    placeholder="Claim, member, receipt, bank or file"
                    value={query}
                    onChange={(e) => {
                      setQuery(e.target.value);
                      turn(0);
                    }}
                  />
                  <select
                    aria-label="Filter state"
                    value={status}
                    onChange={(e) => {
                      filter(e.target.value);
                      turn(0);
                    }}
                  >
                    <option value="">All states</option>
                    {Array.from(
                      new Set(
                        rows.flatMap((r) => [
                          r.claim,
                          r.payment,
                          r.remit,
                          ...reasons(r),
                          ...r.docs.map((d) => d.kind),
                        ]),
                      ),
                    )
                      .filter(Boolean)
                      .sort()
                      .map((k) => (
                        <option key={k} value={k}>
                          {label(k)}
                        </option>
                      ))}
                  </select>
                </div>
                {tab === 'Claims' ? (
                  <div className="operations-claims">
                    {list.slice(page * 12, page * 12 + 12).map(r => {
                      const entry = entries.get(r.id);
                      const tasks = entry?.tasks ?? tasksFor(r);
                      const relevant = scoped ? tasks.filter(t => taskView(t) === view) : tasks;
                      const state = r.escalated ? 'Escalated' : holds.has(r.id) || r.claim === 'HELD' ? 'On hold'
                        : r.claim === 'REVIEW' ? 'Ready for review' : human(r.claim);
                      return (
                        <ClaimEvent key={r.id} row={r} at={r.at}
                          reason={reasons(r).length && !r.escalated
                            ? <ReviewBadge row={r} open={() => showNote(r)} /> : null}>
                          <span className="claim-event-title">{entry?.state ?? state} · {r.type === '837I' ? 'Institutional' : r.type === '837P' ? 'Professional' : 'Invalid file'}</span>
                          {entry ? <PipelineWork entry={entry} /> : <span className="claim-event-work">{relevant.map(t => {
                            const action = taskView(t) === 'Integration' ? 'Integration · ' + t.title : taskLabel(t);
                            return scoped ? action : t.stage + ' · ' + action;
                          }).join(' · ')}</span>}
                          <span className="claim-event-meta">
                            {r.patientLinkProblems ? patientLinkSummary(r) : r.member || 'Member unavailable'}
                            {' · Run '}{short(r.batch)}
                            {r.payment !== 'NONE' && ' · Payment ' + (r.returned ? 'returned' : human(r.payment).toLowerCase())}
                          </span>
                        </ClaimEvent>
                      );
                    })}
                  </div>
                ) : (
                <div className="scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Claim / Run</th>
                        <th>Received</th>
                        <th>{tab === 'Files' ? 'Inbound / archive' : 'Claim'}</th>
                        <th>
                          {tab === 'Files' ? 'Outbound' : inExceptions ? 'Next team' : 'Payment'}
                        </th>
                        <th>Review</th>
                      </tr>
                    </thead>
                    <tbody>
                      {list.slice(page * 12, page * 12 + 12).map((r) => (
                        <tr key={r.id}>
                          <td data-field="Claim / Run">
                              <button
                                className="link"
                                onClick={() => {
                                  navigate(
                                    inExceptions && owner
                                      ? { tab, team: owner, claim: r.id }
                                      : { tab, claim: r.id },
                                  );
                                }}
                              >
                                {r.scenario.replaceAll('-', ' ')} · {short(r.id)}
                              </button>
                            <small>
                              {!inExceptions && short(r.batch) + ' · '}
                              {r.patientLinkProblems ? patientLinkSummary(r) : r.member}
                            </small>
                          </td>
                          <td data-field="Received">{stamp(r.at)}</td>
                          <td data-field={tab === 'Files' ? 'Inbound / archive' : 'Claim'}>
                            {tab === 'Files' ? preview(r) : human(r.claim)}
                          </td>
                          <td
                            data-field={
                              tab === 'Files' ? 'Outbound' : inExceptions ? 'Next team' : 'Payment'
                            }
                          >
                            {tab === 'Files' ? (
                              <button
                                className="link"
                                onClick={() => navigate({ tab, claim: r.id })}
                              >
                                {r.docs.map((d) => d.kind + ' ' + d.state).join(' · ') || 'Pending'}
                              </button>
                            ) : inExceptions ? (
                              <>
                                {claimTasks(r).map((task) => (
                                  <small key={task.stage + task.title}>{taskLabel(task)}</small>
                                ))}
                              </>
                            ) : r.returned ? (
                              'Returned'
                            ) : (
                              human(r.payment)
                            )}
                          </td>
                          <td data-field="Review">
                            <ReviewBadge row={r} open={() => showNote(r)} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                )}
                {!list.length && <p className="empty">{showMixed && mixedCount ? 'No matching claims in runs.' : scoped && !query && !status
                  ? 'No claims currently need ' + view + ' review.' : 'No matching claims.'}</p>}
                {(tab !== 'Claims' || list.length > 12 || page > 0) && <div className="op-line">
                  <button className="link" disabled={!page} onClick={() => turn(page - 1)}>
                    Previous
                  </button>
                  Page {page + 1}
                  <button
                    className="link"
                    disabled={(page + 1) * 12 >= list.length}
                    onClick={() => turn(page + 1)}
                  >
                    Next
                  </button>
                </div>}
              </section>
            </>
          )}
          {tab === 'Files' && (
            <Link className="claim-button" to="/operations/intake">View all receipts including transport-only files</Link>
          )}
        </>
      )}
      {tab === 'Payments' && simulation && (
        <div className="payment-mode">
          <strong>Local payments only</strong>
          <span>Stripe dispatch is blocked. Switching teams cannot provide independent Finance approval.</span>
        </div>
      )}
      {paymentFocus && (
        <section className="panel claim-payment" tabIndex={-1} aria-label="Claim payment">
          {location.state?.fromReviewQueue && (
            <button className="claim-button" onClick={() => goTo(-1)}>
              Back to review queue
            </button>
          )}
          {location.state?.paymentAlert && (
            <button className="claim-button" onClick={() => goTo(-1)}>
              {location.state.paymentAlert === 'alerts' ? 'Back to alerts' : 'Back to run'}
            </button>
          )}
          {run && detail.isPending ? (
            <p role="status">Loading claim payment…</p>
          ) : !stale && batch && c && focus && info && run === batch.id &&
            c.receipt === focus.receipt && c.claim === 'REVIEW' && focus.claim === 'REVIEW' ? (
            <>
              <h2>Awaiting Claims Review</h2>
              <p>Claims Review must approve this claim before Finance can check funds and authorize payment.</p>
              <Link className="claim-button" to={path('Payments')}>Payment batches</Link>
            </>
          ) : !payment || !batch || !focus || !c || !info || !paymentCurrent || stale ? (
            <>
              <h2>Payment unavailable</h2>
              {sharedReference ? (
                <section className="bank-lookup" aria-label="Shared bank reference">
                  <p>Bank reference · {sharedReference}</p>
                  <SharedReference
                    reference={sharedReference}
                    matches={rows.filter((row) =>
                      bankReferences(row).some((ref) => ref.toLowerCase() === sharedReference),
                    )}
                  />
                </section>
              ) : (
                <p role="alert">
                  The claim and run could not be verified together. Refresh the records or select a payment from the batch list.
                </p>
              )}
              <Link className="claim-button" to={path('Payments')}>
                Payment batches
              </Link>
            </>
          ) : (
            <>
              <div className="payment-heading">
                <div>
                  <small>
                    Run {short(batch.id)} · Claim {short(c.id)}
                  </small>
                  <h2>{focus.reservationIssue || focus.approvalAuditIssue ? 'Needs verification'
                    : payment.verification === 'Awaiting settlement' && c.payment === 'NONE' ? 'Awaiting reservation'
                    : payment.verification === 'Awaiting settlement' && c.payment === 'AWAITING_FUNDS' ? 'Awaiting funds'
                    : payment.verification}</h2>
                </div>
                <ClaimAudit key={c.id} local={c} batch={batch} role={role} />
              </div>
              <div className="payment-amounts">
                <span>
                  Approved<b>{money(payment.approvedCents)}</b>
                </span>
                <span>
                  Net paid<b>{money(payment.paidCents)}</b>
                </span>
                <span>
                  Outstanding<b>{money(payment.outstandingCents)}</b>
                </span>
              </div>
              {paymentIntegrations && role === 'finance' && !batch.s3Demo &&
                <OperationsPayout batch={batch} claim={c} can={can} send={send}
                  blocked={paymentBlocked(c) || !!focus.approvalAuditIssue || info.revoked.includes('payment_approver')} />}
              <div className="finance-progress">
                <span>Payment <b>{focus.returned ? 'Returned' : human(c.payment)}</b></span>
                <span>835 remittance <b>{human(c.remit)}</b></span>
              </div>
              <div className="payment-links">
                {c.remit === 'REJECTED' && (
                  <Link className="claim-button" to={path('Exceptions', batch.id, c.id)}>
                    Review 835 rejection
                  </Link>
                )}
                <Link className="claim-button primary" to={review(focus)}>
                  {c.pendingReply && !c.responseIssue ? 'Review archived 835 reply' : 'Open claim'}
                </Link>
                <Link className="claim-button" to={path('Payments', batch.id)}>
                  View payment batch
                </Link>
                {(c.serviceReviewKey || c.serviceReviewIssue || exception(focus)) && (
                  <Link className="claim-button" to={path('Exceptions', batch.id, c.id)}>
                    {c.serviceReviewKey || c.serviceReviewIssue ? 'Operations service review' : 'Review exception'}
                  </Link>
                )}
              </div>
              <p>Payment trace · {payment.trace}</p>
              {location.state?.paymentAlert && !focus.missingPaymentActor && (
                <p role="status">
                  The latest records no longer flag a missing actor ID. Check the current payment
                  status and audit trail before continuing.
                </p>
              )}
              <ReservationReview row={focus} batch={batch} claim={c} />
              {(c.approvalAuditIssue || focus.approvalAuditIssue) && (
                <ApprovalAuditHold role={role} />
              )}
              {payment.verification === 'Needs verification' && (
                <p role="alert">{payment.issues}</p>
              )}
              {focus.returned && !batch.s3Demo ? (
                <ReturnReview
                  key={c.id + '-' + c.version + '-' + paymentBlocked(c) + '-' + !!c.referenceIssues?.includes('SUBMISSION_MISMATCH')}
                  claim={c}
                  send={send}
                  authorized={
                    allowed(role, 'review_return') && !info.revoked.includes('payment_approver')
                  }
                  disabled={!can('review_return')}
                  blocked={paymentBlocked(c)}
                />
              ) : payment.reference ? (
                <p>Bank confirmation · {payment.reference}</p>
              ) : (
                <p>Open the claim to check funding and the next payment action.</p>
              )}
              <RemittanceLines key={c.id} claim={c} payment={payment} trigger={batch.trigger}
                blocked={paymentBlocked(c) || !!focus.approvalAuditIssue || !!focus.submissionIssue ||
                  !!focus.comparisonIssue || !!focus.referenceIssues?.length} />
              <RemittanceReply claim={c} />
            </>
          )}
        </section>
      )}
      {tab === 'Payments' && !paymentFocus && !showHistory && (
        <>
          {location.state?.fromReviewQueue && (
            <button className="claim-button" onClick={() => goTo(-1)}>Back to review queue</button>
          )}
          {financeHome ? <>
            <div className="finance-toolbar">
              <h2>Claims &amp; funding</h2>{historyLink}
              <select aria-label="Finance organization" value={org}
                onChange={e => navigate(e.target.value ? {tab,organization:e.target.value} : {tab})}>
                <option value="">All organizations</option>
                {org && !organizations.labels.has(org) && <option value={org}>Organization unavailable</option>}
                {[...organizations.labels].sort((a,b) => a[1].localeCompare(b[1])).map(([id,label]) =>
                  <option key={id} value={id}>{label}</option>)}
              </select>
              {sources.length > 1 && <select aria-label="Funding account" value={funding?.account ?? ''}
                onChange={e => navigate({tab, organization:org, ledger:e.target.value})}>
                <option value="">Choose an account</option>
                {sources.map(s => <option key={s.id} value={s.account}>…{s.stripe?.platformSuffix} · {short(s.account)}</option>)}
              </select>}
              {!org && !checkSetup && <select aria-label="Select funding run" value={run ?? ''}
                onChange={e => navigate({tab, ledger:e.target.value})}>
                {runs.map(r => <option key={r.id} value={r.id}>
                  {r.s3 ? 'S3' : 'Local'} · {short(r.id)} · {new Date(r.at).toLocaleString('en-US', {month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})}
                </option>)}
              </select>}
              {checkSetup && role==='finance' && !simulation &&
                <Link className="claim-button" to={'/operations?tab=Settings&section=funding-policy&view=Finance'+(funding?'&connection='+funding.id:org?'&employer='+encodeURIComponent(org):'')}>Funding policy</Link>}
              {(!org || funding) && <Link className="claim-button" to={run && (!checkSetup || funding) ? path('Payments',run) : '/operations?tab=Payments'}>Funding &amp; settlement</Link>}
              {(simulation || paymentIntegrations) && role === 'finance' &&
                <Link className="claim-button" to="/operations?tab=Settings&section=payments&view=Finance">{simulation ? 'Payment integrations' : 'Connections setup'}</Link>}
            </div>
            {stripePanel}
            {checkSetup && role==='finance' && !simulation && (board.isPending ? <p>Checking funding requests…</p> :
              <FundingRequests key={org} routes={board.data?.rows ?? []} sources={organizations.sources}
                organization={org} unavailable={stale || !board.isSuccess} />)}
            <div id="payer-account" className="cash-ledger">
              {checkSetup && !board.isSuccess ? <p>Checking funding source…</p> :
                !org && checkSetup ? null :
                org && !funding ? <p role="status">{sources.length > 1 ? 'Choose a funding account.' : 'No verified funding connection for this selection. Open a claim to review its routing.'}</p> :
                funding ? <PayerFunding key={funding.id} route={funding} disabled={board.isFetching || stale} /> :
                batch ? <LedgerSummary batch={batch} stale={stale || ledgerStale || !info || batch.id !== run} />
                : <p role="status">{detail.isPending && run ? 'Loading ledger…' : 'Ledger unavailable for this run.'}</p>}
            </div>
            {!org && (!checkSetup || !!params.get('ledger') || board.data?.rows.some(r => r.account === run && r.fixtureRuns && r.current)) && batch && batch.id===run && !stale && allowed(role,'select_payments') &&
              <FinanceSelection key={batch.id} batch={batch} blocked={paymentBlocked} send={send}
                routes={role==='finance' && checkSetup && board.isSuccess
                  ? board.data.rows.filter(row=>row.account===batch.id && row.fixtureRuns) : []}
                disabled={!can('select_payments') || ledgerBlocked || !info || info.revoked.includes('payment_approver')} />}
            {index.isError ? <p role="alert">Refresh to verify outstanding claims.</p> :
              <FinanceQueue key={org} organization={r => organizations.labels.get(organizations.keys.get(r.id) ?? '')}
                rows={outstanding.filter(inScope)} history={rows.filter(r => inScope(r) && r.claim === 'APPROVED' && paid(r))}
                connections={checkSetup && board.isSuccess ? board.data.rows : []} run={run} holds={holds} routingPending={checkSetup && !board.isSuccess} />}
          </> : <>
          <Link className="claim-button" to={'/operations?' + new URLSearchParams({
            tab:'Payments', view:'Finance', ledger: run ?? '',
          })}>Outstanding claims</Link>
          <div className="finance-toolbar">
            <h2>Payment batches</h2>
            {selection}
            {(simulation || paymentIntegrations) && role === 'finance' && (
              <Link className="claim-button" to="/operations?tab=Settings&section=payments&view=Finance">{simulation ? 'Payment integrations' : 'Connections setup'}</Link>
            )}
          </div>
          <section className="panel finance-batch">
            {!batch && <p>{detail.isPending && run ? 'Loading payment batch…' : 'No payment batch available.'}</p>}
            {batch && (
              <>
                <div className="finance-overview">
                <LedgerSummary batch={batch} stale={stale || ledgerStale || !info || batch.id !== run} />
                <section aria-label="Batch funding" className="ledger-summary">
                  <div className="ledger-heading">
                    <h3>{batch.s3Demo ? 'Funding unavailable' : !group.length ? 'No reservations due'
                      : batchBlocked ? 'Reservation on hold' : batch.funded ? 'Review and reserve funds' : 'Funding required'}</h3>
                    <strong>{group.length} awaiting reservation · {money(total)}</strong>
                  </div>
                  {batch.s3Demo ? <p>Group reservations and returns are local only.</p>
                    : !group.length ? <p>No approved claims are waiting for funds.</p>
                    : batchBlocked ? <p>Finance can review the batch once all checks pass.</p>
                    : batch.funded ? <p>Reserve the approved amount for these claims. Payment requires a separate step.</p>
                    : waiting ? <p>Shortfall · {money(total)}. Replenish the test account, then confirm the reservation.</p>
                    : <p>Shortfall · {money(total)}. No funds will be reserved.</p>}
                  <div className="batch-funding-actions">
                    {!batchBlocked && !batch.funded && (waiting ? (
                      <button className="run-button" disabled={!can('replenish')} onClick={() => {
                        if (confirm('Add $5,000 to this empty test account? No claims will be paid.'))
                          send({ action: 'replenish', id: waiting.id, version: waiting.version });
                      }}>Add $5,000 to account</button>
                    ) : (
                      <button className="run-button" onClick={() => {
                        if (confirm('Record the funding shortfall for all ' + group.length + ' approved claims?'))
                          send({ action: 'group', reportShortfall: true, batch: batch.id, total,
                            items: group.map(({ id, version }) => ({ id, version })) });
                      }}>Record funding shortfall</button>
                    ))}
                    {batch.funded && <button className="run-button" disabled={batchBlocked}
                      onClick={() => {
                        if (confirm('Reserve ' + money(total) + ' for all ' + group.length +
                            ' approved claims in this local run?'))
                          send({ action: 'group', batch: batch.id, total,
                            items: group.map(({ id, version }) => ({ id, version })) });
                      }}>Approve and reserve batch</button>}
                    <Link className="claim-button" to={'/runs?batch=' + batch.id + (group.length ? '&claim=' + (waiting ?? group[0]).id : '')}>
                      Open funding and bank controls
                    </Link>
                  </div>
                </section>
                </div>
                {incompleteGroup && (
                  <p role="alert">
                    Reservation paused. Refresh Operations and verify the approved claims against
                    the selected run.
                  </p>
                )}
                {invalidAcknowledgment && (
                  <p role="alert">
                    Reservation paused. Check intake acknowledgments for the affected claims.
                  </p>
                )}
                {sourceHolds.length > 0 && (
                  <div role="alert" className="payment-links">
                    <p>
                      Reservation paused. Operations needs to verify the original 837 for{' '}
                      {sourceHolds.length} {sourceHolds.length === 1 ? 'claim' : 'claims'} before this batch can be reserved.
                    </p>
                    {sourceHolds.map(item => (
                      <Link key={item.id} className="claim-button" to={'/runs?batch=' + batch.id + '&claim=' + item.id}>
                        Review 837 · {short(item.id)}
                      </Link>
                    ))}
                  </div>
                )}
                {invalidReference && (
                  <p role="alert">
                    Reservation paused. Check the flagged patient, duplicate or pricing evidence below.
                  </p>
                )}
                {invalidResult && (
                  <p role="alert">
                    Approval and reservation records disagree. Check claim history before reserving
                    funds.
                  </p>
                )}
                <h3 className="finance-title">Approved claims · {batch.claims.filter(x => x.claim === 'APPROVED').length}</h3>
                {!batch.claims.some(x => x.claim === 'APPROVED') && <p>Approved claims will appear here after claims review.</p>}
                {batch.claims
                  .filter((x) => x.claim === 'APPROVED')
                  .map((x) => {
                    const blocked = paymentBlocked(x) || !!x.referenceIssues?.includes('SUBMISSION_MISMATCH');
                    const current = paymentRecordsAgree(batch.id, x, paymentRows.get(x.id));
                    const returned = x.events.find((e) => e.action === 'PAYMENT_RETURNED');
                    const trace = x.events.find((e) => e.action === 'RESERVE')?.evidence_ref;
                    return (
                      <div className="op-line finance-row" key={x.id}>
                        <div className="finance-fields">
                          <Link to={'/runs?batch=' + batch.id + '&claim=' + x.id}>
                            <small>Claim · {short(x.id)}</small>
                            {human(x.scenario.toUpperCase().replaceAll('-', '_'))}
                          </Link>
                          <span><small>Approved</small>{x.review?.total != null ? money(x.review.total) : 'Unavailable'}</span>
                          <span><small>Payment</small>{returned ? 'Returned' : human(x.payment)}</span>
                          <span><small>835 remittance</small>{human(x.remit)}</span>
                          <Link className="claim-button" to={path('Payments', batch.id, x.id)}>
                            View payment
                          </Link>
                        </div>
                        <span className="finance-evidence">
                          {x.bankDispatch?.state === 'PENDING' && (
                            <strong>Bank confirmation pending · </strong>
                          )}
                          {x.bankDispatch?.state === 'REJECTED' && (
                            <strong>
                              {payoutReview(x)
                                ? 'Rejection reviewed · Funds on hold'
                                : 'Bank payout rejected'}{' '}
                              ·{' '}
                            </strong>
                          )}
                          {x.bankIssue && (
                            <strong>
                              {x.approvalAuditIssue ? 'Check approval audit' : 'Check bank history'}{' '}
                              ·{' '}
                            </strong>
                          )}
                          {x.responseIssue && <strong>Check 835 response · </strong>}
                          {current && x.pendingReply && <strong>Operations · Confirm archived 835 reply · </strong>}
                          {x.referenceIssues?.includes('DUPLICATE_EVIDENCE_MISMATCH') && (
                            <strong>Check duplicate evidence · </strong>
                          )}
                          {x.referenceIssues?.includes('SUBMISSION_MISMATCH') && <strong>Verify original 837 · </strong>}
                          {x.referenceIssues?.includes('PATIENT_LINK_MISMATCH') && (
                            <strong>Check patient link · </strong>
                          )}
                          {x.acknowledgmentIssue && <strong>Check acknowledgments · </strong>}
                          {traceBlocked(batch, x.id)
                            ? 'Check batch evidence'
                            : reservationEvidence(x.payment, x.review?.total ?? null, x.events)
                                .label}{' '}
                          {trace && ' · Batch ' + short(trace)}
                        </span>
                        {conflicts.has(x.id) && <p role="alert">Bank reference shared with another claim. Review the reference in Settlement review.</p>}
                        {!current && (
                          <p role="alert">
                            Payment records differ. Refresh Operations before reviewing this
                            payment.
                          </p>
                        )}
                        {returned && !batch.s3Demo && (
                          <ReturnReview
                            key={x.id + '-' + x.version + '-' + blocked}
                            claim={x}
                            send={send}
                            authorized={
                              allowed(role, 'review_return') &&
                              !!info &&
                              !info.revoked.includes('payment_approver')
                            }
                            disabled={!can('review_return')}
                            blocked={blocked}
                          />
                        )}
                        {!returned &&
                          !blocked &&
                          !batch.s3Demo &&
                          ['SETTLED', 'RECONCILED'].includes(x.payment) &&
                          (x.bankDispatch ? (
                            <form
                              className="tools dispatch-return"
                              onSubmit={(e) => {
                                e.preventDefault();
                                if (
                                  !can('return_payment') ||
                                  info?.revoked.includes('payment_approver')
                                )
                                  return;
                                const reference = String(
                                  new FormData(e.currentTarget).get('reference'),
                                )
                                  .trim()
                                  .toLowerCase();
                                if (
                                  confirm(
                                    'Verify the bank return and record it against this claim?',
                                  )
                                )
                                  send({
                                    action: 'return_payment',
                                    id: x.id,
                                    version: x.version,
                                    reference,
                                  });
                              }}
                            >
                              <label>
                                Return reference
                                <input
                                  required
                                  name="reference"
                                  autoComplete="off"
                                  placeholder="Bank return ID"
                                  pattern="[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}"
                                />
                              </label>
                              <button
                                className="run-button"
                                disabled={
                                  !can('return_payment') ||
                                  !!info?.revoked.includes('payment_approver')
                                }
                              >
                                Verify and record return
                              </button>
                            </form>
                          ) : (
                            <button
                              className="claim-button"
                              disabled={
                                !can('return_payment') ||
                                !!info?.revoked.includes('payment_approver')
                              }
                              onClick={() => {
                                if (
                                  confirm(
                                    'Record a simulated bank return? This keeps the settlement history and flags the amount for review.',
                                  )
                                )
                                  send({
                                    action: 'return_payment',
                                    id: x.id,
                                    version: x.version,
                                    reference: crypto.randomUUID(),
                                  });
                              }}
                            >
                              Record bank return
                            </button>
                          ))}
                      </div>
                    );
                  })}
              </>
            )}
          </section>
          {batch && <ReservationGroups canBrowse={canBrowse} batch={batch} key={'reservations-' + batch.id} />}
          {batch && (
            <SettlementReview
              ledgerBlocked={ledgerBlocked}
              conflicts={conflicts}
              stale={stale}
              key={'settlement-' + batch.id}
              batch={batch}
              rows={rows}
              disabled={
                ledgerBlocked || !can('settle') || !!info?.revoked.includes('payment_approver') || detail.isError
              }
              send={send}
            />
          )}
          <section className="panel">
            <h2>Outstanding by run · {sum(outstanding)}</h2>
            {runs.map((r) => {
              const matches = outstanding.filter((x) => x.batch === r.id);
              return matches.length ? (
                <Link className="op-line" key={r.id} to={path('Payments', r.id)}>
                  {short(r.id)} · {matches.length} unpaid<b>{sum(matches)}</b>
                </Link>
              ) : null;
            })}
          </section>
          {role === 'finance' && <PayeePanel />}
          {simulation && role !== 'finance' && allowed(role, 'group') && (
            <PaymentRehearsal finance={false} />
          )}
          {batch && !batch.s3Demo && batch.ready && info && !info.replay && !info.replayIssue && !stale && (
            ledgerBlocked ? (
              <section className="panel" aria-label="Funding simulation">
                <h2>Funding simulation paused</h2>
                <p>Verify the run ledger in Payment batches before comparing funding proposals.</p>
              </section>
            ) : (
              <details key={'simulation-' + batch.id} className="panel finance-tools">
                <summary>Compare funding scenarios</summary>
                <FundingReview batch={batch} />
              </details>
            )
          )}
          </>}
        </>
      )}
      {tab === 'Reports' && !index.isError && <Reports data={data} />}
      {tab === 'Audit' &&
        (mayAudit ? (
          !auditTarget && (requestedRun || params.get('claim')) ? (
            <p role="alert">Audit record unavailable. Check the run or claim ID.</p>
          ) : (
            <>
              <nav className="audit-switch" aria-label="Audit views">
                <Link className="claim-button" aria-current={!integrationAudit ? 'page' : undefined} to="/operations?tab=Audit">All events</Link>
                <Link className="claim-button" aria-current={integrationAudit ? 'page' : undefined} to="/operations?tab=Audit&section=integration">Integration audit</Link>
              </nav>
              <Audit key={integrationAudit ? 'integration' : auditTarget} data={data} initialSearch={auditTarget} integration={integrationAudit} />
            </>
          )
        ) : (
          <p role="alert">Audit access requires an admin or observer role.</p>
        ))}
      {tab === 'Reference data' && allowed(role, 'reference') && (
        <>
          <ScheduleDates
            batch={info?.ready && !info.s3 ? info.id : undefined}
            selection={selection}
          />
          <WorkbookReview />
        </>
      )}
      {tab==='Reference data' && role==='admin' && <SchedulePanel controls role={role}/>}
      {tab === 'Claims' && view !== 'Integration' && <SchedulePanel role={role}/>}
      {tab === 'Reference data' &&
        (versions.data ? (
          <ReferenceAdmin
            batch={info?.ready && !info.s3 ? info.id : undefined}
            catalog={versions.data}
            admin={allowed(role, 'reference')}
            start={(version) =>
              send({
                action: 'start',
                id: crypto.randomUUID(),
                referenceVersion: version,
                empty: settings.empty,
                trigger: settings.trigger,
              })
            }
          />
        ) : (
          <section className="panel">
            <p>{versions.isError ? 'Could not load reference data.' : 'Loading reference data…'}</p>
          </section>
        ))}
      {tab === 'Employers' &&
        (allowed(role, 'register_employer') ? (
          <Employers role={role} batch={stale || !info ? null : batch} selection={selection} />
        ) : (
          <p role="alert">Employer setup requires administrator access.</p>
        ))}
      {tab === 'Access' && (
        <section className="panel">
          <div className="tools">
            <h2>Run permissions</h2>
            {selection}
          </div>
          <p>
            API role · {role}. Sandbox permits all synthetic actions. Server settings can restrict
            writes to one role. Demo stays independent.
          </p>
          <h3>Escalation ownership</h3>
          <p>
            Reviewers route claims to a role. Only the assigned specialist role can add findings or
            return an escalation. Approval stays with the reviewer.
          </p>
          <div className="op-line">
            <b>Benefits</b>
            <span>Coverage, eligibility and provider roster</span>
          </div>
          <div className="op-line">
            <b>Pricing</b>
            <span>Rates, service lines and adjustments</span>
          </div>
          <h3>Batch access</h3>
          {info &&
            (['reviewer', 'payment_approver'] as const).map((r) => {
              const revoked = info.revoked.includes(r);
              return (
                <div className="op-line" key={r}>
                  <span>
                    {r === 'reviewer'
                      ? 'Reviewer · notes, decisions and escalation'
                      : 'Finance · reservation, payout, returns and reconciliation'}
                  </span>
                  <b>{revoked ? 'Revoked' : 'Granted'}</b>
                  <button
                    disabled={!can('access')}
                    className="link"
                    onClick={() =>
                      send({ action: 'access', batch: info.id, role: r, revoked: !revoked })
                    }
                  >
                    {revoked ? 'Restore' : 'Revoke'} {r === 'reviewer' ? 'reviewer' : 'finance'}
                  </button>
                </div>
              );
            })}
          <EmployeeMapping />
          <h3>Access boundaries</h3>
          <p>
            Employee sign-in is planned through Okta. Partner accounts only drop and collect files
            through Rezilient SFTP.
          </p>
          <p>
            Admins manage access, reference versions, runs, delivery retries and settings. Observers
            can inspect records. These accounts simulate staff roles without production sign-in.
          </p>
        </section>
      )}
      {tab === 'Tests' && role === 'sandbox' && <ReviewLab />}
      {tab === 'Tests' && (
        <section className="panel">
          <div className="tools">
            <h2>Scenario console</h2>
            {selection}
            <button
              className="run-button"
              disabled={!can('start')}
              onClick={() =>
                send({
                  action: 'start',
                  trigger: settings.trigger,
                  empty: settings.empty,
                  id: crypto.randomUUID(),
                })
              }
            >
              Run 14 scenarios
            </button>
          </div>
          {batch &&
            (batch.s3Demo || batch.referenceVersion || info?.replay || info?.replayIssue ? (
              <p>Choose a baseline local run for these checks.</p>
            ) : (
              <PilotEvidence
                key={batch.id}
                batch={batch}
                current={!!info && !stale && batch.id === run}
              />
            ))}
        </section>
      )}
      {tab === 'Tests' && <RecoveryStatusPanel />}
      {tab === 'Tests' && batch && !batch.s3Demo && !info?.replay && !info?.replayIssue && (
        <ReviewReadiness batch={batch} key={'readiness-' + batch.id} />
      )}
      {tab === 'Tests' && batch && !batch.s3Demo && !batch.referenceVersion && info && !info.replay && !info.replayIssue && !stale && (
        <RoutingPreview key={batch.id} batch={batch} />
      )}
      {tab === 'Tests' && batch && <HoldGuide key={'holds-' + batch.id} batch={batch} />}
      {tab === 'Benefits' && <PlanManager role={role} />}
      {connectionPage && managedConnections && <nav className="settings-sections" aria-label="Connections">
        <Link className="claim-button" to="/operations?tab=Settings&section=communications&view=Integration">Communications</Link>
      </nav>}
      {connectionPage && (role === 'admin' || role === 'finance') && <PaymentIntegrations role={role}
        hold={activeHold?.connection === targetConnection ? activeHold : undefined} />}
      {tab === 'Settings' && !connectionPage && (
        <SettingsMenu mayAudit={mayAudit} directTest={directTest} sandboxFinance={simulation && role === 'finance'} paymentIntegrations={paymentIntegrations} data={data} save={send} stale={stale} editable={allowed(role, 'configure')} disabled={!can('configure')} />
      )}
    </main>
  );
}
function SettingsMenu({ data, save, stale, editable, disabled, paymentIntegrations, sandboxFinance, directTest, mayAudit }: {
  mayAudit: boolean; stale: boolean;
  sandboxFinance: boolean; directTest: boolean; paymentIntegrations: boolean;
  data: Overview; save: (input: Action) => void; editable: boolean; disabled: boolean;
}) {
  const [params, navigate] = useSearchParams();
  const communications=useContext(ScheduleEnabled) && data.role==='admin';
  const finance=data.role==='finance';
  const sections = [
    ...(finance && paymentIntegrations && !sandboxFinance ? [{id:'funding-policy',name:'Funding policy'}] : []),
    ...(editable ? [{ id: 'edi', name: 'EDI templates' }] : []),
    ...(allowed(data.role, 'register_employer') ? [{ id: 'onboarding', name: 'Organization onboarding' }] : []),
    ...(!finance || !(paymentIntegrations || sandboxFinance) ? [{id:'environment', name:'Environment & defaults'}] : []),
    ...(editable ? [{ id: 'routes', name: 'Integration routes' }] : []),
    ...(communications ? [{id:'communications',name:'Communications'}] : []),
    ...(editable ? [{ id: 'developer', name: 'Developer tools' }] : []),
    ...(sandboxFinance || (paymentIntegrations && (finance || data.role==='admin')) ? [{ id: 'payments', name: sandboxFinance ? 'Payment integrations' : 'Connections setup' }] : []),
    ...(editable ? [{ id: 'workflows', name: 'Workflow diagrams' }] : []),
  ];
  const active = sections.find(section => section.id === params.get('section')) ?? sections[0]!;
  return <>
    {editable && <DemoSetting />}
    {finance && <h2 className="settings-owner">Finance settings</h2>}
    <nav className="settings-sections" aria-label="Settings sections">
      {sections.map(({ id, name }) => (
        <button key={id} className="claim-button" aria-pressed={active.id === id}
          onClick={() => {
            if (active.id !== id) {
              const next = new URLSearchParams({ tab: 'Settings', section: id });
              const view = params.get('view');
              if (view) next.set('view', view);
              navigate(next);
            }
          }}>{name}</button>
      ))}
      {mayAudit && <Link className="claim-button" to="/operations?tab=Audit&view=All+teams">Audit</Link>}
    </nav>
    {active.id==='funding-policy' && finance && <FinancePolicy disabled={stale} employers={data.financeEmployers}/>}
    {active.id === 'developer' && <section className="panel tools">
      <h2>Local runs</h2>
      <Link className="claim-button" to="/runs">Local claims</Link>
    </section>}
    {editable && <div hidden={active.id !== 'edi'}><EdiTemplates settings={data.settings} disabled={disabled} settingsRevision={data.version} /></div>}
    {active.id === 'onboarding' && allowed(data.role, 'register_employer') &&
      <OrganizationSetup payments={paymentIntegrations && data.role === 'admin'} />}
    {editable && active.id === 'workflows' && <WorkflowLibrary />}
    {active.id === 'payments' && sandboxFinance && <SandboxPaymentSettings directTest={directTest} />}
    {active.id === 'payments' && !sandboxFinance && paymentIntegrations && (data.role === 'finance' || data.role === 'admin') &&
      <PaymentIntegrations role={data.role} />}
    {active.id==='communications' && communications && <SchedulePanel role={data.role} communications/>}
    <div hidden={active.id==='funding-policy' || active.id === 'communications' || active.id === 'developer' || active.id === 'onboarding' || active.id === 'edi' || active.id === 'workflows' || active.id === 'payments'}>
      <Profile key={data.version} data={data} save={save} disabled={disabled} routes={active.id === 'routes'} />
    </div>
  </>;
}

function SandboxPaymentSettings({ directTest }: { directTest: boolean }) {
  const [params, navigate] = useSearchParams();
  const seller = params.get('test') === 'seller';
  if (seller && !directTest) return (
    <section className="panel payment-settings" aria-label="Payment integrations">
      <h2>Payment integrations</h2>
      <p role="status">Stripe seller testing is unavailable in this workspace.</p>
      <Link className="claim-button" to="/operations?tab=Settings&section=payments&view=Finance">
        Open transfer test
      </Link>
    </section>
  );
  return <>
    <section className="panel payment-settings" aria-label="Payment integrations">
      <header><h2>Payment integrations</h2><small>Finance · Sandbox</small></header>
      {directTest && <label>Test workflow
        <select value={seller ? 'seller' : 'transfer'} onChange={event => {
          const next = new URLSearchParams(params);
          next.delete('connect');
          next.set('test', event.target.value);
          navigate(next);
        }}>
          <option value="transfer">Transfer and bank payout</option>
          <option value="seller">Stripe seller and purchases</option>
        </select>
      </label>}
      <p>{seller
        ? 'Set up a test seller and check card transactions. Seller proceeds stay separate from claim funds.'
        : 'Verify a transfer to the configured test recipient. A bank payout requires a separate confirmation.'}</p>
    </section>
    {seller ? <StripeConnectPanel /> : <PaymentRehearsal finance />}
  </>;
}

function Profile({
  routes,
  data,
  save,
  disabled,
}: {
  routes: boolean;
  data: Overview;
  save: (input: Action) => void;
  disabled: boolean;
}) {
  const [draft, set] = useState(data.settings);
  const valid = Settings.safeParse(draft);
  return (
    <section className="panel">
      <div hidden={routes}>
      <h2>Environment and partner profile · v{data.version}</h2>
      <p>
        Refresh and scenario defaults apply to Operations. Partner routes are a planning preview
        only. Live delivery, credentials and AI are disabled.
      </p>
      <div className="op-fields">
        {(['partner'] as const).map((k) => (
          <label key={k}>
            {k}
            <input value={draft[k]} onChange={(e) => set({ ...draft, [k]: e.target.value })} />
          </label>
        ))}
        <label>
          Environment
          <select
            value={draft.environment}
            onChange={(e) =>
              set({ ...draft, environment: e.target.value as typeof draft.environment })
            }
          >
            <option value="local">Local</option>
            <option value="test-preview">Test preview</option>
          </select>
        </label>
        <label>
          Refresh seconds
          <input
            type="number"
            min={5}
            max={300}
            value={draft.interval}
            onChange={(e) => set({ ...draft, interval: Number(e.target.value) })}
          />
        </label>
        <label>
          Remittance trigger
          <select
            value={draft.trigger}
            onChange={(e) => set({ ...draft, trigger: e.target.value as typeof draft.trigger })}
          >
            <option value="INITIATION">Initiation</option>
            <option value="SETTLEMENT">Settlement</option>
          </select>
        </label>
        <label>
          Starting balance
          <select
            value={draft.empty ? 'empty' : 'funded'}
            onChange={(e) => set({ ...draft, empty: e.target.value === 'empty' })}
          >
            <option value="funded">Funded</option>
            <option value="empty">Empty</option>
          </select>
        </label>
      </div>
      </div>
      <div hidden={!routes}>
      <ConnectionsEditor
        active={routes}
        disabled={disabled}
        revision={data.version}
        profiles={draft.connections}
        update={(connections) => set({ ...draft, connections })}
      />
      </div>
      <p>Save or reset applies to both environment defaults and integration routes.</p>
      {!valid.success && (
        <p role="alert">
          Check {valid.error.issues.map((x) => x.path.join('.')).join(', ')}. Use a SYN- identifier,
          5–300 seconds and dedicated rez-claims-demo paths.
        </p>
      )}
      <div className="tools">
        <button
          disabled={disabled || !valid.success}
          className="run-button"
          onClick={() => save({ action: 'configure', version: data.version, settings: draft })}
        >
          Save profile
        </button>
        <button className="claim-button" onClick={() => set(data.settings)}>
          Reset changes
        </button>
      </div>
    </section>
  );
}

function Processing({
  data,
  send,
  disabled,
}: {
  data: Overview;
  send: (input: Action) => void;
  disabled: boolean;
}) {
  const p = data.processing!;
  const [minutes, setMinutes] = useState(p.minutes);
  const [count, setCount] = useState(1);
  const stopped = data.runs.filter((b) => b.problem && !b.s3);
  const waiting = data.runs.filter((b) => !b.s3 && !b.ready && !b.problem);
  const stale = !p.heartbeat || Date.now() - Date.parse(p.heartbeat) > 60000;
  const save = (remaining: number) =>
    send({ action: 'schedule', revision: p.revision, remaining, minutes });
  return (
    <section className="panel">
      <div className="tools">
        <h2>Intake worker</h2>
        <strong>
          {!p.heartbeat ? 'Awaiting first poll' : stale ? 'Check worker' : 'Polling'} ·{' '}
          {p.heartbeat ? stamp(p.heartbeat) : 'No heartbeat'}
        </strong>
      </div>
      <div className="op-line">
        <span>
          {waiting.length} processing · {stopped.length} stopped
        </span>
        {p.last && (
          <Link className="link" to={operationsPath('Tests', p.last)}>
            Last scheduled run
          </Link>
        )}
      </div>
      {stopped.map((b) => (
        <div className="op-line" key={b.id}>
          <span>
            {short(b.id)} · {human(b.problem!)} · Schedule waiting
          </span>
          <button
            className="link"
            disabled={disabled}
            onClick={() => send({ action: 'retry', id: b.id })}
          >
            Retry run
          </button>
        </div>
      ))}
      <details>
        <summary>
          Scheduled test intake ·{' '}
          {p.next ? p.remaining + ' remaining · Next ' + stamp(p.next) : 'Off'}
        </summary>
        <p>
          Each run creates 14 synthetic claims using the saved funding and remittance defaults. Runs
          wait for unfinished intake. Reviews and payments remain manual.
        </p>
        <div className="op-fields">
          <label>
            Every
            <select value={minutes} onChange={(e) => setMinutes(Number(e.target.value))}>
              {[1, 5, 15, 30, 60, 1440].map((n) => (
                <option key={n} value={n}>
                  {n} min
                </option>
              ))}
            </select>
          </label>
          <label>
            Number of runs
            <select value={count} onChange={(e) => setCount(Number(e.target.value))}>
              {[1, 2, 3, 5, 10].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </label>
        </div>
        <div className="tools">
          <button className="run-button" disabled={disabled || stale} onClick={() => save(count)}>
            {p.next ? 'Replace schedule' : 'Schedule test intake'}
          </button>
          {p.next && (
            <button className="link" disabled={disabled} onClick={() => save(0)}>
              Stop schedule
            </button>
          )}
        </div>
      </details>
    </section>
  );
}
