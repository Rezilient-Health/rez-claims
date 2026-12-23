import { RecoveryStatus } from '@rez-claims/contracts';
import { useQuery } from '@tanstack/react-query';

export function useRecoveryStatus(poll = false) {
  return useQuery({
    queryKey: ['recovery-status'],
    retry: false,
    refetchInterval: poll ? 30000 : false,
    queryFn: async ({ signal }) => {
      const response = await fetch('/api/recovery-status', { signal, cache: 'no-store' });
      if ([401, 403, 404].includes(response.status)) return null;
      if (!response.ok) throw Error('Unavailable');
      return RecoveryStatus.parse(await response.json());
    },
  });
}

export function RecoveryStatusPanel() {
  const query = useRecoveryStatus(true);
  const data = query.data;
  if (data === null && !query.isError) return null;
  return (
    <section className="panel recovery-check" aria-label="Recovery drill">
      <div className="tools">
        <h2>Recovery drill</h2>
        <button
          type="button"
          className="link"
          disabled={query.isFetching}
          onClick={() => query.refetch()}
        >
          Refresh result
        </button>
      </div>
      <p>
        Latest completed local backup check. This drill uses separate synthetic claims and runs
        independently of the selection above.
      </p>
      {query.isError ? (
        <p role="alert">Result unavailable. Check the local verification record and refresh.</p>
      ) : !data ? (
        <p>Loading result…</p>
      ) : data.state === 'empty' ? (
        <p role="status">No completed drill recorded.</p>
      ) : (
        <div aria-live="polite">
          <div className="op-line">
            <strong>{data.state === 'failed' ? 'Verification failed' : 'Restore verified'}</strong>
            <time dateTime={data.checkedAt}>{new Date(data.checkedAt).toLocaleString()}</time>
          </div>
          {data.state === 'failed' ? (
            <p role="alert">
              Keep the original backup and ask Operations to check the saved fingerprint, files and
              database before retrying.
            </p>
          ) : (
            <>
              <div className="op-line">
                <span>14 archived submissions</span>
                <span>6 employer revisions</span>
                <span>Membership matched</span>
              </div>
              {data.version >= 3 && (
                <div className="op-line">
                  <strong>Family history verified</strong>
                  <span>12 claims across 3 additional files</span>
                  <span>Subscriber and dependent kept separate</span>
                  <span>Duplicate receipt and both history pages matched</span>
                </div>
              )}
              {data.version >= 4 && (
                <div className="op-line">
                  <strong>Open escalation verified</strong>
                  <span>Pricing retained the hold after restart</span>
                  <span>Referral, specialist note, evidence and audit history matched</span>
                </div>
              )}
              {data.version >= 15 && (
                <div className="op-line">
                  <strong>Employee sign-outs verified</strong>
                  <span>Sign-out records matched the backup.</span>
                  <span>Signed-out test sessions stayed blocked after restart.</span>
                </div>
              )}
              {data.version >= 14 && (
                <div className="op-line">
                  <strong>Worker recovery verified</strong>
                  <span>Failed jobs stayed in the follow-up queue.</span>
                  <span>The test allocation rolled back without using a control number.</span>
                </div>
              )}
              {data.version >= 13 && (
                <div className="op-line">
                  <strong>Pilot records matched</strong>
                  <span>14 submissions and 12 mixed-file claims checked against the backup</span>
                  <span>Only the pending 835 was published. No payment or claim changed on retry.</span>
                </div>
              )}
              {data.version >= 12 && (
                <div className="op-line">
                  <strong>Review history verified</strong>
                  <span>Every review update matched its audit event after restart.</span>
                </div>
              )}
              {data.version >= 11 && (
                <div className="op-line">
                  <strong>Payee history verified</strong>
                  <span>Enrollment changes, independent approvals and revocations matched after restart.</span>
                </div>
              )}
              {data.version >= 10 && (
                <div className="op-line">
                  <strong>Service handoff verified</strong>
                  <span>Queue ownership, clock policy and employee history matched after restart.</span>
                </div>
              )}
              {data.version >= 9 && (
                <div className="op-line">
                  <strong>835 service review verified</strong>
                  <span>The original discrepancy and reviewer audit matched the backup after restart.</span>
                </div>
              )}
              {data.version >= 7 && (
                <div className="op-line">
                  <strong>Prior claim comparison verified</strong>
                  <span>{data.version >= 8
                    ? 'Original finding and reassessment verified from both claims'
                    : 'Both claims point to the same reviewer finding'}</span>
                  <span>Duplicate review remains on hold after restart</span>
                </div>
              )}
              {data.version >= 6 && (
                <div className="op-line">
                  <strong>Specialist follow-up verified</strong>
                  <span>Benefits retained the hold after transfer to Pricing and back</span>
                  <span>Manual update preserved and duplicate finding blocked</span>
                </div>
              )}
              {data.version >= 5 && (
                <div className="op-line">
                  <strong>Bank instructions verified</strong>
                  <span>One pending, one accepted and two rejected</span>
                  <span>Reservations and the Finance review matched after restart</span>
                </div>
              )}
              {data.version >= 2 ? (
                <div className="op-line">
                  <strong>$125.00 simulated settlement</strong>
                  <span>One 835 after worker restart</span>
                </div>
              ) : (
                <p>Payment and remittance checks were outside this drill.</p>
              )}
            </>
          )}
        </div>
      )}
    </section>
  );
}
