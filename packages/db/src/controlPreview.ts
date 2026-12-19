import { controlExamplesById, type IntakeResponse } from '@rez-claims/contracts';
import { controlScope, matchedExample } from './controlExamples.js';
import type { Prisma } from './generated/prisma/client.js';

type Receipt = IntakeResponse['receipts'][number];
type Outcome = NonNullable<Receipt['preview']>;
const route = {
  direction: 'inbound', usage: 'T',
  sender: { qualifier: 'ZZ', interchangeId: 'SYN' },
  receiver: { qualifier: 'ZZ', interchangeId: 'TEST' },
};

// Read registrations and receipt events from one snapshot. A preview never
// queues a document, infers a claim decision or opens arbitrary file contents.
export async function receiptList(tx: Prisma.TransactionClient): Promise<Receipt[]> {
  const rows = await tx.inbound_files.findMany({
    orderBy: [{ received_at: 'desc' }, { receipt_id: 'desc' }],
    select: {
      receipt_id: true, received_at: true, size: true, duplicate_of: true,
      source_hash: true, sha256: true, archive_ref: true,
      test_control: { select: { conflict_with: true, sha256: true, scope_hash: true } },
    },
  });
  type Row = typeof rows[number];
  const samples = new Map(rows.filter((r) => matchedExample(r).controlExample)
    .map((r) => [r.receipt_id, r]));
  const events = samples.size ? await tx.audit_events.findMany({
    where: {
      entity_id: { in: [...samples.keys()] },
      action: { in: ['FILE_ARCHIVED', 'DUPLICATE_RECEIVED', 'TEST_837_CONTROL_REGISTERED', 'TEST_837_CONTROL_REUSED'] },
    },
    select: { entity_id: true, entity: true, actor: true, action: true },
  }) : [];

  function verified(row: Row) {
    const id = matchedExample(row).controlExample;
    if (!id || row.archive_ref !== row.sha256 + '.bin') return false;
    const control = row.test_control;
    const actions = [row.duplicate_of ? 'DUPLICATE_RECEIVED' : 'FILE_ARCHIVED'];
    if (control) {
      if (row.duplicate_of || control.sha256 !== row.sha256 ||
          control.scope_hash !== controlScope(route, controlExamplesById[id].control)) return false;
      actions.push(control.conflict_with ? 'TEST_837_CONTROL_REUSED' : 'TEST_837_CONTROL_REGISTERED');
    }
    const audit = events.filter((e) => e.entity_id === row.receipt_id);
    return audit.length === actions.length && actions.every((action) =>
      audit.some((e) => e.action === action && e.entity === 'inbound_file' && e.actor === 'system'));
  }

  function preview(row: Row): Outcome {
    if (!verified(row)) return 'UNVERIFIED';
    const link = row.duplicate_of ?? row.test_control?.conflict_with;
    if (!link) return row.test_control ? 'STRUCTURE' : 'PENDING';
    const original = samples.get(link);
    if (!original || original === row || original.duplicate_of || !verified(original))
      return 'UNVERIFIED';
    if (row.duplicate_of) return original.sha256 === row.sha256 ? 'DUPLICATE' : 'UNVERIFIED';
    if (!original.test_control || original.test_control.conflict_with ||
        original.test_control.scope_hash !== row.test_control?.scope_hash ||
        original.sha256 === row.sha256) return 'UNVERIFIED';
    return 'REUSE';
  }

  return rows.map((row) => ({
    id: row.receipt_id, receivedAt: row.received_at.toISOString(),
    size: Number(row.size), duplicateOf: row.duplicate_of,
    ...(samples.has(row.receipt_id) && { ...matchedExample(row), preview: preview(row) }),
    ...(row.test_control && { testControl: { conflictWith: row.test_control.conflict_with } }),
  }));
}
