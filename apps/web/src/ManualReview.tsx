import { useId, useState, type ReactNode } from 'react';

export function ManualReview({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className="manual-review">
      <button
        type="button"
        className="run-button"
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
