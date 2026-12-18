import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { ManagedEmployee, Operator } from '@rez-claims/contracts';
import { human } from './ReviewReason.js';

export const employeeSession = z.union([
  ManagedEmployee.extend({ mode: z.literal('managed') }),
  z.strictObject({
    mode: z.literal('managed'),
    role: Operator.exclude(['sandbox']),
    expiresAt: z.null(),
    workspaceKey: z.never().optional(),
  }),
  z.strictObject({
    mode: z.literal('simulation'),
    role: Operator.nullable(),
    expiresAt: z.number().int().positive().nullable(),
    workspaceKey: z.uuidv4().optional(),
  }),
]);
type Session = z.infer<typeof employeeSession>;
const sessionChannel = 'rez-claims-session';
export function useEmployeeSession() {
  const client = useQueryClient();
  const query = useQuery({
    queryKey: ['employee-session'],
    retry: false,
    refetchInterval: 15000,
    queryFn: async ({ signal }): Promise<Session> => {
      const res = await fetch('/api/session', { signal, cache: 'no-store' });
      if (!res.ok) throw Error('Session unavailable');
      const session = employeeSession.parse(await res.json());
      if (session.expiresAt !== null && session.expiresAt <= Date.now()) {
        throw Error('Session expired');
      }
      return session;
    },
  });
  const expiry = query.data?.expiresAt;
  useEffect(() => {
    // Send no identity or role between tabs. Drop protected views until the API confirms access.
    const reset = () => void client.resetQueries({ queryKey: ['employee-session'] });
    const channel =
      typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(sessionChannel);
    channel?.addEventListener('message', reset);
    // Mobile browsers can suspend timers while a tab is in the background.
    const resume = () => {
      if (expiry && Date.now() >= expiry && !document.hidden) reset();
    };
    document.addEventListener('visibilitychange', resume);
    window.addEventListener('pageshow', resume);
    const timer = expiry ? setTimeout(reset, Math.max(0, expiry - Date.now())) : undefined;
    return () => {
      document.removeEventListener('visibilitychange', resume);
      window.removeEventListener('pageshow', resume);
      clearTimeout(timer);
      channel?.close();
    };
  }, [client, expiry]);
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
      if (typeof BroadcastChannel !== 'undefined') {
        const channel = new BroadcastChannel(sessionChannel);
        channel.postMessage('changed');
        channel.close();
      }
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
