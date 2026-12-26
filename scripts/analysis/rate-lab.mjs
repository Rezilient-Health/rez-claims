import { ProcessingPolicy } from '@rez-claims/contracts';
import { rateReviewTask } from '@rez-claims/domain';
import { policy, library } from '../schedule-task-fixtures.mjs';
import { exampleTask, rehearse } from './guided-examples.mjs';

// Fixed, independent lab cases. The provider never receives a workspace, submission or rate.
export const rateCases = Object.freeze({
  missing: 'RATE_MISSING',
  signed: 'RATE_MISSING',
  competing: 'AMBIGUOUS_RATE',
});
export async function investigateRate(topic, provider, timeout = 65000, signal) {
  if (typeof topic !== 'string' || !Object.hasOwn(rateCases, topic)) throw Error('unknown_example');
  const decision = rateReviewTask(
    library,
    { reason: rateCases[topic] },
    ProcessingPolicy.parse({ ...policy, assistance: true }),
    {
      role: 'pricing',
      current: true,
      pending: false,
      enabled: true,
      amendment: 'TEST-ADDENDUM',
      inspected: [],
    },
  );
  if (decision.kind !== 'COMPARE') throw Error('manual_only');
  const state = {
    authorized: true,
    current: true,
    pending: false,
    enabled: true,
    inspected: false,
    facts: decision.sources.map((_, i) =>
      i === decision.sources.length - 1 ? 'interpret' : 'confirmed',
    ),
  };
  const variant = topic === 'signed' ? 'signed' : undefined;
  const result = await rehearse(
    decision.key,
    () => ({ revision: 1, state }),
    provider,
    timeout,
    variant,
    signal,
  );
  signal?.throwIfAborted();
  const sources = exampleTask(decision.key, state, variant).evidence.sources;
  const verified =
    ['HUMAN_REVIEW', 'INSUFFICIENT'].includes(result.kind) &&
    Array.isArray(result.citations) &&
    result.citations.length > 0;
  const citations = verified
    ? decision.sources.filter((label) => result.citations.includes(label))
    : [];
  return {
    kind: verified ? result.kind : 'MANUAL',
    sources,
    citations,
    action: verified ? result.action : decision.manual.action,
    gaps: result.kind === 'INSUFFICIENT' ? result.gaps : [],
  };
}
