import { randomBytes, randomUUID } from 'node:crypto';
import { Operator } from '@rez-claims/contracts';
import type { IncomingMessage, ServerResponse } from 'node:http';

// Only composed for the unrestricted synthetic sandbox. No passwords or external accounts.
export function localSessions(now = Date.now) {
  const sessions = new Map<string, { role: Operator; expiresAt: number; workspaceKey: string }>();
  const cookie = 'rez_claims_lab';
  return (req: IncomingMessage, res: ServerResponse) => {
    const current = req.headers.cookie
      ?.split(';')
      .map((s) => s.trim())
      .find((s) => s.startsWith(cookie + '='))
      ?.slice(cookie.length + 1);
    const time = now();
    for (const [key, session] of sessions) if (session.expiresAt <= time) sessions.delete(key);
    if (req.url === '/api/session' && req.method === 'POST') {
      const choice = req.headers['x-synthetic-operator'];
      const parsed = Operator.safeParse(choice);
      if (req.headers['x-synthetic-run'] !== '1' || (!parsed.success && choice !== 'logout'))
        return null;
      if (current) sessions.delete(current);
      let value = 'signed-out';
      if (parsed.success) {
        if (parsed.data === 'sandbox') value = '';
        else {
          if (sessions.size >= 256) return null;
          value = randomBytes(32).toString('hex');
          sessions.set(value, {
            role: parsed.data,
            workspaceKey: randomUUID(),
            expiresAt: time + 30 * 60000,
          });
        }
      }
      res.setHeader(
        'Set-Cookie',
        cookie +
          '=' +
          value +
          '; HttpOnly; SameSite=Strict; Path=/api' +
          (value ? '' : '; Max-Age=0'),
      );
      return { changed: true } as const;
    }
    return current === undefined
      ? { role: 'sandbox' as const, expiresAt: null, workspaceKey: undefined }
      : (sessions.get(current) ?? null);
  };
}
