import { useState } from 'react';
import {
  allowed,
  ownsEscalation,
  type Claim,
  type LocalRuns,
  type LocalCommand,
  type Operator,
} from '@rez-claims/contracts';
import { human, suggestedRoles } from './ReviewReason.js';

type Local = LocalRuns[number]['claims'][number];
type Team = 'BENEFITS' | 'PRICING';
type Update = Extract<LocalCommand, { action: 'review_update' }>;
export type InvestigationContext =
  | { kind: 'demo'; claim: Claim; disabled: boolean; escalate: () => void }
  | {
      kind: 'local';
      claim: Local;
      role: Operator;
      disabled: boolean;
      submit: (command: Update) => void;
    };

function localFindings(c: Local) {
  const evidence = c.review?.evidence ?? [];
  const lines = c.review?.lines ?? [];
  const flags = [
    ['Coverage', evidence.filter((e) => !e.covered).length],
    ['Provider listing', evidence.filter((e) => !e.providerListed).length],
    ['Employer', evidence.filter((e) => !e.employerActive).length],
  ] as const;
  const findings = [
    c.submission
      ? 'Original ' + c.submission.type + ' available.'
      : 'Original claim unavailable. Verify intake.',
    evidence.length
      ? 'Service dates checked for eligibility and provider listing · ' + evidence.length
      : 'Eligibility evidence unavailable.',
    ...flags.flatMap(([name, count]) =>
      count ? [name + ' needs review on ' + count + ' date(s).'] : [],
    ),
    lines.length
      ? 'Service lines · ' +
        lines.length +
        ' total, ' +
        lines.filter((l) => l.hold || l.paid === null).length +
        ' held or unpriced.'
      : 'Pricing evidence unavailable.',
  ];
  if (c.reasons.includes('POTENTIAL_DUPLICATE'))
    findings.push(
      c.duplicateOf
        ? 'Earlier submission linked. Compare both encounters.'
        : 'Earlier submission missing. Keep the hold.',
    );
  if (c.escalated) findings.push('Current specialist · ' + human(c.owner ?? 'Unassigned'));
  return findings;
}

export function InvestigationPlan({
  context,
  check,
}: {
  context: InvestigationContext;
  check: string;
}) {
  const [step, set] = useState<'review' | 'approved' | 'declined'>('review');
  const local = context.kind === 'local' ? context.claim : undefined;
  const demo = context.kind === 'demo' ? context.claim : undefined;
  const teams = local ? suggestedRoles(local.reasons) : [];
  const owner: Team | undefined = local?.escalated
    ? local.owner === 'PRICING' || local.owner === 'BENEFITS'
      ? local.owner
      : undefined
    : teams.length === 1
      ? teams[0] === 'Benefits'
        ? 'BENEFITS'
        : 'PRICING'
      : undefined;
  const blocked =
    !!local &&
    (!!local.referenceIssues?.length ||
      !!local.acknowledgmentIssue ||
      !!local.bankIssue ||
      !!local.responseIssue ||
      !local.submission ||
      !local.review ||
      !local.review.lines.length ||
      (local.reasons.includes('POTENTIAL_DUPLICATE') && !local.duplicateOf) ||
      // A missing fee entry also produces the derived PRICING_REQUIRED hold.
      local.reasons.filter((reason) => reason !== 'PRICING_REQUIRED').length > 1);
  const authorized =
    context.kind === 'demo' ||
    (context.claim.escalated
      ? ownsEscalation(context.role, context.claim.owner)
      : allowed(context.role, 'approve'));
  const findings = local
    ? localFindings(local)
    : demo
      ? [
          'Sample ' + demo.type + ' claim · ' + demo.lines.length + ' service lines.',
          'Recorded stage · ' +
            (demo.stage === 'held'
              ? 'Specialist hold'
              : demo.stage === 'review'
                ? 'Reviewer decision'
                : 'Intake escalation'),
          demo.evidence,
        ]
      : [];
  const note = 'Investigation plan accepted. ' + check;
  const canSend = !!owner && !blocked && note.length <= 240 && /^[a-zA-Z .,!?'-]+$/.test(note);
  const demoEscalation = !demo?.resolved && demo?.flowActions.includes('Escalate review');
  const proposal = demo
    ? demoEscalation
      ? 'Ask a specialist to review this claim.'
      : demo.resolved
        ? 'Review the recorded finding before deciding the claim.'
        : demo.stage === 'receipt'
          ? 'Reopen for intake checks before reviewing eligibility or pricing.'
          : 'Compare the sample finding with the claim before resolving the hold.'
    : blocked
      ? 'Pause for manual evidence verification.'
      : !canSend
        ? 'Review the evidence manually. No single specialist action is available.'
        : local?.escalated
          ? 'Add an investigation note for ' + human(owner!) + '. Keep the escalation open.'
          : 'Escalate to ' + human(owner!) + '.';
  const confirm = demoEscalation
    ? 'Send demo escalation'
    : local && canSend
      ? local.escalated
        ? 'Save specialist note'
        : 'Send escalation to ' + human(owner!)
      : null;
  function apply() {
    if (step !== 'approved' || !confirm || !authorized || context.disabled) return;
    if (context.kind === 'demo') context.escalate();
    else if (owner && canSend)
      context.submit({
        id: context.claim.id,
        version: context.claim.version,
        action: 'review_update',
        operation: context.claim.escalated ? 'NOTE' : 'ESCALATE',
        owner,
        note,
      });
  }
  return (
    <div className="investigation-plan">
      <p>
        {demo
          ? 'Demo · Scripted claim evidence. Actions stay in this walkthrough.'
          : 'Local Claims · Checks use the current synthetic claim. Only the assigned role can update an open escalation.'}{' '}
        No live AI request.
      </p>
      <strong>Evidence reviewed</strong>
      <ul>
        {findings.map((f) => (
          <li key={f}>{f}</li>
        ))}
      </ul>
      <strong>Suggested action</strong>
      <p>{proposal}</p>
      {local && canSend && <p>Draft note · {note}</p>}
      {!authorized ? (
        <p>Read only. The responsible reviewer or specialist must decide.</p>
      ) : (
        <>
          {step === 'review' && (
            <>
              <p>Approval prepares this step only. Declining leaves the claim unchanged.</p>
              <div className="plan-actions">
                <button type="button" disabled={context.disabled} onClick={() => set('approved')}>
                  Approve suggestion
                </button>
                <button type="button" disabled={context.disabled} onClick={() => set('declined')}>
                  Decline suggestion
                </button>
              </div>
            </>
          )}
          {step === 'approved' && (
            <>
              <p role="status">
                Plan accepted.{' '}
                {confirm
                  ? 'Confirm below to record the action.'
                  : 'Continue with the manual checks below.'}{' '}
                Claim approval and payment remain separate.
              </p>
              <div className="plan-actions">
                {confirm && (
                  <button type="button" disabled={context.disabled} onClick={apply}>
                    {confirm}
                  </button>
                )}
                <button type="button" disabled={context.disabled} onClick={() => set('review')}>
                  Reconsider
                </button>
              </div>
            </>
          )}
          {step === 'declined' && (
            <>
              <p role="status">Suggestion declined. No changes saved. Continue manual review.</p>
              <button type="button" onClick={() => set('review')}>
                Review suggestion again
              </button>
            </>
          )}
        </>
      )}
    </div>
  );
}
