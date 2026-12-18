import { useEffect, useState, type ReactNode } from 'react';
import {
  ownsEscalation,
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
  const canResolve = ownsEscalation(role, claim.owner);
  const last = claim.updates.at(-1);
  const saved =
    claim.escalated &&
    last?.action === 'NOTE' &&
    last.owner === claim.owner &&
    last.investigation &&
    last.investigation.source === claim.submission?.source.sha256 &&
    last.investigation.roster === claim.review?.roster &&
    last.investigation.schedule === claim.review?.schedule
      ? last.note
      : undefined;
  useEffect(() => {
    if (!enabled || disabled) acceptNote(undefined);
  }, [enabled, disabled]);
  const pending = enabled && !disabled && !manual ? accepted : undefined;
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
          }}
          reasons={claim.reasons.length ? claim.reasons : ['MANUAL_REVIEW']}
        />
      ) : (
        children
      )}
      <AcknowledgmentWarnings claim={claim} />
      <RemittanceReply claim={claim} />
      <Escalation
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
