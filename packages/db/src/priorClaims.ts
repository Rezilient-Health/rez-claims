import { PriorResults, type PriorSearch } from '@rez-claims/contracts';
import { Prisma } from './generated/prisma/client.js';
import { acknowledgmentIssues } from './acknowledgmentEvidence.js';
import { patientLinkIssues } from './patientLinkIssues.js';
import { duplicateChecks, verifiedSubmission } from './duplicateEvidence.js';
import { identityEvidence, verifyClaimIdentity } from './remittanceEvidence.js';

type Tx = Prisma.TransactionClient;
const include = {
  ...identityEvidence,
  receipt: { select: { ...identityEvidence.receipt.select, received_at: true } },
  batch: { select: { ready: true, s3_demo: true } },
} as const;
type Claim = Prisma.local_claimsGetPayload<{ include: typeof include }>;

function snapshot(row: Claim) {
  verifyClaimIdentity(row);
  const claim = verifiedSubmission(row, row.batch.s3_demo);
  if (!claim || !row.batch.ready) throw Error('STALE');
  return {
    id: row.id, batch: row.batch_id, receipt: row.receipt_id,
    received: row.receipt.received_at.toISOString(), version: row.version,
    state: row.claim_state, payment: row.payment_state,
    reference: claim.claimReference, provider: claim.billingNpi, payer: claim.payerId,
    billed: claim.billedCents, source: claim.source.sha256,
    services: claim.lines.map((line) => [
      line.serviceDate, line.code ?? line.revenueCode, ...line.modifiers, '× ' + line.units,
      '$' + (line.billedCents / 100).toFixed(2),
    ].join(' · ')),
  };
}

// The synthetic registry has one namespace. A future tenant boundary must come
// from verified enrollment and access grants, never the submitted payer alone.
export async function priorClaims(tx: Tx, query: PriorSearch, confirmId?: string) {
  const current = await tx.local_claims.findUniqueOrThrow({ where: { id: query.id }, include });
  if (!current.person_id || current.claim_state !== 'HELD' || current.escalated ||
      (current.owner && current.owner !== 'REVIEWER') ||
      current.payment_state !== 'NONE' || current.remit_state !== 'NONE' ||
      !((current.scenario === 'zero-pay' && current.reasons.includes('ZERO_PAY_REVIEW')) ||
        (current.scenario === 'possible-duplicate' && current.reasons.includes('POTENTIAL_DUPLICATE'))))
    throw Error('STALE');
  const source = snapshot(current);
  // Same-run files can arrive together or out of order. Only the existing
  // verified intake link establishes the original inside this run.
  let original: string | null = null;
  if (current.scenario === 'possible-duplicate') {
    const batches = [current.batch_id];
    const checks = await duplicateChecks(tx, await patientLinkIssues(tx, batches),
      await acknowledgmentIssues(tx, batches), batches);
    original = checks.links.get(current.id) ?? null;
    if (!original) throw Error('STALE');
  }
  const term = query.search.toLowerCase();
  const matches = await tx.$queryRaw<{ id: string }[]>`
    SELECT c.id FROM local_claims c
    JOIN inbound_files f ON c.receipt_id=f.receipt_id
    JOIN local_batches b ON b.id=c.batch_id
    WHERE c.person_id=${current.person_id}::uuid AND b.ready
      AND b.s3_demo=${current.batch.s3_demo} AND c.id<>${current.id}::uuid
      AND (c.id=${original}::uuid OR (c.batch_id<>${current.batch_id}::uuid
        AND f.received_at < ${current.receipt.received_at}))
      AND NOT EXISTS (SELECT 1 FROM local_review_actions a WHERE a.claim_id=${current.id}::uuid
        AND a.comparison->'prior'->>'id'=c.id::text)
      AND (strpos(c.id::text,${term})>0 OR strpos(lower(c.canonical->>'claimReference'),${term})>0)
      ${confirmId ? Prisma.sql`AND c.id=${confirmId}::uuid` : Prisma.empty}
    ORDER BY (c.id=${original}::uuid) DESC,f.received_at DESC,c.id LIMIT 11
    ${confirmId ? Prisma.sql`FOR SHARE OF c,f` : Prisma.empty}`;
  const prior = await tx.local_claims.findMany({
    where: { id: { in: matches.slice(0, 10).map((m) => m.id) } }, include,
  });
  const candidates = matches.slice(0, 10).map(({ id }) => {
    const row = prior.find((entry) => entry.id === id);
    if (!row || row.person_id !== current.person_id) throw Error('STALE');
    const item = snapshot(row);
    if (item.payer !== source.payer) throw Error('STALE');
    return item;
  });
  return PriorResults.parse({ current: source, candidates, more: matches.length > 10 });
}
