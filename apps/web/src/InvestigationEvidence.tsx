import { ClaimAnalysis, DemoAnalysis } from './ReceiptExplorer.js';
import { patientLinkGuidance, receiptOnHold } from './PatientLinkEvidence.js';
import { comparisonAdvice, comparisonWarning, ComparisonEvidence } from './ComparisonEvidence.js';
import { useId, useState } from 'react';
import type { Claim, LocalReview, LocalRuns } from '@rez-claims/contracts';
import { money, totals } from './demoModel.js';
import { human, label, notes } from './ReviewReason.js';
import { DemoDuplicate, LocalDuplicate } from './DuplicateReview.js';
import { ProposalSummary } from './LineProposal.js';

type Local = LocalRuns[number]['claims'][number];
type Service = NonNullable<Local['submission']>['lines'][number];
type Result = LocalReview['lines'][number];
type Check = NonNullable<LocalReview['evidence']>[number];

function matched(line: Service, result?: Result) {
  return (
    result &&
    line.serviceDate === result.serviceDate &&
    (line.code ?? '') === result.code &&
    line.units === result.units &&
    line.billedCents === result.billed &&
    JSON.stringify(line.modifiers) === JSON.stringify(result.modifiers)
  );
}

export function pricingMatches(c: Local) {
  const lines = c.submission?.lines;
  return (
    !!lines?.length &&
    lines.length === c.review?.lines.length &&
    lines.every((line, i) => matched(line, c.review?.lines[i]))
  );
}

function checks(check: Check) {
  return Object.entries({
    ...(check.verifiedThrough && { ['Roster verified through ' + check.verifiedThrough]: check.date <= check.verifiedThrough }),
    Coverage: check.covered,
    Provider: check.providerListed,
    Employer: check.employerActive,
    Engagement: check.engaged,
    Raleigh: check.raleigh,
  });
}

function rate(result: Result) {
  if (result.rate == null) return 'No recorded rate';
  if (result.basis === 'PERCENT_OF_CHARGES') return result.rate / 100 + '% of charges';
  if (result.basis === 'PER_UNIT') return money(result.rate) + ' per unit';
  return 'Rate basis unavailable';
}

function explain(c: Local) {
  if (c.patientLinkProblems?.length) return patientLinkGuidance(c);
  const review = c.review;
  if (!c.submission || !review)
    return 'The submitted claim or its review is missing. Verify intake before acting.';
  if (c.referenceIssues?.length)
    return (
      'Verification failed · ' +
      c.referenceIssues.map(label).join(', ') +
      '. Treat the recorded results as unverified.'
    );
  if (!pricingMatches(c))
    return 'The recorded service lines do not match the submitted 837. Verify the original before acting.';
  if (
    !review.evidence?.length ||
    review.evidence.length !== c.submission.lines.length ||
    c.submission.lines.some((l, i) => l.serviceDate !== review.evidence?.[i]?.date)
  )
    return 'The roster checks are missing or do not cover the submitted service dates.';
  if (c.scenario === 'possible-duplicate' && !c.duplicateOf)
    return 'The earlier 837 is unavailable. Verify both encounter records before deciding.';
  const findings = review.evidence.flatMap((e) => {
    const failed = checks(e)
      .filter(([, ok]) => !ok)
      .map(([name]) => name);
    return failed.length ? [e.date + ' · Failed roster checks · ' + failed.join(', ')] : [];
  });
  for (const line of review.lines) {
    if (line.hold)
      findings.push(
        [line.code, ...(line.modifiers ?? [])].join(' / ') +
          ' · ' +
          money(line.billed) +
          ' billed. ' +
          (notes[line.hold]?.[1] ?? label(line.hold)) +
          (line.rate != null ? ' Recorded rate · ' + rate(line) + '.' : ''),
      );
  }
  if (c.reasons.includes('POTENTIAL_DUPLICATE'))
    findings.push('Matching encounter details require a comparison with the earlier submission.');
  if (review.total === 0)
    findings.push('The calculated payable is $0.00. Confirm why no payment is due.');
  if (findings.length) {
    if (review.eligible && review.lines.some((l) => l.hold))
      findings.push('The roster checks passed. Pricing remains unresolved.');
    if (!review.eligible && review.total !== null)
      findings.push('The calculated ' + money(review.total) + ' cannot establish eligibility.');
    return [...new Set(findings)].join(' ');
  }
  if (c.reasons.length) return c.reasons.map((r) => notes[r]?.[1] ?? label(r)).join(' ');
  if (review.total == null)
    return 'No final calculation is recorded. Verify the pricing result manually.';
  return (
    money(c.submission.billedCents) +
    ' billed and ' +
    money(review.total) +
    ' calculated. No hold reason was recorded. Verify the adjustments before proceeding.'
  );
}

function LocalComparison({ claim: c, earlier }: { claim: Local; earlier: Local | undefined }) {
  const request = c.escalated
    ? [...c.updates].reverse().find((u) => u.action === 'ESCALATE')
    : undefined;
  return (
    <>
      {request && (
        <section>
          <strong>Open request · {human(c.owner ?? 'Unassigned')}</strong>
          <p>{request.note}</p>
          {request.proposal && <ProposalSummary proposal={request.proposal} />}
          {c.updates
            .filter((u) => u.revision > request.revision)
            .map((u) => (
              <p key={u.revision}>
                {human(u.action)} · {human(u.owner)} · {u.note}
              </p>
            ))}
        </section>
      )}
      {c.updates.map((entry) => <ComparisonEvidence key={entry.revision} entry={entry} />)}
      <ServiceEvidence claim={c} />
      <LocalDuplicate claim={c} rows={earlier ? [earlier] : []} />
    </>
  );
}

export function ServiceEvidence({ claim: c }: { claim: Local }) {
  const { submission, review } = c;
  return (
    <div className="service-evidence">
      {!submission && <p>Original 837 unavailable. Verify intake before comparing rates.</p>}
      {submission && (
        <p>
          {submission.type} · {submission.lines.length} service{' '}
          {submission.lines.length === 1 ? 'line' : 'lines'} · {money(submission.billedCents)}{' '}
          billed
        </p>
      )}
      {submission?.lines.map((line, i) => {
        const result = review?.lines[i];
        const check = review?.evidence?.[i];
        return (
          <section key={line.lineNo} className="evidence-service">
            <strong>
              Line {line.lineNo} · {line.serviceDate}
            </strong>
            <div className="evidence-pair">
              <div>
                <b>Submitted 837</b>
                <p>
                  {line.code ?? line.revenueCode ?? 'No code'} × {line.units}
                </p>
                <p>Modifiers · {line.modifiers.join(', ') || 'None'}</p>
                {line.revenueCode && <p>Revenue · {line.revenueCode}</p>}
                <strong>{money(line.billedCents)} billed</strong>
              </div>
              <div>
                <b>Fee schedule</b>
                {result && matched(line, result) ? (
                  <>
                    <p>{rate(result)}</p>
                    {result.entryId && <p>Entry · {result.entryId}</p>}
                    {result.hold && <p className="check-fail">{label(result.hold)}</p>}
                    {result.adjustment != null && <p>Adjustment · {money(result.adjustment)}</p>}
                    <strong>
                      {result.paid === null
                        ? 'Payable pending'
                        : money(result.paid) + ' calculated'}
                    </strong>
                  </>
                ) : (
                  <p className="check-fail">{result ? 'Line mismatch' : 'No pricing result'}</p>
                )}
              </div>
            </div>
            {!receiptOnHold(c) && line.lineNo === i + 1 &&
              submission.lines.filter(l => l.lineNo === line.lineNo).length === 1 && (
                <ClaimAnalysis key={c.id} receipt={c.receipt} claimId={c.id}
                  reference={submission.claimReference} recorded={line} />
              )}
            <b>Roster on service date</b>
            {check && check.date === line.serviceDate ? (
              <dl>
                {checks(check).map(([name, ok]) => (
                  <div key={name}>
                    <dt>{name}</dt>
                    <dd className={ok ? 'check-pass' : 'check-fail'}>{ok ? 'Passed' : 'Failed'}</dd>
                  </div>
                ))}
              </dl>
            ) : (
              <p className="check-fail">No matching dated check</p>
            )}
          </section>
        );
      })}

      <details>
        <summary>Source references</summary>
        <p>Receipt · {c.receipt}</p>
        {submission && (
          <>
            <p>837 reference · {submission.claimReference}</p>
            <p>837 SHA-256 · {submission.source.sha256}</p>
          </>
        )}
        {review && (
          <>
            <p>Roster · {review.roster}</p>
            <p>Fee schedule · {review.schedule}</p>
          </>
        )}
      </details>
    </div>
  );
}

function demoPriced(c: Claim) {
  const last = c.history.at(-1)?.action;
  return (
    c.stage === 'review' ||
    (c.stage === 'held' &&
      (last === 'Escalate review' ||
        c.reason === 'Potential duplicate' ||
        c.reason === 'Check patient link' ||
        c.reason === 'Check duplicate evidence'))
  );
}

export function DemoServiceEvidence({ claim: c, priced }: { claim: Claim; priced: boolean }) {
  return (
    <>
      <p>
        {c.type === 'Professional' ? '837P' : '837I'} · {c.serviceDate} · {c.facility}
      </p>
      {c.lines.map((line, i) => {
        const result = priced ? c.pricedLines[i] : undefined;
        return (
          <section key={i} className="evidence-service">
            <strong>
              Line {i + 1} · {line.label}
            </strong>
            <div className="evidence-pair">
              <div>
                <b>Submitted 837</b>
                <p>{money(line.billed)} billed</p>
              </div>
              <div>
                <b>Sample pricing</b>
                {result && result.label === line.label && result.billed === line.billed ? (
                  <>
                    <p>{money(result.allowed)} allowed</p>
                    <p>{money(result.adjustment)} adjustment</p>
                  </>
                ) : (
                  <p>Pricing unavailable at this step</p>
                )}
              </div>
            </div>
            <DemoAnalysis claim={c} line={i + 1} />
          </section>
        );
      })}
      <p>Scripted examples use sample amounts. No contract rate or live roster was queried.</p>
    </>
  );
}

function explainDemo(c: Claim) {
  const summary = c.resolved
    ? 'The original issue was resolved. Verify the finding before deciding the claim.'
    : c.evidence;
  if (!demoPriced(c)) return summary;
  const priced = totals(c);
  if (
    c.lines.length !== c.pricedLines.length ||
    c.lines.some((line, i) => {
      const result = c.pricedLines[i];
      return (
        !result ||
        result.label !== line.label ||
        line.billed !== result.billed ||
        result.allowed + result.adjustment !== line.billed
      );
    })
  )
    return 'The submitted lines and sample pricing do not reconcile. Verify the amounts manually.';
  return (
    summary +
    ' ' +
    money(priced.billed) +
    ' billed equals ' +
    money(priced.allowed) +
    ' allowed plus ' +
    money(priced.adjustment) +
    ' in adjustments.'
  );
}

function decline(source: Local | Claim) {
  if ('stage' in source) {
    if (source.reason === 'Manual review' && source.stage === 'review' && !source.resolved)
      return 'if all lines reconcile and no question needs a specialist. Continue with manual review.';
    return 'if the sample finding conflicts with the submitted services or the check has already been completed.';
  }
  if (source.escalated)
    return 'if a prior note already covers this check or the proposed note conflicts with the latest finding.';
  if (source.reasons.includes('CODE_NOT_ON_SCHEDULE'))
    return 'if you can identify a matching rate for this code, modifier and date. Verify the entry before repricing.';
  if (source.reasons.includes('BILLED_LESS_THAN_ALLOWED'))
    return 'if the recorded rate or unit count is wrong. Verify the correct inputs before proceeding.';
  if (source.reasons.includes('ZERO_PAY_REVIEW'))
    return 'if the zero amount reflects an incorrect service or rate. Verify the calculation first.';
  if (source.review && !source.review.eligible)
    return 'if updated records already confirm the failed checks for the service date. Verify those records before proceeding.';
  return 'if the proposed check conflicts with the source or the issue is already resolved.';
}

export function InvestigationEvidence({
  source,
  earlier,
  onInspect,
  initiallyOpen = false,
}: {
  source: Local | Claim;
  earlier?: Local | undefined;
  onInspect?: () => void;
  initiallyOpen?: boolean;
}) {
  const [open, setOpen] = useState(initiallyOpen);
  const id = useId();
  const demo = 'stage' in source;
  const why = demo ? explainDemo(source) : explain(source);
  return (
    <section className="ai-evidence" aria-label="Claim evidence">
      <strong>Claim evidence</strong>
      <p>{why}</p>
      {!demo && source.updates.some((u) => u.comparisonStatus) && (
        <p>{comparisonWarning(source) ?? comparisonAdvice(source)}</p>
      )}
      <button
        type="button"
        className="evidence-toggle"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => { if (!open) onInspect?.(); setOpen(!open); }}
      >
        {open ? 'Hide evidence' : 'Show evidence'}
        <span aria-hidden="true">{open ? '−' : '+'}</span>
      </button>
      <div id={id} hidden={!open}>
        {demo ? (
          <>
            <DemoServiceEvidence claim={source} priced={demoPriced(source)} />
            {source.reason === 'Check duplicate evidence' ? (
              <p>Earlier 837 unavailable. Restore it before comparing encounters.</p>
            ) : (
              <DemoDuplicate claim={source} />
            )}
          </>
        ) : (
          <LocalComparison claim={source} earlier={earlier} />
        )}
      </div>
    </section>
  );
}

export function DecisionGuide({source, decision}: {source: Local | Claim; decision: string}) {
  return (
    <details className="decision-check">
      <summary>How to decide</summary>
      <p><b>Approve</b> {decision}</p>
      <p><b>Decline</b> {decline(source)}</p>
    </details>
  );
}
