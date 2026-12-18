import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ownsEscalation,
  savedSpecialistFinding,
  type LocalCommand,
  type LocalRuns,
  type Operator,
} from '@rez-claims/contracts';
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
  role,
  disabled,
  submit,
  children,
  batch,
}: {
  claim: Local;
  earlier: Local | undefined;
  enabled: boolean;
  role: Operator;
  disabled: boolean;
  submit: (command: Update) => void;
  children: ReactNode;
  batch: string;
}) {
  const [accepted, acceptNote] = useState<Update>();
  const [manual, setManual] = useState(false);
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
            editing: manual,
            saved: !!saved,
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
      <Escalation
        noteRef={noteRef}
        claim={claim}
        disabled={disabled}
        canResolve={canResolve}
        submit={submit}
        draft={pending}
        saved={enabled && !manual ? saved : undefined}
        edit={(active) => {
          acceptNote(undefined);
          setManual(active || !!saved);
        }}
      />
    </>
  );
}
