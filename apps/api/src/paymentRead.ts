import { LocalRuns } from '@rez-claims/contracts';

// Only retry a disconnected read. Never retry commands, schema failures, evidence
// conflicts or an already slow transaction. Each list call opens a fresh snapshot.
const disconnected = new Set(['P1001', 'P1017', 'ECONNRESET', 'ECONNREFUSED', '08006', '57P01']);

export async function paymentRead(load: () => Promise<LocalRuns>, current: () => Promise<boolean>) {
  for (let attempt = 0; ; attempt++) {
    let rows;
    try {
      rows = await load();
    } catch (error) {
      // LocalClaims also validates the snapshot before returning it.
      if (error instanceof Error && error.name === 'ZodError') return { state: 'invalid' as const };
      const code = error && typeof error === 'object' && 'code' in error ? error.code : null;
      const connection = typeof code === 'string' && disconnected.has(code);
      const retry = connection && attempt === 0;
      // Do not log raw errors, request parameters, record contents or identifiers.
      const reason = connection
        ? 'connection'
        : code === 'P2024'
          ? 'pool_timeout'
          : code === 'P2028'
            ? 'transaction'
            : 'read';
      console.warn(JSON.stringify({ event: 'payment_export_read_failed', reason, retry }));
      if (!retry) return { state: 'unavailable' as const };
      if (!(await current())) return { state: 'expired' as const };
      continue;
    }
    if (!(await current())) return { state: 'expired' as const };
    const checked = LocalRuns.safeParse(rows);
    if (!checked.success) return { state: 'invalid' as const };
    return { state: 'ready' as const, runs: checked.data };
  }
}
