import { useContext, useState } from 'react';
import { useQuery, useMutation } from '@tanstack/react-query';
import { PayeeReviews, PayeeReviewCommand, type EnrollmentCommand } from '@rez-claims/contracts';
import { useWorkspaceEvidence, useWorkspaceSubmit, immediateCommand } from './commandAccess.js';
import { ScheduleEnabled } from './SchedulePanel.js';

const path = '/api/schedule-payees';
const labels = {
  prepare: 'Prepare enrollment',
  approve: 'Approve enrollment',
  revoke: 'Revoke enrollment',
};
type Step = EnrollmentCommand['step'];
type Row = PayeeReviews[number];

export function PayeePanel() {
  const enabled = useContext(ScheduleEnabled);
  const { read, confirm } = useWorkspaceEvidence();
  const submit = useWorkspaceSubmit();
  const [selected, pick] = useState('');
  const query = useQuery({
    queryKey: ['schedule-payees'],
    enabled,
    retry: false,
    gcTime: 0,
    refetchInterval: 60000,
    queryFn: async ({ signal }) => {
      const res = await read(path, { signal });
      if (!res.ok) throw Error();
      const rows = PayeeReviews.parse(await res.json());
      await confirm(signal);
      return rows;
    },
  });
  const save = useMutation({
    ...immediateCommand,
    mutationFn: async (command: PayeeReviewCommand) => {
      if (!navigator.onLine) throw Error();
      const res = await submit(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Synthetic-Run': '1' },
        body: JSON.stringify(command),
      });
      if (!res.ok) throw Error();
      PayeeReviews.parse(await res.json());
    },
    onSettled: async () => {
      await query.refetch();
    },
  });
  if (!enabled || (!query.isError && !query.data?.length)) return null;
  return (
    <section className="panel schedule-inbox" aria-label="Payee verification">
      <h2>Payee verification</h2>
      <p>Finance · Payments remain on hold.</p>
      {save.isError && (
        <p role="alert">Decision unconfirmed. Check enrollment history and the current recipient before trying again. Payment stays on hold.</p>
      )}
      {query.isError ? (
        <button className="claim-button" onClick={() => void query.refetch()}>
          Retry payee verification
        </button>
      ) : (
        query.data?.map((row) => (
          <article key={row.task}>
            <button
              className="schedule-row"
              disabled={save.isPending}
              aria-expanded={selected === row.task}
              onClick={() => {
                save.reset();
                pick(selected === row.task ? '' : row.task);
              }}
            >
              <span>
                <strong>
                  {row.form} · {row.task.slice(0, 8)}
                </strong>
                <small>
                  {row.scope.group} · {row.scope.location} · Service <time>{row.from ?? 'date unavailable'}</time>
                  {row.through !== row.from && <> – <time>{row.through}</time></>}
                </small>
              </span>
              <b>
                {row.reason !== 'Recheck signed schedule' && row.enrollment?.status === 'pending'
                  ? 'Pending independent review'
                  : row.reason === 'Review funding group' && !row.fundingRoute
                    ? 'Verify employer route'
                    : row.reason}
              </b>
            </button>
            {selected === row.task && (
              <Enrollment
                key={row.fingerprint + ':' + row.base + ':' + row.reason + ':' + save.failureCount}
                row={row}
                busy={save.isPending || query.isFetching}
                save={save.mutate}
              />
            )}
          </article>
        ))
      )}
    </section>
  );
}
function Enrollment({
  row,
  busy,
  save,
}: {
  row: Row;
  busy: boolean;
  save: (input: PayeeReviewCommand) => void;
}) {
  const { scope, enrollment: e } = row;
  const [step, choose] = useState<Step>();
  const [confirmed, check] = useState(false);
  const [error, setError] = useState(false);
  const [dates, setDates] = useState({start: '', end: ''});
  const period = step === 'prepare' ? dates : e;
  const outside = period?.start && period.end && period.start <= period.end &&
    (period.start > row.enrollmentAsOf || period.end < row.enrollmentAsOf);
  if (row.reason === 'Verify pay-to address')
    return (
      <div className="schedule-proof">
        The 837 includes a pay-to address. Finance must confirm the intended recipient with the
        authorized source. Keep enrollment and funding on hold until the instructions are verified
        and supported.
      </div>
    );
  if (row.reason === 'Verify Pricing review' || row.reason === 'Verify enrollment history')
    return (
      <div className="schedule-proof">
        {row.reason === 'Verify Pricing review'
          ? 'Ask Pricing to verify the comparison sign-off against the active policy revision.'
          : 'Ask Finance to reconcile the enrollment history with the original approvals.'}{' '}
        Keep payment on hold until each decision has one verified audit record.
      </div>
    );
  if (row.reason === 'Verify Benefits review')
    return (
      <div className="schedule-proof">
        Ask Benefits to recheck the signed provider findings against the active policy revision,
        original service lines and dated roster. Payee verification stays on hold until the evidence matches.
      </div>
    );
  const stale = row.reason === 'Recheck signed schedule';
  const warning = stale && (
    <p>
      Ask Pricing to recheck the signed fee schedule against the original service lines. Enrollment
      approval and funding review are on hold.
    </p>
  );
  if (stale && (!e || e.status === 'revoked'))
    return <div className="schedule-proof">{warning}</div>;
  if (!row.mapping && row.mappingCheck) {
    const { line, date, matches } = row.mappingCheck;
    const next = row.reason === 'Missing payee mapping'
      ? 'Ask the directory owner to verify the billing NPI and TIN for this claim type and site.'
      : row.reason === 'No effective payee mapping'
        ? 'Request a directory entry effective on this service date.'
        : row.reason === 'Current mapping approval required'
          ? 'Request confirmation of approval for this directory revision.'
          : matches > 1
            ? 'Ask the directory owner to resolve overlapping entries for this service date.'
            : 'Different service lines point to different mappings. Confirm one mapping for the entire claim.';
    return (
      <div className="schedule-proof">
        <div>
          <b>Line {line} · {date}</b>
          <span>Directory {scope.revision} · {matches} effective {matches === 1 ? 'entry' : 'entries'}</span>
        </div>
        <p>{next} Recheck every line before enrollment.</p>
      </div>
    );
  }
  if (!row.mapping)
    return (
      <div className="schedule-proof">
        Obtain a corrected directory or billing record from the authorized source. Recheck the
        matching service dates before enrollment.
      </div>
    );
  const steps: Step[] = stale
    ? ['revoke']
    : !e || e.status === 'revoked'
      ? ['prepare']
      : e.status === 'pending'
        ? e.mine
          ? ['revoke']
          : ['approve', 'revoke']
        : ['prepare', 'revoke'];
  return (
    <div className="schedule-proof">
      {warning}
      <dl className="payee-parties">
        <div><dt>Funding employer group</dt><dd>{scope.group}</dd></div>
        <div><dt>Administrator</dt><dd>Rezilient</dd></div>
        <div><dt>{row.fundingRoute ? 'Verified recipient' : 'Mapped recipient'}</dt><dd>{row.payee}</dd></div>
        <div><dt>Funding account</dt><dd>{row.fundingRoute?.funding ?? 'Verification pending'}</dd></div>
      </dl>
      <strong>Enrollment check · {row.enrollmentAsOf} UTC</strong>
      <p>
        Billing NPI and tax ID matched · {row.mapping} · {scope.plan} · {scope.contract} · Directory{' '}
        {scope.revision}
      </p>
      {e && (
        <p>
          Enrollment {e.revision} · {e.status}
          <span>
            {e.start} to {e.end} · Evidence {e.reference}
          </span>
        </p>
      )}
      {e && (
        <details key={e.revision}>
          <summary>Enrollment history · {e.revision}</summary>
          {e.decisions.map(({ step, at, evidence }) => (
            <p key={step}>
              <strong>{{ prepare: 'Prepared', approve: 'Independently approved', revoke: 'Revoked' }[step]}</strong>
              <span><time dateTime={at}>{at.slice(0, 16).replace('T', ' ')} UTC</time> · {evidence}</span>
            </p>
          ))}
        </details>
      )}
      {outside && !stale && (step === 'prepare' || e?.status !== 'revoked') && (
        <p role="status">
          {period.start > row.enrollmentAsOf ? 'Enrollment starts after' : 'Enrollment ended before'} the
          funding check date. Verify the effective dates with Finance. Payment stays on hold.
        </p>
      )}
      {!stale && e?.status === 'pending' && e.mine && (
        <p>Another Finance employee must approve this revision.</p>
      )}
      {row.reason === 'Review funding group' &&
        (row.fundingRoute ? (
          <div>
            <strong>Verified employer route</strong>
            <p>
              {row.fundingRoute.system} · Employer revision {row.fundingRoute.revision}
            </p>
            <p>
              Network {row.fundingRoute.network} · Fee schedule {row.fundingRoute.schedule}
            </p>
            <p>Compare the funding group and available balance before requesting authorization.</p>
          </div>
        ) : (
          <p>
            Ask Admin to verify the employer route, network and fee schedule for the service dates.
            Payment stays on hold.
          </p>
        ))}
      <p>
        Changes apply to all claims using this mapping.{' '}
        {stale
          ? 'Only revocation is available.'
          : step === 'revoke'
            ? 'Revoking this enrollment blocks funding.'
            : e?.status === 'pending'
              ? 'Verify the prepared dates and evidence before confirming.'
              : 'Preparing a revision blocks funding until independent approval.'}{' '}
        No funds move.
      </p>
      {!step ? (
        steps.map((s) => (
          <button key={s} className="claim-button" disabled={busy} onClick={() => choose(s)}>
            {labels[s]}
          </button>
        ))
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const fields = Object.fromEntries(new FormData(event.currentTarget));
            const parsed = PayeeReviewCommand.safeParse({
              task: row.task,
              fingerprint: row.fingerprint,
              command: { base: row.base, step, revision: e?.revision, ...fields, confirmed },
            });
            if (
              !parsed.success ||
              (step === 'prepare' && String(fields.start) > String(fields.end))
            )
              return setError(true);
            if (!busy) save(parsed.data);
          }}
          onChange={(event) => {
            if ((event.target as HTMLInputElement).type !== 'checkbox') check(false);
            setError(false);
          }}
        >
          <strong>{labels[step]}</strong>
          {step === 'prepare' && (
            <>
              <label>
                New revision
                <input name="revision" placeholder="SYN-R2" required />
              </label>
              <label>
                Effective from
                <input name="start" type="date" required onChange={ev => setDates({...dates,start:ev.target.value})} />
              </label>
              <label>
                Through
                <input name="end" type="date" required onChange={ev => setDates({...dates,end:ev.target.value})} />
              </label>
            </>
          )}
          <label>
            Evidence reference
            <input name="evidence" placeholder="SYN-DOC" required />
          </label>
          {error && (
            <p role="alert">
              Use SYN- followed by uppercase letters, digits or hyphens and check the effective
              dates.
            </p>
          )}
          <label className="schedule-check">
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(ev) => check(ev.target.checked)}
            />
            I verified the mapping and evidence for this enrollment decision.
          </label>
          <button className="claim-button primary" disabled={busy || !confirmed}>
            Confirm and {step}
          </button>
          <button
            type="button"
            className="claim-button"
            disabled={busy}
            onClick={() => {
              choose(undefined);
              setDates({start:'',end:''});
              check(false);
              setError(false);
            }}
          >
            Cancel
          </button>
        </form>
      )}
    </div>
  );
}
