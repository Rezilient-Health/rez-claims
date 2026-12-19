// Only retry a disconnected read. Never retry commands, schema failures, evidence
// conflicts or an already slow transaction. A retry needs a fresh, authorized snapshot.
const disconnected = new Set(['P1001', 'P1017', 'ECONNRESET', 'ECONNREFUSED', '08006', '57P01']);

export async function verifiedRead<T>(
  source: 'payment_export' | 'review_queue' | 'local_runs' | 'local_work',
  load: () => Promise<T>,
  current: () => Promise<boolean>,
) {
  const start = performance.now();
  for (let attempt = 0; ; attempt++) {
    let rows;
    try {
      rows = await load();
    } catch (error) {
      if (!(await current())) return { state: 'expired' as const };
      // LocalClaims and the API validate snapshots before returning them.
      if (error instanceof Error && error.name === 'ZodError') return { state: 'invalid' as const };
      const code = error && typeof error === 'object' && 'code' in error ? error.code : null;
      const connection = typeof code === 'string' && disconnected.has(code);
      const elapsedMs = Math.round(performance.now() - start);
      const retry = connection && attempt === 0 && elapsedMs < 5000;
      // Do not log raw errors, request parameters, record contents or identifiers.
      const reason = connection
        ? 'connection'
        : code === 'P2024'
          ? 'pool_timeout'
          : code === 'P2028'
            ? 'transaction'
            : 'read';
      console.warn(JSON.stringify({ event: source + '_read_failed', reason, retry, elapsedMs }));
      if (!retry) return { state: 'unavailable' as const };
      continue;
    }
    if (!(await current())) return { state: 'expired' as const };
    return { state: 'ready' as const, data: rows };
  }
}
