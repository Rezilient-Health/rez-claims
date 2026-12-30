import { InvestigationEvidence } from './InvestigationEvidence.js';
import type { Claim } from '@rez-claims/contracts';
import { Drawer } from '@mui/material';
import {
  investigationSummary,
  InvestigationPlan,
  type InvestigationContext,
} from './InvestigationPlan.js';
import { useRef, useState } from 'react';
import guides from './investigationNotes.json';
import './investigation.css';

// Deployment policy takes precedence over a browser preference.
const guidanceAllowed = (import.meta.env.VITE_CLAIMS_ASSISTANCE ?? 'on') === 'on';
const aliases = new Map([
  ['Potential duplicate', 'POTENTIAL_DUPLICATE'],
  ['Eligibility gap', 'NOT_ELIGIBLE_ON_DOS'],
  ['Provider unmatched', 'PROVIDER_NOT_ON_LIST'],
  ['Rate missing', 'CODE_NOT_ON_SCHEDULE'],
  ['Manual review', 'MANUAL_REVIEW'],
]);
function preference(storageKey: string) {
  try {
    return localStorage.getItem(storageKey) !== 'off';
  } catch {
    return true;
  }
}
export function useAssistance(demo = false, scope?: string) {
  const storageKey = demo ? 'rez-claims:demo-guidance' : 'rez-claims:synthetic-guidance';
  const [preferred, setEnabled] = useState(() => guidanceAllowed && preference(storageKey));
  const [manualScope, setManualScope] = useState<string>();
  const continuing = !!scope && scope === manualScope;
  const enabled = preferred && !continuing;
  const continueManually = () => setManualScope(scope);
  if (!guidanceAllowed) return { enabled: false, control: null, continueManually, continuing };
  const changePath = () => {
    setManualScope(undefined);
    setEnabled(!enabled);
    try {
      localStorage.setItem(storageKey, enabled ? 'off' : 'on');
    } catch {
      /* Session-only when storage is unavailable. */
    }
  };
  const control = !demo ? (
    <button type="button" className="claim-button review-path" onClick={changePath}>
      {enabled ? 'Use manual workflow' : 'Back to guidance'}
    </button>
  ) : (
    <div className="ai-controls">
      <div className="investigation-heading">
        <strong>AI assistance</strong>
        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          aria-label="Show AI investigation guidance"
          onClick={changePath}
        >
          <span aria-hidden="true" className="ai-track" />
          {enabled ? 'On' : 'Off'}
        </button>
      </div>
    </div>
  );
  return { enabled, control, continueManually, continuing };
}

export function InvestigationPreview({ reasons, claim }: { reasons: string[]; claim: Claim }) {
  const { enabled, control } = useAssistance(true);
  if (!reasons.some((r) => Object.hasOwn(guides, aliases.get(r) ?? r))) return null;
  return (
    <>
      {control}
      {enabled && <Investigation reasons={reasons} preview={claim} />}
    </>
  );
}

export function Investigation({
  reasons,
  context,
  preview,
}: {
  reasons: string[];
  context?: InvestigationContext;
  preview?: Claim;
}) {
  const topics = [...new Set(reasons.map((r) => aliases.get(r) ?? r))].filter(
    (r): r is keyof typeof guides => Object.hasOwn(guides, r),
  );
  if (!topics.length) topics.push('MANUAL_REVIEW');
  const [open, setOpen] = useState(false);
  const destination = useRef<'specialist' | 'manual' | undefined>(undefined);
  const close = (target?: 'specialist' | 'manual') => {
    destination.current = target;
    setOpen(false);
  };
  const { action, proposal } = context
    ? investigationSummary(context)
    : {
        action: 'Review evidence',
        proposal:
          preview?.stage === 'receipt' && preview.status === 'Escalated'
            ? 'Reopen the claim in the walkthrough to start intake checks.'
            : guides[topics[0]!].question,
      };
  return (
    <div className="ai-next" aria-live="polite">
      <div>
        <strong>AI recommendation</strong>
        <p>{proposal}</p>
      </div>
      <button
        type="button"
        className="ai-launch"
        aria-haspopup="dialog"
        disabled={context?.disabled}
        onClick={() => setOpen(true)}
      >
        {action}
      </button>
      <Drawer
        anchor="right"
        open={open}
        onClose={() => close()}
        SlideProps={{
          onExited: () => {
            const target = destination.current;
            destination.current = undefined;
            if (context?.kind !== 'local' || context.disabled) return;
            if (target === 'specialist') context.openSpecialist();
            if (target === 'manual') context.continueManually();
          },
        }}
        PaperProps={{
          role: 'dialog',
          'aria-label': 'AI investigation',
          sx: { width: 'min(100%, 460px)' },
        }}
      >
        <div className="investigation">
          <div className="ai-panel-header popup-heading">
            <h2>AI investigation</h2>
            <button type="button" className="claim-button" onClick={() => close()}>
              Close investigation
            </button>
          </div>
          {context && <InvestigationPlan
            key={context.kind === 'local'
              ? [context.claim.id, context.claim.version, context.role, context.claim.submission?.source.sha256,
                context.claim.review?.roster, context.claim.review?.schedule].join('/')
              : context.claim.id}
            context={context} close={close} />}
          {preview && <InvestigationEvidence source={preview} />}
          <details className="investigation-guide" open={!context}>
          <summary>Investigation guide</summary>
          {topics.map((key) => (
            <div className="investigation-note" key={key}>
              <b>{guides[key].question}</b>
              <p>
                <strong>Check</strong> {guides[key].check}
              </p>
              <p>
                <strong>Escalation example</strong> {guides[key].escalate}
              </p>
            </div>
          ))}
          <small>Prepared with Codex CLI for this sample scenario · Reviewer decides</small>
          </details>
        </div>
      </Drawer>
    </div>
  );
}
