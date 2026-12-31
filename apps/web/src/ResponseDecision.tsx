import { latestPlan, planSummary, type LocalRuns } from '@rez-claims/contracts';
import { responseDecision } from '@rez-claims/domain/review-readiness';
import { money } from './demoModel.js';

export function ResponseDecision({
  batch,
  claim: c,
}: {
  batch: LocalRuns[number];
  claim: LocalRuns[number]['claims'][number];
}) {
  const decision = responseDecision(batch, c.id);
  const plan = latestPlan(c.updates)?.plan_record;
  const source = c.submission;
  return (
    <section className="receipt-eligibility" aria-label="Claim response evidence">
      <small>{decision.owner} · Next review</small>
      <strong>{decision.status}</strong>
      <span>{decision.next}</span>
      {source && (
        <div>
          <b>Submitted {source.type}</b>
          <span>CLM01 · {source.claimReference}</span>
          <span>CLM02 · {money(source.billedCents)} billed</span>
        </div>
      )}
      <div>
        <b>Plan evidence</b>
        <span>
          {plan?.reference ? planSummary(plan.reference) : 'No plan reference in review history'}
        </span>
        {plan?.ruleId && <span>Linked revision · {plan.ruleId}</span>}
      </div>
      {c.documents
        .filter((d) => d.kind === '835')
        .map((d) => (
          <div key={d.id}>
            <b>Recorded 835</b>
            <span>
              {d.summary ? money(d.summary.amount) + ' · ' + d.summary.claim : 'Summary unavailable'}
            </span>
            <span>
              {d.failed ? 'Delivery failed' : d.sent ? 'Published' : 'Not published'} ·{' '}
              {d.response ?? 'No response recorded'}
            </span>
          </div>
        ))}
    </section>
  );
}
