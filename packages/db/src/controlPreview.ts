import { controlExamplesById, type IntakeResponse } from '@rez-claims/contracts';
import { controlScope, matchedExample } from './controlExamples.js';
import type { Prisma } from './generated/prisma/client.js';

type Receipt = IntakeResponse['receipts'][number];
type Issue = NonNullable<Receipt['previewIssue']>;
type History = NonNullable<Receipt['receiptHistory']>;
type Preview = Pick<Receipt, 'preview' | 'previewIssue' | 'receiptHistory'>;
const steps = {
  FILE_ARCHIVED: 'ARCHIVED',
  DUPLICATE_RECEIVED: 'RESEND',
  TEST_837_CONTROL_REGISTERED: 'REGISTERED',
  TEST_837_CONTROL_REUSED: 'REUSED',
} as const;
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
      action: { in: Object.keys(steps) },
    },
    select: { entity_id: true, entity: true, actor: true, employee_id: true, employee_role: true, action: true, at: true },
  }) : [];

  function history(row: Row): History | Issue {
    const id = matchedExample(row).controlExample;
    if (!id || row.archive_ref !== row.sha256 + '.bin') return 'ARCHIVE';
    const control = row.test_control;
    const actions: (keyof typeof steps)[] = [row.duplicate_of ? 'DUPLICATE_RECEIVED' : 'FILE_ARCHIVED'];
    if (control) {
      if (row.duplicate_of || control.sha256 !== row.sha256 ||
          control.scope_hash !== controlScope(route, controlExamplesById[id].control)) return 'CONTROL';
      actions.push(control.conflict_with ? 'TEST_837_CONTROL_REUSED' : 'TEST_837_CONTROL_REGISTERED');
    }
    const audit = events.filter((e) => e.entity_id === row.receipt_id);
    if (audit.length !== actions.length) return 'AUDIT';
    const result: History = [];
    let previous = row.received_at;
    for (const action of actions) {
      const event = audit.find((e) => e.action === action);
      if (!event || event.entity !== 'inbound_file' || event.actor !== 'system' ||
          event.employee_id !== null || event.employee_role !== null) return 'AUDIT';
      if (event.at < previous) return 'ORDER';
      result.push({ step: steps[action], at: event.at.toISOString() });
      previous = event.at;
    }
    return result;
  }

  const withheld = (previewIssue: Issue): Preview => ({ preview: 'UNVERIFIED', previewIssue });
  function preview(row: Row): Preview {
    const receiptHistory = history(row);
    if (typeof receiptHistory === 'string') return withheld(receiptHistory);
    const link = row.duplicate_of ?? row.test_control?.conflict_with;
    if (!link) return { receiptHistory, preview: row.test_control ? 'STRUCTURE' : 'PENDING' };
    const original = samples.get(link);
    if (!original || original === row || original.duplicate_of) return withheld('LINK');
    if (typeof history(original) === 'string') return withheld('ORIGINAL');
    if (row.duplicate_of) return original.sha256 === row.sha256
      ? { receiptHistory, preview: 'DUPLICATE' } : withheld('LINK');
    if (!original.test_control || original.test_control.conflict_with ||
        original.test_control.scope_hash !== row.test_control?.scope_hash ||
        original.sha256 === row.sha256) return withheld('LINK');
    return { receiptHistory, preview: 'REUSE' };
  }

  return rows.map((row) => ({
    id: row.receipt_id, receivedAt: row.received_at.toISOString(),
    size: Number(row.size), duplicateOf: row.duplicate_of,
    ...(samples.has(row.receipt_id) && { ...matchedExample(row), ...preview(row) }),
    ...(row.test_control && { testControl: { conflictWith: row.test_control.conflict_with } }),
  }));
}
