import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { parseCanonicalClaim } from '@rez-claims/contracts';
import type { Prisma } from './generated/prisma/client.js';

type Response = { id: string; kind: string; payload: unknown };

// These are synthetic JSON responses. A 999 confirms syntax even when a
// separate 277CA reports a claim rejection. Envelope failures get only TA1.
export async function verifyAcknowledgments(
  tx: Prisma.TransactionClient,
  claimId: string,
  exchangeId?: string,
  pending?: Response,
) {
  const row = await tx.local_claims.findFirst({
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
      events: { where: { revision: 0 }, select: { action: true, actor: true } },
      documents: {
        where: { kind: { not: '835' } },
        select: {
          id: true,
          kind: true,
          payload: true,
          sent_at: true,
          failed_at: true,
          sha256: true,
        },
      },
    },
  });
  if (!row) throw Error('INVALID_ACKNOWLEDGMENT');
  const accepted = row.job_id !== null;
  const errors = accepted ? [] : row.reasons;
  const envelope = errors.includes('INVALID_ISA') || errors.includes('REUSED_CONTROL');
  const expected = envelope ? ['TA1'] : ['999', '277CA'];
  const initial = row.events[0];
  const source = row.canonical ? parseCanonicalClaim(row.canonical).source : null;
  if (
    initial?.actor !== 'worker' ||
    initial.action !== (accepted ? 'ACCEPTED_AND_QUEUED' : 'INTAKE_REJECTED') ||
    accepted === (row.claim_state === 'REJECTED') ||
    (!accepted && !errors.length) ||
    (envelope && errors.length !== 1) ||
    (source === null) !== errors.includes('INVALID_ISA') ||
    (source && source.receiptId !== row.receipt_id) ||
    row.documents.length !== expected.length ||
    (pending &&
      !row.documents.some(
        (d) =>
          d.id === pending.id &&
          d.kind === pending.kind &&
          isDeepStrictEqual(d.payload, pending.payload),
      ))
  )
    throw Error('INVALID_ACKNOWLEDGMENT');
  for (const kind of expected) {
    const doc = row.documents.find((d) => d.kind === kind);
    if (
      !doc ||
      !isDeepStrictEqual(doc.payload, {
        kind,
        synthetic: true,
        receipt: row.receipt_id,
        accepted: kind === '999' || accepted,
        errors: kind === '999' ? [] : errors,
      })
    )
      throw Error('INVALID_ACKNOWLEDGMENT');
  }

  if (pending) return;
  // Decisions require evidence for both acknowledgments, including a unique
  // publication by the worker. An unsent or incomplete set cannot qualify.
  const audits = await tx.audit_events.findMany({
    where: {
      entity: 'local_document',
      entity_id: { in: row.documents.map((d) => d.id) },
      action: { in: ['LOCAL_PUBLICATION', 'S3_DEMO_PICKUP'] },
    },
    select: { entity_id: true, actor: true, action: true },
  });
  const action = exchangeId ? 'S3_DEMO_PICKUP' : 'LOCAL_PUBLICATION';
  if (
    audits.length !== row.documents.length ||
    row.documents.some(
      (d) =>
        !d.sent_at ||
        d.failed_at ||
        d.sha256 !== createHash('sha256').update(JSON.stringify(d.payload)).digest('hex') ||
        !audits.some((a) => a.entity_id === d.id && a.actor === 'worker' && a.action === action),
    )
  )
    throw Error('INVALID_ACKNOWLEDGMENT');
}
