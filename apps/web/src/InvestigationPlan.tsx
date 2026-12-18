import { InvestigationEvidence, pricingMatches } from './InvestigationEvidence.js';
import { useState, type ReactNode } from 'react';
import {
  allowed,
  investigationDraft,
  ownsEscalation,
  type Claim,
  type LocalRuns,
  type LocalCommand,
  type Operator,
} from '@rez-claims/contracts';
import { human } from './ReviewReason.js';

type Local = LocalRuns[number]['claims'][number];

type Update = Extract<LocalCommand, { action: 'review_update' }>;
export type InvestigationContext =
  | {
      kind: 'demo';
      claim: Claim;
      disabled: boolean;
      escalate: () => void;
      notice: ReactNode;
      manualEscalation: ReactNode;
      leaveOnHold: ReactNode;
      review?: { proposal: string; comparison: ReactNode; control: ReactNode };
    }
  | {
      kind: 'local';
      claim: Local;
      earlier: Local | undefined;
      role: Operator;
      disabled: boolean;
      submit: (command: Update) => void;
    };

function planState(context: InvestigationContext) {
  const local = context.kind === 'local' ? context.claim : undefined;
  const demo = context.kind === 'demo' ? context.claim : undefined;
  const draft = local && investigationDraft(local.reasons, local.escalated, local.owner);
  const owner = draft?.owner;
  const blocked =
    !!local &&
    (!!local.referenceIssues?.length ||
      !!local.acknowledgmentIssue ||
      !!local.bankIssue ||
      !!local.responseIssue ||
      !local.submission ||
      !local.review ||
      !pricingMatches(local) ||
      !local.personId ||
      local.scenario === 'possible-duplicate' ||
      local.documents.some((d) => !d.sent || d.kind === '835') ||
      !local.review.evidence?.length ||
      local.review.evidence.length !== local.submission.lines.length ||
      local.submission.lines.some((l, i) => l.serviceDate !== local.review?.evidence?.[i]?.date) ||
      // A missing fee entry also produces the derived PRICING_REQUIRED hold.
      local.reasons.filter((reason) => reason !== 'PRICING_REQUIRED').length > 1);
  const authorized =
    context.kind === 'demo' ||
    (context.claim.escalated
      ? ownsEscalation(context.role, context.claim.owner)
      : allowed(context.role, 'approve'));
  const note = draft?.note;
  const canSend = !!draft && !blocked;
  const demoEscalation = !demo?.resolved && demo?.flowActions.includes('Escalate review');
  const proposal = demo
    ? demoEscalation
      ? 'Ask a specialist to review this claim.'
      : context.kind === 'demo' && context.review
        ? context.review.proposal
        : 'Check the claim evidence with the assigned team.'
    : blocked
      ? 'Pause for manual evidence verification.'
      : !canSend
        ? 'Review the evidence manually. No single specialist action is available.'
        : local?.escalated
          ? 'Add an investigation note for ' + human(owner!) + '. Keep the escalation open.'
          : 'Escalate to ' + human(owner!) + '.';
  return {
    local,
    demo,
    draft,
    owner,
    blocked,
    authorized,
    note,
    canSend,
    demoEscalation,
    proposal,
  };
}

export function investigationSummary(context: InvestigationContext) {
  const { demoEscalation, draft, blocked, authorized, proposal } = planState(context);
  const referral = demoEscalation || (authorized && !blocked && draft?.operation === 'ESCALATE');
  return {
    action: referral ? 'Escalate with AI' : 'Investigate with AI',
    proposal: authorized ? proposal : 'Review the evidence with the assigned team.',
  };
}

export function InvestigationPlan({
  context,
  close,
}: {
  context: InvestigationContext;
  close: () => void;
}) {
  const [step, set] = useState<'review' | 'approved' | 'declined'>('review');
  const {
    local,
    demo,
    draft,
    owner,
    blocked,
    authorized,
    note,
    canSend,
    demoEscalation,
    proposal,
  } = planState(context);
  const confirm = demoEscalation
    ? 'Send demo escalation'
    : local && canSend
      ? local.escalated
        ? 'Save specialist note'
        : 'Send escalation to ' + human(owner!)
      : null;
  const review = context.kind === 'demo' && !demoEscalation ? context.review : undefined;
  const actionable = !!confirm || !!review;
  function apply() {
    if (step !== 'approved' || !confirm || !authorized || context.disabled) return;
    if (context.kind === 'demo') {
      context.escalate();
      return;
    }
    close();
    if (draft && canSend && local?.submission && local.review)
      context.submit({
        id: context.claim.id,
        version: context.claim.version,
        action: 'review_update',
        ...draft,
        investigation: {
          source: local.submission.source.sha256,
          roster: local.review.roster,
          schedule: local.review.schedule,
        },
      });
  }
  return (
    <div className="investigation-plan">
      <p>
        {demo
          ? 'Demo · Scripted claim evidence. Actions stay in this walkthrough.'
          : 'Local Claims · Recorded synthetic checks.'}{' '}
        No live AI request.
      </p>
      <strong>Suggested action</strong>
      <p>{proposal}</p>
      <InvestigationEvidence
        source={context.claim}
        earlier={context.kind === 'local' ? context.earlier : undefined}
        decision={
          blocked || !authorized || !actionable
            ? undefined
            : demoEscalation
              ? 'if a specialist needs to verify the sample finding before this claim can proceed.'
              : local && canSend
                ? local.escalated
                  ? 'if the draft note accurately describes the remaining check for the assigned team.'
                  : owner === 'BENEFITS'
                    ? 'if the dated roster discrepancy needs Benefits to verify coverage or the provider.'
                    : 'if Pricing needs to verify which rate applies to the submitted service and date.'
                : demo?.flowActions.includes('Approve claim')
                  ? 'if the recorded finding resolves the hold and the priced lines reconcile.'
                  : demo?.reason === 'Potential duplicate'
                    ? 'if the earlier and current 837 show separate encounters. Check the visit times in Show evidence.'
                    : 'if the proposed manual check addresses the remaining question.'
        }
      />
      {review?.comparison}
      {context.kind === 'demo' && context.notice}
      {local && canSend && <p>Draft note · {note}</p>}
      {blocked ? (
        <p role="status">
          Assisted updates paused. Check the original claim, service dates and review flags with the
          assigned team.
        </p>
      ) : !authorized ? (
        <p>Read only. The responsible reviewer or specialist must decide.</p>
      ) : !actionable ? (
        <p role="status">Evidence only. No review action is available for this suggestion.</p>
      ) : (
        <>
          {step === 'review' && (
            <>
              <p>This decision applies only to the suggested step. The claim remains unchanged.</p>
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
                  : 'Confirm your decision below to update this Demo claim.'}{' '}
                Claim approval and payment remain separate.
              </p>
              <div className="plan-actions">
                {review?.control}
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
              <p role="status">Suggestion declined. The claim is unchanged.</p>
              {context.kind === 'demo' && (
                <p>
                  {demoEscalation
                    ? context.review?.proposal
                    : context.manualEscalation
                      ? 'Send the claim back to a specialist for another review. Approval and payment will stay on hold.'
                      : 'The assigned team keeps this hold. Return to the queue or review the evidence again.'}
                </p>
              )}
              <div className="plan-actions">
                {context.kind === 'demo' ? (
                  demoEscalation ? (
                    context.review?.control
                  ) : (
                    context.manualEscalation || context.leaveOnHold
                  )
                ) : (
                  <button type="button" onClick={close}>
                    Continue manual review
                  </button>
                )}
                <button type="button" disabled={context.disabled} onClick={() => set('review')}>
                  Review suggestion again
                </button>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
