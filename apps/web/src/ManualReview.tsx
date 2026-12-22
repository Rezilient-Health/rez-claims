import { useEffect, useRef, useId, useState, type ReactNode } from 'react';

export function ManualReview({ children, expanded }: { children: ReactNode; expanded?: boolean }) {
  const [open, setOpen] = useState(!!expanded);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!expanded) return;
    setOpen(true);
    trigger.current?.focus({ preventScroll: true });
    trigger.current?.scrollIntoView({ block: 'center' });
  }, [expanded]);
  const id = useId();
  return (
    <div className="manual-review">
      <button
        type="button"
        className="run-button"
        ref={trigger}
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
      >
        {open ? 'Close manual review' : 'Review manually'}
      </button>
      <div id={id} hidden={!open}>
        {children}
      </div>
    </div>
  );
}
