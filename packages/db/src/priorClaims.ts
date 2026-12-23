import { isDeepStrictEqual } from 'node:util';
import { syntheticPreparer } from '@rez-claims/domain';
import { PriorComparison, priorNotes, PriorResults, type PriorSearch } from '@rez-claims/contracts';
import { Prisma } from './generated/prisma/client.js';
import { acknowledgmentIssues } from './acknowledgmentEvidence.js';
import { patientLinkIssues } from './patientLinkIssues.js';
import { originalSubmission, replayChecks, type ReplayCheck } from './originalSubmission.js';
import { duplicateChecks } from './duplicateEvidence.js';
import { identityEvidence, verifyClaimIdentity } from './remittanceEvidence.js';

type Tx = Prisma.TransactionClient;
const include = {
  ...identityEvidence,
  receipt: { select: { ...identityEvidence.receipt.select, received_at: true, size: true } },
  batch: { select: { ready: true, s3_demo: true, replay_of: true } },
} as const;
type Claim = Prisma.local_claimsGetPayload<{ include: typeof include }>;

function snapshot(row: Claim, checks: Map<string, ReplayCheck>) {
  verifyClaimIdentity(row);
  const claim = originalSubmission(row, row.batch, checks.get(row.batch_id));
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
export function eligibleForComparison(current: Pick<Claim,
  'person_id' | 'claim_state' | 'escalated' | 'owner' | 'payment_state' | 'remit_state' | 'scenario' | 'reasons'
>) {
  return !!current.person_id && current.claim_state === 'HELD' && !current.escalated &&
    (!current.owner || current.owner === 'REVIEWER') &&
    current.payment_state === 'NONE' && current.remit_state === 'NONE' &&
    ((current.scenario === 'zero-pay' && current.reasons.includes('ZERO_PAY_REVIEW')) ||
      (current.scenario === 'possible-duplicate' && current.reasons.includes('POTENTIAL_DUPLICATE')));
}

export async function priorClaims(tx: Tx, query: PriorSearch, confirmId?: string, reassesses?: number) {
  const current = await tx.local_claims.findUniqueOrThrow({ where: { id: query.id }, include });
  if (!eligibleForComparison(current)) throw Error('STALE');
  const source = snapshot(current, await replayChecks(tx, [current.batch_id]));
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
  if (reassesses !== undefined) {
    if (!confirmId) throw Error('STALE');
    const history = await checkedUpdates(tx, [current.id]);
    const previous = history.find((u) => u.revision === reassesses);
    if (!previous || previous.comparisonStatus !== 'HISTORICAL' || previous.reassessedBy ||
        history.some((u) => u.comparisonStatus === 'UNVERIFIED') ||
        PriorComparison.parse(previous.comparison).prior.id !== confirmId)
      throw Error('STALE');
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
      AND (${reassesses !== undefined} OR (NOT EXISTS (SELECT 1 FROM local_comparison_audit p
        WHERE p.claim_id=${current.id}::uuid AND p.prior_id=c.id)
      AND NOT EXISTS (SELECT 1 FROM local_review_actions a WHERE a.claim_id=${current.id}::uuid
        AND a.comparison->'prior'->>'id'=c.id::text)))
      AND (strpos(c.id::text,${term})>0 OR strpos(lower(c.canonical->>'claimReference'),${term})>0)
      ${confirmId ? Prisma.sql`AND c.id=${confirmId}::uuid` : Prisma.empty}
    ORDER BY (c.id=${original}::uuid) DESC,f.received_at DESC,c.id LIMIT 11
    ${confirmId ? Prisma.sql`FOR SHARE OF c,f` : Prisma.empty}`;
  const prior = await tx.local_claims.findMany({
    where: { id: { in: matches.slice(0, 10).map((m) => m.id) } }, include,
  });
  // The prior may belong to another run. Never trust either half of the
  // comparison solely because the archived 837 is unchanged.
  const issues = await acknowledgmentIssues(tx, undefined, [current.id, ...prior.map(row => row.id)]);
  if (issues.has(current.id) || (issues.size && prior.every(row => issues.has(row.id))))
    throw Error('STALE');
  const checks = await replayChecks(tx, [...new Set(prior.map(r => r.batch_id))]);
  const candidates = matches.slice(0, 10).filter(m => !issues.has(m.id)).map(({ id }) => {
    const row = prior.find((entry) => entry.id === id);
    if (!row || row.person_id !== current.person_id) throw Error('STALE');
    const item = snapshot(row, checks);
    if (item.payer !== source.payer) throw Error('STALE');
    return item;
  });
  return PriorResults.parse({ current: source, candidates, more: matches.length > 10,
    ...(issues.size && { withheld: true }) });
}

const proof = {
  event: true,
  review: { include: { claim: { include } } },
  prior: { include },
} as const;
type Proof = Prisma.local_comparison_auditGetPayload<{ include: typeof proof }>;
const unverified = { comparisonStatus: 'UNVERIFIED' } as const;

function checkComparison(link: Proof, checks: Map<string, ReplayCheck>) {
  const { review, event, prior, confirmed_at, employee_id, action } = link;
  const current = review.claim;
  const parsed = PriorComparison.safeParse(link.evidence);
  if (!parsed.success) return unverified;
  const comparison = parsed.data;
  if (!isDeepStrictEqual(review.comparison, comparison) ||
      review.action !== action || review.actor_id !== syntheticPreparer ||
      review.owner !== 'REVIEWER' || review.acting_role !== 'REVIEWER' ||
      review.note !== priorNotes[comparison.finding] ||
      review.at.getTime() !== confirmed_at.getTime() ||
      event.at.getTime() !== confirmed_at.getTime() ||
      event.actor !== 'simulated reviewer' || event.action !== 'REVIEW_' + action ||
      event.entity !== 'local_claim' || event.entity_id !== current.id ||
      event.employee_id !== employee_id || event.employee_role !== (employee_id ? 'reviewer' : null) ||
      !current.person_id || current.person_id !== prior.person_id ||
      current.batch.s3_demo !== prior.batch.s3_demo ||
      comparison.current.version + 1 !== review.revision ||
      current.version < review.revision || prior.version < comparison.prior.version)
    return unverified;

  // An ordinary later decision can change status, but never the underlying 837.
  let historical = false;
  for (const [row, saved] of [[current, comparison.current], [prior, comparison.prior]] as const) {
    let fresh;
    try {
      fresh = snapshot(row, checks);
    } catch {
      return unverified;
    }
    const { version, payment, state } = saved;
    if (!isDeepStrictEqual({ ...fresh, version, payment, state }, saved)) return unverified;
    if (payment !== fresh.payment || state !== fresh.state) {
      if (fresh.version === (row === current ? review.revision : version)) return unverified;
      historical = true;
    }
  }
  return { comparison,
    ...(historical ? { latestPrior: {
      state: prior.claim_state, payment: prior.payment_state, version: prior.version,
    } } : {}),
    comparisonStatus: historical ? 'HISTORICAL' as const : 'VERIFIED' as const };
}

export async function checkedComparisons(tx: Tx, where: Prisma.local_comparison_auditWhereInput) {
  const links = await tx.local_comparison_audit.findMany({ where, include: proof });
  const batches = new Set(links.flatMap(l => [l.review.claim.batch_id, l.prior.batch_id]));
  const checks = batches.size ? await replayChecks(tx, [...batches]) : new Map<string, ReplayCheck>();
  const ids = new Set(links.flatMap(link => [link.claim_id, link.prior_id]));
  const issues = await acknowledgmentIssues(tx, undefined, [...ids]);
  return links.map((link) => ({
    event: link.event_id, claim: link.claim_id, revision: link.revision,
    result: issues.has(link.claim_id) || issues.has(link.prior_id)
      ? unverified : checkComparison(link, checks),
  }));
}

function successors(links: Awaited<ReturnType<typeof checkedComparisons>>) {
  const next = new Map<string, number>();
  for (const { claim, revision, result } of links) {
    if ('comparison' in result && result.comparison.reassesses)
      next.set(claim + '/' + result.comparison.reassesses, revision);
  }
  return next;
}

export async function comparisonQueue(tx: Tx, batch?: string) {
  const claim = { ...(batch ? { batch_id: batch } : {}), batch: { ready: true } };
  const links = await checkedComparisons(tx, { review: { claim } });
  // Older comparison notes lack the signed audit link. Never infer a match by time.
  const unsigned = await tx.local_review_actions.findMany({
    where: { claim, comparison_link: null, comparison: { not: Prisma.DbNull } },
    select: { claim_id: true },
  });
  const ids = new Set(unsigned.map((row) => row.claim_id));
  for (const link of links)
    if (link.result.comparisonStatus === 'UNVERIFIED') ids.add(link.claim);
  const pending = new Set<string>();
  const next = successors(links);
  for (const { claim, revision, result } of links)
    if (result.comparisonStatus === 'HISTORICAL' && !ids.has(claim) && !next.has(claim + '/' + revision))
      pending.add(claim);
  return { disputes: ids, pending };
}

export async function checkedUpdates(tx: Tx, claims: string[]) {
  const where = { claim_id: { in: claims } };
  const updates = await tx.local_review_actions.findMany({
    where, orderBy: { revision: 'asc' },
    include: { confirmation: { select: {
      statement: true, event_id: true,
      event: { select: { employee_id: true, employee_role: true } },
    } } },
  });
  const links = await checkedComparisons(tx, where);
  const byRevision = new Map(links.map((l) => [l.claim + '/' + l.revision, l.result]));
  const next = successors(links);
  return updates.map<(typeof updates)[number] & {
    comparisonStatus?: 'UNVERIFIED' | 'HISTORICAL' | 'VERIFIED';
    reassessedBy?: number;
    latestPrior?: { state: string; payment: string; version: number };
  }>((u) => {
    const result = byRevision.get(u.claim_id + '/' + u.revision);
    if (!result && u.comparison === null) return u;
    if (!result || !('comparison' in result))
      return { ...u, ...unverified, comparison: null, note: 'Prior comparison could not be verified.' };
    const successor = next.get(u.claim_id + '/' + u.revision);
    return { ...u, ...result, ...(successor ? { reassessedBy: successor } : {}) };
  });
}
