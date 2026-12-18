import { Drawer, useMediaQuery } from '@mui/material';
import { useEffect, useRef, type ReactNode } from 'react';
import { Icon } from './Icon.js';
import './workflowPanel.css';

export function WorkflowPanel({
  children,
  title,
  context,
  role,
  revision,
  notice,
  open,
  setOpen,
}: {
  children: ReactNode;
  title: string;
  context: string;
  role: string;
  revision: number;
  notice: ReactNode;
  open: boolean;
  setOpen: (open: boolean) => void;
}) {
  const compact = useMediaQuery('(max-width: 960px)');

  const start = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!compact) setOpen(false);
  }, [compact, setOpen]);
  useEffect(() => {
    const panel = start.current?.parentElement;
    if (panel) panel.scrollTop = 0;
  }, [revision]);
  const body = (
    <>
      <div className="workflow-title" ref={start}>
        <div aria-live="polite">
          <span>{context}</span>
          <strong>{title}</strong>
          <b>{role}</b>
        </div>
        {compact && (
          <button type="button" aria-label="Close claim actions" onClick={() => setOpen(false)}>
            <Icon name="close" />
          </button>
        )}
      </div>
      {notice}
      {children}
    </>
  );
  return compact ? (
    <Drawer
      anchor="right"
      open={open}
      onClose={() => setOpen(false)}
      PaperProps={{
        role: 'dialog',
        'aria-label': 'Claim actions',
        className: 'workflow-panel flow-detail',
        sx: { width: 'min(100%, 420px)' },
      }}
    >
      {body}
    </Drawer>
  ) : (
    <aside aria-label="Claim actions" className="workflow-panel panel flow-detail">
      {body}
    </aside>
  );
}
