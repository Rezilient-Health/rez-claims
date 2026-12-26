import { DeliveryCase, DeliveryDocuments } from '@rez-claims/contracts';
import { createHash } from 'node:crypto';
import type { Prisma } from './generated/prisma/client.js';
import { verifyAcknowledgments } from './acknowledgmentEvidence.js';
import { identityEvidence, verifyRemittance } from './remittanceEvidence.js';
import { changedSources } from './originalSubmission.js';
import { requireRemittanceLedger } from './localLedger.js';
import { bankFindings } from './bankEvidence.js';
import { monitorAlert } from './serviceMonitor.js';

// Only the trusted pilot host supplies the authorized employer, run and first failure.
// A retry clears failed_at on the document. The failure event survives that update.
export async function deliveryRecovery(tx: Prisma.TransactionClient, scope: DeliveryCase) {
  const { employer, batch, claim, failure } = DeliveryCase.parse(scope);
  const row = await tx.local_claims.findFirstOrThrow({
    where: { id: claim, batch_id: batch, batch: { ready: true, s3_demo: false } },
    include: {
      ...identityEvidence,
      batch: { select: { trigger_at: true } },
      events: true,
      documents: { orderBy: { kind: 'asc' } },
    },
  });
  const audit = await tx.audit_events.findFirstOrThrow({
    where: {
      id: failure,
      entity: 'local_document',
      action: 'PUBLICATION_FAILED',
      actor: 'worker',
      entity_id: { in: row.documents.map((d) => d.id) },
    },
  });
  const failed = row.documents.find((d) => d.id === audit.entity_id)!;
  const remit = failed.kind === '835';
  const docs = row.documents.filter((d) => (d.kind === '835') === remit);
  const events = await tx.audit_events.findMany({
    where: {
      entity_id: { in: docs.map((d) => d.id) },
      action: { in: ['PUBLICATION_FAILED', 'LOCAL_PUBLICATION', 'S3_DEMO_PICKUP'] },
    },
    orderBy: [{ at: 'asc' }, { id: 'asc' }],
  });
  if (
    events.find((a) => a.action === 'PUBLICATION_FAILED')?.id !== failure ||
    (await changedSources(tx, batch, [claim])).has(claim)
  )
    throw Error('DELIVERY_SOURCE_CHANGED');
  for (const d of docs) {
    const records = events.filter((e) => e.entity_id === d.id);
    const failures = records.filter((e) => e.action === 'PUBLICATION_FAILED');
    const success = records.filter((e) => e.action !== 'PUBLICATION_FAILED');
    if (
      records.some((e) => e.entity !== 'local_document' || e.actor !== 'worker' ||
        e.employee_id !== null || e.employee_role !== null || e.action === 'S3_DEMO_PICKUP') ||
      failures.length > 1 ||
      success.length !== Number(!!d.sent_at) ||
      (!d.sent_at && (!!d.failed_at !== !!failures.length || d.sha256 !== null)) ||
      (d.sent_at && (!d.sha256 || d.failed_at || records.at(-1)?.action !== 'LOCAL_PUBLICATION'))
    )
      throw Error('DELIVERY_SOURCE_CHANGED');
  }
  const documents = DeliveryDocuments.parse(docs.map((d) => d.kind));
  const resolved = docs.every((d) => d.sent_at);
  if (resolved) {
    await verifyAcknowledgments(tx, claim);
    if (remit) {
      verifyRemittance(failed, row, true);
      await requireRemittanceLedger(tx, batch, claim);
      const bank = await bankFindings(tx, { claim });
      if (
        bank.approvalAudit.has(claim) ||
        bank.issues.has(claim) ||
        !row.events.some((e) => e.action === 'REMITTANCE_SENT')
      )
        throw Error('DELIVERY_SOURCE_CHANGED');
    }
  }
  const signal = monitorAlert(employer, {
    batch,
    claim,
    kind: 'Pickup failed',
    team: 'Operations',
    since: audit.at.toISOString(),
  });
  const digest = createHash('sha256')
    .update(
      JSON.stringify([
        failure,
        events,
        docs.map((d) => [d.id, d.kind, d.sha256, d.sent_at, d.failed_at]),
      ]),
    )
    .digest('hex');
  return {
    ...signal,
    source: [batch, claim, failure].join('/'),
    resolved,
    alert: { ...signal.alert!, digest, documents },
  };
}
