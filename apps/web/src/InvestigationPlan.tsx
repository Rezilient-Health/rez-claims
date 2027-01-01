import { patientLinkGuidance } from './PatientLinkEvidence.js';
import { comparisonAdvice, comparisonWarning } from './ComparisonEvidence.js';
import { DecisionGuide, InvestigationEvidence, pricingMatches } from './InvestigationEvidence.js';
import { useQueryClient } from '@tanstack/react-query';
import { postCommand, useWorkspaceSubmit } from './commandAccess.js';
import { useRef, useState, type ReactNode } from 'react';
import {
  allowed, combinedRosterHolds,
  reviewDecision, returnedReferral, investigationReadback,
  investigationPrefix, reviewEvidenceText, pricingReturnEvidenceText,
  ownsEscalation,
  type Claim,
  type LocalRuns,
  type LocalCommand,
  type Operator,
} from '@rez-claims/contracts';
import { Link } from 'react-router-dom';
import { remittanceGuidance } from './remittanceProblem.js';
import { human, notes, suggestedRoles } from './ReviewReason.js';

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
      batch: string;
      editing: boolean;
      saved: string | undefined;
      resolution: ((onWrite: () => void) => ReactNode) | null;
      openSpecialist: () => void;
      continueManually: () => void;
      refreshClaim: () => Promise<Local | undefined>;
      acceptNote: (command?: Update) => void;
      claim: Local;
      earlier: Local | undefined;
      role: Operator;
      disabled: boolean;
      submit: (command: Update) => void;
    };

function evidenceBlocker(c: Local) {
  if (c.patientLinkProblems?.length) return patientLinkGuidance(c);
  if (c.referenceIssues?.length || !c.personId)
    return 'Operations must verify the patient link and reference records against the original claim.';
  if (c.acknowledgmentIssue)
    return 'Operations must compare the original receipt with the intake acknowledgments.';
  if (c.responseIssue)
    return (
      remittanceGuidance(c.responseProblem)[1] +
      (c.missingAcceptance ? ' Operations must also locate the original 999.' : '')
    );
  if (c.bankIssue || c.approvalAuditIssue || c.payment !== 'NONE')
    return 'Finance must verify the approval and payment history before further review.';
  if (c.documents.some((d) => !d.sent || d.failed || d.kind === '835'))
    return 'Operations must check document delivery and the outbound history.';
  if (!c.submission || !c.review || !pricingMatches(c))
    return 'Compare the original 837 with the recorded service lines in Operations.';
  if (
    !c.review.evidence?.length ||
    c.review.evidence.length !== c.submission.lines.length ||
    c.submission.lines.some((l, i) => l.serviceDate !== c.review?.evidence?.[i]?.date)
  )
    return 'Verify the dated roster with Benefits for each service line before proceeding.';
  const warning = comparisonWarning(c);
  if (warning) return warning;
  if (c.scenario === 'possible-duplicate')
    return comparisonAdvice(c) ?? 'A claims reviewer must compare both encounters before clearing the duplicate flag.';
}

export function investigationBlocker(c: Local) {
  return evidenceBlocker(c) ?? multipleHoldBlocker(c);
}

function multipleHoldBlocker(c: Local) {
  // A missing fee entry also produces the derived PRICING_REQUIRED hold.
  if (c.reasons.filter((r) => r !== 'PRICING_REQUIRED').length > 1)
    return 'Review each open finding with the assigned team before choosing a referral.';
}

export function localReviewTask(local:Local, role:Operator, hasWork:boolean) {
  const handoff = [...local.updates].reverse().find(
    (u) => u.action === 'ESCALATE' || u.action === 'RETURN',
  );
  const returned = !local.escalated && local.reasons.includes('ZERO_PAY_REVIEW') &&
    handoff?.action === 'RETURN' && handoff.acting_role === 'PRICING';
  const issue = evidenceBlocker(local);
  const blocker = issue ?? multipleHoldBlocker(local);
  const authorized = (local.escalated
      ? ownsEscalation(role, local.owner)
      : allowed(role, 'approve'));
  const route = reviewDecision({
    submitted: local.submission?.lines ?? [],
    reasons: local.reasons, owner: local.owner, escalated: local.escalated,
    review: local.review, authorized, blocked: !!issue || (!!blocker && !combinedRosterHolds(local.reasons)),
    pricingReturned: !!returned, hasWork: hasWork || (!local.escalated && !!returnedReferral(local.reasons, local.updates)),
  });
  return {route, blocker, returned: route.kind === 'PLAN_RULE', authorized};
}

function planState(context: InvestigationContext) {
  const local = context.kind === 'local' ? context.claim : undefined;
  const demo = context.kind === 'demo' ? context.claim : undefined;
  const {route,blocker,returned,authorized} = context.kind==='local'
    ? localReviewTask(context.claim,context.role,!!(context.editing || context.saved))
    : {route:undefined,blocker:undefined,returned:false,authorized:true};
  const blocked = !!blocker || route?.kind === 'CONFLICT';
  const draft = route?.draft;
  const owner = draft?.owner;
  const note = draft?.note;
  const canSend = !!draft;
  const demoEscalation = !demo?.resolved && demo?.flowActions.includes('Escalate review');
  function nextStep() {
    if (context.kind === 'demo') {
      if (demoEscalation) return 'Ask a specialist to review this claim.';
      return context.review?.proposal ?? 'Check the claim evidence with the assigned team.';
    }
    if (blocker) return 'Unable to resolve from the available evidence. ' + blocker;
    if (route?.kind === 'CONFLICT')
      return 'The provider flag conflicts with the roster checks. Verify the source with Operations.';
    if (returned)
      return 'Review the Pricing finding and confirm the zero-payment policy before disposition. Payment remains on hold.';
    if (context.editing) return 'Continue your specialist note. Your draft has been preserved.';
    if (context.resolution)
      return 'Specialist note saved. Verify the service and rate, then return the finding to claims review. Payment stays on hold.';
    if (context.saved)
      return 'Specialist note saved. Keep the escalation open until the team verifies the finding.';
    if (!canSend) {
      const teams = suggestedRoles(context.claim.reasons);
      if (
        context.claim.escalated &&
        teams.length === 1 &&
        context.claim.owner !== teams[0]!.toUpperCase()
      )
        return (
          'Unresolved · ' +
          teams[0] +
          ' needs to review this finding. Check the request and transfer it with your note.'
        );
      return 'Review the evidence manually. No single specialist action is available.';
    }
    if (route?.evidence?.expired)
      return context.claim.escalated
        ? 'Obtain an updated eligibility roster. Keep the claim on hold for a dated recheck.'
        : 'Refer to Benefits for an updated eligibility roster. Coverage remains unconfirmed.';
    return context.claim.escalated
      ? 'Unresolved · ' +
          human(owner!) +
          ' follow-up required. Record the finding and keep this escalation open.'
      : 'Escalate to ' + human(owner!) + '.';
  }
  const proposal = nextStep();
  return {
    local,
    returned,
    demo,
    draft,
    owner,
    blocked,
    authorized,
    note,
    canSend,
    demoEscalation,
    proposal,
    route,
  };
}

export function RosterCutoff({ evidence }: {
  evidence: NonNullable<ReturnType<typeof reviewDecision>['evidence']>;
}) {
  const expired = evidence.expired ?? [];
  const remaining = evidence.lines.filter(line => !expired.some(row => row.line === line));
  return <>
    {expired.map(row => <span className="roster-cutoff" key={row.line}>
      <span>Line {row.line} · Service <time>{row.date}</time></span>
      <span>Roster verified through <time>{row.verifiedThrough}</time></span>
    </span>)}
    {!!remaining.length && <span>Other coverage checks · Lines {remaining.join(', ')}</span>}
  </>;
}

export function investigationSummary(context: InvestigationContext) {
  const { demoEscalation, draft, blocked, authorized, proposal } = planState(context);
  const referral = demoEscalation || (authorized && !blocked && draft?.operation === 'ESCALATE');
  return {
    action: context.kind === 'local' ? 'Review exception' : referral ? 'Escalate with AI' : 'Investigate with AI',
    proposal: authorized ? proposal : 'Review the evidence with the assigned team.',
  };
}

export function InvestigationPlan({
  context,
  close,
}: {
  context: InvestigationContext;
  close: (target?: 'manual' | 'specialist') => void;
}) {
  const [step, set] = useState<'review' | 'approved' | 'declined'>('review');
  const {
    local,
    returned,
    demo,
    draft,
    owner,
    blocked,
    authorized,
    note,
    canSend,
    demoEscalation,
    proposal,
    route,
  } = planState(context);
  const displayNote = step === 'review' && note?.startsWith(investigationPrefix)
    ? note.slice(investigationPrefix.length)
    : note;
  const confirm = demoEscalation
    ? 'Send demo escalation'
    : local && canSend
      ? local.escalated
        ? 'Save specialist note'
        : 'Send escalation to ' + human(owner!)
      : null;
  const review = context.kind === 'demo' && !demoEscalation ? context.review : undefined;
  const actionable = !!confirm || !!review;
  const [reviewId, signed] = useState('');
  const command: Update | undefined =
    reviewId && context.kind === 'local' && authorized && canSend && draft && local?.submission && local.review
      ? {
          id: local.id,
          version: local.version,
          action: 'review_update',
          ...draft,
          reviewId,
          investigation: {
            source: local.submission.source.sha256,
            roster: local.review.roster,
            schedule: local.review.schedule,
          },
        }
      : undefined;
  function decide(value: typeof step) {
    if (context.kind === 'local' && local?.escalated) {
      context.acceptNote(
        value === 'approved' && command?.operation === 'NOTE' ? command : undefined,
      );
    }
    set(value);
  }
  function apply() {
    if (step !== 'approved' || !confirm || !authorized || context.disabled) return;
    if (context.kind === 'demo') {
      context.escalate();
      return;
    }
    if (!command) return;
    close();
    context.submit(command);
  }
  const specialist = context.kind === 'local' && local?.escalated && authorized;
  const manualAction = !returned && (
    <button type="button" disabled={context.disabled} onClick={() => close(specialist ? 'specialist' : 'manual')}>
      {specialist
        ? context.editing
          ? 'Continue specialist note'
          : context.saved
            ? 'Write specialist follow-up'
            : 'Open specialist review'
        : 'Continue manual review'}
    </button>
  );
  const fallback = context.kind === 'local' && (
    <div className="plan-actions">
      {local &&
      (local.responseIssue ||
        local.bankIssue ||
        local.approvalAuditIssue ||
        local.payment !== 'NONE') ? (
        <Link
          className="claim-button"
          to={'/operations?tab=Payments&run=' + context.batch + '&claim=' + local.id}
        >
          Review payment evidence
        </Link>
      ) : (
        local?.claim === 'HELD' && (
          <Link
            className="claim-button"
            to={'/operations?tab=Exceptions&run=' + context.batch + '&claim=' + local.id}
          >
            Open exception records
          </Link>
        )
      )}
      {manualAction}
    </div>
  );
  const guided = authorized && !blocked && (actionable || (context.kind === 'local' && !!context.resolution));
  const [checked, check] = useState(false);
  const [inspected, inspect] = useState(false);
  const [lookingBack, goBack] = useState(false);
  const [saving, save] = useState(false);
  const [error, report] = useState('');
  const [refreshed, setRefreshed] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const submit = useWorkspaceSubmit();
  const client = useQueryClient();
  function top() {
    requestAnimationFrame(() => {
      heading.current?.focus({ preventScroll: true });
      heading.current?.closest('[role="dialog"]')?.scrollTo(0, 0);
    });
  }
  async function record(action: 'REVIEWED' | 'DECLINED') {
    if (saving || context.disabled || (action === 'REVIEWED' && (!checked || !inspected))) return;
    const id = action === 'REVIEWED' ? crypto.randomUUID() : reviewId;
    save(true);
    report('');
    try {
      if (local) {
        if (!local.submission || !local.review) throw Error();
        const response = await postCommand(submit, 'local-runs', {
          action: 'investigation_step', id: local.id, version: local.version,
          ...(resolution ? { purpose: 'PRICING_RETURN' as const } : {}),
          reviewId: id, step: action, evidence: {
            source: local.submission.source.sha256, roster: local.review.roster, schedule: local.review.schedule,
          },
        });
        if (!response.ok) throw Error();
        void client.invalidateQueries({ queryKey: ['local-runs'] });
        void client.invalidateQueries({ queryKey: ['audit'] });
      }
      if (action === 'REVIEWED') signed(id);
      else decide('declined');
      top();
    } catch {
      // A lost response does not prove a failed write. Read the exact event
      // back once. Never replay a decision or infer approval from a refresh.
      top();
      report('Confirmation unavailable. Check the audit trail and reopen the current claim before continuing.');
      if (context.kind === 'local') {
        try {
          const current = await context.refreshClaim();
          if (!current || current.version !== context.claim.version) return;
          const expected = action === 'DECLINED' ? note?.slice(investigationPrefix.length)
            : resolution ? pricingReturnEvidenceText : reviewEvidenceText;
          if (!expected) return;
          const status = investigationReadback(context.claim, current, id, action, expected);
          if (status === 'CONFLICT') {
            report('The audit record does not match this review. Check the audit trail before continuing. No retry was sent.');
            return;
          }
          const label = action === 'REVIEWED' ? 'Evidence confirmation' : 'Decline';
          report(status === 'SAVED' ? label + ' saved. No claim action was taken.'
            : label + ' was not found in the refreshed audit trail. No retry was sent.');
          setRefreshed(true);
        } catch {
          // Keep actions blocked until current evidence is available.
        }
      }
    } finally {
      save(false);
    }
  }
  const decision = blocked || !authorized || !actionable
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
                    : 'if the proposed manual check addresses the remaining question.';
  const evidence = <>
      <InvestigationEvidence initiallyOpen={lookingBack} onInspect={() => inspect(true)}
        source={context.claim}
        earlier={context.kind === 'local' ? context.earlier : undefined}
      />
      {review?.comparison}
  </>;
  const scope = demo ? 'Demo · Scripted claim evidence. Actions stay in this walkthrough.'
    : 'Local Claims · Recorded synthetic checks.';
  const resolution = context.kind === 'local' && !!context.resolution;
  if (error) return (
    <div className="investigation-plan">
      <small>{scope}</small>
      <h3 ref={heading} tabIndex={-1}>Check review status</h3>
      <p role="alert">{error}</p>
      {refreshed && <div className="plan-actions">{manualAction}</div>}
      {evidence}
    </div>
  );
  if (guided && (!reviewId || lookingBack)) return (
    <div className="investigation-plan">
      <small>{scope}</small>
      <h3 ref={heading} tabIndex={-1}>1 · Review evidence</h3>
      {local && context.kind === 'local' && context.saved && <p>{context.saved}</p>}
      {evidence}
      {reviewId ? (
        <>
          <p>Review confirmed · {step === 'declined' ? 'Suggestion declined' : step === 'approved' ? 'Awaiting final confirmation' : 'Decision pending'}</p>
          <button type="button" className="step-next" onClick={() => { goBack(false); top(); }}>Back to decision</button>
        </>
      ) : (
        <>
          <label className="review-confirmation">
            <input type="checkbox" checked={checked} disabled={!inspected || saving}
              onChange={e => check(e.currentTarget.checked)} />
            <span>{resolution ? pricingReturnEvidenceText : reviewEvidenceText}</span>
          </label>
          {!inspected && <p>Open the evidence before confirming review.</p>}
          <button type="button" className="step-next" disabled={!checked || saving || context.disabled}
            onClick={() => record('REVIEWED')}>{saving ? 'Saving…' : 'Confirm review and continue'}</button>
        </>
      )}
    </div>
  );
  return (
    <div className="investigation-plan">
      <small>{scope}</small>
      {guided && <>
        <button type="button" className="review-receipt" onClick={() => { goBack(true); top(); }} disabled={saving}>
          <strong>1 · Review confirmed</strong><span>View evidence</span>
        </button>
        <h3 ref={heading} tabIndex={-1}>{step === 'review' ? '2 · AI recommendation' :
          step === 'approved' ? '3 · Confirm action' : '3 · Suggestion declined'}</h3>
      </>}
      {!guided && <strong>Suggested action</strong>}
      <p>{authorized ? proposal : 'Review the evidence with the assigned team.'}</p>
      {guided && step === 'review' && route?.evidence && route.evidence.lines.length > 0 && (
        <p className="decision-source">
          <strong>{route.evidence.question}</strong><br />
          {route.evidence.expired ? <RosterCutoff evidence={route.evidence} /> : <>
            {route.evidence.source === 'roster' ? 'No active roster match' : 'Review needed'} · {route.evidence.lines.length === 1 ? 'Line' : 'Lines'} {route.evidence.lines.join(', ')}
          </>}
        </p>
      )}
      {local && !guided &&
        (blocked || !canSend) &&
        local.reasons
          .filter((r) => r !== 'PRICING_REQUIRED' && notes[r])
          .map((r) => (
            <p key={r}>
              <strong>{notes[r]![0]} · </strong>
              {notes[r]![2]}
            </p>
          ))}
      {!guided && evidence}
      {context.kind === 'demo' && context.notice}
      {local && canSend && authorized && step !== 'declined' && (
        <section className="specialist-finding">
          {local.escalated ? (
            <>
              <label>
                <strong>Specialist note draft</strong>
                <textarea value={displayNote} rows={6} readOnly />
              </label>
              <small>
                {step === 'approved' ? 'Ready to save' : 'Preview only'} · Saving keeps this
                escalation with {human(owner!)}. No outside request is sent.
              </small>
            </>
          ) : (
            <>
              <strong>Draft note</strong>
              <p>{displayNote}</p>
            </>
          )}
        </section>
      )}
      {blocked ? (
        <>
          <p role="status">
            Assisted updates paused. Check the original claim, service dates and review flags with
            the assigned team.
          </p>
          {fallback}
        </>
      ) : !authorized ? (
        <p>Read only. The responsible reviewer or specialist must decide.</p>
      ) : !actionable ? (
        context.kind === 'local' ? (
          <>
            {context.saved && !resolution && (
              <section className="specialist-finding">
                <strong>Recorded specialist note</strong>
                <p>{context.saved}</p>
              </section>
            )}
            {returned || context.saved || context.editing ? null : (
              <p role="status">
                Confirm the responsible team before recording a finding. Use manual review to route
                the claim.
              </p>
            )}
            {context.resolution?.(() => close('specialist')) ?? fallback}
          </>
        ) : (
          <>
            <p role="status">
              The sample evidence cannot resolve this issue. Keep the claim with the assigned team
              for review.
            </p>
            {context.manualEscalation || context.leaveOnHold}
          </>
        )
      ) : (
        <>
          {step === 'review' && (
            <>
              {decision && <DecisionGuide source={context.claim} decision={decision} />}
              <p>{local ? 'Declining records your decision and leaves the claim unchanged.' : 'This decision applies only to the suggested step. The claim remains unchanged.'}</p>
              <div className="plan-actions">
                <button
                  type="button"
                  disabled={context.disabled || saving}
                  onClick={() => { decide('approved'); top(); }}
                >
                  Approve suggestion
                </button>
                <button
                  type="button"
                  disabled={context.disabled || saving}
                  onClick={() => record('DECLINED')}
                >
                  Decline suggestion
                </button>
              </div>
            </>
          )}
          {step === 'approved' && (
            <>
              <p role="status">
                {command?.operation === 'NOTE' ? 'Specialist note filled in. ' : 'Plan accepted. '}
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
                <button type="button" disabled={context.disabled} onClick={() => { decide('review'); top(); }}>
                  Reconsider
                </button>
              </div>
            </>
          )}
          {step === 'declined' && (
            <>
              <p role="status">The claim is unchanged.</p>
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
                  manualAction
                )}
                <button type="button" disabled={context.disabled} onClick={() => {
                  if (local) { signed(''); inspect(false); check(false); }
                  decide('review'); top();
                }}>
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
