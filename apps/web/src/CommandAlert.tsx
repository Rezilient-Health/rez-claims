import { useEffect, useRef, useState } from 'react';
import { BankStatusError, UnconfirmedCommand, VerificationError } from './commandAccess.js';

// Mutation errors normally become visible only after onSettled finishes.
// Surface the confirmed rejection immediately while refresh still locks writes.
export function useCommandFailure<T>() {
  const [rejected, setRejected] = useState<{ input: T; error: VerificationError }>();
  return {
    onError(error: Error, input: T) {
      if (error instanceof VerificationError) setRejected({ input, error });
    },
    duringRefresh(input: T) {
      return rejected && rejected.input === input ? rejected.error : undefined;
    },
    clear() {
      setRejected(undefined);
    },
  };
}

export function CommandAlert({ error, grouped }: { error: Error; grouped: boolean }) {
  const alert = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (error instanceof VerificationError) alert.current?.focus();
  }, [error]);
  if (!(error instanceof VerificationError)) return <p role="alert">{error.message}</p>;
  return (
    <div ref={alert} tabIndex={-1} role="alert" className="panel command-alert">
      <strong>
        {error instanceof UnconfirmedCommand
          ? 'Result unconfirmed'
          : error instanceof BankStatusError
            ? 'Bank review required'
            : grouped
              ? 'Batch stopped · No funds reserved'
              : 'Action stopped · No changes saved'}
      </strong>
      <p>{error.message}</p>
    </div>
  );
}
