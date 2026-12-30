import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { onlineManager, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { commandWorkspace, ManagedEmployee, Operator } from '@rez-claims/contracts';
import { human } from './ReviewReason.js';

export const employeeSession = z.union([
  ManagedEmployee.extend({
    employeeTeam: z.enum(['Integration','Operations','Benefits','Claims Review','Finance','Pricing','Administration','Audit']).optional(),
    mode: z.literal('managed'),
    canSignOut: z.literal(true).optional(),
    paymentIntegrations: z.literal(true).optional(),
    serviceMonitor: z.boolean().optional(),
    scheduleReview: z.boolean().optional(),
  }),
  z.strictObject({
    mode: z.literal('managed'),
    role: Operator.exclude(['sandbox']),
    expiresAt: z.null(),
    paymentIntegrations: z.literal(true).optional(),
    serviceMonitor: z.boolean().optional(),
    scheduleReview: z.boolean().optional(),
    workspaceKey: z.never().optional(),
  }),
  z.strictObject({
    mode: z.literal('simulation'),
    directTest: z.literal(true).optional(),
    role: Operator.nullable(),
    expiresAt: z.number().int().positive().nullable(),
    workspaceKey: z.uuidv4().optional(),
  }),
]);
type Session = z.infer<typeof employeeSession>;
const sessionChannel = 'rez-claims-session';
export class SignInRequired extends Error {}
export function useEmployeeSession(protectedView: boolean) {
  const client = useQueryClient();
  const query = useQuery({
    queryKey: protectedView ? ['employee-session'] : ['demo-no-session'],
    enabled: protectedView,
    retry: false,
    refetchOnWindowFocus: false,
    refetchInterval: 15000,
    queryFn: async ({ signal }): Promise<Session> => {
      const res = await fetch('/api/session', { signal, cache: 'no-store' });
      if (res.status === 401 && (await res.json()).error === 'employee_sign_in') throw new SignInRequired();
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
    if (!protectedView) {
      client.removeQueries({ queryKey: ['employee-session'] });
      return;
    }
    // Send no identity or role between tabs. Drop protected views until the API confirms access.
    const reset = () => void client.resetQueries({ queryKey: ['employee-session'] });
    const channel =
      typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(sessionChannel);
    channel?.addEventListener('message', reset);
    const timer = expiry ? setTimeout(reset, Math.max(0, expiry - Date.now())) : undefined;
    return () => {
      clearTimeout(timer);
      channel?.close();
    };
  }, [client, expiry, protectedView]);
  // Cover the existing tree synchronously before a browser snapshots it. Keeping
  // it mounted preserves unsaved work when the same workspace is confirmed.
  const generation = useRef(0);
  const [verified, setVerified] = useState(0);
  const { refetch } = query;
  useLayoutEffect(() => {
    if (!protectedView) return;
    const suspend = () => {
      generation.current++;
      document.body.setAttribute('data-check-access', '');
    };
    const resume = async () => {
      if (document.hidden) return;
      suspend();
      const current = generation.current;
      const filter = { queryKey: ['employee-session'] };
      // Never join a request started before the tab was suspended.
      await client.cancelQueries(filter);
      if (current !== generation.current) return;
      if (onlineManager.isOnline()) await refetch();
      if (!onlineManager.isOnline() && current === generation.current) {
        void client.resetQueries(filter);
      }
      if (current === generation.current) setVerified(current);
    };
    const visibility = () => {
      if (document.hidden) suspend();
      else void resume();
    };
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted || document.body.hasAttribute('data-check-access')) void resume();
    };
    if (document.hidden) suspend();
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('pagehide', suspend);
    window.addEventListener('pageshow', restore);
    return () => {
      generation.current++;
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('pagehide', suspend);
      window.removeEventListener('pageshow', restore);
      document.body.removeAttribute('data-check-access');
    };
  }, [client, protectedView, refetch]);
  // Reveal only after React commits the updated workspace or access error.
  useLayoutEffect(() => {
    if (verified === generation.current) document.body.removeAttribute('data-check-access');
  }, [verified]);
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
      const res =
        session.mode === 'managed'
          ? await fetch('/api/session/logout', {
              method: 'POST',
              headers: {
                'X-Claims-Workspace': commandWorkspace(session.role, session.workspaceKey),
              },
            })
          : await fetch('/api/session', {
              method: 'POST',
              headers: { 'x-synthetic-run': '1', 'x-synthetic-operator': next },
            });
      if (!res.ok) throw Error();
      if (typeof BroadcastChannel !== 'undefined') {
        const channel = new BroadcastChannel(sessionChannel);
        channel.postMessage('changed');
        channel.close();
      }
      if (session.mode === 'managed') location.replace('employeeTeam' in session && session.employeeTeam ? '/signed-out' : '/?signed-out');
      else location.reload();
    } catch {
      fail(true);
      setBusy(false);
    }
  }
  const team = 'employeeTeam' in session && session.employeeTeam;
  const body = (
    <>
      <div className="eyebrow">Rezilient employees · Synthetic data</div>
      {inline && <h2>{session.role ? 'Employee session' : 'Sign in to Operations'}</h2>}
      {session.role && (
        <p>
          Current role · <strong>{team || human(session.role.toUpperCase())}</strong>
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
      ) : 'canSignOut' in session && session.canSignOut ? (
        <>
          <button className="run-button" disabled={busy} onClick={() => change('logout')}>
            Sign out of Claims
          </button>
          {failed && <p role="alert">Could not sign out. Try again.</p>}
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
        {session.role ? team || human(session.role.toUpperCase()) : 'Sign in'}
      </button>
      <dialog data-mode={session.mode} ref={dialog} className="employee-session" aria-label="Employee session">
        <div className="popup-heading">
          <strong>Employee session</strong>
          <button type="button" className="claim-button" onClick={() => dialog.current?.close()}>
            Close
          </button>
        </div>
        {body}
      </dialog>
    </>
  );
}
