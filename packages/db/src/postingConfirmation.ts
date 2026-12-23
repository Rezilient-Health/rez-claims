import { isDeepStrictEqual } from 'node:util';
import { Adjustment, type ProcessingPolicy } from '@rez-claims/contracts';
import type { activeDispute } from './dispute.js';
import { digest } from './scheduleWorkspace.js';

// Only a new, independently verified posting can satisfy the authorized difference.
// Never reuse that authorization for a residual payment or recovery.
export function postingCandidate(
  current: Awaited<ReturnType<typeof activeDispute>> | undefined,
  now: Adjustment | undefined,
  policy: ProcessingPolicy,
  scheduleHash: string,
) {
  const auth = current?.dispute_events.at(-1);
  if (
    !policy.postingConfirmation ||
    !policy.adjustmentReview ||
    !now ||
    auth?.decision !== 'AUTHORIZE' ||
    auth.task.policy_hash !== digest(policy)
  )
    return;
  const prior = Adjustment.safeParse(auth.adjustment).data;
  const saved = auth.task.evidence as {
    scheduleHash?: string;
    exposure?: { adjustment?: unknown };
  };
  if (
    !prior ||
    prior.kind !== 'CORRECT_POSTING' ||
    saved.scheduleHash !== scheduleHash ||
    !isDeepStrictEqual(prior, saved.exposure?.adjustment) ||
    auth.authorization_key !== digest([policy.organization, policy.group, now.original]) ||
    prior.original !== now.original ||
    prior.trace !== now.trace ||
    prior.contract !== now.contract ||
    prior.expected !== now.expected ||
    !isDeepStrictEqual(prior.entries, now.entries) ||
    prior.posting === now.posting ||
    prior.posted === prior.remitted ||
    prior.amount !== Math.abs(prior.posted - prior.remitted) ||
    prior.paid !== prior.remitted ||
    prior.paid !== now.paid ||
    now.paid !== now.remitted ||
    now.remitted !== now.posted
  )
    return;
  return auth.request_id;
}
