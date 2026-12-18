import { Link } from 'react-router-dom';
import type { CaseRow, Overview } from '@rez-claims/contracts';
import { human, label, reasons } from './ReviewReason.js';
import { money } from './demoModel.js';

function outcome(row: CaseRow) {
  const findings = reasons(row).map(label);
  return (
    <>
      <strong>
        {row.escalated ? 'Escalated' : human(row.claim)} · {row.id.slice(0, 8)}
      </strong>
      {findings.length > 0 && <span>{findings.join(' · ')}</span>}
      <span>{row.amount == null ? 'No price recorded' : 'Priced at ' + money(row.amount)}</span>
    </>
  );
}

export function ReplayWarning({ issue }: { issue: 'CONFLICT' | 'UNVERIFIED' }) {
  return (
    <p role="alert">
      {issue === 'UNVERIFIED'
        ? 'The original receipt and reference versions were not recorded separately for this run.'
        : 'The replay records disagree with the original start. Ask Operations to check the receipt, reference versions and audit history.'}{' '}
      Claim comparison is unavailable.
    </p>
  );
}

export function ReplayComparison({
  run,
  rows,
  stale,
}: {
  run: Overview['runs'][number];
  rows: CaseRow[];
  stale: boolean;
}) {
  const sources = rows.filter((row) => row.id === run.replay);
  const source = sources.length === 1 && sources[0]?.batch !== run.id ? sources[0] : undefined;
  const matches = rows.filter((row) => row.batch === run.id && row.scenario === source?.scenario);
  const replay =
    matches.length === 1 &&
    matches[0]?.receipt !== source?.receipt &&
    rows.filter((row) => row.id === matches[0]?.id).length === 1
      ? matches[0]
      : undefined;
  const blocked = replay && (replay.escalated || ['HELD', 'REJECTED'].includes(replay.claim));
  return (
    <section className="panel replay-comparison" aria-label="Replay comparison">
      <h2>Replay comparison</h2>
      {run.replayIssue ? (
        <>
          <ReplayWarning issue={run.replayIssue} />
          <Link className="claim-button" to={'/runs?batch=' + run.id}>
            {run.problem ? 'Inspect stopped run' : 'View run'}
          </Link>
        </>
      ) : stale || !source ? (
        <p role="alert">Refresh the records to verify the original claim.</p>
      ) : (
        <>
          <p>Only the matching scenario is shown here. The original claim keeps its own history.</p>
          <div className="replay-pair">
            <div>
              <b>Original · {human(source.scenario.toUpperCase().replaceAll('-', '_'))}</b>
              {outcome(source)}
              <Link className="claim-button" to={'/operations?tab=Exceptions&claim=' + source.id}>
                Original exception
              </Link>
            </div>
            <div>
              <b>Replay · {run.id.slice(0, 8)}</b>
              {run.problem ? (
                <Link className="claim-button" to={'/runs?batch=' + run.id}>
                  Inspect stopped run
                </Link>
              ) : !run.ready ? (
                <span role="status">Checking intake and pricing…</span>
              ) : !replay ? (
                <span role="alert">A unique replacement receipt could not be verified.</span>
              ) : (
                <>
                  {outcome(replay)}
                  <Link
                    className="run-button"
                    to={
                      blocked
                        ? '/operations?tab=Exceptions&claim=' + replay.id
                        : '/runs?batch=' + run.id + '&claim=' + replay.id
                    }
                  >
                    {blocked ? 'Review remaining exception' : 'Open replayed claim'}
                  </Link>
                </>
              )}
            </div>
          </div>
        </>
      )}
    </section>
  );
}
