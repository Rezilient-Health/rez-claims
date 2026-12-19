import type { LocalRuns, Operator } from '@rez-claims/contracts';
import { Link } from 'react-router-dom';
import { claimTasks, localLedgerHold, roleLabel, teamNames } from './claimTasks.js';
import { traceBlocked } from './ReservationGroups.js';
type Batch = LocalRuns[number];
export function TaskPanel({
  claim,
  batch,
  role,
}: {
  claim: Batch['claims'][number];
  batch: Batch;
  role: Operator;
}) {
  const tasks = claimTasks(claim, traceBlocked(batch, claim.id), localLedgerHold(claim, batch));
  return (
    <section className="claim-tasks" aria-label="Claim responsibilities">
      {tasks.map((t) => {
        const own = role === t.team;
        return (
          <div key={t.stage + t.title} className={own ? 'your-task' : ''}>
            <span>
              {t.stage}
              {own ? ' · Your team' : ''}
            </span>
            <strong>{t.team ? teamNames[t.team] : 'Complete'}</strong>
            <span>{t.title}</span>
          </div>
        );
      })}
      {role !== 'sandbox' && (
        <footer>
          Signed in as {roleLabel(role)}
          {role !== 'observer' && (
            <Link className="claim-button" to={'/?team=' + role}>
              My team's queue
            </Link>
          )}
        </footer>
      )}
    </section>
  );
}
