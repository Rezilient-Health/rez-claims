import { Drawer } from '@mui/material';
import { canRefer, InvestigationPlan, type InvestigationContext } from './InvestigationPlan.js';
import { useState } from 'react';
import guides from './investigationNotes.json';
import './investigation.css';

const storageKey = 'rez-claims:synthetic-guidance';
const aliases = new Map([
  ['Potential duplicate', 'POTENTIAL_DUPLICATE'],
  ['Eligibility gap', 'NOT_ELIGIBLE_ON_DOS'],
  ['Provider unmatched', 'PROVIDER_NOT_ON_LIST'],
  ['Rate missing', 'CODE_NOT_ON_SCHEDULE'],
  ['Manual review', 'MANUAL_REVIEW'],
]);
function preference() {
  try {
    return localStorage.getItem(storageKey) !== 'off';
  } catch {
    return true;
  }
}
export function Investigation({
  reasons,
  context,
}: {
  reasons: string[];
  context?: InvestigationContext;
}) {
  const [enabled, setEnabled] = useState(preference);
  const topics = [...new Set(reasons.map((r) => aliases.get(r) ?? r))].filter(
    (r): r is keyof typeof guides => Object.hasOwn(guides, r),
  );
  const first = topics[0];
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  const action = context && canRefer(context) ? 'Escalate with AI' : 'Investigate with AI';
  return (
    <div className="ai-controls">
      <div className="investigation-heading">
        <strong>AI assistance</strong>
        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          aria-label="Show AI investigation guidance"
          onClick={() => {
            setEnabled(!enabled);
            close();
            try {
              localStorage.setItem(storageKey, enabled ? 'off' : 'on');
            } catch {
              /* Session-only when storage is unavailable. */
            }
          }}
        >
          <span aria-hidden="true" className="ai-track" />
          {enabled ? 'On' : 'Off'}
        </button>
      </div>
      {first && (
        <button
          type="button"
          className="ai-launch"
          aria-haspopup="dialog"
          disabled={!enabled || context?.disabled}
          onClick={() => setOpen(true)}
        >
          {action}
        </button>
      )}
      <Drawer
        anchor="right"
        open={open && enabled && !!first}
        onClose={close}
        PaperProps={{
          role: 'dialog',
          'aria-label': 'AI investigation',
          sx: { width: 'min(100%, 460px)' },
        }}
      >
        <div className="investigation">
          <div className="ai-panel-header">
            <h2>AI investigation</h2>
            <button type="button" className="link" onClick={close}>
              Close investigation
            </button>
          </div>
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
          {context && <InvestigationPlan context={context} close={close} />}
          <small>Prepared with Codex CLI for this sample scenario · Reviewer decides</small>
        </div>
      </Drawer>
    </div>
  );
}
