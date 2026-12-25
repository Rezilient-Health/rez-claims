import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { type AcknowledgmentProblem, parseCanonicalClaim } from '@rez-claims/contracts';
import { Prisma } from './generated/prisma/client.js';

// Apply the same archive and original-owner checks to the queue and every write.
const receiptProof = Prisma.sql`EXISTS (
  SELECT 1 FROM intake_history h
  WHERE h.receipt_id=c.receipt_id AND h.verified AND h.linked
    AND (c.canonical IS NULL OR h.sha256=c.canonical #>> '{source,sha256}')
)`;

type Response = { id: string; kind: string; payload: unknown };

// These are synthetic JSON responses. A 999 confirms syntax even when a
// separate 277CA reports a claim rejection. Envelope failures get only TA1.
export async function verifyAcknowledgments(
  tx: Prisma.TransactionClient,
  claimId: string,
  exchangeId?: string,
  pending?: Response,
  phase: 'pending' | 'confirming' | 'replay' = 'pending',
) {
  const claim = await tx.local_claims.findFirst({
    where: {
      id: claimId,
      batch: { s3_demo: !!exchangeId, ...(exchangeId ? { id: exchangeId } : {}) },
    },
    select: {
      receipt_id: true,
      canonical: true,
      job_id: true,
      claim_state: true,
      reasons: true,
    },
  });
  if (!claim) throw Error('INVALID_ACKNOWLEDGMENT');
  const [proof] = await tx.$queryRaw<{ verified: boolean }[]>`
    SELECT ${receiptProof} AS verified FROM local_claims c WHERE c.id=${claimId}::uuid`;
  const row = {
    verified: proof?.verified === true,
    ...claim,
    events: await tx.local_events.findMany({
      where: { claim_id: claimId, revision: 0 },
      select: { action: true, actor: true },
    }),
    documents: await tx.local_documents.findMany({
      where: { claim_id: claimId, kind: { not: '835' } },
      select: { id: true, kind: true, payload: true, sent_at: true, failed_at: true, sha256: true },
    }),
  };
  const source = row.canonical ? parseCanonicalClaim(row.canonical).source : null;
  if (intakeProblems(row, source, pending).length) throw Error('INVALID_ACKNOWLEDGMENT');
  // Decisions require evidence for both acknowledgments, including a unique
  // publication by the worker. An unsent or incomplete set cannot qualify.
  const audits = await tx.audit_events.findMany({
    where: {
      // Count conflicting publications before validating the entity type.
      entity_id: { in: row.documents.map((d) => d.id) },
      action: { in: ['LOCAL_PUBLICATION', 'S3_DEMO_PICKUP'] },
    },
    select: { entity: true, entity_id: true, actor: true, action: true, employee_id: true, employee_role: true },
  });
  // During confirmation only this document has just been marked sent inside
  // the transaction. Its audit follows this check. Never exempt its sibling.
  let documents = row.documents;
  if (pending) {
    const current = documents.find(d => d.id === pending.id);
    if (!current || !!current.sent_at !== (phase !== 'pending'))
      throw Error('INVALID_ACKNOWLEDGMENT');
    // On a replay the original audit must already exist. Keep this document
    // in the digest and audit checks even when its sibling is still queued.
    if (phase !== 'replay' && audits.some(a => a.entity_id === current.id))
      throw Error('INVALID_ACKNOWLEDGMENT');
    if (phase === 'confirming') documents = documents.filter(d => d.id !== current.id);
  }
  if (publicationProblems(documents, audits, !!exchangeId, !!pending).length)
    throw Error('INVALID_ACKNOWLEDGMENT');
}

type Document = Response & {
  sent_at: Date | string | null;
  failed_at: Date | string | null;
  sha256: string | null;
};
type Audit = { employee_id: string | null; employee_role: string | null; entity: string; entity_id: string; actor: string; action: string };
type Intake = {
  verified: boolean;
  job_id: string | null;
  claim_state: string;
  receipt_id: string;
  reasons: string[];
  events: { actor: string; action: string }[];
  documents: Document[];
};
function responseKind(kind: string): AcknowledgmentProblem['kind'] {
  return kind === 'TA1' || kind === '999' || kind === '277CA' ? kind : 'Intake';
}
function intakeProblems(
  row: Intake,
  source: { receiptId: string } | null,
  pending?: Response,
): AcknowledgmentProblem[] {
  const issues: AcknowledgmentProblem[] = [];
  const accepted = row.job_id !== null;
  const errors = accepted ? [] : row.reasons;
  const envelope = errors.includes('INVALID_ISA') || errors.includes('REUSED_CONTROL');
  const expected: AcknowledgmentProblem['kind'][] = envelope ? ['TA1'] : ['999', '277CA'];
  const initial = row.events[0];
  if (
    !row.verified ||
    initial?.actor !== 'worker' ||
    initial.action !== (accepted ? 'ACCEPTED_AND_QUEUED' : 'INTAKE_REJECTED') ||
    accepted === (row.claim_state === 'REJECTED') ||
    (!accepted && !errors.length) ||
    (envelope && errors.length !== 1) ||
    (source === null) !== errors.includes('INVALID_ISA') ||
    (source && source.receiptId !== row.receipt_id) ||
    (pending &&
      !row.documents.some(
        (d) =>
          d.id === pending.id &&
          d.kind === pending.kind &&
          isDeepStrictEqual(d.payload, pending.payload),
      ))
  )
    return [{ kind: 'Intake', reason: 'INTAKE' }];
  for (const doc of row.documents) {
    const kind = responseKind(doc.kind);
    if (!expected.includes(kind)) issues.push({ kind, reason: 'UNEXPECTED' });
  }
  for (const kind of expected) {
    const doc = row.documents.find((d) => d.kind === kind);
    if (!doc) {
      issues.push({ kind, reason: 'MISSING' });
      continue;
    }
    if (
      !isDeepStrictEqual(doc.payload, {
        kind,
        synthetic: true,
        receipt: row.receipt_id,
        accepted: kind === '999' || accepted,
        errors: kind === '999' ? [] : errors,
      })
    )
      issues.push({
        kind,
        reason:
          doc.payload &&
          typeof doc.payload === 'object' &&
          'receipt' in doc.payload &&
          doc.payload.receipt !== row.receipt_id
            ? 'RECEIPT'
            : 'CONTENT',
      });
  }
  return issues;
}
function publicationProblems(
  documents: Document[],
  audits: Audit[],
  s3: boolean,
  allowPending: boolean,
) {
  const action = s3 ? 'S3_DEMO_PICKUP' : 'LOCAL_PUBLICATION';
  const issues: AcknowledgmentProblem[] = [];
  for (const d of documents) {
    const records = audits.filter((a) => a.entity_id === d.id);
    if (!d.sent_at && allowPending && !records.length && d.sha256 === null) continue;
    const kind = responseKind(d.kind);
    if (
      !d.sent_at ||
      d.failed_at ||
      records.length !== 1 ||
      records[0]?.entity !== 'local_document' ||
      records[0]?.actor !== 'worker' ||
      records[0].employee_id !== null ||
      records[0].employee_role !== null ||
      records[0]?.action !== action
    )
      issues.push({ kind, reason: 'DELIVERY' });
    else if (d.sha256 !== createHash('sha256').update(JSON.stringify(d.payload)).digest('hex'))
      issues.push({ kind, reason: 'DIGEST' });
  }
  return issues;
}

// Scan only the intake acknowledgment fields. Keep the 837, 835 and audit details
// out of the queue response. An ordinary pending delivery is not a discrepancy.
export async function acknowledgmentIssues(
  tx: Prisma.TransactionClient, batches?: string[], claimIds?: string[],
) {
  const issues = new Map<string, AcknowledgmentProblem[]>();
  if (batches?.length === 0 || claimIds?.length === 0) return issues;
  const selected = claimIds ? Prisma.sql`AND c.id = ANY(${claimIds}::uuid[])` : Prisma.empty;
  const scope = batches
    ? Prisma.sql`AND c.batch_id IN (${Prisma.join(batches.map((id) => Prisma.sql`${id}::uuid`))})`
    : Prisma.empty;
  type Snapshot = Intake & {
    id: string;
    s3_demo: boolean;
    source: { receiptId: string } | null;
    audits: Audit[];
  };
  let after: string | null = null;
  for (;;) {
    const rows: Snapshot[] = await tx.$queryRaw`
      SELECT c.id,c.claim_state,c.job_id,c.receipt_id,c.reasons,b.s3_demo,${receiptProof} AS verified,
      CASE WHEN c.canonical IS NOT NULL THEN jsonb_build_object('receiptId',c.canonical #>> '{source,receiptId}') END source,
      COALESCE((SELECT jsonb_agg(jsonb_build_object('actor',e.actor,'action',e.action))
        FROM local_events e WHERE e.claim_id=c.id AND e.revision=0),'[]') events,
      COALESCE((SELECT jsonb_agg(jsonb_build_object('id',d.id,'kind',d.kind,'sent_at',d.sent_at,
        'failed_at',d.failed_at,'sha256',d.sha256,'payload',
        CASE WHEN jsonb_typeof(d.payload)='object' THEN CASE WHEN d.payload - ARRAY['kind','synthetic','receipt','accepted','errors']='{}'::jsonb THEN d.payload END END))
        FROM local_documents d WHERE d.claim_id=c.id AND d.kind<>'835'),'[]') documents,
      COALESCE((SELECT jsonb_agg(jsonb_build_object('entity',a.entity,'entity_id',a.entity_id,'actor',a.actor,'action',a.action,
        'employee_id',a.employee_id,'employee_role',a.employee_role))
        FROM local_documents d JOIN audit_events a ON a.entity_id=d.id
        WHERE d.claim_id=c.id AND d.kind<>'835' AND a.action IN ('LOCAL_PUBLICATION','S3_DEMO_PICKUP')),'[]') audits
      FROM local_claims c JOIN local_batches b ON b.id=c.batch_id
      WHERE (${after}::uuid IS NULL OR c.id>${after}::uuid) ${scope} ${selected}
      ORDER BY c.id LIMIT 250`;
    for (const row of rows) {
      const problems = intakeProblems(row, row.source);
      for (const issue of publicationProblems(row.documents, row.audits, row.s3_demo, row.claim_state !== 'APPROVED')) {
        if (!problems.some((p) => p.kind === issue.kind)) problems.push(issue);
      }
      if (problems.length) issues.set(row.id, problems);
      after = row.id;
    }
    if (rows.length < 250) return issues;
  }
}
