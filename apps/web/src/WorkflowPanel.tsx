import { Drawer, useMediaQuery } from '@mui/material';
import { createPortal } from 'react-dom';
import { useEffect, useRef, useState, useCallback, type ReactNode } from 'react';
import { Icon } from './Icon.js';
import './workflowPanel.css';

export function WorkflowPanel({
  children,
  local = false,
  evidence,
  clearCheck,
  title,
  context,
  role,
  revision,
  notice,
  open,
  setOpen,
}: {
  children: ReactNode;
  local?: boolean;
  evidence: ReactNode;
  clearCheck: () => void;
  title: string;
  context: string;
  role: string;
  revision: number;
  notice: ReactNode;
  open: boolean;
  setOpen: (open: boolean) => void;
}) {
  const compact = useMediaQuery(local ? '(max-width: 1099px)' : '(max-width: 960px)');
  // Keep the same React subtree when moving an in-progress form across the breakpoint.
  const [host] = useState(() => document.createElement('div'));
  const mount = useCallback(
    (node: HTMLDivElement | null) => {
      if (node) node.appendChild(host);
      else host.remove();
    },
    [host],
  );
  const slot = <div className="workflow-slot" ref={mount} />;

  const start = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!compact && open) setOpen(false);
  }, [compact, open, setOpen]);
  useEffect(() => {
    const panel = start.current?.closest('.workflow-panel');
    if (panel) panel.scrollTop = 0;
  }, [revision]);
  function dismiss() {
    clearCheck();
    setOpen(false);
  }
  const body = (
    <>
      <div className="workflow-title" ref={start}>
        <div aria-live="polite">
          <span>{context}</span>
          <strong>{title}</strong>
          <b>{role}</b>
        </div>
        {compact && (
          <button type="button" aria-label="Close claim actions" onClick={dismiss}>
            <Icon name="close" />
          </button>
        )}
      </div>
      {notice}
      {slot}
    </>
  );
  return (
    <>
      {createPortal(children, host)}
      {compact ? (
        <Drawer
          anchor="right"
          open={open}
          onClose={dismiss}
          PaperProps={{
            role: 'dialog',
            'aria-label': 'Claim actions',
            className:
              'workflow-panel flow-detail' + (local ? ' local-drawer run-layout run-detail' : ''),
            sx: { width: 'min(100%, 420px)' },
          }}
        >
          {body}
          {evidence}
        </Drawer>
      ) : local ? (
        <div className="local-workflow-stack">
          {slot}
          {evidence}
        </div>
      ) : (
        <aside aria-label="Claim actions" className="workflow-panel workflow-stack flow-detail">
          <div className="panel workflow-actions">{body}</div>
          {evidence}
        </aside>
      )}
    </>
  );
}
