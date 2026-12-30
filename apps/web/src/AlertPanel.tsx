import { useWorkspaceEvidence } from './commandAccess.js';
import { jobEvidence, nextStep } from './alertGuidance.js';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useLayoutEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Alerts, AlertSettings, AlertTeam } from '@rez-claims/contracts';
function missingIdentity(row: Alerts['rows'][number]) {
  if (row.kind !== 'Approval audit conflict' || !row.claim || !row.missingActors) return;
  if (row.missingActors.length === 2) return 'Approval and reservation actor IDs missing';
  return row.missingActors[0] === 'APPROVE'
    ? 'Approval actor ID missing'
    : 'Reservation actor ID missing';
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
  view,
  batch,
}: {
  remember?: boolean;
  view?: AlertSettings['view'];
  batch: string | undefined;
  open: (id: string, claim: string | null) => void;
}) {
  const goTo = useNavigate();
  function openAlert(row: Alerts['rows'][number]) {
    if (row.kind === 'Replay evidence conflict') {
      const target = new URLSearchParams({ tab: 'Claims', run: row.batch });
      if (view) target.set('view', view);
      goTo('/operations?' + target, { state: { replayAlert: remember ? 'alerts' : 'run' } });
    } else if (row.claim && (row.kind === 'Dead letter' || row.kind === 'Remittance mismatch' || row.kind === 'Reservation mismatch') && remember) {
      const target = new URLSearchParams({ tab: 'Exceptions', run: row.batch, claim: row.claim });
      if (view) target.set('view', view);
      goTo('/operations?' + target, { state: { fromAlerts: true } });
    } else if (row.claim && missingIdentity(row)) {
      const target = new URLSearchParams({ tab: 'Payments', run: row.batch, claim: row.claim });
      if (view) target.set('view', view);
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
  const owners = AlertTeam.options.filter(owner => {
    switch (view) {
      case 'Finance': return owner === 'Pricing' || owner === 'Finance';
      case 'Benefits': return owner === 'Benefits';
      case 'Claims Review': return owner === 'Reviewer';
      case 'Operations':
      case 'Integration': return owner === 'Operations' || owner === 'Engineering';
      default: return true;
    }
  });
  const requested = expanded && route.success ? route.data.team : localTeam;
  const team = owners.find(owner => owner === requested) ?? '';
  const settings = expanded && route.success ? { ...local, page: route.data.page } : local;
  function update(next: AlertSettings, selectedTeam = team, isOpen = true) {
    setLocal(next);
    setLocalTeam(selectedTeam);
    if (!remember) return;
    const search = new URLSearchParams(params);
    if (view) search.set('view', view);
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
    queryKey: ['local-runs', 'alerts', settings, selected, team, view],
    refetchInterval: 15000,
    retry: 1,
    queryFn: async () => {
      const params = new URLSearchParams(settings);
      if (view) params.set('view', view);
      if (team) params.set('team', team);
      if (selected) params.set('batch', selected);
      const r = await readEvidence('/api/local-alerts?' + params);
      if (!r.ok) throw Error();
      return Alerts.parse(await r.json());
    },
  });
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    if (expanded) dialog.current?.showModal();
    else dialog.current?.close();
  }, [expanded]);
  const label = view ? view + ' alerts' : 'Operational alerts';
  const count = alerts.isError ? 'Unavailable' : (alerts.data?.total ?? 'Checking');
  const thresholds = <>
    <p>
      {selected ? 'Run ' + selected.slice(0, 6) : 'All synthetic runs'} · Thresholds in minutes
      for this browser. Reference, funding, delivery and response failures appear immediately.
    </p>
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
  </>;
  const content = <>
      <div className="run-controls">
        <label>
          Suggested team
          <select
            value={team}
            onChange={(e) => {
              update({ ...settings, page: '0' }, e.target.value);
            }}
          >
            <option value="">{view ? "All owners in this view" : "All teams"}</option>
            {owners.map((t) => (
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
      {remember ? (
        <details className="alert-preferences">
          <summary>Alert thresholds</summary>
          {thresholds}
        </details>
      ) : thresholds}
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
                  {row.job && <small>{jobEvidence(row.job)}</small>}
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
  </>;
  if (!remember) return (
    <details className="panel lab operational-alerts">
      <summary aria-live="polite">{label} · {count}</summary>
      {content}
    </details>
  );
  const dismiss = () => update(settings, team, false);
  return <>
    <button type="button" className="workspace-bell" aria-label={label + ' · ' + count}
      title={label} aria-haspopup="dialog" aria-expanded={expanded} onClick={() => update(settings)}>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M18 9a6 6 0 0 0-12 0c0 6-2 6-2 8h16c0-2-2-2-2-8M10 21h4"/>
      </svg>
      {count !== 0 && <span>{typeof count === 'number' ? count : alerts.isError ? '!' : '…'}</span>}
    </button>
    <dialog ref={dialog} className="workspace-alerts operational-alerts" aria-label={label}
      onCancel={event => { event.preventDefault(); dismiss(); }}>
      <div className="alert-heading">
        <h2 aria-live="polite">{label} · {count}</h2>
        <button className="claim-button" onClick={dismiss} aria-label="Close alerts">Close</button>
      </div>
      <div className="lab">{content}</div>
    </dialog>
  </>;
}
