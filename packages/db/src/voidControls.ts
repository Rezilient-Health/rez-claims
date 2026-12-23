import type { ManagedSettings, ProcessingPolicy } from '@rez-claims/contracts';
import type { Prisma } from './generated/prisma/client.js';
import { testCorrectionEnvelope } from './testCorrectionEnvelope.js';
import { digest } from './scheduleWorkspace.js';

type Prior = NonNullable<ManagedSettings['receipts'][number]['prior']>;

export function voidKeys(policy: ProcessingPolicy, prior: Prior) {
  const correction = prior.correction;
  if (!correction) throw Error('UNVERIFIED_VOID_HISTORY');
  const control = testCorrectionEnvelope(correction.document)[0]?.[13];
  if (!control || !prior.trace || !correction.trace || prior.trace === correction.trace)
    throw Error('UNVERIFIED_VOID_HISTORY');
  const key = (kind: string, value: string) =>
    digest([policy.organization, policy.group, kind, value]);
  return [key('trace', prior.trace), key('trace', correction.trace), key('control', control)];
}

// A reversal and a staged replacement share one employer-scoped namespace.
// The caller holds the group lock. A conflicting insert rolls back the offset.
export async function reserveVoidControls(
  tx: Prisma.TransactionClient,
  policy: ProcessingPolicy,
  prior: Prior,
  reversal: string,
  stage: boolean,
) {
  const keys = voidKeys(policy, prior);
  const owned = await tx.local_correction_controls.findMany({
    where: { OR: [{ reversal_id: reversal }, { scope_key: { in: keys } }] },
  });
  if (owned.some(r => r.reversal_id !== reversal || !keys.includes(r.scope_key)))
    throw Error('REVIEW_NOT_ALLOWED');
  const pending = keys.filter(k => !owned.some(r => r.scope_key === k));
  // Legacy offsets already own the two traces. Acquire their ISA13 at staging.
  if (stage && pending.some(k => k !== keys[2])) throw Error('UNVERIFIED_VOID_HISTORY');
  if (pending.length)
    await tx.local_correction_controls.createMany({
      data: pending.map(scope_key => ({ reversal_id: reversal, scope_key })),
    });
}
