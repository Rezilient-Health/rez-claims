import { requirePlanCorrespondence } from './planHistory.js';
import { isDeepStrictEqual } from 'node:util';
import { balancedReview, planReferenceCheck, pricingDigest, sameEnrollment } from './planImpact.js';
import { CanonicalClaim, LocalReview, type PlanEvent, type PlanImpact } from '@rez-claims/contracts';
import { resolvePlan, type Enrollment } from '@rez-claims/domain';
import type { Prisma } from './generated/prisma/client.js';

type HeldClaim = {
  id: string;
  person_id: string | null;
  batch_id: string;
  version: number;
  canonical: unknown;
  review: unknown;
};

// Inside publication only. Findings are evidence for the owner, never adjudication.
export async function recheckHeldLines(
  tx: Prisma.TransactionClient,
  lib: { events: PlanEvent[]; coverage: Enrollment[] },
  snapshot: PlanImpact,
  decision: string,
) {
  const held = snapshot.rows.filter((r) => r.status === 'held');
  if (!held.length) return;
  const published = lib.events.find((e) => e.id === decision);
  if (
    published?.action !== 'publish' ||
    published.request !== snapshot.target ||
    published.version !== snapshot.version
  )
    throw Error('STALE');

  const ids = [...new Set(held.map((r) => r.claim))];
  // Lock in stable order so a concurrent release cannot race a finding.
  const eligible = await tx.$queryRaw<HeldClaim[]>`
    SELECT id, person_id, batch_id, version, canonical, review
    FROM local_claims
    WHERE id = ANY(${ids}::uuid[])
      AND claim_state = 'HELD' AND payment_state = 'NONE' AND remit_state = 'NONE'
    ORDER BY id FOR UPDATE`;
  await requirePlanCorrespondence(tx, ids);
  const verified = await planReferenceCheck(tx, eligible.map(c => c.batch_id));
  const claims = new Map(
    eligible.map((c) => {
      const parsed = CanonicalClaim.safeParse(c.canonical).data;
      const review = LocalReview.safeParse(c.review).data;
      if (!parsed || !review || !verified(c.batch_id, review) || !balancedReview(parsed, review)) throw Error('STALE');
      return [c.id, { ...c, parsed, pricing: pricingDigest(parsed, review) }] as const;
    }),
  );
  const data = held.map((row) => {
    const claim = claims.get(row.claim);
    const line = claim?.parsed?.lines.find((l) => l.lineNo === row.lineNo);
    if (
      !claim ||
      claim.version !== row.revision ||
      claim.pricing !== row.pricingDigest ||
      !row.date || !sameEnrollment(row.claim,row.enrollmentDigest, lib.coverage, claim.person_id,
        claim.parsed.syntheticParties?.groupNumber, row.date, published.at) ||
      claim.batch_id !== row.batch ||
      !line?.code ||
      line.code !== row.service ||
      line.serviceDate !== row.date
    )
      throw Error('STALE');
    const result = resolvePlan(lib.events, lib.coverage, {
      personId: claim.person_id,
      submittedGroup: claim.parsed?.syntheticParties?.groupNumber,
      date: line.serviceDate,
      service: line.code,
      asOf: published.at,
    });
    if (
      result.status !== 'Matched' ||
      result.request !== snapshot.target ||
      result.version !== snapshot.version ||
      result.group !== row.group ||
      result.plan !== row.plan ||
      !isDeepStrictEqual(result.reference, snapshot.line.reference)
    )
      throw Error('STALE');
    return {
      decision,
      claim: claim.id,
      revision: claim.version,
      line_no: line.lineNo,
      finding: result.reference.kind,
    };
  });
  // This decision is new. A duplicate or short write must roll back the decision too.
  const saved = await tx.local_plan_rechecks.createMany({ data });
  if (saved.count !== data.length) throw Error('STALE');
}
