import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ownsEscalation, reviewStatements,
  savedSpecialistFinding,
  type LocalCommand,
  type LocalRuns,
  type Operator,
} from '@rez-claims/contracts';
import { investigationBlocker } from './InvestigationPlan.js';
import { Investigation } from './Investigation.js';
import { Escalation } from './Escalation.js';
import { AcknowledgmentWarnings } from './IntakeResponses.js';
import { RemittanceReply } from './RemittanceReply.js';

type Local = LocalRuns[number]['claims'][number];
type Update = Extract<LocalCommand, { action: 'review_update' }>;

// Keyed to the selected claim, role and evidence in LocalRunPage. Only the
// confirmed command travels to the server. Manual text is never AI input.
export function LocalGuidance({
  claim,
  earlier,
  enabled,
  manualZero,
  role,
  disabled,
  submit,
  children,
  batch,
}: {
  claim: Local;
  earlier: Local | undefined;
  enabled: boolean;
  manualZero: boolean;
  role: Operator;
  disabled: boolean;
  submit: (command: Update) => void;
  children: ReactNode;
  batch: string;
}) {
  const [accepted, acceptNote] = useState<Update>();
  const [manual, setManual] = useState(false);
  const [editing, setEditing] = useState(false);
  const noteRef = useRef<HTMLTextAreaElement>(null);
  const canResolve = ownsEscalation(role, claim.owner);
  const saved =
    claim.escalated && claim.owner && claim.submission && claim.review
      ? savedSpecialistFinding(claim.updates, claim.owner, {
          source: claim.submission.source.sha256,
          roster: claim.review.roster,
          schedule: claim.review.schedule,
        })
      : undefined;
  useEffect(() => {
    // A pending save disables actions but does not confirm the finding. The
    // workspace and claim keys discard the draft on handoff or new evidence.
    if (!enabled) acceptNote(undefined);
  }, [enabled]);
  const pending = enabled && !manual ? accepted : undefined;
  const resolution = enabled && saved && !editing && canResolve && claim.owner === 'PRICING' &&
    saved === claim.updates.at(-1) && claim.reasons.length === 1 &&
    claim.reasons[0] === 'ZERO_PAY_REVIEW' && claim.review?.eligible &&
    claim.review.total === 0 && !investigationBlocker(claim) ? (onWrite: () => void) => (
      <PricingReturn onWrite={onWrite}
        disabled={disabled} onReturn={(note) => submit({
        action: 'review_update', operation: 'RETURN', owner: 'REVIEWER', confirmedReview: 'SERVICE_RATE',
        id: claim.id, version: claim.version, note,
      })} />
    ) : null;
  return (
    <>
      {enabled ? (
        <Investigation
          key={disabled ? 'disabled' : 'active'}
          context={{
            kind: 'local',
            claim,
            earlier,
            role,
            disabled,
            submit,
            batch,
            editing,
            saved: saved?.note,
            resolution,
            acceptNote,
            openSpecialist: () => {
              if (!claim.escalated || !canResolve || disabled) return;
              acceptNote(undefined);
              if (saved) setManual(true);
              requestAnimationFrame(() => {
                noteRef.current?.focus();
                noteRef.current?.scrollIntoView({ block: 'center' });
              });
            },
          }}
          reasons={claim.reasons.length ? claim.reasons : ['MANUAL_REVIEW']}
        />
      ) : (
        children
      )}
      <AcknowledgmentWarnings claim={claim} />
      <RemittanceReply claim={claim} />
      {(!manualZero || claim.escalated) && <Escalation
        manualZero={manualZero}
        noteRef={noteRef}
        claim={claim}
        disabled={disabled}
        canResolve={canResolve}
        submit={submit}
        resolution={resolution?.(() => setManual(true))}
        draft={pending}
        saved={enabled && !manual ? saved : undefined}
        edit={(active) => {
          acceptNote(undefined);
          setEditing(active);
          setManual(active || !!saved);
        }}
      />}
    </>
  );
}


// This is a separate specialist decision. The assisted NOTE remains unchanged.
function PricingReturn({ disabled, onReturn, onWrite }: {
  onWrite: () => void;
  disabled: boolean;
  onReturn: (note: string) => void;
}) {
  const [verified, setVerified] = useState(false);
  const note = 'Pricing checked the service and rate. The calculated payment is zero. Keep the claim on hold for policy review.';
  return (
    <section className="specialist-finding pricing-return" aria-label="Pricing resolution">
      <strong>Follow-up for claims review</strong>
      <p>{note}</p>
      <label>
        <input type="checkbox" checked={verified} disabled={disabled}
          onChange={(event) => setVerified(event.currentTarget.checked)} />
        <span>{reviewStatements.SERVICE_RATE}</span>
      </label>
      <div className="pricing-actions">
        <button type="button" className="run-button" disabled={disabled || !verified}
          onClick={() => onReturn(note)}>
          Resolve and save follow-up
        </button>
        <button type="button" className="claim-button" disabled={disabled} onClick={onWrite}>
          Write follow-up
        </button>
      </div>
    </section>
  );
}
