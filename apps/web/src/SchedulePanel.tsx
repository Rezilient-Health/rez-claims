import { IntakeRejectionReport } from './IntakeRejections.js';
import {EmployerInquiries} from './EmployerInquiries.js';
import { CommunicationSetup } from './CommunicationSetup.js';
import { ReceiptQueue } from './ReceiptQueue.js';
import { SourceContact } from './SourceContact.js';
import { adjustmentLabels, FinancialComparison, DisputeFields, opening, ScheduleDispute } from './ScheduleDispute.js';
import { codingAge, openCodingRequest, reviewStates, scheduleQueueItem } from './scheduleQueue.js';
import { CodingFollowUp } from './CodingFollowUp.js';
import { Fragment, createContext, useContext, useEffect, useMemo, useState } from 'react';
import { useQuery, useMutation } from '@tanstack/react-query';
import {
  codingRoutes,
  ScheduleInbox,
  type ScheduleCommand,
  type Operator,
} from '@rez-claims/contracts';
import { useWorkspaceEvidence, useWorkspaceSubmit, immediateCommand } from './commandAccess.js';
import { teamNames } from './claimTasks.js';
import './schedulePanel.css';

export const ScheduleEnabled = createContext(false);
const path = '/api/schedule-inbox';
const currency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const historyHold = (reason: string) => [
  'VERIFY_AMENDMENT', 'VERIFY_PROVIDER_HISTORY', 'VERIFY_CODING_HISTORY', 'VERIFY_DISPUTE_HISTORY',
].includes(reason);
const labels = {
  CONFIRM_COMPARISON: 'Confirm comparison',
  REQUEST_EVIDENCE: 'Request evidence',
  DISPUTE: 'Dispute finding',
  SOURCE_CODING: 'Question the submitted code or modifier',
  INTERNAL_MAPPING: 'Request a mapping correction from Pricing',
};
const guidance: Record<string, string> = {
  DISPUTE_HANDOFF: 'Resolve the open dispute before handoff',
  PROVIDER_REVIEW: 'Verify provider participation',
  VERIFY_SCHEDULE: 'Compare each service with its signed rate',
  SETTING_NOT_AUTHORIZED: 'Verify the service location and revenue mapping',
  SCHEDULE_NOT_EFFECTIVE: 'Request the signed schedule covering the service date',
  METHOD_UNCONFIRMED: 'Verify the contract method before pricing',
  AMOUNT_REVIEW: 'Check the submitted charge against the calculated amount',
  RATE_MISSING: 'Obtain a dated rate for the missing service',
  AMBIGUOUS_RATE: 'Resolve competing rates with Pricing',
  ZERO_PAY_REVIEW: 'Confirm the written zero-payment rule',
  GROUP_MISMATCH: 'Verify employer group and coverage',
  PROCESSING_DISABLED: 'Check whether this service is in scope',
  REVIEW_REVERSAL_AND_835: 'Review the prior settlement and 835 before reversal',
  CHECK_PENDING_PAYMENT: 'Check the original payment with the bank',
  VERIFY_AMENDMENT: 'Recheck facility amendment',
  VERIFY_PROVIDER_HISTORY: 'Verify Benefits sign-off',
  VERIFY_CODING_HISTORY: 'Verify the coding history',
  VERIFY_DISPUTE_HISTORY: 'Verify the dispute history',
  VERIFY_VOID_HISTORY: 'Verify the void history',
  VERIFY_PRIOR_FINANCES: 'Obtain consistent original payment and 835 records',
  REVIEW_PAID_REPLACEMENT: 'Review the paid original before any adjustment',
  AWAIT_ACKNOWLEDGMENT: 'Verify receipt of the original 835',
  MATCH_BANK_TRACE: 'Match the bank reference to the 835',
  REVIEW_835: 'Check the remittance amount and trace',
  RECONCILE_RETURN: 'Reconcile the returned payment',
  CHECK_UNEXPECTED_PAYMENT: 'Unexpected bank activity',
  VERIFY_ZERO_POLICY: 'Zero-payment remittance',
  VERIFY_ORIGINAL: 'Verify the original payer control',
  COMPARE_REPLACEMENT: 'Compare the replacement with the original',
  CONFIRM_VOID: 'Verify the original before void review',
};
function paymentHold(reason: string, prior: NonNullable<ScheduleInbox['rows'][number]['exposure']>) {
  switch (reason) {
    case 'RECONCILE_RETURN':
      return 'Confirm the funds returned to the account before reviewing a correction.';
    case 'CHECK_PENDING_PAYMENT':
    case 'AWAIT_SETTLEMENT':
      return 'Wait for settlement or a confirmed return. Do not initiate a second payment.';
    case 'AWAIT_ACKNOWLEDGMENT':
      return 'Match the acknowledgment to this 835 before reviewing a correction.';
    case 'MATCH_BANK_TRACE':
      if (!prior.bank) return 'Obtain the bank record. The 835 alone does not establish settlement.';
      break;
    case 'VERIFY_ZERO_POLICY':
      return 'Confirm the written zero-payment rule before reviewing a correction.';
    case 'CHECK_UNEXPECTED_PAYMENT':
      return 'Verify why a bank entry exists for a zero-payment remittance.';
  }
  if (prior.bank === 'SETTLED' && prior.bankAmount !== prior.expected &&
      prior.paid !== null && prior.paid !== prior.bankAmount)
    return 'Verify the bank trace and original amount before correcting the 835.';
  return 'Verify the original before requesting an adjustment.';
}

function title(reason: string) {
  return guidance[reason] ?? reason.charAt(0) + reason.slice(1).replaceAll('_', ' ').toLowerCase();
}
type Replacement = NonNullable<ScheduleInbox['rows'][number]['replacement']>;
type LineChange = NonNullable<Replacement['changes']>[number];

function lineDifference({ before, after }: LineChange) {
  if (!before) return 'New service on the replacement';
  if (!after) return 'Removed from the replacement. Excluded from the new total.';
  const fields = [
    before.service !== after.service && 'service code',
    before.modifiers.join('|') !== after.modifiers.join('|') && 'modifiers',
    before.date !== after.date && 'service date',
    before.location !== after.location && 'site',
    before.revenue !== after.revenue && 'revenue code',
    before.units !== after.units && 'units',
    before.billed !== after.billed && 'billed amount',
  ].filter(Boolean);
  return fields.length ? 'Changed fields · ' + fields.join(', ') : 'Same service details and charge';
}

function ReplacementSummary({ row }: { row: ScheduleInbox['rows'][number] }) {
  const prior = row.replacement;
  if (!prior) return null;
  const billed = row.lines.reduce((sum, line) => sum + line.billedCents, 0);
  const delta = billed - prior.billed;
  const allowed = row.matches.reduce((sum, match) => sum + match.allowedCents, 0);
  return (
    <section className="replacement-summary" aria-label="Replacement comparison">
      <div className="replacement-pair">
        <div>
          <b>Original claim · {prior.original}</b>
          <span>{currency.format(prior.billed / 100)} billed</span>
          <span>Payer control {prior.payerControl}</span>
          <small>No payment or 835 recorded</small>
        </div>
        <div>
          <b>Replacement</b>
          <span>{currency.format(billed / 100)} billed</span>
          <span>{delta === 0 ? 'No change in billed charges' :
            currency.format(Math.abs(delta) / 100) + (delta > 0 ? ' increase' : ' decrease')}</span>
          {row.comparable && prior.changes && (
            <b>{currency.format(allowed / 100)} allowed by schedule</b>
          )}
        </div>
      </div>
      <span>
        {prior.reason === 'PROCESSING_DISABLED'
          ? 'Replacement comparison is disabled for this revision.'
          : title(prior.reason)}
      </span>
      <small>Comparison only. The original stays on file and payment remains on hold.</small>
    </section>
  );
}
function describe(p: ScheduleInbox['choices'][number]) {
  return [
    p.scheduleVersion,
    p.rosterVersion && 'Roster ' + p.rosterVersion,
    'Revision ' + p.revision,
    p.professional ? 'Professional' : '',
    p.outpatient ? 'Outpatient' : '',
    p.replacementComparison ? 'Replacement comparison' : '',
    !p.professional && !p.outpatient ? 'Comparisons off' : '',
    p.assistance ? 'Assistance permitted' : '',
  ]
    .filter(Boolean)
    .join(' · ');
}
export function SchedulePanel({ role, controls = false, showEmpty = false, integration = false, communications = false }: { communications?:boolean; integration?:boolean; role: Operator; showEmpty?: boolean; controls?: boolean }) {
  const enabled = useContext(ScheduleEnabled);
  const { read, confirm } = useWorkspaceEvidence();
  const submit = useWorkspaceSubmit();
  const [selected, pick] = useState('');
  const [inquiryVersion,refreshInquiries]=useState(0);
  const [filter, filterBy] = useState('');
  const [page, setPage] = useState(0);
  const [guidedTask, setGuidedTask] = useState('');
  const [edit, resetConfirmation] = useState(0);
  const [finding, choose] = useState('');
  const selection = role === 'pricing' ? selected : '';
  const query = useQuery<ScheduleInbox>({
    queryKey: ['schedule-inbox', role, selection],
    placeholderData: (previous, prior) => prior?.queryKey[1] === role ? previous : undefined,
    enabled,
    retry: false,
    gcTime: 0,
    refetchInterval: 60000,
    queryFn: async ({ signal }) => {
      const res = await read(path, {
        signal,
        headers: selection ? { 'X-Schedule-Task': selection } : undefined,
      });
      if (!res.ok) throw Error();
      const data = ScheduleInbox.parse(await res.json());
      await confirm(signal);
      return data;
    },
  });
  const save = useMutation({
    ...immediateCommand,
    mutationFn: async (command: ScheduleCommand) => {
      if (!navigator.onLine) throw Error();
      const destination = command.action === 'DISPUTE_DECISION' && command.decision === 'NO_CHANGE'
        ? query.data?.rows.find(row => row.taskId === command.taskId)?.handoffTeam
        : undefined;
      const res = await submit(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Synthetic-Run': '1' },
        body: JSON.stringify(command),
      });
      if (!res.ok) throw Error();
      return destination;
    },
    onSuccess: async (result, command) => {
      if(command.action==='EMPLOYER_INQUIRY')refreshInquiries(n=>n+1);
      const rosterRequest = role === 'benefits' && command.action === 'RECORD' &&
        command.outcome === 'REQUEST_EVIDENCE' && query.data?.rows.some(row =>
          row.taskId === command.taskId && row.participation);
      if (result || (command.action === 'RECORD' && !rosterRequest) || command.action === 'ACTIVATE') pick('');
      choose('');
      const refreshed = await query.refetch();
      if (filter && 'taskId' in command) {
        const rows = refreshed.data?.rows ?? [];
        const index = rows.findIndex((row) => row.taskId === command.taskId);
        if (index >= 0 && scheduleQueueItem(rows[index]!).state !== filter) {
          filterBy('');
          setPage(Math.floor(index / 5));
        }
      }
    },
  });
  // A summary refresh does not read the archive. Remember only failed checks
  // for this mounted Pricing workspace, never the underlying claim evidence.
  const [holds, setHolds] = useState(new Map<string, string>());
  const data = useMemo(() => {
    let inbox = query.data;
    if (!inbox) return inbox;
    if (inbox.inquiries?.length) {
      const ranks=new Map(inbox.inquiries.map((item,i)=>[item.task,i]));
      inbox={...inbox,rows:[...inbox.rows].sort((a,b)=>(ranks.get(a.taskId)??Infinity)-(ranks.get(b.taskId)??Infinity))};
    }
    if (role !== 'pricing' || !holds.size) return inbox;
    const rows = inbox.rows.map(row => {
      const reason = holds.get(row.taskId + '/' + row.fingerprint);
      if (!reason || row.archiveCheck === 'VERIFIED' || historyHold(row.reason))
        return row;
      const { exposure: _exposure, ...summary } = row;
      return { ...summary, reason, codingHistory: [] };
    });
    return { ...inbox, rows };
  }, [query.data, role, holds]);
  useEffect(() => {
    if (query.isPlaceholderData || !query.data) return;
    const current = new Map<string, string>();
    if (role === 'pricing') for (const row of query.data.rows) {
      const key = row.taskId + '/' + row.fingerprint;
      if (row.reason === 'VERIFY_PROVIDER_HISTORY' || row.reason === 'VERIFY_AMENDMENT' ||
          row.reason === 'VERIFY_CODING_HISTORY')
        current.set(key, row.reason);
      else if (holds.has(key) && row.archiveCheck !== 'VERIFIED')
        current.set(key, holds.get(key)!);
    }
    if (holds.size !== current.size || [...current].some(([key, reason]) => holds.get(key) !== reason))
      setHolds(current);
  }, [query.data, query.isPlaceholderData, role, holds]);
  useEffect(() => {
    // A returning adapter must not replace an in-progress manual finding.
    if (guidedTask && (!data?.active?.assistance ||
        !data.rows.some((row) => row.taskId === guidedTask && row.guidance))) {
      setGuidedTask('');
    }
  }, [data, guidedTask]);
  useEffect(() => {
    // Selecting an archive can reveal a hold that changes the row's queue.
    // Keep the verified row in view, even if the previous filter would hide it.
    if (controls || !selected || !data || query.isPlaceholderData) return;
    const index = data.rows.findIndex(row => row.fingerprint === selected);
    if (index < 0) return;
    const inFilter = filter && scheduleQueueItem(data.rows[index]!).state === filter;
    if (filter && !inFilter) filterBy('');
    const position = inFilter
      ? data.rows.slice(0, index).filter(row => scheduleQueueItem(row).state === filter).length
      : index;
    setPage(Math.floor(position / 5));
  }, [controls, selected, data, filter, query.isPlaceholderData]);
  if (!enabled) return null;
  if (query.isError || save.isError)
    return (
      <div className="panel tools" role="alert">
        {save.variables?.action==='EMPLOYER_INQUIRY'?'Inquiry not confirmed. Check the employer, claim reference and open requests. If the reference repeats, include the receipt ID. Ask Operations to verify unresolved records.':'Check the current revision and audit history before continuing.'}
        <button
          className="claim-button"
          onClick={() => {
            pick('');
            save.reset();
            void query.refetch();
          }}
        >
          Refresh schedule review
        </button>
      </div>
    );
  const setup = role==='admin' && data ? <CommunicationSetup inbox={data} disabled={save.isPending || query.isFetching}
    save={cmd=>save.mutate(cmd)} refresh={()=>void query.refetch()}/> : null;
  if (communications) return setup ?? <p role="status">Checking communication settings…</p>;
  const sentToPricing =
    save.isSuccess &&
    save.variables.action === 'RECORD' &&
    save.variables.outcome === 'CONFIRM_PROVIDER';
  const handoff = save.isSuccess && save.data
    ? 'Dispute closed without adjustment. Sent to ' + teamNames[save.data] + ' with payment on hold.'
    : null;
  const sources = data?.sourceRequests?.length ? (
    <section className="panel schedule-inbox" aria-label={role==='admin'?'Delivery follow-up':role==='finance'?'Settlement follow-up':'Source coding follow-up'}>
      <h2>{role==='admin'?'FinThrive acknowledgment':role==='finance'?'Bank settlement':'Revenue Integrity'} follow-up · {data.sourceRequests.length}</h2>
      <small>{data.active?.organization} · {data.active?.group} · Verify prior contact before reaching out.{role==='reviewer' && ' Share the reply with Pricing for verification.'}</small>
      {data.sourceRequests.map(request => (
        <SourceContact key={request.contact.context + '/' + request.contact.sequence}
          question={request} save={cmd=>save.mutate(cmd)} disabled={save.isPending || query.isFetching} />
      ))}
    </section>
  ) : null;
  const receipts = role==='admin' && data && (integration || controls)
    ? <ReceiptQueue inbox={data} save={cmd=>save.mutate(cmd)} disabled={save.isPending || query.isFetching}/> : null;
  const inquiries=data?.active && data.inquiries && !integration && (role!=='admin'||controls) &&
    (role==='reviewer'||role==='admin'||data.inquiries.length>0) ? <EmployerInquiries
      key={data.active.fingerprint+'/'+inquiryVersion} role={role} data={data}
      save={cmd=>save.mutate(cmd)} disabled={save.isPending||query.isFetching}
      open={task=>{const row=data.rows.find(r=>r.taskId===task);if(row){filterBy('');pick(row.fingerprint)}}}/> : null;
  if (inquiries && !controls && !data?.rows.length && !sentToPricing && !handoff) return <>{inquiries}{sources}</>;
  if (receipts && !controls && !data?.rows.length) return <>{receipts}{sources}</>;
  if (sources && !data?.rows.length) return sources;
  if (showEmpty && !handoff && !sentToPricing && !controls && data && !data.rows.length)
    return <section className="panel employee-empty" role="status"><h2>Schedule review</h2><p>No claims awaiting your review.</p></section>;
  if (!data || (!controls && !data.rows.length))
    return handoff ? <p className="panel" role="status">{handoff}</p> : sentToPricing ? (
      <p className="panel" role="status">
        Benefits confirmed the roster. Sent to Pricing with payment on hold.
      </p>
    ) : null;
  const active = data.active;
  const openRequest = (r: ScheduleInbox['rows'][number]) =>
    r.disputes?.some(
      (d) => d.events.at(-1)?.decision !== 'NO_CHANGE' || d.requestId === r.taskId,
    ) || !!openCodingRequest(r);
  const queue = data.rows.map((row) => ({ row, coding: openCodingRequest(row), ...scheduleQueueItem(row) }));
  const count = (state: string) => queue.filter((item) => item.state === state).length;
  const visible = filter ? queue.filter((item) => item.state === filter) : queue;
  const offset = Math.min(page, Math.max(0, Math.ceil(visible.length / 5) - 1)) * 5;
  const disabled = save.isPending || query.isFetching;
  return (
    <section className="panel schedule-inbox" aria-label="Schedule review">
      {inquiries}
      {controls && active && role==='admin' && <IntakeRejectionReport key={active.fingerprint} policy={active.fingerprint}/>}
      {sources}
      {receipts}
      {controls && showEmpty && setup}
      <h2>
        {controls
          ? 'Schedule processing'
          : (teamNames[role as keyof typeof teamNames] ?? 'Review') + ' · Schedule review'}
      </h2>
      <small>
        {active
          ? active.organization + ' · ' + active.group + ' · ' + describe(active)
          : 'No active revision. Comparisons are off.'}
      </small>
      {!controls && (
        <div className="schedule-summary">
          <span aria-live="polite">
            {count('Review')} to review · {count('Waiting')} waiting · {count('Recorded')} recorded
          </span>
          {(queue.length > 1 || filter) && (
            <label>
              Show
              <select
                aria-label="Filter schedule work"
                value={filter}
                disabled={disabled}
                onChange={(event) => {
                  filterBy(event.target.value);
                  setPage(0);
                  pick('');
                  choose('');
                  setGuidedTask('');
                  save.reset();
                }}
              >
                <option value="">All work</option>
                {reviewStates.map((state) => (
                  <option key={state} value={state}>
                    {state} ({count(state)})
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      )}
      {!controls && visible.length === 0 && <p role="status">No tasks match this filter.</p>}
      {controls && data.outstanding > 0 && (
        <p role="status">
          {data.outstanding} pending rechecks · Waiting for the worker to verify the archived
          submissions.
        </p>
      )}
      {save.isSuccess && !['SAVE_CONTACT_DRAFT','SUBMIT_TEST_REQUEST','RECORD_SECURE_REQUEST'].includes(save.variables.action) && (
        <p role="status">
          {handoff ?? (sentToPricing
            ? 'Benefits confirmed the roster. Sent to Pricing with payment on hold.'
            : save.variables.action === 'ACTIVATE'
              ? 'Revision activated. Rechecks are queued.'
              : save.variables.action === 'CODING_REPLY'
                ? 'Response recorded. Payment stays on hold.'
                : save.variables.action === 'CLOSE_REQUEST'
                  ? 'Request closed. Payment stays on hold.'
                  : save.variables.action === 'STEP'
                    ? 'Review step saved. No payment or file was sent.'
                    : 'Finding recorded. Payment stays on hold.')}
        </p>
      )}
      {controls ? (
        <>
          {data.choices.length ? (
            <label>
              Available revisions
              <select value={selected} disabled={disabled} onChange={(e) => pick(e.target.value)}>
                <option value="">Choose a revision</option>
                {data.choices.map((p) => (
                  <option key={p.fingerprint} value={p.fingerprint}>
                    {describe(p)}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <p>No newer approved configuration is available.</p>
          )}
          {data.choices
            .filter((p) => p.fingerprint === selected)
            .map((p) => (
              <form
                key={selected + active?.revision}
                onSubmit={(e) => {
                  e.preventDefault();
                  save.mutate({
                    action: 'ACTIVATE',
                    fingerprint: selected,
                    previous: active?.revision ?? 0,
                    confirmed: true,
                  });
                }}
              >
                <b>
                  {p.organization} · {p.group}
                </b>
                <span>{describe(p)}</span>
                <Confirm
                  disabled={disabled}
                  label="Activate revision"
                  text="I verified the group, schedule and processing scope."
                />
              </form>
            ))}
        </>
      ) : (
        <>
          {visible.slice(offset, offset + 5).map(({ row, coding, state, next }) => (
            <article key={row.fingerprint}>
              <button
                type="button"
                className="schedule-row"
                aria-expanded={selected === row.fingerprint}
                disabled={disabled}
                onClick={() => {
                  save.reset();
                  setGuidedTask('');
                  choose('');
                  pick(selected === row.fingerprint ? '' : row.fingerprint);
                }}
              >
                <span>
                  <b>
                    {coding
                      ? coding.route === 'SOURCE_CODING'
                        ? 'Revenue Integrity follow-up'
                        : 'Internal mapping review'
                      : row.exposure?.postingCandidate
                        ? 'Replacement · Posting correction'
                      : row.exposure?.adjustment
                        ? 'Replacement · ' + adjustmentLabels[row.exposure.adjustment.kind]
                        : title(row.reason)}
                  </b>
                  <small>
                    {data.inquiries?.some(i=>i.task===row.taskId)&&'Priority · '}{row.form} · Task {row.taskId.slice(0, 8)} · Revision {row.revision}
                  </small>
                  {historyHold(row.reason) ? null : row.handoffTeam ? (
                    <small>Next team · {teamNames[row.handoffTeam]} · Payment held</small>
                  ) : <small>
                    {row.lines.length} {row.lines.length === 1 ? 'line' : 'lines'} ·{' '}
                    {currency.format(
                      row.lines.reduce((sum, line) => sum + line.billedCents, 0) / 100,
                    )}{' '}
                    billed
                    {row.rateEvidence &&
                      ' · ' + row.rateEvidence.service + ' · ' + row.rateEvidence.date}
                  </small>}
                  {next && <small className="queue-next">{next}</small>}
                  {coding && (
                    <small>Pricing · Line {coding.line} · {codingAge(coding)}</small>
                  )}
                </span>
                <strong className="schedule-state" data-state={state}>
                  {selected === row.fingerprint ? 'Close' : state}
                </strong>
              </button>
              {selected === row.fingerprint && (query.isPlaceholderData ? (
                <p role="status">Loading task…</p>
              ) : row.reason === 'VERIFY_AMENDMENT' ? (
                <div className="schedule-proof" role="alert">
                  <strong>Facility amendment needs a new comparison</strong>
                  <p>Ask Operations to reprocess the original 837 against dated revenue code evidence.
                    Pricing and payment stay on hold.</p>
                  <button className="claim-button" type="button" disabled={disabled}
                    onClick={() => void query.refetch()}>Check comparison again</button>
                </div>
              ) : row.reason === 'VERIFY_PROVIDER_HISTORY' ? (
                <div className="schedule-proof" role="alert">
                  <strong>Benefits sign-off could not be verified</strong>
                  <p>Ask Operations to compare the dated provider findings with the original Benefits audit record.
                    Pricing and payment stay on hold.</p>
                  <button className="claim-button" type="button" disabled={disabled}
                    onClick={() => void query.refetch()}>Recheck sign-off</button>
                </div>
              ) : row.reason === 'VERIFY_CODING_HISTORY' || row.reason === 'VERIFY_VOID_HISTORY' || row.reason === 'VERIFY_DISPUTE_HISTORY' ? (
                <div className="schedule-proof" role="alert">
                  <strong>{row.reason === 'VERIFY_CODING_HISTORY' ? 'Coding' : row.reason === 'VERIFY_DISPUTE_HISTORY' ? 'Dispute' : 'Void'} history could not be verified</strong>
                  <p>Ask Operations to reconcile this task with the original audit records.
                    Keep the claim on hold until {row.reason === 'VERIFY_CODING_HISTORY'
                      ? 'the service line matches the archived 837 and the response and Pricing signatures agree.'
                      : 'the recorded actions and amounts match.'}</p>
                  <button className="claim-button" type="button" disabled={disabled}
                    onClick={event => {
                      event.currentTarget.closest('article')?.querySelector<HTMLButtonElement>('.schedule-row')?.focus();
                      void query.refetch();
                    }}>Recheck {row.reason === 'VERIFY_CODING_HISTORY' ? 'coding' : row.reason === 'VERIFY_DISPUTE_HISTORY' ? 'dispute' : 'void'} history</button>
                </div>
              ) : role === 'pricing' && row.archiveCheck !== 'VERIFIED' ? (
                <div className="schedule-proof" role="alert">
                  <strong>Original 837 unavailable</strong>
                  <p>Ask Operations to verify the archived file against the receipt before continuing.</p>
                  <button className="claim-button" type="button" disabled={disabled}
                    onClick={event => {
                      event.currentTarget.closest('article')?.querySelector<HTMLButtonElement>('.schedule-row')?.focus();
                      void query.refetch();
                    }}>Check original 837 again</button>
                </div>
              ) : (
                <div className={row.participation ? 'schedule-proof provider-proof' : 'schedule-proof'}>
                  <small>
                    Claim {row.ordinal} in this submission · Task {row.taskId.slice(0, 8)}
                  </small>
                  {row.pricingHistory?.length ? <PricingHistory row={row} /> : null}
                  {row.confirmedRoster && <b>Benefits verified roster {row.confirmedRoster}</b>}
                  {row.confirmedRoster && row.reason === 'SPECIAL_REVIEW' &&
                    row.lines.some(line => line.dates.length === 2) && (
                      <p>
                        Check the signed rates for the full service period. Request dated service
                        detail if a rate changes or coverage is unclear. Payment stays on hold.
                      </p>
                    )}
                  {row.participation && (
                    <ProviderFinding
                      row={row}
                      disabled={disabled}
                      submit={(cmd) => save.mutate(cmd)}
                    />
                  )}
                  {row.exposure?.adjustment ? (
                    <FinancialComparison data={row.exposure.adjustment} remaining={!!row.exposure.postingCandidate} />
                  ) : (
                    row.exposure && (
                      <div>
                        <b>{row.exposure.kind} · Prior financial activity</b>
                        <span>Expected · {currency.format(row.exposure.expected / 100)}</span>
                        <span>
                          Bank · {row.exposure.bank ? title(row.exposure.bank) : 'No record'}
                          {row.exposure.bankAmount !== null &&
                            ' · ' + currency.format(row.exposure.bankAmount / 100)}
                        </span>
                        <span>
                          835 ·{' '}
                          {row.exposure.paid === null
                            ? 'Amount unavailable'
                            : currency.format(row.exposure.paid / 100)}
                          {row.exposure.acknowledged
                            ? ' · Acknowledged'
                            : ' · Acknowledgment pending'}
                        </span>
                        <small>Payment blocked. {paymentHold(row.reason, row.exposure)}</small>
                      </div>
                    )
                  )}
                  {row.handoffTeam && (
                    <p>{row.disputes?.at(-1)?.events.at(-1)?.decision === 'AUTHORIZE'
                      ? 'The evidence changed after authorization. Verify the original records before staging any correction.'
                      : <>Your team still owns the dispute. Closing it sends the claim to {teamNames[row.handoffTeam]} with payment on hold.</>}</p>
                  )}
                  {row.disputes
                    ?.slice()
                    .reverse()
                    .map((record, index) => {
                      const card = (
                        <ScheduleDispute
                          key={[record.requestId, record.events.length, row.fingerprint].join('/')}
                          row={row}
                          record={record}
                          disabled={disabled}
                          save={(cmd) => save.mutate(cmd)}
                        />
                      );
                      return index > 0 ? (
                        <details key={record.requestId}>
                          <summary>
                            Earlier dispute · {currency.format(record.amount / 100)}
                          </summary>
                          {card}
                        </details>
                      ) : (
                        card
                      );
                    })}
                  {row.codingHistory?.map((request) => (
                    <CodingFollowUp
                      key={request.requestId + '/' + request.events.length}
                      row={row}
                      request={request}
                      disabled={disabled}
                      save={(cmd) => save.mutate(cmd)}
                    />
                  ))}
                  <ReplacementSummary row={row} />
                  {row.replacement?.originalIssues?.map(({ control, issue }, index) => (
                    <div className="replacement-change" key={index}>
                      <b>Original line {control}</b>
                      <span>{{
                        PROCEDURE: 'Procedure code outside the supported format',
                        MODIFIER: 'Unsupported modifier format or count',
                        REPEATED_MODIFIER: 'Repeated modifier',
                      }[issue]}</span>
                    </div>
                  ))}
                  {row.replacement?.originalIssues?.length ? (
                    <p>Request the original coding record. Verify the service and modifiers before comparing rates.</p>
                  ) : null}
                  {row.replacement?.comparisonHold ? (
                    <div className="replacement-change">
                      <b>{row.replacement.comparisonHold.startsWith('REPLACEMENT_')
                        ? 'Check the replacement 837' : 'Check the original claim'}</b>
                      <span>{{
                        MISSING_LINES: 'Request the original service lines with stable line references.',
                        DUPLICATE_CONTROL: 'Multiple original lines share a reference. Request unique references before matching services.',
                        REVENUE: 'Verify the original revenue codes against the claim type.',
                        ORIGINAL_SETTING: 'Verify the original bill type. Only 13x outpatient claims can be compared here. Keep other settings on hold.',
                        TOTAL: 'Original service lines do not add up to the billed amount. Verify the original charges.',
                        REPLACEMENT_CONTROL: 'Verify the replacement total and a unique reference for each replacement service.',
                        REPLACEMENT_LINE: 'Verify service dates, codes, modifiers, units and billing location on the replacement.',
                      }[row.replacement.comparisonHold]}</span>
                    </div>
                  ) : !row.replacement?.originalIssues?.length && row.replacement?.reason === 'LINE_REVIEW' && (
                    <p>
                      Verify both sets of service lines and their references before confirming this comparison.
                    </p>
                  )}
                  {row.replacement?.changes?.map((change, i) => {
                    const { kind, before, after, allowed } = change;
                    const match = row.matches.find((m) => m.line === row.lines[i]?.line);
                    return (
                      <div className="replacement-change" key={after?.control ?? before?.control}>
                        <b>
                          {kind} · {after?.control ?? before?.control}
                        </b>
                        <span>{lineDifference(change)}</span>
                        <div className="replacement-pair">
                          {[before, after].map((service, index) => (
                            <div key={index}>
                              <b>{index ? 'Replacement' : 'Original'}</b>
                              {service ? (
                                <>
                                  <span>
                                    {[service.service, ...service.modifiers].join(' · ')} ×{' '}
                                    {service.units}
                                  </span>
                                  <span>
                                    {service.date} · Site {service.location}
                                    {service.revenue && ' · Revenue ' + service.revenue}
                                  </span>
                                  <span>{currency.format(service.billed / 100)} billed</span>
                                </>
                              ) : (
                                <span>No line</span>
                              )}
                            </div>
                          ))}
                        </div>
                        {after && allowed !== null && (
                          match && match.allowedCents === allowed && allowed % after.units === 0 ? (
                            <b>
                              Entry {match.entry} · {currency.format(allowed / after.units / 100)} ×{' '}
                              {after.units} = {currency.format(allowed / 100)} allowed
                            </b>
                          ) : (
                            <span>Verify the signed rate for this line before confirming.</span>
                          )
                        )}
                      </div>
                    );
                  })}
                  {row.rateEvidence && <RateEvidence row={row} disabled={disabled} save={cmd=>save.mutate(cmd)} />}
                  {!row.rateEvidence && row.line && <b>Check service line {row.line}</b>}
                  {!row.participation &&
                    !row.rateEvidence &&
                    !row.replacement?.changes &&
                    row.lines.map((line, i) => {
                      const match = row.matches.find((m) => m.line === line.line);
                      return (
                        <div key={i}>
                          <b>
                            Line {line.line} ·{' '}
                            <ServiceDates dates={line.dates} />
                          </b>
                          {row.submittedCoding?.[i] && <SubmittedCoding coding={row.submittedCoding[i]} />}
                          <span>
                            {line.units} {line.units === '1' ? 'unit' : 'units'} ·{' '}
                            {currency.format(line.billedCents / 100)} billed
                          </span>
                          {match && (
                            <span>
                              Entry {match.entry} · {currency.format(match.allowedCents / 100)}{' '}
                              allowed
                            </span>
                          )}
                        </div>
                      );
                    })}
                  {!row.participation && !row.outcome && !openRequest(row) && (
                    <ManagedSteps
                      key={row.taskId + row.steps.join()}
                      guide={guidedTask === row.taskId}
                      setGuide={(value) => {
                        setGuidedTask(value ? row.taskId : '');
                        choose('');
                      }}
                      row={row}
                      disabled={disabled}
                      assisted={!!active?.assistance}
                      submit={(cmd) => save.mutate(cmd)}
                    />
                  )}
                  {row.participation || openRequest(row) ? null : row.outcome ? (
                    <b>
                      {row.outcome === 'CONFIRM_COMPARISON'
                        ? 'Comparison confirmed'
                        : row.outcome === 'DISPUTE'
                          ? 'Finding disputed'
                          : codingRoutes.some((route) => route === row.outcome)
                            ? 'Request closed'
                            : 'Request recorded'}{' '}
                      · Payment held
                    </b>
                  ) : row.steps.includes('VOID_UNPAID') ||
                    row.steps.includes('REVERSE') ||
                    (row.rateEvidence &&
                      (!row.inspected ||
                        (active?.assistance &&
                          row.guidance?.action &&
                          guidedTask === row.taskId &&
                          !row.steps.includes('ACCEPT_GUIDANCE') &&
                          !row.steps.includes('DECLINE_GUIDANCE')))) ? null : (
                    <OtherFinding
                      collapse={
                        !row.rateEvidence &&
                        (!!row.unpaidVoid ||
                          !!row.settlement ||
                          !!(
                            row.guidance &&
                            !row.steps.includes('ACCEPT_GUIDANCE') &&
                            !row.steps.includes('DECLINE_GUIDANCE')
                          ))
                      }
                    >
                      <form
                        key={row.steps.join()}
                        onSubmit={(e) => {
                          e.preventDefault();
                          const outcome = new FormData(e.currentTarget).get(
                            'outcome',
                          ) as keyof typeof labels;
                          save.mutate({
                            action: 'RECORD',
                            taskId: row.taskId,
                            fingerprint: row.fingerprint,
                            confirmed: true,
                            outcome,
                            ...(outcome === 'DISPUTE' ? { dispute: opening(e.currentTarget) } : {}),
                          });
                        }}
                      >
                        <label>
                          Finding
                          <select
                            aria-label="Finding"
                            onChange={(e) => choose(e.target.value)}
                            name="outcome"
                            required
                            defaultValue={
                              row.inspected && row.steps.includes('ACCEPT_GUIDANCE')
                                ? 'REQUEST_EVIDENCE'
                                : ''
                            }
                          >
                            <option value="">Choose a finding</option>
                            {Object.entries(labels)
                              .filter(
                                ([key]) =>
                                  !codingRoutes.some((route) => route === key) ||
                                  (!!row.rateEvidence && !row.replacement && role === 'pricing'),
                              )
                              .filter(([key]) => key !== 'CONFIRM_COMPARISON' || row.comparable)
                              .map(([key, value]) => (
                                <option key={key} value={key}>
                                  {value}
                                </option>
                              ))}
                          </select>
                        </label>
                        {finding === 'DISPUTE' && (
                          <div onChange={() => resetConfirmation((v) => v + 1)}>
                            <DisputeFields />
                          </div>
                        )}
                        {codingRoutes.some((route) => route === finding) && (
                          <CodingRequest route={finding} />
                        )}
                        <small>Requests are recorded internally. Payment stays on hold.</small>
                        <Confirm
                          key={finding + edit}
                          disabled={disabled}
                          label="Record finding"
                          text={
                            row.replacement?.changes && finding === 'CONFIRM_COMPARISON'
                              ? 'I compared both versions and verified the replacement lines against the signed rates.'
                              : 'I reviewed the evidence and confirm this finding.'
                          }
                        />
                      </form>
                    </OtherFinding>
                  )}
                </div>
              ))}
            </article>
          ))}
          {visible.length > 5 && (
            <div className="tools">
              <button
                className="claim-button"
                disabled={!offset || disabled}
                onClick={() => {
                  pick('');
                  setPage(offset / 5 - 1);
                }}
              >
                Previous
              </button>
              <button
                className="claim-button"
                disabled={offset + 5 >= visible.length || disabled}
                onClick={() => {
                  pick('');
                  setPage(offset / 5 + 1);
                }}
              >
                Next
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
function Confirm({ text, label, disabled }: { text: string; label: string; disabled: boolean }) {
  const [checked, set] = useState(false);
  return (
    <>
      <label className="schedule-check">
        <input type="checkbox" required checked={checked} onChange={(e) => set(e.target.checked)} />
        {text}
      </label>
      <button className="claim-button" type="submit" disabled={disabled || !checked}>
        {label}
      </button>
    </>
  );
}

function OtherFinding({ collapse, children }: { collapse: boolean; children: React.ReactNode }) {
  return collapse ? (
    <details>
      <summary>Request evidence or dispute</summary>
      {children}
    </details>
  ) : (
    <>{children}</>
  );
}
type Step = Extract<ScheduleCommand, { action: 'STEP' }>;
function CodingRequest({ route }: { route: string }) {
  const source = route === 'SOURCE_CODING';
  return (
    <div className="coding-request">
      <b>
        {source ? 'Pricing · Revenue Integrity follow-up' : 'Pricing · Internal mapping review'}
      </b>
      <span>
        {source
          ? 'Use only for a disputed code or modifier. Claims Review coordinates with WakeMed Revenue Integrity. A missing rate alone belongs with Pricing.'
          : 'Compare the site and service mapping with signed terms. A verified mapping revision triggers a recheck of the archived 837.'}
      </span>
    </div>
  );
}

function SubmittedCoding({ coding }: {
  coding: NonNullable<ScheduleInbox['rows'][number]['submittedCoding']>[number];
}) {
  return (
    <>
      <span>837 · {coding.service} · {coding.modifiers.length
        ? 'Modifiers ' + coding.modifiers.join(', ') : 'No modifier'}</span>
      <span>{coding.revenue
        ? 'Facility type ' + coding.location + ' · Revenue code ' + coding.revenue
        : 'Place of service ' + coding.location}</span>
    </>
  );
}

function RateEvidence({ row,save,disabled }: { row: ScheduleInbox['rows'][number];save:(cmd:ScheduleCommand)=>void;disabled:boolean }) {
  const source = row.rateEvidence!;
  const line = row.lines.find((l) => l.line === source.line);
  const amendment = row.amendment;
  const coding = line && row.submittedCoding?.[row.lines.indexOf(line)];
  return (
    <div className="rate-review">
      <div>
        <b>
          837 · Line {source.line} · {source.service}
        </b>
        <span>
          {source.date} · {source.setting === 'PROFESSIONAL' ? 'Professional' : 'Outpatient'} · Site{' '}
          {source.location}
        </span>
        <span>
          {coding?.revenue && 'Revenue code ' + coding.revenue + ' · '}
          {source.modifiers.join(', ') || 'No modifier'} · {line?.units}{' '}
          {line?.units === '1' ? 'unit' : 'units'}
          {line && ' · ' + currency.format(line.billedCents / 100) + ' billed'}
        </span>
      </div>
      <div>
        <b>Schedule · {source.schedule}</b>
        <span>
          {source.from} – {source.through}
        </span>
        {source.basis === 'COMPETING' ? (
          <>
            <span>Multiple entries match this service. No rate was selected.</span>
            {source.candidates?.map((entry) => (
              <span key={entry.id}>
                {entry.id} ·{' '}
                {entry.rateCents === null
                  ? Number(entry.percentBps) / 100 + '% of charges'
                  : currency.format(entry.rateCents / 100) +
                    ' ' +
                    {
                      PER_UNIT: 'per unit',
                      FLAT: 'flat',
                      PER_DIEM: 'per day',
                      DRG: 'per DRG',
                      PERCENT_OF_CHARGES: 'of charges',
                    }[entry.basis]}
              </span>
            ))}
            <small>
              {source.candidates?.length
                ? 'Only entries mapped to this site and revenue code are shown.'
                : 'No entries are mapped uniquely to this site and revenue code.'}
            </small>
          </>
        ) : (
          <span>No matching rate for this service and modifier combination.</span>
        )}
      </div>
      {amendment && (
        <div>
          <b>Amendment · {amendment.document}</b>
          <span>
            {amendment.service} · {amendment.modifier ?? 'No modifier'} · Site {amendment.location}
          </span>
          <span>
            {amendment.from} – {amendment.through}
          </span>
          {source.setting === 'OUTPATIENT' && (
            <span>Revenue code {amendment.revenue ?? 'not supplied'}</span>
          )}
          <span>
            {source.basis === 'APPLICABLE'
              ? 'Terms match this line. The active schedule still lacks a rate.'
              : 'Mismatch in ' + amendment.differences?.join(', ') + '.'}
          </span>
        </div>
      )}
      {!openCodingRequest(row) && row.outcome !== 'SOURCE_CODING' && row.outcome !== 'INTERNAL_MAPPING' && (
        <div>
          <b>
            {row.outcome === 'REQUEST_EVIDENCE'
              ? 'Pricing · Signed terms request'
              : row.outcome === 'DISPUTE'
                ? 'Pricing · Disputed terms'
                : 'Pricing · Evidence needed'}
          </b>
          {(!row.termsContact || row.termsContact.state==='NEW' || row.termsContact.state==='DRAFT') && <span>
            {source.basis === 'COMPETING'
              ? 'Ask the schedule owner which entry applies. Obtain written precedence and a corrected signed schedule.'
              : source.basis === 'APPLICABLE'
                ? 'Obtain a signed schedule revision covering this amendment.'
                : source.basis === 'CONFLICT'
                  ? amendment?.differences?.includes('revenue code')
                    ? 'Request dated terms for the submitted revenue code from the schedule owner.'
                    : 'Ask the schedule owner for corrected terms covering this line.'
                  : 'No usable amendment is available. Ask the schedule owner for a dated, signed entry.'}
          </span>}
          {row.outcome === 'REQUEST_EVIDENCE' && (row.termsContact ?
            <SourceContact key={row.termsContact.context+'/'+row.termsContact.sequence}
              question={{terms:true,requestId:row.taskId,revision:row.revision,correction:false,
                line:source.line,contact:row.termsContact}} disabled={disabled || row.archiveCheck!=='VERIFIED'} save={save}/>
            : <span>Ask Operations to verify the signed request and service line before contacting the schedule owner.</span>)}
          {row.outcome && (
            <span>
              Pricing verifies the signed response. Activating a verified
              revision triggers a fresh comparison of the archived 837.
            </span>
          )}
        </div>
      )}
    </div>
  );
}

function PricingHistory({ row }: { row: ScheduleInbox['rows'][number] }) {
  const history = row.pricingHistory!;
  return (
    <details className="pricing-history">
      <summary>Pricing history · {history.length}</summary>
      {history.map((prior) => {
        const match = row.comparable && prior.line && row.matches.find(m => m.line === prior.line);
        return (
          <div key={prior.revision}>
            <b>{prior.outcome === 'REQUEST_EVIDENCE' ? 'Evidence requested' : 'Comparison confirmed'}</b>
            <small>Revision {prior.revision} · {prior.schedule} · {new Date(prior.recordedAt).toLocaleString()}</small>
            {prior.entries.map((entry) => {
              const current = row.comparable && row.matches.find(m => m.line === entry.line);
              return (
                <div key={entry.line}>
                  <span>Line {entry.line} · {entry.entry} · {currency.format(entry.allowedCents / 100)} previously allowed</span>
                  {current && <strong>Current entry {current.entry} · {currency.format(current.allowedCents / 100)} allowed</strong>}
                </div>
              );
            })}
            {prior.line && <span>Line {prior.line} · {prior.service} · {prior.date}</span>}
            {prior.outcome === 'REQUEST_EVIDENCE' && <span>{title(prior.reason)}</span>}
            {match && <strong>Current entry {match.entry} · {currency.format(match.allowedCents / 100)} allowed</strong>}
          </div>
        );
      })}
      <small>Previous decisions apply only to the revision shown. Payment stays on hold.</small>
    </details>
  );
}

function ManagedSteps({
  guide,
  setGuide,
  row,
  disabled,
  assisted,
  submit,
}: {
  row: ScheduleInbox['rows'][number];
  disabled: boolean;
  guide: boolean;
  setGuide: (value: boolean) => void;
  assisted: boolean;
  submit: (cmd: Step) => void;
}) {
  const { taskId, fingerprint, steps, amendment, settlement } = row;
  const send = (step: Step['step']) =>
    submit({ action: 'STEP', taskId, fingerprint, confirmed: true, step });
  const action = (step: Step['step'], label: string, text: string) => (
    <form
      key={step}
      onSubmit={(e) => {
        e.preventDefault();
        send(step);
      }}
    >
      <Confirm label={label} text={text} disabled={disabled} />
    </form>
  );
  if (row.unpaidVoid)
    return (
      <div>
        <b>Unpaid original · {row.unpaidVoid.original}</b>
        <span>
          Payer control {row.unpaidVoid.payerControl} ·{' '}
          {currency.format(row.unpaidVoid.billed / 100)} billed
        </span>
        <span>No payment or 835 recorded. The original stays on file.</span>
        {steps.includes('VOID_UNPAID') ? (
          <p role="status">
            Unpaid void recorded. No reversal or corrected 835 required for this test record.
          </p>
        ) : (
          action(
            'VOID_UNPAID',
            'Record unpaid void',
            'I verified the original, the void request and the absence of payment and remittance.',
          )
        )}
      </div>
    );
  if (settlement)
    return (
      <div>
        <b>Original payment · {currency.format(settlement.amount / 100)}</b>
        <span>
          {settlement.original} · Bank and 835 trace {settlement.trace}
        </span>
        <span>Settlement matched · 835 acknowledged</span>
        {settlement.authorized && (
          <span>
            Correction {settlement.correctionTrace} · Payee {settlement.payee}
          </span>
        )}
        {steps.includes('STAGE_835') ? (
          <p role="status">
            Reversal recorded. Corrected 835 staged for review. Delivery disabled.
          </p>
        ) : steps.includes('REVERSE') ? (
          action(
            'STAGE_835',
            'Stage corrected 835',
            'I verified the reversal and the approved correction.',
          )
        ) : !steps.includes('MATCH_SETTLEMENT') ? (
          action(
            'MATCH_SETTLEMENT',
            'Confirm settlement',
            'I verified the original payment, trace and acknowledgment.',
          )
        ) : settlement.authorized ? (
          action(
            'REVERSE',
            'Record local reversal',
            'I verified the void and authorize the test ledger reversal.',
          )
        ) : (
          <p>Settlement confirmed. Obtain an approved correction before reversing this payment.</p>
        )}
      </div>
    );
  if (!row.rateEvidence) return null;
  const decided = steps.includes('ACCEPT_GUIDANCE') || steps.includes('DECLINE_GUIDANCE');
  return (
    <div>
      {assisted && row.guidance && !decided && (
        <label className="schedule-check">
          <input type="checkbox" checked={guide} onChange={(e) => setGuide(e.target.checked)} />
          Guided review
        </label>
      )}
      {!row.inspected &&
        action(
          'INSPECT',
          'Confirm evidence review',
          row.rateEvidence.basis === 'COMPETING'
            ? 'I reviewed the schedule conflict for this service.'
            : amendment
              ? 'I compared the service with the schedule and dated amendment.'
              : 'I checked the service and schedule and found no supporting amendment.',
        )}
      {row.inspected && <small>Evidence review confirmed for this revision.</small>}
      {row.inspected && guide && assisted && row.guidance?.action && amendment && !decided && (
        <div>
          <b>Suggested next step</b>
          <span>{row.guidance.action}</span>
          <small>{row.guidance.provider} · Prepared guidance applied locally</small>
          <section className="rate-citations" aria-label="Evidence for this suggestion">
            <b>{row.guidance.question}</b>
            <span>
              837 line {row.rateEvidence.line} · {row.rateEvidence.service} ·{' '}
              {row.rateEvidence.modifiers.join(', ') || 'No modifier'} · {row.rateEvidence.date}
            </span>
            <span>
              {amendment.document} · {row.guidance.kind === 'HUMAN_REVIEW'
                ? 'Matches this line. A signed schedule revision is still required.'
                : 'Does not cover this line. Check ' + amendment.differences?.join(', ') + '.'}
            </span>
            <small>Checked against {row.rateEvidence.schedule} · {row.guidance.citations.join(', ')}</small>
            {row.guidance.gaps.length > 0 && (
              <strong>Missing evidence · dated schedule entry covering this line</strong>
            )}
          </section>

          <button
            type="button"
            className="claim-button"
            disabled={disabled}
            onClick={() => send('ACCEPT_GUIDANCE')}
          >
            Prepare evidence request
          </button>
          <button
            type="button"
            className="claim-button"
            disabled={disabled}
            onClick={() => send('DECLINE_GUIDANCE')}
          >
            Continue manually
          </button>
        </div>
      )}
      {decided && row.inspected && (
        <small>
          {steps.includes('ACCEPT_GUIDANCE')
            ? 'Evidence request prepared. Review and confirm the finding below.'
            : 'Suggestion declined. Continue manually.'}
        </small>
      )}
    </div>
  );
}

function ServiceDates({ dates }: { dates: string[] }) {
  return dates.map((date, index) => (
    <Fragment key={index}>
      {index > 0 && ' – '}
      <time>{date.replace(/^(....)(..)(..)$/, '$1-$2-$3')}</time>
    </Fragment>
  ));
}

function RosterEvidence({ row, proof }: {
  row: ScheduleInbox['rows'][number];
  proof: NonNullable<ScheduleInbox['rows'][number]['participation']>;
}) {
  return (
    <>
      <div>
        <b>Roster {proof.version}</b>
        <span>Verified through {proof.through}</span>
      </div>
      {row.lines.map((line, i) => (
        <div className="provider-checks" key={i}>
          <b>
            Line {line.line} ·{' '}
            <ServiceDates dates={line.dates} />
          </b>
          {proof.findings
            .filter((f) => f.line === line.line)
            .map((f) => (
              <div key={f.role}>
                <div>
                  <span>
                    {{ billing: 'Billing', rendering: 'Rendering', attending: 'Attending' }[f.role]}
                    {f.override && ' · Line override'}
                  </span>
                  <small>{f.suffix ? 'NPI ending in ' + f.suffix : 'No valid NPI'}</small>
                  {f.periods.map((period, index) => (
                    <small key={index}>
                      {period.participating ? 'Participating' : 'Nonparticipating'} · <time>{period.start}</time> to <time>{period.end}</time>
                    </small>
                  ))}
                </div>
                <strong data-match={f.result === 'Matched'}>{f.result}</strong>
              </div>
            ))}
        </div>
      ))}
    </>
  );
}

function ProviderFinding({
  row,
  disabled,
  submit,
}: {
  row: ScheduleInbox['rows'][number];
  disabled: boolean;
  submit: (command: ScheduleCommand) => void;
}) {
  const proof = row.participation!;
  const [request, setRequest] = useState(false);
  const confirm = proof.matched && !request;
  return (
    <>
      {row.lines.some(line => line.dates.length === 2) && (
        <p>Check each provider role for every service day. Adjacent roster periods can cover
          a stay. Request clarification for a gap, overlap or inactive period.</p>
      )}
      <RosterEvidence row={row} proof={proof} />
      {row.providerHistory?.length ? (
        <details className="provider-history">
          <summary>Previous Benefits reviews · {row.providerHistory.length}</summary>
          {row.providerHistory.map((past) => (
            <section key={past.revision}>
              <b>{past.outcome === 'REQUEST_EVIDENCE' ? 'Evidence requested' : 'Participation confirmed'}</b>
              <small>Revision {past.revision} · {new Date(past.recordedAt).toLocaleString()}</small>
              <RosterEvidence row={row} proof={past.participation} />
            </section>
          ))}
        </details>
      ) : null}
      {row.rosterContact && row.outcome==='REQUEST_EVIDENCE' ?
        <SourceContact key={row.rosterContact.context+'/'+row.rosterContact.sequence}
          question={{requestId:row.taskId,revision:row.revision,roster:true,correction:false,
            line:'all',contact:row.rosterContact}} disabled={disabled} save={submit}/> :
        row.outcome ? (
        <p>
          Request recorded. Benefits must obtain dated evidence from the roster owner. An
          administrator can activate the corrected revision for recheck. Payment remains on hold.
        </p>
      ) : (
        <form
          key={String(confirm)}
          onSubmit={(e) => {
            e.preventDefault();
            submit({
              action: 'RECORD',
              taskId: row.taskId,
              fingerprint: row.fingerprint,
              confirmed: true,
              outcome: confirm ? 'CONFIRM_PROVIDER' : 'REQUEST_EVIDENCE',
            });
          }}
        >
          <p>
            {confirm
              ? 'Pricing will review the signed fee schedule. Payment stays on hold.'
              : 'Contact the roster owner for dated evidence. This records the request internally and keeps the claim on hold.'}
          </p>
          <Confirm
            disabled={disabled}
            label={confirm ? 'Confirm and send to Pricing' : 'Record evidence request'}
            text={
              confirm
                ? 'I verified each provider role for the service dates.'
                : 'I reviewed the roster and need further evidence.'
            }
          />
          {proof.matched && (
            <button
              className="claim-button"
              type="button"
              disabled={disabled}
              onClick={() => setRequest(!request)}
            >
              {confirm ? 'Request clarification' : 'Back to confirmation'}
            </button>
          )}
        </form>
      )}
    </>
  );
}
