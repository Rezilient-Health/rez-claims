import { createHash } from 'node:crypto';
import type { Prisma } from './generated/prisma/client.js';
import { ServiceFinding, type ResponseProblem } from '@rez-claims/contracts';
import { identityEvidence, RemittanceFailure, verifyRemittance } from './remittanceEvidence.js';

export const serviceAction = 'SERVICE_CORRECTION_NEEDED';
export function validServiceAudit(id: string, audit: Prisma.audit_eventsGetPayload<{}>) {
  return audit.entity === 'local_claim' && audit.entity_id === id && audit.action === serviceAction &&
    audit.actor === 'simulated operations' &&
    (audit.employee_id ? audit.employee_role === 'admin' : audit.employee_role === null);
}

const reviews = ['TA1_REJECTION_REVIEWED', '999_REJECTION_REVIEWED'];
const replies = ['999_ACCEPTED', '999_REJECTED', 'TA1_REJECTED'];
const digest = (text: string) => createHash('sha256').update(text).digest('hex');

// The loopback reply filename is the 835 document ID. Manual entries have
// no such receipt. Never choose a winner between competing replies.
export async function labReplyReceipts(tx: Prisma.TransactionClient, documentIds: string[]) {
  const sources = new Map(documentIds.map((id) => [digest(id + '.json'), id]));
  const rows = sources.size
    ? await tx.inbound_files.findMany({ where: { source_hash: { in: [...sources.keys()] } } })
    : [];
  const audits = rows.length
    ? await tx.audit_events.findMany({
        where: {
          entity: 'inbound_file',
          entity_id: { in: rows.map((row) => row.receipt_id) },
          action: 'FILE_ARCHIVED',
          actor: 'system',
        },
        select: { entity_id: true },
      })
    : [];
  const byDocument = new Map<string, (typeof rows)[number] | null>();
  for (const row of rows) {
    const id = sources.get(row.source_hash)!;
    const verified = !byDocument.has(id) && !row.duplicate_of &&
      row.archive_ref === row.sha256 + '.bin' &&
      audits.filter((audit) => audit.entity_id === row.receipt_id).length === 1;
    byDocument.set(id, verified ? row : null);
  }
  // undefined denotes manual recording, null denotes disputed receipt evidence.
  return (documentId: string, trace: string, sha256: string, response: string) => {
    const row = byDocument.get(documentId);
    if (!row) return row;
    const expected = JSON.stringify({ synthetic: true, documentId, trace, sha256, response });
    return row.sha256 === digest(expected) && row.size === BigInt(Buffer.byteLength(expected))
      ? row
      : null;
  };
}

export function pendingLabReply(
  lookup: Awaited<ReturnType<typeof labReplyReceipts>>,
  doc: { id: string; claim_id: string; sha256: string },
) {
  for (const response of replies) {
    const receipt = lookup(doc.id, doc.claim_id, doc.sha256, response);
    if (receipt === undefined) return undefined;
    if (receipt) return { response, receipt };
  }
  return null;
}

// The existing synthetic exchange writes three verified copies of a reply.
// Verify those same objects at response recording and again at reconciliation.
export function expectedReply(
  batch: string,
  documentId: string,
  fileHash: string,
  response: string,
) {
  const content = JSON.stringify({
    synthetic: true,
    batch,
    documentId,
    sha256: fileHash,
    response,
  });
  const sha256 = digest(content);
  const keys = [
    'exchange/inbound/' + batch + '/response-' + documentId + '.json',
    'archive/raw/' + sha256 + '.bin',
    'processing/' + batch + '/response-' + documentId + '.json',
  ].map((k) => 'rez-claims-demo/' + k);
  return { sha256, keys, size: Buffer.byteLength(content) };
}

// A damaged restore can lose the remittance state, document and event together.
// Include payments that independently require an 835 under the run's trigger.
const needsResponseCheck: Prisma.local_claimsWhereInput = {
  OR: [
    { payment_state: { in: ['SETTLED', 'RECONCILED'] } },
    { payment_state: 'INITIATED', batch: { trigger_at: 'INITIATION' } },
    { remit_state: { not: 'NONE' } },
    { documents: { some: { kind: '835' } } },
    {
      events: {
        some: {
          action: {
            in: ['REMITTANCE_SENT', ...reviews, ...replies, ...replies.map((r) => 'REQUEST_' + r)],
          },
        },
      },
    },
  ],
};

// Limit the amount of claim and remittance evidence held at once. Only
// opaque identifiers and bounded findings are returned to the queue queries.
type Finding = { responseProblem: ResponseProblem; missingAcceptance?: true };
export type PendingReply = { receiptId: string; documentId: string; response: string };
export async function responseIssues(
  tx: Prisma.TransactionClient,
  scope?: { batches: string[] } | { claim: string },
  pending?: Map<string, PendingReply>,
) {
  if (scope && 'claim' in scope) return checkResponses(tx, scope);
  const batches =
    scope?.batches ??
    (
      await tx.local_batches.findMany({
        where: {
          claims: { some: needsResponseCheck },
        },
        select: { id: true },
      })
    ).map((b) => b.id);
  const result = new Map<string, Finding>();
  for (let start = 0; start < batches.length; start += 10) {
    const issues = await checkResponses(tx, { batches: batches.slice(start, start + 10) }, pending);
    for (const [id, reason] of issues) result.set(id, reason);
  }
  return result;
}

async function checkResponses(
  tx: Prisma.TransactionClient,
  scope: { batches: string[] } | { claim: string },
  pending?: Map<string, PendingReply>,
) {
  const issues = new Map<string, Finding>();
  const claims = await tx.local_claims.findMany({
    where: {
      ...('claim' in scope ? { id: scope.claim } : { batch_id: { in: scope.batches } }),
      ...needsResponseCheck,
    },
    include: { ...identityEvidence, batch: { select: { s3_demo: true, trigger_at: true } } },
  });
  if (!claims.length) return issues;
  const claim_id = { in: claims.map((c) => c.id) };
  const events = await tx.local_events.findMany({ where: { claim_id } });
  const history = await tx.audit_events.findMany({
    where: { entity: 'local_claim', entity_id: claim_id, action: { in: [...reviews, ...replies] } },
    select: { entity_id: true, action: true, actor: true, employee_id: true, employee_role: true },
  });
  // Check both directions. A partial restore may retain the audit event without
  // its review, or a linked event may refer to a different claim or role.
  const serviceAudits = await tx.audit_events.findMany({
    where: { OR: [
      { entity: 'local_claim', entity_id: claim_id, action: serviceAction },
      { service_review: { is: { claim_id } } },
    ] },
    include: { service_review: true },
  });
  const documents = await tx.local_documents.findMany({ where: { claim_id, kind: '835' } });
  const rows = claims.map((c) => ({
    ...c,
    events: events.filter((e) => e.claim_id === c.id),
    documents: documents.filter((d) => d.claim_id === c.id),
  }));
  const ids = rows.flatMap((c) => c.documents.map((d) => d.id));
  const receiptFor = await labReplyReceipts(tx,
    rows.flatMap((c) => c.batch.s3_demo ? [] : c.documents.map((d) => d.id)),
  );
  const records = await tx.audit_events.findMany({
    where: {
      entity: 'local_document',
      entity_id: { in: ids },
      action: { in: ['LOCAL_PUBLICATION', 'S3_DEMO_PICKUP'] },
    },
    select: { entity_id: true, action: true, actor: true },
  });
  const batches = [...new Set(rows.filter((c) => c.batch.s3_demo).map((c) => c.batch_id))];
  const objects = batches.length
    ? await tx.demo_objects.findMany({
        where: { batch_id: { in: batches }, verified_at: { not: null } },
        select: { batch_id: true, object_key: true, sha256: true, size: true },
      })
    : [];
  for (const c of rows) {
    const d = c.documents[0];
    const s3 = c.batch.s3_demo;
    const publication = c.events.find((e) => e.action === 'REMITTANCE_SENT');
    const requests = c.events.filter(
      (e) => e.action.startsWith('REQUEST_') && replies.includes(e.action.slice(8)),
    );
    const responses = c.events.filter((e) => replies.includes(e.action));
    const failure = (): ResponseProblem | null => {
      if (!d || c.documents.length !== 1) return 'DOCUMENT';
      for (const audit of serviceAudits) {
        const review = audit.service_review;
        if (audit.entity_id !== c.id && review?.claim_id !== c.id) continue;
        if (!review || review.claim_id !== c.id || !validServiceAudit(c.id, audit) ||
            review.document_id !== d.id || review.revision > c.version ||
            !ServiceFinding.array().min(1).safeParse(review.findings).success)
          return 'SERVICE_AUDIT';
      }
      const decisions = c.events.filter((e) => reviews.includes(e.action));
      const logged = history.filter((a) => a.entity_id === c.id && reviews.includes(a.action));
      const replyAudits = history.filter((a) => a.entity_id === c.id && replies.includes(a.action));
      // A surviving audit must never be interpreted as an unanswered remittance.
      if (!responses.length && replyAudits.length) return 'REPLY_AUDIT';
      if (decisions.length || logged.length) {
        const decision = decisions[0],
          audit = logged[0],
          reply = responses[0];
        if (
          decisions.length !== 1 ||
          logged.length !== 1 ||
          !decision ||
          !audit ||
          !reply ||
          c.remit_state !== 'REJECTED' ||
          decision.action !== d.response_kind + '_REJECTION_REVIEWED' ||
          decision.evidence_ref !== d.id ||
          decision.revision <= reply.revision ||
          decision.revision > c.version ||
          decision.actor !== 'simulated operations' ||
          decision.amount !== null ||
          decision.bank_reference !== null ||
          audit.actor !== decision.actor ||
          audit.action !== decision.action ||
          (audit.employee_id === null
            ? audit.employee_role !== null
            : audit.employee_role !== 'admin')
        )
          return 'REJECTION_REVIEW';
      }
      const audits = records.filter((a) => a.entity_id === d.id);
      try {
        verifyRemittance(d, c, !!d.sent_at);
      } catch (error) {
        if (error instanceof RemittanceFailure) return error.check;
        if (error instanceof Error && error.message === 'INVALID_REMITTANCE_IDENTITY')
          return 'IDENTITY';
        return 'CONTENTS';
      }
      if (!d.sent_at)
        return (
          c.remit_state === 'READY' &&
          !publication &&
          !audits.length &&
          !responses.length &&
          !requests.length &&
          !d.requested_response &&
          !d.responded_at
        ) ? null : 'PUBLICATION';
      if (
        !d.sha256 ||
        d.failed_at ||
        !publication ||
        publication.actor !== 'worker' ||
        audits.length !== 1 ||
        audits[0]?.actor !== 'worker' ||
        audits[0].action !== (s3 ? 'S3_DEMO_PICKUP' : 'LOCAL_PUBLICATION')
      )
        return 'PUBLICATION';
      const response = d.response_kind ? d.response_kind + '_' + d.response_result : null;
      const requested = s3 ? (response ?? d.requested_response) : null;
      if (d.requested_response && !s3) return 'REQUEST';
      if (requested) {
        const request = requests[0];
        if (
          requests.length !== 1 ||
          !request ||
          request.actor !== 'simulated gateway' ||
          request.action !== 'REQUEST_' + requested ||
          request.revision <= publication.revision
        )
          return 'REQUEST';
      } else if (requests.length) return 'REQUEST';
      if (!response) {
        const match = s3 ? undefined : pendingLabReply(receiptFor, { ...d, sha256: d.sha256 });
        if (match === null) return 'ARCHIVE';
        if (match) pending?.set(c.id, {
          receiptId: match.receipt.receipt_id, documentId: d.id, response: match.response,
        });
        return (
          !d.response_kind && !d.response_result &&
          c.remit_state === 'SENT' &&
          !responses.length &&
          !d.responded_at &&
          c.payment_state !== 'RECONCILED'
        ) ? null : 'REPLY';
      }
      const event = responses[0];
      const receipt = s3 ? undefined : receiptFor(d.id, c.id, d.sha256, response);
      if (
        !replies.includes(response) ||
        !d.responded_at ||
        d.responded_at < d.sent_at ||
        d.requested_response ||
        d.response_failed_at ||
        responses.length !== 1 ||
        !event ||
        receipt === null ||
        event.evidence_ref !== (receipt?.receipt_id ?? null) ||
        event.actor !== (receipt ? 'synthetic exchange' : 'synthetic gateway') ||
        event.action !== response ||
        event.revision <= (requests[0]?.revision ?? publication.revision)
      )
        return 'REPLY';
      if (receipt) {
        const audit = replyAudits[0];
        if (
          replyAudits.length !== 1 ||
          !audit ||
          audit.action !== event.action ||
          audit.actor !== event.actor ||
          audit.employee_role !== 'admin' ||
          !audit.employee_id
        )
          return 'REPLY_AUDIT';
      }
      if (c.remit_state !== (response === '999_ACCEPTED' ? 'ACKNOWLEDGED' : 'REJECTED'))
        return 'REPLY';
      if (
        c.payment_state === 'RECONCILED' &&
        (response !== '999_ACCEPTED' ||
          !c.events.some((e) => e.action === 'RECONCILE' && e.revision > event.revision))
      )
        return 'RECONCILIATION';
      if (s3) {
        const expected = expectedReply(c.batch_id, d.id, d.sha256, response);
        if (
          !expected.keys.every((key) =>
            objects.some(
              (o) =>
                o.batch_id === c.batch_id &&
                o.object_key === key &&
                o.sha256 === expected.sha256 &&
                o.size === expected.size,
            ),
          )
        )
          return 'ARCHIVE';
      }
      return null;
    };
    const reason = failure();
    if (reason) {
      // An earlier failure (for example, a missing reservation actor) must not
      // hide a separate absence of acceptance evidence for a closed claim.
      const expected = c.remit_state === 'ACKNOWLEDGED' || c.payment_state === 'RECONCILED';
      const missing = d?.response_kind !== '999' || d.response_result !== 'ACCEPTED' ||
        !d.responded_at || !responses.some((e) => e.action === '999_ACCEPTED');
      issues.set(c.id, {
        responseProblem: reason,
        ...(expected && missing ? { missingAcceptance: true } : {}),
      });
    }
  }
  return issues;
}
