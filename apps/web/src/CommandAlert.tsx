import { useEffect, useRef } from 'react';
import { VerificationError } from './commandAccess.js';

export function CommandAlert({ error, grouped }: { error: Error; grouped: boolean }) {
  const alert = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (error instanceof VerificationError) alert.current?.focus();
  }, [error]);
  if (!(error instanceof VerificationError)) return <p role="alert">{error.message}</p>;
  return (
    <div ref={alert} tabIndex={-1} role="alert" className="panel command-alert">
      <strong>
        {grouped ? 'Batch stopped · No funds reserved' : 'Action stopped · No changes saved'}
      </strong>
      <p>{error.message}</p>
    </div>
  );
}
