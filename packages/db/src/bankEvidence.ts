import { reservationAudit, sandboxSigner } from './reservationAudit.js';
import { reviewStatements } from '@rez-claims/contracts';
import { syntheticApprover } from '@rez-claims/domain';
import { Prisma } from './generated/prisma/client.js';

// Runs have separate row locks. Serialize the same bank UUID across runs and
// event columns, then read committed postings in a separate statement.
export async function lockBankReference(tx: Prisma.TransactionClient, reference: string) {
  await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(
    hashtextextended('local-bank:' || ${reference}::uuid::text, 0))`;
}

export async function bankPosting(
  tx: Prisma.TransactionClient,
  reference: string,
  settlementClaim?: string,
) {
  await lockBankReference(tx, reference);
  // Claim IDs are local payment traces. They cannot corroborate a bank posting.
  if (await tx.local_claims.findUnique({ where: { id: reference }, select: { id: true } }))
    throw Error('REFERENCE_CONFLICT');
  const dispatch = await tx.local_bank_dispatch.findUnique({
    where: { bank_reference: reference },
    select: { claim_id: true, outcome: true },
  });
  if (dispatch && (dispatch.claim_id !== settlementClaim || dispatch.outcome !== 'ACCEPTED'))
    throw Error('REFERENCE_CONFLICT');
  return postedEvent(tx, reference);
}

// A connector preflight can skip an already posted lookup. The write path
// always repeats this check under the transaction lock.
export async function postedEvent(tx: Prisma.TransactionClient, reference: string) {
  const matches = await tx.local_events.findMany({
    where: {
      OR: [
        { bank_reference: reference },
        {
          action: { in: ['PAYMENT_RETURNED', 'BANK_AUTHORIZATION_MISSING'] },
          evidence_ref: reference,
        },
      ],
    },
    select: { id: true, claim_id: true, action: true, amount: true },
    take: 2,
  });
  if (matches.length > 1) throw Error('REFERENCE_CONFLICT');
  // A restored event can lose or change its reference while the original
  // journal entry still owns it. Never turn that discrepancy into a new payout.
  const postings = await tx.local_ledger_entries.findMany({
    where: { bank_ref: reference },
    select: { claim_id: true, source_event: true, kind: true },
    take: 2,
  });
  const event = matches[0];
  const posting = postings[0];
  if (posting && (postings.length !== 1 || !event || posting.claim_id !== event.claim_id ||
      posting.source_event !== event.id ||
      !(posting.kind === 'PAYMENT_SETTLED' && event.action === 'SETTLE' ||
        posting.kind === 'PAYMENT_RETURNED' && event.action === 'PAYMENT_RETURNED')))
    throw Error('REFERENCE_CONFLICT');
  return event;
}

// Check both sides of a cross-run collision even when viewing one batch.
export async function bankFindings(
  tx: Prisma.TransactionClient,
  scope?: { batches: string[] } | { claim: string },
) {
  const filter = !scope
    ? Prisma.empty
    : 'claim' in scope
      ? Prisma.sql`AND c.id=${scope.claim}::uuid`
      : Prisma.sql`AND c.batch_id=ANY(${scope.batches}::uuid[])`;
  const rows = await tx.$queryRaw<{ id: string; audit_issue: boolean; reservation: boolean; handoff: boolean; signer: boolean; referred_at: Date | null }[]>`
    SELECT c.id, approval.valid IS NOT TRUE AS audit_issue,
      signatures.reservation IS TRUE AS reservation, signatures.handoff IS TRUE AS handoff,
      signatures.signer IS TRUE AS signer,
      (SELECT max(ref.at) FROM audit_events ref WHERE ref.entity='local_claim'
        AND ref.entity_id=c.id AND ref.action='APPROVAL_AUDIT_REFERRED') AS referred_at
    FROM local_claims c
    LEFT JOIN local_events a ON a.claim_id=c.id AND a.action='APPROVE'
    LEFT JOIN local_events r ON r.claim_id=c.id AND r.action='RESERVE'
    LEFT JOIN local_events i ON i.claim_id=c.id AND i.action='INITIATE'
    LEFT JOIN local_events m ON m.claim_id=c.id AND m.action='BANK_MISMATCH'
    LEFT JOIN local_events s ON s.claim_id=c.id AND s.action='SETTLE'
    LEFT JOIN local_events f ON f.claim_id=c.id AND f.action='RECONCILE'
    LEFT JOIN local_events b ON b.claim_id=c.id AND b.action='PAYMENT_RETURNED'
    LEFT JOIN local_events v ON v.claim_id=c.id AND v.action='RETURN_REVIEWED'
    LEFT JOIN local_events pr ON pr.claim_id=c.id AND pr.action='PAYOUT_REVIEWED'
    LEFT JOIN local_bank_dispatch d ON d.claim_id=c.id
    CROSS JOIN LATERAL (
      -- A reservation may predate mandatory review signatures. Surface missing
      -- evidence before offering payout, without synthesizing a signed return.
      SELECT (${reservationAudit}) AS reservation, (c.claim_state <> 'APPROVED' OR NOT EXISTS (
        SELECT FROM local_review_actions h
        LEFT JOIN audit_events e ON e.entity_id=h.claim_id AND e.review_revision=h.revision
        LEFT JOIN local_review_confirmations fc ON fc.claim_id=h.claim_id AND fc.revision=h.revision
        WHERE h.claim_id=c.id AND (
          h.audit_expected AND e.id IS NOT NULL AND e.entity='local_claim' AND e.at=h.at
          AND e.review_digest=review_fingerprint(h,e)
          AND CASE WHEN h.action='RETURN' THEN e.action='REVIEW_RETURN' AND fc.event_id=e.id
            AND (fc.statement=${reviewStatements.CLAIM_EVIDENCE}
              OR (h.acting_role='PRICING' AND fc.statement=${reviewStatements.SERVICE_RATE}))
            ELSE fc.event_id IS NULL END
        ) IS NOT TRUE
      )) AS handoff, (d.claim_id IS NULL OR EXISTS (
        SELECT FROM audit_events reviewer WHERE reviewer.entity='local_claim'
          AND reviewer.entity_id=c.id AND reviewer.action='APPROVE'
          AND (reviewer.employee_id<>d.employee_id OR d.employee_id IN (${sandboxSigner})))) AS signer
    ) signatures
    CROSS JOIN LATERAL (
      SELECT signatures.reservation AND signatures.handoff AND signatures.signer AS valid
    ) approval
    LEFT JOIN LATERAL (
      SELECT count(*) FILTER (WHERE action='BANK_DISPATCH_AUTHORIZED') AS authorizations,
        count(*) FILTER (WHERE action='BANK_DISPATCH_REJECTED') AS rejections,
        bool_and(actor='simulated finance' AND employee_role IS NOT DISTINCT FROM 'finance'
          AND employee_id IS NOT NULL
          AND (action='BANK_DISPATCH_REJECTED' OR employee_id=d.employee_id)) AS authorized
      FROM audit_events
      WHERE entity='local_claim' AND entity_id=c.id
        AND action IN ('BANK_DISPATCH_AUTHORIZED','BANK_DISPATCH_REJECTED')
    ) dispatch ON TRUE
    -- The action is unique per claim. The two inserts can have different
    -- timestamps, so use the journal revision for ordering.
    LEFT JOIN LATERAL (
      SELECT count(*) AS total, count(DISTINCT t.action) AS actions,
        bool_and(e.id IS NOT NULL AND e.actor=t.actor
          AND e.revision<=c.version AND (t.action<>'PAYOUT_REVIEWED' OR t.employee_id IS NOT NULL) AND
          ((t.employee_id IS NULL AND t.employee_role IS NULL) OR
           (t.employee_id IS NOT NULL AND t.employee_role IS NOT DISTINCT FROM 'finance'))) AS valid
      FROM audit_events t
      LEFT JOIN local_events e ON e.claim_id=t.entity_id AND e.action=t.action
      WHERE t.entity='local_claim' AND t.entity_id=c.id AND t.action IN
        ('INITIATE','BANK_MISMATCH','SETTLE','RECONCILE','PAYMENT_RETURNED','RETURN_REVIEWED','PAYOUT_REVIEWED')
    ) evidence ON TRUE
    WHERE TRUE ${filter} AND (
      approval.valid AND
      NOT EXISTS (SELECT FROM local_claims trace
        WHERE trace.id IN (m.bank_reference,s.bank_reference,b.evidence_ref,d.bank_reference)) AND
      NOT EXISTS (SELECT FROM local_ledger_entries l
        WHERE l.bank_ref IN (m.bank_reference,s.bank_reference,b.evidence_ref,d.bank_reference)
          AND l.claim_id IS DISTINCT FROM c.id)
      AND NOT EXISTS (SELECT FROM local_events x WHERE x.action='BANK_AUTHORIZATION_MISSING'
        AND (x.claim_id=c.id OR x.evidence_ref IN (d.bank_reference,m.bank_reference,s.bank_reference,b.evidence_ref)))
      AND NOT EXISTS (SELECT FROM audit_events x WHERE x.entity='local_claim'
        AND x.entity_id=c.id AND x.action='BANK_AUTHORIZATION_MISSING')
      AND evidence.total=num_nonnulls(i.id,m.id,s.id,f.id,b.id,v.id,pr.id)
      AND evidence.total=evidence.actions AND (evidence.total=0 OR evidence.valid)
      AND (pr.id IS NULL OR (d.outcome='REJECTED' AND pr.actor='simulated finance'
        AND pr.revision=d.version+1 AND pr.amount=d.amount AND pr.evidence_ref=d.bank_reference
        AND pr.bank_reference IS NULL AND pr.actor_id=${syntheticApprover}::uuid))
      AND dispatch.rejections=CASE WHEN d.outcome='REJECTED' THEN 1 ELSE 0 END
      AND ((d.claim_id IS NULL AND dispatch.authorizations=0) OR
        (d.claim_id IS NOT NULL AND dispatch.authorizations=1 AND dispatch.authorized
          AND d.amount=r.amount AND r.revision<=d.version
          AND to_jsonb(d.amount)=c.review->'total' AND c.claim_state='APPROVED'
          AND CASE WHEN d.outcome='ACCEPTED' THEN
            i.revision=d.version+1 AND i.amount=d.amount
            AND (s.id IS NULL OR s.bank_reference=d.bank_reference)
          ELSE c.payment_state='RESERVED' AND c.version=COALESCE(pr.revision,d.version) AND i.id IS NULL END))
      AND (i.id IS NOT NULL) = (c.payment_state IN ('INITIATED','SETTLED','RECONCILED'))
      AND (s.id IS NOT NULL) = (c.payment_state IN ('SETTLED','RECONCILED'))
      AND (f.id IS NOT NULL) = (c.payment_state='RECONCILED')
      AND (i.id IS NULL OR (c.claim_state='APPROVED' AND a.revision<r.revision AND r.revision<i.revision
        AND i.actor='local bank' AND i.amount=r.amount AND i.amount>0 AND to_jsonb(i.amount)=c.review->'total'))
      AND (m.id IS NULL OR (m.actor='local bank' AND m.bank_reference IS NOT NULL AND m.amount>=0
        AND m.amount<>i.amount AND m.revision>i.revision AND (s.id IS NULL OR s.revision>m.revision)))
      AND (s.id IS NULL OR (s.actor='local bank' AND s.bank_reference IS NOT NULL
        AND s.amount=i.amount AND s.revision>i.revision))
      AND (f.id IS NULL OR (f.actor='simulated finance' AND f.revision>s.revision))
      AND (b.id IS NULL OR (b.actor='simulated finance' AND b.actor_id=${syntheticApprover}::uuid
        AND b.evidence_ref IS NOT NULL AND b.amount=s.amount AND b.revision>COALESCE(f.revision,s.revision)
        AND NOT EXISTS (SELECT FROM local_events x WHERE x.bank_reference=b.evidence_ref)))
      AND (v.id IS NULL OR (b.id IS NOT NULL AND v.actor='simulated finance'
        AND v.actor_id=${syntheticApprover}::uuid AND v.amount=b.amount
        AND v.revision>b.revision AND v.evidence_ref=b.evidence_ref AND v.bank_reference IS NULL))
      AND NOT EXISTS (SELECT FROM local_bank_dispatch x
        WHERE x.bank_reference IN (m.bank_reference,b.evidence_ref)
          OR (x.bank_reference=s.bank_reference AND x.claim_id<>c.id))
      AND (d.bank_reference IS NULL OR NOT EXISTS (SELECT FROM local_events x
        WHERE (x.bank_reference=d.bank_reference AND
          (x.claim_id<>c.id OR x.action<>'SETTLE' OR d.outcome<>'ACCEPTED'))
          OR (x.action='PAYMENT_RETURNED' AND x.evidence_ref=d.bank_reference)))
      AND NOT EXISTS (SELECT FROM local_events x WHERE x.action='PAYMENT_RETURNED'
        AND x.evidence_ref IN (m.bank_reference,s.bank_reference))
    ) IS NOT TRUE`;
  return {
    issues: new Set(rows.map((r) => r.id)),
    auditReferrals: new Map(rows.flatMap(r => r.audit_issue && r.referred_at
      ? [[r.id, r.referred_at.toISOString()] as const] : [])),
    approvalChecks: new Map(rows.filter(r => r.audit_issue).map(({id,reservation,handoff,signer}) =>
      [id, {reservation,handoff,signer}] as const)),
    approvalAudit: new Set(rows.filter((r) => r.audit_issue).map((r) => r.id)),
  };
}
export async function bankIssues(...args: Parameters<typeof bankFindings>) {
  return (await bankFindings(...args)).issues;
}
export async function verifyBank(tx: Prisma.TransactionClient, claim: string) {
  if ((await bankIssues(tx, { claim })).size) throw Error('BANK_EVIDENCE_MISMATCH');
}
