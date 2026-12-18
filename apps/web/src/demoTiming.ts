import { paymentHold } from './paymentHold.js';
import { demoResolution, type Claim } from '@rez-claims/contracts';

// Only actions within the current uninterrupted hold can establish these times.
export function demoTiming(c: Claim) {
  const last = c.history.at(-1);
  const missing = { owner: null, escalatedAt: null, teamSince: null };
  if (c.status !== 'Escalated' || !last) return missing;
  const sameTeam = (owner: string, at?: string) => ({ owner, escalatedAt: at, teamSince: at });
  switch (c.stage) {
    case 'receipt':
      return last.action === 'Escalate' ? sameTeam('Reviewer', last.at) : missing;
    case 'held': {
      const issue = demoResolution(c);
      if (issue) {
        const start = [...c.history]
          .reverse()
          .find((e) => e.action === 'Check eligibility' || e.action === 'Price claim');
        return sameTeam(issue.team, start?.at);
      }
      if (last.action === 'Compare 837 and registry')
        return sameTeam('Operations', c.history.at(-2)?.at);
      if (last.action === 'Simulate patient mismatch') return sameTeam('Operations', last.at);
      if (last.action === 'Simulate missing 837' || last.action === 'Restore earlier 837') {
        const start = [...c.history]
          .reverse()
          .find((e) => e.action !== 'Simulate missing 837' && e.action !== 'Restore earlier 837');
        return {
          owner: last.action === 'Simulate missing 837' ? 'Operations' : 'Claims specialist',
          escalatedAt: start?.action === 'Escalate review' ? start.at : null,
          teamSince: last.at,
        };
      }
      return sameTeam('Claims specialist', last.at);
    }
    case 'rejected':
    case 'quarantine':
      return sameTeam('Operations', last.at);
    default: {
      const hold = paymentHold(c);
      if (!hold) return missing;
      // A second action on the same hold keeps its age. Only a handoff resets team wait.
      let escalatedAt, teamSince;
      for (const event of c.history) {
        const step = event.transition;
        if (step?.run !== c.run) continue;
        const current = paymentHold({ status: step.status, stage: step.after });
        const previous = paymentHold({ status: step.previousStatus, stage: step.before });
        if (!current) {
          escalatedAt = teamSince = undefined;
          continue;
        }
        if (!previous) escalatedAt = event.at;
        if (previous?.team !== current.team) teamSince = event.at;
      }
      return { owner: hold.team, escalatedAt, teamSince };
    }
  }
}
