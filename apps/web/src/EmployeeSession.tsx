import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Operator } from '@rez-claims/contracts';
import { human } from './ReviewReason.js';

type Session = { mode: 'simulation' | 'managed'; role: Operator | null; expiresAt: number | null };
export function useEmployeeSession() {
  const query = useQuery({
    queryKey: ['employee-session'],
    retry: 1,
    refetchInterval: 15000,
    queryFn: async (): Promise<Session> => {
      const res = await fetch('/api/session');
      if (!res.ok) throw Error('Session unavailable');
      return res.json();
    },
  });
  const expiry = query.data?.expiresAt;
  const refetch = query.refetch;
  useEffect(() => {
    if (!expiry) return;
    const timer = setTimeout(() => void refetch(), Math.max(0, expiry - Date.now() + 100));
    return () => clearTimeout(timer);
  }, [expiry, refetch]);
  return query;
}
export function EmployeeSession({
  session,
  inline = false,
}: {
  session: Session;
  inline?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [role, select] = useState<Operator>(
    session.role && session.role !== 'sandbox' ? session.role : 'reviewer',
  );
  const [busy, setBusy] = useState(false);
  const [failed, fail] = useState(false);
  async function change(next: string) {
    setBusy(true);
    try {
      const res = await fetch('/api/session', {
        method: 'POST',
        headers: { 'x-synthetic-run': '1', 'x-synthetic-operator': next },
      });
      if (!res.ok) throw Error();
      location.reload();
    } catch {
      fail(true);
      setBusy(false);
    }
  }
  const body = (
    <>
      <div className="eyebrow">Rezilient employees · Synthetic data</div>
      <h2>{session.role ? 'Employee session' : 'Sign in to Operations'}</h2>
      {session.role && (
        <p>
          Current role · <strong>{human(session.role.toUpperCase())}</strong>
          {session.expiresAt ? ' · Ends ' + new Date(session.expiresAt).toLocaleTimeString() : ''}
        </p>
      )}
      {session.mode === 'simulation' ? (
        <>
          <p>
            Simulate a staff role for 30 minutes. Use generated data only. Employee SSO is pending.
          </p>
          <label>
            Employee role{' '}
            <select value={role} onChange={(e) => select(Operator.parse(e.target.value))}>
              {Operator.options
                .filter((r) => r !== 'sandbox')
                .map((r) => (
                  <option key={r} value={r}>
                    {human(r.toUpperCase())}
                  </option>
                ))}
            </select>
          </label>
          <div className="run-actions">
            <button className="run-button" disabled={busy} onClick={() => change(role)}>
              Simulate sign-in
            </button>
            {session.role && (
              <button className="link" disabled={busy} onClick={() => change('logout')}>
                Sign out
              </button>
            )}
            {session.role !== 'sandbox' && (
              <button className="link" disabled={busy} onClick={() => change('sandbox')}>
                Return to sandbox
              </button>
            )}
          </div>
          {failed && <p role="alert">Session change failed. Try again.</p>}
        </>
      ) : (
        <p>Your identity provider manages this session.</p>
      )}
    </>
  );
  if (inline)
    return (
      <main>
        <section className="panel employee-session">{body}</section>
      </main>
    );
  return (
    <>
      <button
        className="mode employee-trigger"
        onClick={() => dialog.current?.showModal()}
        aria-label="Employee session"
      >
        {session.role ? human(session.role.toUpperCase()) : 'Sign in'}
      </button>
      <dialog ref={dialog} className="employee-session" aria-label="Employee session">
        <button className="link" style={{ float: 'right' }} onClick={() => dialog.current?.close()}>
          Close
        </button>
        {body}
      </dialog>
    </>
  );
}
