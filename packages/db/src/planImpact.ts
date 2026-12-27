import { issueLookup } from './localReference.js';
import { invalidPlanCorrespondence } from './planHistory.js';
import { patientLinkIssues } from './patientLinkIssues.js';
import { createHash } from 'node:crypto';
import {
  CanonicalClaim,
  LocalReview,
  PlanImpact,
  PlanRecord,
  planSummary,
  planRequests,
  ruleTypes,
  samePlan,
  type PlanImpactRow,
  type PlanEvent,
} from '@rez-claims/contracts';
import { inconsistentPublications, resolvePlan, type Enrollment } from '@rez-claims/domain';
import { isDeepStrictEqual } from 'node:util';
import { Prisma } from './generated/prisma/client.js';

type Library = { events: PlanEvent[]; coverage: Enrollment[] };

// Pin the enrolled person and the specific dated enrollment without projecting a patient ID.
function enrollmentDigest(claim: string, entry: Enrollment, submittedGroup: string | undefined) {
  return createHash('sha256').update(JSON.stringify([
    claim, entry.personId, entry.group, entry.plan, entry.start, entry.end, entry.recordedAt,
    submittedGroup ?? null,
  ])).digest('hex');
}

export function sameEnrollment(claim: string, digest: string | undefined, coverage: Enrollment[],
  personId: string | null, group: string | undefined, date: string, asOf: string) {
  if (!digest || !personId) return false;
  const active = coverage.filter(e=>e.personId===personId && e.start<=date && date<=e.end &&
    Date.parse(e.recordedAt)<=Date.parse(asOf));
  return active.length === 1 && enrollmentDigest(claim,active[0]!,group) === digest;
}

// Both inputs are schema-normalized so JSONB key order cannot change the result.
export function serviceDigest(
  service: CanonicalClaim['lines'][number], review: LocalReview, index: number,
) {
  return createHash('sha256').update(JSON.stringify([
    service, review.lines[index], review.schedule, review.roster, review.eligible,
  ])).digest('hex');
}

export async function planReferenceCheck(tx: Prisma.TransactionClient, batchIds: string[]) {
  const batches = await tx.local_batches.findMany({
    where: { id: { in: [...new Set(batchIds)] } },
    select: { id: true, reference_version: true },
  });
  const versions = new Map(batches.map(b => [b.id, b.reference_version]));
  const lookup = await issueLookup(tx, [...versions.values()]);
  return (batch: string, review: LocalReview) =>
    versions.has(batch) && !lookup(versions.get(batch) ?? null, review, false, false).referenceIssues?.length;
}

// A matched service alone cannot establish a payable when another line or
// the aggregate contradicts it. Keep zero distinct from missing amounts.
export function balancedReview(
  claim: Pick<CanonicalClaim, 'lines' | 'billedCents'>,
  review: LocalReview,
) {
  if (review.lines.length !== claim.lines.length || review.total === null) return false;
  let billed = 0;
  let paid = 0;
  for (const [index, service] of claim.lines.entries()) {
    const price = review.lines[index]!;
    if (
      price.code !== service.code ||
      price.serviceDate !== service.serviceDate ||
      price.billed !== service.billedCents ||
      price.units !== service.units ||
      price.paid === null ||
      price.adjustment !== price.billed - price.paid ||
      !isDeepStrictEqual(price.modifiers ?? [], service.modifiers)
    ) return false;
    billed += price.billed;
    paid += price.paid;
  }
  return billed === claim.billedCents && paid === review.total;
}

// Bind even an otherwise balanced change to a different service. Old decisions
// retain their original line-only evidence and are never rewritten.
export function pricingDigest(
  claim: Pick<CanonicalClaim, 'lines' | 'billedCents'>,
  review: LocalReview,
) {
  return createHash('sha256').update(JSON.stringify([
    claim.billedCents, claim.lines, review,
  ])).digest('hex');
}

// Call from the preview snapshot or from within the serializable decision transaction.
// A provision describes evidence requirements, never a replacement payable amount.
export async function impact(tx: Prisma.TransactionClient, lib: Library, target: string) {
  const requests = planRequests(lib.events);
  const draft = requests.find((r) => r.id === target);
  if (!draft || draft.decision) throw Error('STALE');
  const { line, version } = draft;
  const rule = line.reference;
  const links = new Map(draft.links.map((l) => [l.claim!, l.revision]));
  const conflicts: string[] = [];
  const sources = [draft, ...draft.links.filter((link) => link.id !== draft.id)]
    .sort((a, b) => a.id.localeCompare(b.id))
    .flatMap((entry) => {
      if (!entry.written || entry.written.received > entry.at.slice(0, 10)) {
        conflicts.push('Missing dated source for request event ' + entry.id.slice(0, 8));
        return [];
      }
      return [{ event: entry.id, claim: entry.claim, written: entry.written,
        ...(entry.confirmed_base != null && {confirmedBase:entry.confirmed_base}) }];
    });
  const rows: PlanImpactRow[] = [];
  const asOf = new Date().toISOString();
  if (inconsistentPublications(lib.events, asOf).some(other =>
    samePlan(line, other) && other.reference.start <= rule.end && rule.start <= other.reference.end))
    conflicts.push('Benefits must reconcile a publication with its original proposal before approval.');
  for (const prior of requests) {
    if (prior.id === target || prior.decision?.action === 'reject' || !samePlan(line, prior.line))
      continue;
    const ref = prior.line.reference;
    if (ref.start > rule.end || ref.end < rule.start) continue;
    if (!prior.decision || ref.start !== rule.start || ref.end !== rule.end)
      conflicts.push('Overlapping provision in version ' + prior.version);
    else if (
      JSON.stringify(ref) === JSON.stringify(rule) &&
      !requests.some(
        (r) =>
          r.decision?.action === 'publish' &&
          samePlan(line, r.line) &&
          r.version > prior.version &&
          r.line.reference.start === rule.start &&
          r.line.reference.end === rule.end,
      )
    )
      conflicts.push('Identical provision already published in version ' + prior.version);
  }

  const claims = await tx.local_claims.findMany({
    where: {
      OR: [
        { id: { in: [...links.keys()] } },
        {
          canonical: {
            path: ['lines'],
            array_contains: [{ code: line.service }],
          },
        },
      ],
    },
    select: {
      id: true,
      batch_id: true,
      person_id: true,
      version: true,
      canonical: true,
      review: true,
      claim_state: true,
      payment_state: true,
      remit_state: true,
      updates: {
        where: { plan_record: { not: Prisma.DbNull } },
        orderBy: { revision: 'desc' },
        take: 1,
        select: { plan_record: true },
      },
      events: {
        where: { action: 'PAYMENT_RETURNED' },
        select: { id: true, revision: true, amount: true, evidence_ref: true },
      },
    },
    orderBy: { id: 'asc' },
  });
  const invalidLinks = await patientLinkIssues(tx,[...new Set(claims.map(c=>c.batch_id))]);
  const verified = await planReferenceCheck(tx, claims.map(c => c.batch_id));
  const damaged = await invalidPlanCorrespondence(tx, claims.map(c => c.id));
  const evidence: unknown[] = [];
  for (const c of claims) {
    const linked = links.has(c.id);
    const bankReturn = c.events[0];
    const financial = {
      claim: c.claim_state,
      remit: c.remit_state,
      returned: !!bankReturn,
    };
    const base = {
      claim: c.id,
      batch: c.batch_id,
      revision: c.version,
      linked,
    };
    if (linked && links.get(c.id) !== c.version)
      conflicts.push('Linked claim revision changed · ' + c.id.slice(0, 8));
    const unverified = invalidLinks.has(c.id);
    const canonical = unverified ? undefined : CanonicalClaim.safeParse(c.canonical).data;
    if (!canonical || !canonical.lines.some((l) => l.code === line.service)) {
      rows.push({
        ...base,
        date: null,
        service: null,
        status: 'unresolved',
        reason: unverified ? 'Patient link needs verification' : 'Service evidence unavailable',
        payableCents: null,
        comparison: {
          afterCents: null,
          payment: c.payment_state,
          financial,
          nextCheck: unverified ? 'Operations must verify the patient link and original submission before comparison.' : 'Retrieve the service line before comparison.',
        },
      });
      if (linked) conflicts.push((unverified ? 'Linked patient unavailable · ' : 'Linked service unavailable · ') + c.id.slice(0, 8));
      continue;
    }
    const review = LocalReview.safeParse(c.review).data;
    const balanced = review && balancedReview(canonical, review);
    const pricing = review && pricingDigest(canonical, review);
    for (const [index, service] of canonical.lines.entries()) {
      if (service.code !== line.service) continue;
      const date = service.serviceDate;
      const current = resolvePlan(lib.events, lib.coverage, {
        personId: c.person_id,
        submittedGroup: canonical.syntheticParties?.groupNumber,
        service: line.service,
        date,
        asOf,
      });
      const enrollment = lib.coverage.filter(
        (e) =>
          e.personId === c.person_id &&
          e.start <= date &&
          date <= e.end &&
          Date.parse(e.recordedAt) <= Date.parse(asOf),
      );
      const active = enrollment.length === 1 ? enrollment[0] : undefined;
      const priced = review?.lines[index];
      const row: PlanImpactRow = {
        ...base,
        lineNo: service.lineNo,
        pricingDigest: pricing,
        serviceDigest: review ? serviceDigest(service, review, index) : undefined,
        date,
        service: service.code,
        group: current.group,
        plan: current.plan,
        enrollment: active && active.start + ' to ' + active.end,
        current: current.reference,
        currentVersion: current.version,
        payableCents: balanced && priced ? priced.paid : null,
        status: 'excluded',
        reason: 'Outside the proposed effective dates',
      };
      let referenceIssue = false;
      if (date >= rule.start && date <= rule.end) {
        if (!active || current.status === 'Group conflict') {
          row.status = 'unresolved';
          row.reason = current.status;
        } else if (active.group !== line.group || active.plan !== rule.plan) {
          row.reason = 'Different employer group or plan';
        } else if (current.publicationMismatch) {
          row.status = 'unresolved';
          row.reason = 'Publication does not match the original proposal';
        } else if (c.claim_state === 'REJECTED') {
          row.reason = 'Rejected at intake';
        } else if (
          bankReturn ||
          c.claim_state === 'APPROVED' ||
          c.payment_state !== 'NONE' ||
          c.remit_state !== 'NONE'
        ) {
          row.status = 'historical';
          row.reason = bankReturn
            ? 'Bank return recorded after settlement.'
            : 'Approved, payment started or remitted. Review separately.';
        } else if (damaged.has(c.id)) {
          row.status = 'unresolved';
          row.payableCents = null;
          row.reason = 'Plan correspondence needs verification';
        } else if (review && !verified(c.batch_id, review)) {
          row.status = 'unresolved';
          row.payableCents = null;
          referenceIssue = true;
          row.reason = 'Fee schedule or roster no longer matches the claim';
        } else if (row.payableCents === null) {
          row.status = 'unresolved';
          row.reason = 'Missing or inconsistent service pricing';
        } else if (c.claim_state === 'HELD') {
          row.status = 'held';
          row.enrollmentDigest = enrollmentDigest(c.id,active,canonical.syntheticParties?.groupNumber);
          row.reason = linked
            ? 'Linked hold matches the proposed provision'
            : 'Additional hold matches the proposed provision';
        } else {
          row.status = 'other';
          row.reason = 'Matching service in progress';
        }
      }
      if (linked && row.status !== 'held')
        conflicts.push('Linked claim no longer matches a hold · ' + c.id.slice(0, 8));
      row.comparison = {
        afterCents: row.payableCents,
        payment: c.payment_state,
        financial,
        nextCheck:
          row.status === 'historical'
            ? bankReturn
              ? 'Finance must review the return against the original payment and 835. Do not reissue funds.'
              : 'Keep the original result. Any correction needs separate authorization.'
            : row.status === 'excluded'
              ? 'No change applies to this line.'
              : row.status === 'unresolved'
                ? !active || current.status === 'Group conflict'
                  ? 'Resolve enrollment before applying the provision.'
                  : 'Verify the dated lines, rates, adjustments and claim totals before rechecking.'
                : (row.payableCents === null ? 'Verify the dated line and rate first. ' : '') +
                  ruleTypes[rule.kind][1],
      };
      if (row.status === 'unresolved' && active && current.status !== 'Group conflict' &&
          (current.publicationMismatch || damaged.has(c.id)))
        row.comparison.nextCheck = 'Benefits and Admin must reconcile plan records with the audit trail. Keep the hold.';
      if (referenceIssue)
        row.comparison.nextCheck = 'Verify the dated fee schedule and roster with Finance and Benefits before rechecking.';
      // Claim-specific evidence never replaces the published provision. Only compare
      // a verified response on its own in-scope single-line hold.
      if (!linked && row.status === 'held' && canonical.lines.length === 1) {
        const record = PlanRecord.safeParse(c.updates[0]?.plan_record).data;
        const prior = record?.reference;
        if (record?.step === 'VERIFY' && record.written && prior && prior.plan === rule.plan &&
            prior.start <= date && date <= prior.end && !isDeepStrictEqual(prior, rule)) {
          row.reason = 'Verified claim provision differs from the proposal';
          row.comparison.nextCheck = 'Benefits must reconcile the verified provision before disposition. ' +
            'Keep the hold. Verified on claim · ' + planSummary(prior);
        }
      }
      rows.push(row);
      if (linked || row.status !== 'excluded')
        evidence.push([
          c.id,
          c.person_id,
          ...(canonical.syntheticParties ? [canonical.syntheticParties.groupNumber] : []),
          c.claim_state,
          c.payment_state,
          c.remit_state,
          bankReturn && [bankReturn.id, bankReturn.revision, bankReturn.amount, bankReturn.evidence_ref],
          service,
          canonical.billedCents,
          review?.total,
          review?.schedule,
          priced,
          enrollment.map((e) => [e.group, e.plan, e.start, e.end, e.recordedAt]),
        ]);
    }
  }
  for (const id of links.keys())
    if (!claims.some((c) => c.id === id))
      conflicts.push('Missing linked claim · ' + id.slice(0, 8));
  // Bind the complete displayed snapshot without binding the time of the read.
  const digest = createHash('sha256')
    .update(
      JSON.stringify({
        target,
        version,
        line,
        conflicts,
        sources,
        evidence,
        rows,
      }),
    )
    .digest('hex');
  return PlanImpact.parse({ target, version, line, rows, conflicts, sources, digest });
}
