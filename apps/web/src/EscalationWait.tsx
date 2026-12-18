import { useEffect, useReducer } from 'react';
import type { CaseRow } from '@rez-claims/contracts';
import { human } from './ReviewReason.js';

export function useReviewTime() {
  const [, refresh] = useReducer((n) => n + 1, 0);
  useEffect(() => {
    const tick = window.setInterval(refresh, 30000);
    return () => window.clearInterval(tick);
  }, []);
  return Date.now();
}

export function waitMs(at: string | null | undefined, now: number) {
  if (!at) return null;
  const elapsed = now - Date.parse(at);
  return elapsed >= 0 ? elapsed : null;
}

function duration(at: string | null | undefined, now: number) {
  const ms = waitMs(at, now);
  if (ms === null) return 'Time unavailable';
  const minutes = Math.floor(ms / 60000);
  if (minutes < 1) return 'Under 1 min';
  if (minutes < 60) return minutes + ' min';
  return Math.floor(minutes / 60) + ' hr ' + (minutes % 60) + ' min';
}

type Timing = Pick<CaseRow, 'owner' | 'escalatedAt' | 'teamSince'>;
export function EscalationWait({ timing, now }: { timing: Timing; now: number }) {
  return (
    <>
      <small>Escalated · {duration(timing.escalatedAt, now)}</small>
      <small>
        {timing.owner ? human(timing.owner) + ' wait' : 'Team wait'} ·{' '}
        {duration(timing.teamSince, now)}
      </small>
    </>
  );
}

export function waitOrder(clock: string, wait: string, now: number) {
  const age = (r: Timing) => waitMs(clock === 'team' ? r.teamSince : r.escalatedAt, now);
  return {
    matches(row: Timing) {
      if (!wait) return true;
      const elapsed = age(row);
      if (wait === 'unknown') return elapsed === null;
      return elapsed !== null && elapsed >= Number(wait) * 3600000;
    },
    compare(a: Timing, b: Timing) {
      return (age(b) ?? -1) - (age(a) ?? -1);
    },
  };
}

export function WaitFilters({
  clock,
  wait,
  change,
}: {
  clock: string;
  wait: string;
  change: (patch: { clock?: string; wait?: string }) => void;
}) {
  return (
    <>
      <select
        aria-label="Measure wait from"
        value={clock}
        onChange={(e) => change({ clock: e.target.value })}
      >
        <option value="">Total escalation time</option>
        <option value="team">Current team wait</option>
      </select>
      <select
        aria-label={clock === 'team' ? 'Current team wait' : 'Escalation age'}
        value={wait}
        onChange={(e) => change({ wait: e.target.value })}
      >
        <option value="">Any wait</option>
        <option value="unknown">Time unavailable</option>
        {[1, 24, 48, 72].map((n) => (
          <option key={n} value={n}>
            {n}+ hours
          </option>
        ))}
      </select>
    </>
  );
}
