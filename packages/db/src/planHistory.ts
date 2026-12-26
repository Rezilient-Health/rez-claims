import { matchesDecision, PlanLine, ClaimPlanHistory, PlanImpact, PlanRecord, type Operator } from '@rez-claims/contracts';
import type { Prisma } from './generated/prisma/client.js';

// Check both directions so a partial restore cannot silently drop a response.
// Legacy evidence predates revision digests. Its event ID still has to match.
export async function requirePlanCorrespondence(tx: Prisma.TransactionClient, claims: string[]) {
  if ((await invalidPlanCorrespondence(tx, claims)).size) throw Error('INVALID_HISTORY');
}

// Batch review keeps unrelated claims available even after a partial restore.
export async function invalidPlanCorrespondence(tx: Prisma.TransactionClient, claims: string[]) {
  if (!claims.length) return new Set<string>();
  const invalid = await tx.$queryRaw<{claim:string|null; audit:string|null}[]>`
    WITH records AS (
      SELECT r AS update_row, r.plan_record->>'event' AS event
      FROM local_review_actions r
      WHERE r.claim_id=ANY(${claims}::uuid[]) AND r.plan_record IS NOT NULL
    ), events AS (
      SELECT e AS audit_row, e.id::text AS event
      FROM audit_events e
      WHERE e.entity_id=ANY(${claims}::uuid[]) AND e.entity='local_claim'
        AND starts_with(e.action,'PLAN_EVIDENCE_')
    )
    SELECT (update_row).claim_id AS claim, (audit_row).entity_id AS audit
    FROM records FULL JOIN events USING(event)
    WHERE (
      (audit_row).entity_id=(update_row).claim_id
      AND (audit_row).action='PLAN_EVIDENCE_' || ((update_row).plan_record->>'step')
      AND (audit_row).employee_id::text IS NOT DISTINCT FROM lower((update_row).plan_record->>'employee')
      AND ((audit_row).employee_id IS NULL)=((audit_row).employee_role IS NULL)
      AND CASE WHEN (update_row).audit_expected THEN
        (audit_row).review_revision=(update_row).revision AND (audit_row).at=(update_row).at
        AND (audit_row).review_digest=review_fingerprint(update_row,audit_row)
      ELSE (audit_row).review_revision IS NULL END
    ) IS NOT TRUE`;
  const affected = new Set<string>();
  for (const row of invalid) {
    if (row.claim) affected.add(row.claim);
    if (row.audit) affected.add(row.audit);
  }
  return affected;
}

// Read only evidence captured on the claim or its immutable decision snapshots.
// Today's enrollment, fee schedule and most recent comparison cannot reconstruct a past finding.
export async function planHistory(tx: Prisma.TransactionClient, claim: string, role: Operator) {
  if (!['reviewer', 'benefits', 'sandbox', 'admin'].includes(role)) throw Error('FORBIDDEN');
  await requirePlanCorrespondence(tx, [claim]);
  const record = await tx.local_claims.findUniqueOrThrow({
    where: { id: claim },
    select: {
      batch_id: true,
      updates: {
        select: { at: true, owner: true, plan_record: true, revision: true },
        orderBy: { revision: 'desc' },
      },
    },
  });
  const correspondence = record.updates.flatMap((u) => {
    if (!u.plan_record) return [];
    const { event, step, reason, clarification, reference, written, absence, ruleId } = PlanRecord.parse(u.plan_record);
    return [{
      event, step, reason, clarification, reference, written, absence, ruleId,
      team: u.owner, revision: u.revision, at: u.at.toISOString(),
    }];
  });
  // A later amendment may be in effect now. Follow only the verified request ID.
  const requests = correspondence.flatMap(r => r.step === 'VERIFY' && r.ruleId ? [r.ruleId] : []);
  const publications = requests.length ? await tx.local_plan_events.findMany({
    where: { request: { in: requests }, action: 'publish' },
    select: { id: true, request: true, version: true, line: true, at: true },
  }) : [];
  const verified = correspondence.flatMap((evidence) => {
    if (evidence.step !== 'VERIFY' || !evidence.reference) return [];
    const matches = publications.filter(p => p.request === evidence.ruleId);
    const publication = matches[0];
    if (evidence.ruleId && (matches.length !== 1 || !publication ||
        publication.at.toISOString() > evidence.at ||
        JSON.stringify(PlanLine.parse(publication.line).reference) !== JSON.stringify(evidence.reference)))
      throw Error('STALE');
    return [
      {
        event: evidence.event,
        ...(publication && { publication: {
          request: publication.request, decision: publication.id,
          version: publication.version, at: publication.at.toISOString(),
        } }),
        at: evidence.at,
        revision: evidence.revision,
        reference: evidence.reference,
        written: evidence.written,
      },
    ];
  });
  const checks = await tx.local_plan_rechecks.findMany({
    where: { claim },
    orderBy: [{ at: 'desc' }, { line_no: 'asc' }],
  });
  const decisions = await tx.local_plan_events.findMany({
    where: { id: { in: checks.map((r) => r.decision) }, action: 'publish' },
    select: { id: true, request: true, version: true, at: true, impact_snapshot: true, line:true },
  });
  const snapshots = new Map(
    decisions.map((d) => {
      const impact = PlanImpact.parse(d.impact_snapshot);
      if (!matchesDecision({...d, line:PlanLine.parse(d.line), action:'publish'}, impact)) throw Error('STALE');
      return [d.id, { impact, at: d.at.toISOString() }] as const;
    }),
  );
  const comparisons = checks.map((c) => {
    const decision = snapshots.get(c.decision);
    const impact = decision?.impact;
    const row = impact?.rows.find(
      (r) => r.claim === claim && r.revision === c.revision && r.lineNo === c.line_no,
    );
    if (
      !decision ||
      !impact ||
      !row?.date ||
      row.status !== 'held' ||
      row.batch !== record.batch_id ||
      row.service !== impact.line.service ||
      c.finding !== impact.line.reference.kind
    )
      throw Error('STALE');
    return {
      decision: c.decision,
      request: impact.target,
      at: decision.at,
      revision: c.revision,
      lineNo: c.line_no,
      version: impact.version,
      date: row.date,
      service: row.service,
      reference: impact.line.reference,
      prior: row.current,
      nextCheck: row.comparison?.nextCheck,
      priorVersion: row.currentVersion,
      ...(row.group && row.enrollment && {reviewedEnrollment:{
        group:row.group, period:row.enrollment, bound:!!row.enrollmentDigest,
      }}),
      // Linked claims may cite different replies. Only expose the governing proposal.
      proposalSource: impact.sources?.find((s) => s.event === impact.target)?.written,
      recordedCents: row.payableCents,
      linked: row.linked,
      digest: impact.digest,
    };
  });
  return ClaimPlanHistory.parse({ claim, correspondence, verified, comparisons });
}
