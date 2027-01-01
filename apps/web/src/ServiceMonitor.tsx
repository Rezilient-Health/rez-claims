import { jobEvidence, nextStep } from './alertGuidance.js';
import { CsvDownload } from './CsvDownload.js';
import { useState, useEffect, useLayoutEffect, useRef } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { pendingHandoff, postingVariances, ServiceBoard, ServiceCommand, serviceChoices } from '@rez-claims/contracts';
import { useWorkspaceEvidence, useWorkspaceSubmit, immediateCommand } from './commandAccess.js';
import './serviceMonitor.css';
const money = (cents: number) =>
  (cents / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' });
const path = '/api/service-monitor';
const labels = {
  acknowledge: 'Acknowledge',
  wait: 'Wait for reply',
  resume: 'Resume work',
  transfer: 'Transfer to backup',
  close: 'Close alert',
};
function assignmentGroup(row: ServiceBoard[number]) {
  if (row.clock.status === 'Closed') return 'Closed';
  if (row.clock.primary === row.team) return 'Your team';
  return 'Backup only';
}

function alertTitle(row: ServiceBoard[number]) {
  return row.alert?.documents ? 'Outbound publication failure' : row.reason;
}
const recoverySummary = {
  WAITING_REPLY: 'Check with the clearinghouse for the response to this 835. Keep the original delivery on file.',
  CONFIRM_REPLY: 'Operations needs to verify the archived response against this 835 and record the result.',
  REPLY_ACCEPTED: '999 acceptance verified. Closing this follow-up does not confirm payment or Epic posting.',
  REPLY_REJECTED: 'Review the rejection with Operations. Keep the 835 and its response intact.',
  REJECTION_REVIEWED: 'Operations reviewed the rejection. The 835 remains rejected. Closing this follow-up records the response review only.',
  MATCH_REQUIRED: 'Finance needs to match the settlement and accepted 835 against the ledger.',
  MATCH_VERIFIED: 'Finance reconciliation verified. Confirm Epic posting separately.',

  SHORTFALL: 'Funding is short. Finance needs to verify the deposit and reserve the approved amount.',
  REPLENISHED: 'Funding received. The approved amount still needs a reservation.',
  RESERVED: 'Reservation verified against the approval and ledger. Closing this alert does not initiate payment.',
  EXHAUSTED: 'Pricing attempts exhausted. Operations must verify a linked replay before closure.',
  REPLAYED: 'Pricing completed in a verified replay. The original claim stays on hold.',
};
function guidance(row: ServiceBoard[number]) {
  if (row.alert?.documents)
    return 'Check the delivery log and archived source. The worker handles retries. Do not resend manually.';
  if (row.reason === 'Missing feed') {
    if (!row.feed) return 'Check the delivery manifest before continuing.';
    if (row.feed.reused)
      return 'Compare the delivery times and original files. Correct the receipt assignment before closing.';
    if (row.feed.matches > 1)
      return 'Compare the receipts and resolve duplicates before accepting a delivery.';
    return row.feed.matches ? 'Check the receipt against the original file and manifest.'
      : 'Check the expected delivery with the sending partner.';
  }
  if (row.reason === 'Posting discrepancy')
    return 'Verify each service against the corrected posting report and 835 before closing.';
  if (!row.alert) return 'Verify the source alert before proceeding.';
  return nextStep({ ...row.alert, kind: row.reason });
}
function PostingSummary({ posting }: { posting: NonNullable<ServiceBoard[number]['posting']> }) {
  if (posting.stage === 'IMPORT_REJECTED')
    return <p>Epic rejected the {posting.billing} import. Review the rejection with WakeMed before correcting the file.</p>;
  if (posting.stage === 'IMPORT_PENDING')
    return <p>Request the {posting.billing} Epic import result from WakeMed.</p>;
  if (posting.stage === 'RELEASE_PENDING')
    return <p>Epic accepted the {posting.billing} import. Request Cash Management release evidence from WakeMed.</p>;
  if (posting.services.some(s => s.reversed))
    return <p>Posting reversed. Verify the original entry and bank activity before requesting a corrected report.</p>;
  if (posting.services.some(s => s.workqueue))
    return <p>Resolve the Epic workqueue entry before comparing totals.</p>;
  const diff = postingVariances(posting.services, posting.unlinked);
  if (!diff) return <p>Match the missing or unlinked services before comparing the posting.</p>;
  const offset = posting.posted === posting.remitted && diff.below > 0 && diff.above > 0;
  const adjustment = diff.adjustmentBelow > 0 || diff.adjustmentAbove > 0;
  return <>
    {offset && <p>Payment totals agree, but differences between services cancel out.</p>}
    {adjustment && <p>Posted adjustments differ from the 835. Review the affected services.</p>}
  </>;
}

function PostingBalances({ posting }: { posting: NonNullable<ServiceBoard[number]['posting']> }) {
  const { billed, allowed, adjusted, paid, returned, outstanding } = posting.balances;
  const variances = postingVariances(posting.services, posting.unlinked);
  return (
    <details className="posting-balances">
      <summary>Compare payment and service lines</summary>
      <h4>Claim and bank</h4>
      <dl>
        <dt>Billed</dt>
        <dd>{money(billed)}</dd>
        <dt>Allowed</dt>
        <dd>{money(allowed)}</dd>
        <dt>Adjusted</dt>
        <dd>{money(adjusted)}</dd>
        <dt>Net paid</dt>
        <dd>{money(paid)}</dd>
        <dt>Returned</dt>
        <dd>{money(returned)}</dd>
        <dt>Bank outstanding</dt>
        <dd>{money(outstanding)}</dd>
      </dl>
      <h4>Posting differences by service</h4>
      {posting.stage !== 'RELEASED'
        ? <p>Posting totals are unavailable until import and release are verified.</p>
        : posting.services.some(s => s.workqueue)
        ? <p>Reported amounts remain unallocated. The bank balance is unchanged.</p>
        : !variances ? <p>Match all service lines before comparing totals.</p> :
        <dl>
          <dt>Payments below allowance</dt><dd>{money(variances.below)}</dd>
          <dt>Payments above allowance</dt><dd>{money(variances.above)}</dd>
          <dt>Adjustments below 835</dt><dd>{money(variances.adjustmentBelow)}</dd>
          <dt>Adjustments above 835</dt><dd>{money(variances.adjustmentAbove)}</dd>
        </dl>}
      {posting.services.map((s) => (
        <div key={s.line}>
          <h4>
            Line {s.line} · {money(s.billed)} billed
          </h4>
          <dl>
            <dt>835 payment</dt>
            <dd>{money(s.allowed)}</dd>
            <dt>{s.workqueue ? 'Reported payment' : 'Posted payment'}</dt>
            <dd>{s.posted === null ? 'Missing' : money(s.posted)}</dd>
            <dt>835 adjustment</dt>
            <dd>{money(s.adjusted)}</dd>
            <dt>{s.workqueue ? 'Reported adjustment' : 'Posted adjustment'}</dt>
            <dd>{s.postedAdjustment === null ? 'Missing' : money(s.postedAdjustment)}</dd>
          </dl>
          {s.posted === null ? (
            <strong>Request the missing service record.</strong>
          ) : s.workqueue ? (
            <strong>{s.reversed ? 'Reversed in Epic. Do not repeat payment.' : 'Review the Epic workqueue entry.'}</strong>
          ) : (
            <>
              {s.posted !== s.allowed && (
                <p>Payment differs by {money(Math.abs(s.allowed - s.posted))}.</p>
              )}
              {s.postedAdjustment !== s.adjusted && <p>Adjustment differs from the 835.</p>}
              {!posting.lines.includes(s.line) && <p>Payment and adjustment match.</p>}
            </>
          )}
        </div>
      ))}
    </details>
  );
}
function ClosedPosting({
  row,
  refresh,
}: {
  row: ServiceBoard[number];
  refresh: () => Promise<unknown>;
}) {
  const [checked, setChecked] = useState(false);
  const [message, notify] = useState('');
  if (!row.posting || row.team !== 'Finance' || !row.resolved) return null;
  const { source837, source835, digest } = row.posting;
  return (
    <div>
      <h3>Posting audit</h3>
      <p>{row.history.length} signed actions · Includes employee IDs and document fingerprints.</p>
      <label className="service-sign">
        <input
          type="checkbox"
          checked={checked}
          onChange={(e) => {
            setChecked(e.target.checked);
            notify('');
          }}
        />
        <span>I reviewed the closed case and confirm this internal export.</span>
      </label>
      <CsvDownload
        path="/api/posting-audit.csv"
        filename={'posting-audit-' + row.key + '.csv'}
        label="Download posting audit"
        className="run-button"
        confirmation={{
          checked,
          body: JSON.stringify({
            action: 'EXPORT_AUDIT',
            confirmed: checked,
            key: row.key,
            employer: row.employer,
            revision: row.revision,
            count: row.history.length,
            digest,
            source837,
            source835,
          }),
          onComplete: () => {
            setChecked(false);
            notify('Audit prepared. Download started.');
          },
        }}
        notify={notify}
        refresh={() => {
          setChecked(false);
          void refresh();
        }}
      />
      {message && <p role="status">{message}</p>}
    </div>
  );
}
class StaleAssignment extends Error {}

function Decision({
  row,
  refresh,
}: {
  row: ServiceBoard[number];
  refresh: () => Promise<unknown>;
}) {
  const submit = useWorkspaceSubmit();
  const actions = serviceChoices(row);
  const [step, choose] = useState(actions[0]);
  const [evidence, set] = useState('');
  const [confirmed, confirm] = useState(false);
  const command = ServiceCommand.safeParse({
    step,
    evidence,
    confirmed,
    key: row.key,
    employer: row.employer,
    revision: row.revision,
    base: row.history.length,
    postingDigest: row.posting?.digest,
    alertDigest: row.feed?.digest ?? row.alert?.digest,
  });
  const save = useMutation({
    ...immediateCommand,
    mutationFn: async (change: ServiceCommand) => {
      if (!navigator.onLine) throw Error();
      const result = await submit(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Synthetic-Run': '1' },
        body: JSON.stringify(change),
      });
      if (result.status === 409 && (await result.json()).error === 'stale')
        throw new StaleAssignment();
      if (!result.ok) throw Error();
      await refresh();
    },
  });
  const retry = useRef<HTMLButtonElement>(null);
  const draft = useRef<HTMLInputElement>(null);
  const [reviewDraft, setReviewDraft] = useState(false);
  useLayoutEffect(() => {
    if (reviewDraft && save.isIdle) draft.current?.focus();
  }, [reviewDraft, save.isIdle]);
  useEffect(() => {
    if (save.isError || save.isSuccess) retry.current?.focus();
  }, [save.isError, save.isSuccess]);
  if (row.clock.status === 'Closed' && row.posting)
    return <ClosedPosting row={row} refresh={refresh} />;
  if (!step)
    return row.clock.status === 'Closed' ? null : (
      <div>
        <strong>Backup only</strong>
        <p>
          {row.clock.notify === row.team && (
            <>Follow up with {row.clock.primary} about this overdue case. </>
          )}
          {row.clock.primary} owns the next action. A transfer is required before your team can act.
        </p>
      </div>
    );
  if (save.isError || save.isSuccess) {
    const stale = save.error instanceof StaleAssignment;
    return (
      <div role="alert" className="service-recheck">
        <strong>{stale ? 'Action not saved' : 'Save status unknown'}</strong>
        <p>{stale
          ? 'The assignment or evidence changed. Check the current owner and evidence before confirming again.'
          : 'Refresh history before trying again.'}</p>
        <button
          ref={retry}
          className="claim-button"
          onClick={async () => {
            confirm(false);
            if (stale) set('');
            await refresh();
            // Only the unchanged case retains this form after a refresh.
            setReviewDraft(true);
            save.reset();
          }}
        >
          {stale ? 'Review latest evidence' : 'Refresh history'}
        </button>
      </div>
    );
  }
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (command.success && !save.isPending) save.mutate(command.data);
      }}
    >
      {actions.length > 1 && (
        <label>
          Next action
          <select
            disabled={save.isPending}
            value={step}
            onChange={(e) => {
              setReviewDraft(false);
              choose(actions.find((x) => x === e.target.value) ?? step);
              confirm(false);
              set('');
            }}
          >
            {actions.map((x) => (
              <option value={x} key={x}>
                {x === 'transfer' ? 'Transfer to ' + row.clock.backup : labels[x]}
              </option>
            ))}
          </select>
        </label>
      )}
      {step === 'transfer' && (
        <p>
          {row.clock.backup} must acknowledge the handoff. Elapsed time
          {row.clock.waiting ? ' and the current wait' : ''} will carry over.
        </p>
      )}
      {step === 'wait' && (
        <p>
          {row.clock.pauseExternal
            ? row.clock.status === 'Overdue'
              ? 'Waiting preserves the overdue status.'
              : 'Waiting pauses the service clock until work resumes.'
            : 'The service clock keeps running while you wait.'}
        </p>
      )}
      {reviewDraft && !confirmed && (
        <p role="status">No new action recorded. Check the reference and confirm again.</p>
      )}
      <label>
        Evidence reference
        <input
          ref={draft}
          maxLength={44}
          disabled={save.isPending}
          placeholder="SYN-…"
          value={evidence}
          onChange={(e) => {
            set(e.target.value.toUpperCase());
            confirm(false);
          }}
        />
      </label>
      <small>
        Use a synthetic reference beginning with SYN- followed by letters, numbers or hyphens.
      </small>
      <label className="service-sign">
        <input
          type="checkbox"
          checked={confirmed}
          disabled={save.isPending}
          onChange={(e) => confirm(e.target.checked)}
        />
        I reviewed the evidence and confirm this action.
      </label>
      <button className="run-button" disabled={!command.success || save.isPending}>
        {save.isPending
          ? 'Saving…'
          : step === 'transfer'
            ? 'Transfer to ' + row.clock.backup
            : labels[step]}
      </button>
    </form>
  );
}
export function ServiceMonitor() {
  const { read, confirm } = useWorkspaceEvidence();
  const panel = useRef<HTMLElement>(null);
  const [selected, pick] = useState('');
  const [focus, requestFocus] = useState<{
    key: string;
    revision: number;
    count: number;
  }>();
  const query = useQuery({
    queryKey: ['service-monitor'],
    retry: false,
    gcTime: 0,
    refetchInterval: 30000,
    queryFn: async ({ signal }) => {
      const res = await read(path, { signal });
      if (!res.ok) throw Error();
      const data = ServiceBoard.parse(await res.json());
      await confirm(signal);
      return data;
    },
  });
  const rows = query.data ?? [];
  const groups = (['Your team', 'Backup only', 'Closed'] as const).map((label) => ({
    label,
    cases: rows.filter((r) => assignmentGroup(r) === label),
  }));
  const row = rows.find((r) => r.key === selected) ?? groups.find((g) => g.cases.length)?.cases[0];
  useEffect(() => {
    if (row && selected !== row.key) pick(row.key);
  }, [selected, row?.key]);
  // Refetch can finish before React commits the replacement form.
  const retryRead = useRef(false);
  useLayoutEffect(() => {
    if (!retryRead.current || query.isFetching) return;
    retryRead.current = false;
    if (query.isSuccess && document.activeElement === document.body) {
      panel.current?.querySelector<HTMLElement>(row ? 'h3' : 'h2')?.focus();
    }
  }, [query.isFetching, query.isSuccess, row]);

  // Restore focus once for this action only, never on background polling.
  useLayoutEffect(() => {
    if (!focus) return;
    if (row?.key === focus.key && row.revision === focus.revision && !query.isError) {
      if (row.history.length < focus.count) return;
      const view = panel.current;
      const next =
        view?.querySelector<HTMLElement>('form select') ??
        view?.querySelector<HTMLElement>('form input') ??
        view?.querySelector<HTMLElement>('h3');
      next?.focus();
    }
    requestFocus(undefined);
  }, [focus, row, query.isError]);
  return (
    <section ref={panel} className="panel service-monitor" aria-label="Service follow-up">
      <h2 tabIndex={-1}>
        Service follow-up
        {query.isSuccess &&
          ' · ' + rows.filter((x) => x.clock.status !== 'Closed').length + ' open'}
      </h2>
      {query.isError ? (
        <p role="alert">
          Service history unavailable.{' '}
          <button
            className="claim-button"
            onClick={() => {
              if (query.isFetching) return;
              retryRead.current = true;
              void query.refetch();
            }}
          >
            Retry
          </button>
        </p>
      ) : !row ? (
        <p>{query.isPending ? 'Checking assignments…' : 'No assigned service alerts.'}</p>
      ) : (
        <>
          {rows.length > 1 && (
            <label>
              Assigned alerts
              <select value={row.key} onChange={(e) => pick(e.target.value)}>
                {groups.map(
                  ({ label, cases }) =>
                    cases.length > 0 && (
                      <optgroup key={label} label={label + ' · ' + cases.length}>
                        {cases.map((r) => (
                          <option key={r.key} value={r.key}>
                            {pendingHandoff(r.history) && r.clock.primary === r.team && 'Handoff · '}
                            {r.key.slice(-8)} · {r.clock.status} · {alertTitle(r)} ·{' '}
                            {r.clock.primary}
                          </option>
                        ))}
                      </optgroup>
                    ),
                )}
              </select>
            </label>
          )}
          <div className="service-body">
            <div>
              <h3 tabIndex={-1}>{alertTitle(row)}</h3>
              <p>
                {row.employer} · {row.reference}
              </p>
              {row.clock.status === 'Closed' ? (
                <p role="status">
                  <b>Closed by {row.clock.primary}</b> ·{' '}
                  {new Date(row.history.at(-1)!.at).toLocaleString()}
                </p>
              ) : (
                <p>
                  <b>{row.clock.status}</b> · Queue · {row.queue}
                  <br />
                  Owner · {row.clock.primary}
                  {!row.posting && (
                    <>
                      <br />
                      Backup · {row.clock.backup}
                    </>
                  )}
                </p>
              )}
              {row.clock.status !== 'Closed' && !row.clock.acknowledged && (
                <strong>
                  {pendingHandoff(row.history) && row.team === row.clock.primary
                    ? 'Acknowledge the handoff from ' + row.history.at(-1)!.role + ' to continue.'
                    : 'Awaiting acknowledgment from ' + row.clock.primary}
                </strong>
              )}
              {row.feed && (
                <p>
                  <strong>{row.feed.reused ? 'Receipt linked to another delivery'
                    : row.feed.matches === 0 ? 'No matching receipt'
                    : row.feed.matches > 1 ? row.feed.matches + ' matching receipts · ' + row.feed.verified + ' verified'
                    : row.resolved ? 'One verified receipt' : 'One receipt needs verification'}</strong>
                  {row.feed.matches > 0 && <><br />Evidence ID · {row.feed.digest.slice(0, 12)}</>}
                </p>
              )}
              {row.alert?.delivery && (
                <p>Awaiting publication · {row.alert.delivery.join(' and ')}</p>
              )}
              {row.alert?.documents && (
                <p>
                  Outbound · {row.alert.documents.join(' and ')}
                  <br />
                  {row.resolved
                    ? 'Publication verified. Partner receipt is a separate check.'
                    : 'Awaiting verified publication.'}
                </p>
              )}
              {row.posting && (
                <div>
                  <strong>{row.posting.billing} · Posting review</strong>
                  <p>835 amount · {money(row.posting.remitted)}</p>
                  <p>
                    Posted ·{' '}
                    {row.posting.posted === null ? 'Match required' : money(row.posting.posted)}
                  </p>
                  {row.posting.posted !== null && row.posting.remitted !== row.posting.posted && (
                    <p>
                      <strong>
                        {money(Math.abs(row.posting.remitted - row.posting.posted))}{' '}
                        {row.posting.posted < row.posting.remitted ? 'below' : 'above'} remittance
                      </strong>
                    </p>
                  )}
                  <PostingSummary posting={row.posting} />
                  {row.posting.reversals?.map(({ line, originalCents }, index) => (
                    <p key={index}>
                      <strong>Reversal · Line {line}</strong>
                      {originalCents === null
                        ? ' · Request the original posting report. Confirm this line has no open workqueue dispute before closing.'
                        : ' · Original posting verified for ' + money(originalCents)}
                    </p>
                  ))}
                  {row.posting.stage === 'RELEASED' && !!row.posting.lines.length && (
                    <p>Check service lines · {row.posting.lines.join(', ')}</p>
                  )}
                  <PostingBalances key={row.posting.digest} posting={row.posting} />
                  {!!row.posting.unlinked && <p>Unmatched entries · {row.posting.unlinked}</p>}
                </div>
              )}
              {row.alert?.recovery && <p>{recoverySummary[row.alert.recovery]}</p>}
              {row.alert?.job && (
                <p>
                  {row.alert.recovery === 'REPLAYED' && 'Original job · '}
                  {jobEvidence(row.alert.job)}
                </p>
              )}
              <p>
                {row.reason === 'Dead letter' && !row.alert?.job?.deadLetterRecorded
                  ? 'Failure time unavailable · Claim received '
                  : 'Detected '}
                {new Date(row.opened).toLocaleString()}
              </p>
              {row.clock.status !== 'Closed' && (
                <>
                  {row.clock.status === 'Calendar needed' && (
                    <p>
                      Request dated shifts for {row.clock.calendar} before relying on a deadline.
                    </p>
                  )}
                  {row.clock.dueAt && (
                    <p>
                      {row.clock.status === 'Overdue' ? 'Was due' : 'Due'}{' '}
                      {new Date(row.clock.dueAt).toLocaleString()}
                    </p>
                  )}
                  {row.clock.waiting && (
                    <p>
                      {row.resolved ? row.posting
                        ? 'Posting verified. Resume work before closing.'
                        : 'Recovery verified. Resume work before closing.' : 'Waiting for a reply.'}{' '}
                      {row.clock.suspended
                        ? 'Service time is paused.'
                        : 'The service clock keeps running.'}
                    </p>
                  )}
                  {row.posting ? row.posting.stage === 'RELEASED' && (
                    <p>{row.resolved
                      ? 'Review the corrected report before closing this follow-up. Closure does not move funds.'
                      : guidance(row)}</p>
                  ) : !row.alert?.recovery && <p>
                    {row.resolved
                      ? row.clock.waiting ? 'Review the recovery evidence.' : 'Recovery verified. Review the evidence before closure.'
                      : guidance(row) + ' Closure requires verified recovery.'}
                  </p>}
                  {!row.posting && row.clock.notify && (
                    <strong>Follow-up due · {row.clock.notify}</strong>
                  )}
                </>
              )}
              {row.clock.status !== 'Closed' && row.history.length > 0 && !pendingHandoff(row.history) && (
                <div role="status">
                  {'Latest action · ' + labels[row.history[row.history.length - 1]!.step]}
                </div>
              )}
              <details key={'clock-' + row.key}>
                <summary>Service clock · {Math.floor(row.clock.elapsedMs / 60000)} of {row.clock.targetMinutes} min</summary>
                <p>{row.clock.calendar} · Policy revision {row.revision}</p>
                <p>Reminder {row.clock.remindBefore} min before the deadline.
                  {row.clock.pauseExternal ? ' External waits pause service time.' : ' External waits count toward the deadline.'}</p>
                <p>Checked {new Date(row.clock.asOf).toLocaleString()}</p>
              </details>
              <details key={row.key}>
                <summary>Activity · {row.history.length}</summary>
                {row.history.map((x) => (
                  <p key={x.sequence}>
                    {labels[x.step]} · {x.role} · {new Date(x.at).toLocaleString()} · {x.evidence}
                  </p>
                ))}
              </details>
            </div>
            <Decision
              key={[
                row.key,
                row.revision,
                row.history.length,
                row.resolved,
                row.team,
                row.feed?.digest ?? row.alert?.digest,
                row.posting?.digest,
                row.posting?.source837,
                row.posting?.source835,
              ].join('/')}
              row={row}
              refresh={async () => {
                const result = await query.refetch();
                if (!result.isSuccess) return;
                const updated = result.data.find((r) => r.key === row.key);
                if (
                  updated?.revision === row.revision &&
                  (updated.history.length > row.history.length ||
                    updated.feed?.digest !== row.feed?.digest ||
                    updated.alert?.digest !== row.alert?.digest ||
                    updated.posting?.digest !== row.posting?.digest)
                ) {
                  requestFocus({
                    key: row.key,
                    revision: row.revision,
                    count: updated.history.length,
                  });
                }
              }}
            />
          </div>
        </>
      )}
    </section>
  );
}
