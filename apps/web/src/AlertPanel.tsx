import { useWorkspaceEvidence } from './commandAccess.js';
import { remittanceGuidance } from './remittanceProblem.js';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Alerts, AlertSettings, AlertTeam } from '@rez-claims/contracts';
const recovery: Record<Alerts['rows'][number]['kind'], string> = {
  'Review overdue': 'Check the hold reason and current owner before escalating.',
  '835 confirmation overdue':
    'An administrator needs to compare the archived reply with the sent 835 and record the result.',
  'Response overdue': 'Check the 835 controls and delivery receipt before contacting the exchange.',
  'Delivery overdue': 'Check the outbound queue and prior delivery before retrying.',
  'Exchange offline': 'Check worker health and access to the test exchange.',
  'Replay evidence conflict': 'Check the saved replay start and run audit. Preserve the original records.',
  'Run stopped': 'Inspect the run failure and preserve the archived submission.',
  'Job stalled': 'Verify the worker lease and prior activity before recovery.',
  'Dead letter': 'Review exhausted attempts and prior effects before any replay.',
  'Pickup failed': 'Compare the outbound record with the destination before retrying.',
  'Response failed': 'Check the response file and controls against the original delivery.',
  'Reservation mismatch': 'Pause release and verify the batch total and approval history.',
  'Bank confirmation pending': 'Check the original bank instruction. Do not issue another payout.',
  'Rejected payout on hold':
    'Finance reviewed the rejection. Keep the reservation on hold until a disposition is authorized.',
  'Bank payout rejected': 'Ask Finance to investigate the rejection. Keep the reservation on hold.',
  'Funding wait': 'Check available funds and the full reservation before retrying.',
  'Bank mismatch': 'Compare the bank amount and payment reference before settlement.',
  'Bank return': 'Verify the reversal and preserve the original payment history.',
  'Response rejected': 'Review the rejected 835 and its controls before any correction.',
  'Reconciliation overdue': 'Match the settlement, 835 total and acceptance before reconciling.',
  'Approval audit conflict':
    'Compare the approval and reservation with the signed records. Keep payment paused.',
  'Bank history conflict': 'Ask Finance to verify the payment and return against the statement.',
  'Remittance mismatch': 'Ask Operations to confirm the 835 and gateway reply.',
  'Acknowledgment mismatch': 'Ask Operations to compare the 837 receipt and intake responses.',
  'Comparison unverified': 'Compare both archived claims with the signed review in the audit trail.',
  'Duplicate evidence mismatch':
    'Compare both 837 receipts, their acknowledgments and the reviewer decision before release.',
  '837 source unverified': 'Compare the recorded claim with the original 837 and any corrected submission before resuming payment.',
  'Patient link mismatch':
    'Ask Operations to compare the original 837 with the patient registry before approval or payment.',
  'Reference mismatch': 'Ask the import owner to verify the original version.',
  'Schedule mismatch': 'Ask Pricing to verify the original rates.',
  'Roster mismatch': 'Ask Benefits to verify the original eligibility roster.',
};
function missingIdentity(row: Alerts['rows'][number]) {
  if (row.kind !== 'Approval audit conflict' || !row.claim || !row.missingActors) return;
  if (row.missingActors.length === 2) return 'Approval and reservation actor IDs missing';
  return row.missingActors[0] === 'APPROVE'
    ? 'Approval actor ID missing'
    : 'Reservation actor ID missing';
}

function jobEvidence(job: NonNullable<Alerts['rows'][number]['job']>) {
  const stage =
    job.status === 'READY'
      ? 'Waiting for a worker'
      : job.status === 'RUNNING'
        ? 'Worker has not finished'
        : 'Pricing stopped';
  const failure =
    job.lastFailure === 'LEASE_EXPIRED'
      ? 'Worker lease expired'
      : job.lastFailure === 'TRANSIENT'
        ? 'Temporary processing failure'
        : '';
  return (
    <small>
      {stage} · Attempts used {job.attempts} of {job.limit}
      {failure && ' · Last failure · ' + failure}
    </small>
  );
}

function nextStep(row: Alerts['rows'][number]) {
  if (row.sourceHold)
    return 'Operations must verify the original 837 first. Keep the funds reserved and do not submit another payout.';
  if (row.missingAcceptance)
    return 'Locate the original 999. The recorded status lacks acceptance evidence.';
  if (row.responseProblem) return remittanceGuidance(row.responseProblem)[1];
  if (missingIdentity(row)) return 'Check the original posting and audit trail. Keep payment paused.';
  if (row.missingApproval) return 'Keep payment paused. Ask Finance for the original approval list.';
  if (row.kind === 'Review overdue' && row.team !== 'Reviewer')
    return row.team === 'Operations'
      ? 'Check the failed pricing attempts with Engineering before replaying.'
      : 'Review the escalation and latest specialist note. Record the next step.';
  return recovery[row.kind];
}

const storage = 'synthetic-alert-settings';
export function savedAlertSettings() {
  try {
    const { review, response, worker } = AlertSettings.parse(
      JSON.parse(localStorage.getItem(storage) ?? '{}'),
    );
    return AlertSettings.parse({ review, response, worker });
  } catch {
    return AlertSettings.parse({});
  }
}
export function AlertPanel({
  open,
  remember = false,
  batch,
}: {
  remember?: boolean;
  batch: string | undefined;
  open: (id: string, claim: string | null) => void;
}) {
  const goTo = useNavigate();
  function openAlert(row: Alerts['rows'][number]) {
    if (row.kind === 'Replay evidence conflict') {
      const target = new URLSearchParams({ tab: 'Claims', run: row.batch });
      goTo('/operations?' + target, { state: { replayAlert: remember ? 'alerts' : 'run' } });
    } else if (row.claim && (row.kind === 'Dead letter' || row.kind === 'Remittance mismatch') && remember) {
      const target = new URLSearchParams({ tab: 'Exceptions', run: row.batch, claim: row.claim });
      goTo('/operations?' + target, { state: { fromAlerts: true } });
    } else if (row.claim && missingIdentity(row)) {
      const target = new URLSearchParams({ tab: 'Payments', run: row.batch, claim: row.claim });
      goTo('/operations?' + target, { state: { paymentAlert: remember ? 'alerts' : 'run' } });
    } else {
      open(row.batch, row.claim);
    }
  }
  const [params, navigate] = useSearchParams();
  const [local, setLocal] = useState(savedAlertSettings);
  const [localTeam, setLocalTeam] = useState('');
  const expanded = remember && params.has('alerts');
  const route = AlertSettings.safeParse({
    page: params.get('alerts') ?? '0',
    team: params.get('alertTeam') ?? undefined,
  });
  const team = expanded && route.success ? (route.data.team ?? '') : localTeam;
  const settings = expanded && route.success ? { ...local, page: route.data.page } : local;
  function update(next: AlertSettings, selectedTeam = team, isOpen = true) {
    setLocal(next);
    setLocalTeam(selectedTeam);
    if (!remember) return;
    const search = new URLSearchParams(params);
    if (isOpen) search.set('alerts', next.page);
    else search.delete('alerts');
    if (isOpen && selectedTeam) search.set('alertTeam', selectedTeam);
    else search.delete('alertTeam');
    navigate(search, { replace: true, preventScrollReset: true });
  }
  const [selectedOnly, scope] = useState(false);
  const selected = selectedOnly ? batch : undefined;
  const { read: readEvidence } = useWorkspaceEvidence();
  const alerts = useQuery({
    queryKey: ['local-runs', 'alerts', settings, selected, team],
    refetchInterval: 15000,
    retry: 1,
    queryFn: async () => {
      const params = new URLSearchParams(settings);
      if (team) params.set('team', team);
      if (selected) params.set('batch', selected);
      const r = await readEvidence('/api/local-alerts?' + params);
      if (!r.ok) throw Error();
      return Alerts.parse(await r.json());
    },
  });
  return (
    <details
      className="panel lab operational-alerts"
      open={remember ? expanded : undefined}
      onToggle={(e) => {
        if (remember && expanded !== e.currentTarget.open)
          update(settings, team, e.currentTarget.open);
      }}
    >
      <summary aria-live="polite">
        Operational alerts · {alerts.isError ? 'Unavailable' : (alerts.data?.total ?? 'Checking')}
      </summary>
      <p>
        {selected ? 'Run ' + selected.slice(0, 6) : 'All synthetic runs'} · Thresholds in minutes
        for this browser. Reference, funding, delivery and response failures appear immediately.
      </p>
      <div className="run-controls">
        <label>
          Suggested team
          <select
            value={team}
            onChange={(e) => {
              update({ ...settings, page: '0' }, e.target.value);
            }}
          >
            <option value="">All teams</option>
            {AlertTeam.options.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </label>
        {batch && (
          <label>
            Alert scope
            <select
              value={selectedOnly ? 'selected' : 'all'}
              onChange={(e) => {
                scope(e.target.value === 'selected');
                update({ ...settings, page: '0' });
              }}
            >
              <option value="all">All runs</option>
              <option value="selected">Selected run</option>
            </select>
          </label>
        )}
      </div>
      <form
        className="run-controls"
        onSubmit={(e) => {
          e.preventDefault();
          const input = AlertSettings.parse(Object.fromEntries(new FormData(e.currentTarget)));
          update(input);
          try {
            localStorage.setItem(storage, JSON.stringify(input));
          } catch {
            /* Session only. */
          }
        }}
      >
        {(['review', 'response', 'worker'] as const).map((k) => (
          <label key={k}>
            {k === 'review'
              ? 'Review age'
              : k === 'response'
                ? 'Delivery and reply'
                : 'Worker inactivity'}
            <input
              type="number"
              required
              min={1}
              max={999999}
              name={k}
              defaultValue={settings[k]}
            />
          </label>
        ))}
        <button className="run-button">Apply thresholds</button>
      </form>
      {alerts.isError ? (
        <p role="alert">
          Alert service unavailable.{' '}
          <button className="claim-button" onClick={() => alerts.refetch()}>
            Retry
          </button>
        </p>
      ) : (
        alerts.data && (
          <>
            {alerts.data.rows.map((row) => (
              <button
                key={[row.batch, row.claim, row.kind].join('/')}
                className="work-item"
                onClick={() => openAlert(row)}
              >
                <b>
                  {missingIdentity(row) ??
                    (row.missingApproval ? 'Batch approval missing' : row.kind)}
                </b>
                <span>
                  {row.team} · Run {row.batch.slice(0, 6)} ·{' '}
                  {row.kind === 'Dead letter' && !row.job?.deadLetterRecorded
                    ? 'Failure time missing · Claim received '
                    : ''}
                  {row.kind === 'Replay evidence conflict' && 'Replay started · '}
                  {new Date(row.since).toLocaleString()}
                  {row.delivery && <small>Awaiting publication · {row.delivery.join(' and ')}</small>}
                  {row.job && jobEvidence(row.job)}
                  <small>{nextStep(row)}</small>
                </span>
                <strong>Open →</strong>
              </button>
            ))}
            {!alerts.data.rows.length && <p>No alerts on this page.</p>}
            <div className="run-actions">
              <span>Page {Number(settings.page) + 1}</span>
              {!alerts.data.rows.length && settings.page !== '0' && (
                <button className="claim-button" onClick={() => update({ ...settings, page: '0' })}>
                  First page
                </button>
              )}
              {[-1, 1].map((n) => (
                <button
                  key={n}
                  className="claim-button"
                  disabled={
                    n === -1
                      ? settings.page === '0'
                      : (Number(settings.page) + 1) * 10 >= alerts.data.total
                  }
                  onClick={() => update({ ...settings, page: String(Number(settings.page) + n) })}
                >
                  {n === 1 ? 'More alerts' : 'Previous alerts'}
                </button>
              ))}
            </div>
          </>
        )
      )}
    </details>
  );
}
