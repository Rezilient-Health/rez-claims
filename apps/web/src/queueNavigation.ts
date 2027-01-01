import { createContext } from 'react';
import { z } from 'zod';

// Carry filters on the history entry. Never accept a destination from navigation state.
export const QueueNavigation = createContext<{
  origin?: { workspace: string; filters: string };
  back: string;
  reviewState?: { workspace: string; filters: string } | undefined;
  claimOrigin?: { workspace: string; source: 'Operations' | 'Claims' | 'Activity' };
  returnTo?: 'Operations' | 'Claims' | 'Activity' | 'Finance' | 'alerts';
  workspace?: string;
}>({ back: '/review' });

export function queueNavigation(
  workspace: string,
  location: {
    pathname: string;
    search: string;
    state: unknown;
  },
) {
  const filters = (search: string) => {
    const params = new URLSearchParams(search);
    const kept = new URLSearchParams();
    for (const name of [
      'search',
      'age',
      'status',
      'reason',
      'owner',
      'wait',
      'clock',
      'employer',
      'team',
      'stage',
      'page',
    ]) {
      const value = params.get(name);
      if (value) kept.set(name, value);
    }
    if (!kept.size && params.has('team')) kept.set('team', '');
    return kept.toString();
  };
  const state = location.state as { workspace?: unknown; filters?: unknown; source?: unknown } | null;
  const saved = location.pathname === '/review' ? filters(location.search) :
    ['/runs', '/operations', '/activity'].includes(location.pathname) &&
    state?.workspace === workspace &&
    typeof state.filters === 'string'
      ? filters(state.filters)
      : '';
  const tab = new URLSearchParams(location.search).get('tab') || 'Overview';
  const source = location.pathname === '/operations' && tab === 'Overview' ? 'Operations' as const :
    location.pathname === '/activity' ? 'Activity' as const :
    location.pathname === '/operations' && new URLSearchParams(location.search).get('tab') === 'Claims'
      ? 'Claims' as const : undefined;
  const prior = location.pathname === '/runs' && state?.workspace === workspace ? state?.source : null;
  return {
    workspace,
    ...(source && { claimOrigin: { workspace, source } }),
    ...(prior === 'Operations' || prior === 'Claims' || prior === 'Activity' || prior === 'Finance' || prior === 'alerts'
      ? { returnTo: prior as 'Operations' | 'Claims' | 'Activity' | 'Finance' | 'alerts' } : {}),
    origin:
      location.pathname === '/review' ? { workspace, filters: filters(location.search) } : undefined,
    reviewState: saved ? { workspace, filters: saved } : undefined,
    back: saved ? '/review?' + saved : '/review',
  };
}

const DemoFilters = z.object({
  search: z.string(),
  age: z.string().default(''),
  status: z.string(),
  reason: z.string(),
  employer: z.string(),
  holdArea: z.string().default(''),
  clock: z.string().default(''),
  wait: z.string().default(''),
  page: z.int().nonnegative(),
});
export const emptyDemoFilters = {
  search: '',
  age: '',
  status: '',
  reason: '',
  employer: '',
  holdArea: '',
  clock: '',
  wait: '',
  page: 0,
};

export function demoFilters(state: unknown) {
  const parsed = DemoFilters.safeParse((state as { demoFilters?: unknown } | null)?.demoFilters);
  return parsed.success ? parsed.data : emptyDemoFilters;
}
