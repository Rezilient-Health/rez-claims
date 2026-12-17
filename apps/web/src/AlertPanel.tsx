import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Alerts, AlertSettings } from '@rez-claims/contracts';
const storage = 'synthetic-alert-settings';
function initial() {
  try {
    return AlertSettings.parse(JSON.parse(localStorage.getItem(storage) ?? '{}'));
  } catch {
    return AlertSettings.parse({});
  }
}
export function AlertPanel({ open }: { open: (id: string, claim: string | null) => void }) {
  const [settings, set] = useState(initial);
  const alerts = useQuery({
    queryKey: ['local-runs', 'alerts', settings],
    refetchInterval: 15000,
    retry: 1,
    queryFn: async () => {
      const r = await fetch('/api/local-alerts?' + new URLSearchParams(settings));
      if (!r.ok) throw Error();
      return Alerts.parse(await r.json());
    },
  });
  return (
    <details className="panel lab">
      <summary aria-live="polite">
        Operational alerts · {alerts.isError ? 'Unavailable' : (alerts.data?.total ?? 'Checking')}
      </summary>
      <p>
        All synthetic runs · Thresholds in minutes for this browser. Funding, delivery and response
        failures appear immediately.
      </p>
      <form
        className="run-controls"
        onSubmit={(e) => {
          e.preventDefault();
          const input = AlertSettings.parse(Object.fromEntries(new FormData(e.currentTarget)));
          set(input);
          try {
            localStorage.setItem(storage, JSON.stringify(input));
          } catch {
            /* Session only. */
          }
        }}
      >
        {(['review', 'response', 'worker'] as const).map((k) => (
          <label key={k}>
            {k === 'review'
              ? 'Review age'
              : k === 'response'
                ? 'Delivery and reply'
                : 'Worker inactivity'}
            <input
              type="number"
              required
              min={1}
              max={999999}
              name={k}
              defaultValue={settings[k]}
            />
          </label>
        ))}
        <button className="run-button">Apply thresholds</button>
      </form>
      {alerts.isError ? (
        <p role="alert">
          Alert service unavailable.{' '}
          <button className="link" onClick={() => alerts.refetch()}>
            Retry
          </button>
        </p>
      ) : (
        alerts.data && (
          <>
            {alerts.data.rows.map((row) => (
              <button
                key={[row.batch, row.claim, row.kind].join('/')}
                className="work-item"
                onClick={() => open(row.batch, row.claim)}
              >
                <b>{row.kind}</b>
                <span>
                  Run {row.batch.slice(0, 6)} · {new Date(row.since).toLocaleString()}
                </span>
                <strong>Open →</strong>
              </button>
            ))}
            {!alerts.data.rows.length && <p>No alerts on this page.</p>}
            <div className="run-actions">
              {[-1, 1].map((n) => (
                <button
                  key={n}
                  className="link"
                  disabled={
                    n === -1
                      ? settings.page === '0'
                      : (Number(settings.page) + 1) * 10 >= alerts.data.total
                  }
                  onClick={() => set({ ...settings, page: String(Number(settings.page) + n) })}
                >
                  {n === 1 ? 'More alerts' : 'Previous alerts'}
                </button>
              ))}
            </div>
          </>
        )
      )}
    </details>
  );
}
