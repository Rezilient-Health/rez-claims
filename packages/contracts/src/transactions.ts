import { z } from 'zod';
import type { Overview } from './operations.js';

export type Transaction = NonNullable<Overview['transactions']>[number];
export const TransactionQuery = z
  .strictObject({
    org: z.string().max(180),
    from: z.union([z.literal(''), z.iso.date()]),
    through: z.union([z.literal(''), z.iso.date()]),
    stage: z.enum(['', 'PAYMENT_RESERVED', 'PAYMENT_INITIATED', 'PAYMENT_SETTLED', 'PAYMENT_RETURNED']),
  })
  .refine((q) => !q.from || !q.through || q.from <= q.through);

export function transactionOwner(t: Transaction) {
  if (t.organization)
    return {
      key: ['payer', t.organization, t.groupId, t.payer].join('/'),
      label: [t.payer, t.groupId, t.organization].filter(Boolean).join(' · '),
    };
  if (t.groupId)
    return { key: 'group/' + t.groupId, label: [t.groupName, t.groupId].filter(Boolean).join(' · ') };
  return { key: 'unassigned', label: 'Organization unverified' };
}

function quote(value: string | number | null) {
  const text = String(value ?? '');
  return (
    '"' +
    (typeof value === 'string' && /^\s*[=+@-]/.test(text) ? "'" : '') +
    text.replaceAll('"', '""') +
    '"'
  );
}
export function transactionReport(entries: Transaction[], q: z.infer<typeof TransactionQuery>) {
  const rows = entries.filter((t) => {
    const date = t.processedAt.slice(0, 10);
    return (
      (!q.org || transactionOwner(t).key === q.org) &&
      (!q.stage || t.kind === q.stage) &&
      (!q.from || q.from <= date) &&
      (!q.through || date <= q.through)
    );
  });
  const effect = (t: Transaction) =>
    t.kind === 'PAYMENT_SETTLED' ? t.cents : t.kind === 'PAYMENT_RETURNED' ? -t.cents : 0;
  const conflict = rows.some((t) => t.discrepancy);
  const csv =
    conflict || !rows.length
      ? null
      : [
          [
            'transactionId',
            'processedAtUTC',
            'organizationId',
            'employerGroupId',
            'employerGroupName',
            'payer',
            'attribution',
            'claimId',
            'batchId',
            'receiptId',
            'scheduleId',
            'adapter',
            'connectionId',
            'remittanceId',
            'stage',
            'currency',
            'amountCents',
            'netSettledChangeCents',
            'bankReference',
            'reconstructed',
          ],
          ...rows.map((t) => [
            t.id,
            t.processedAt,
            t.organization,
            t.groupId,
            t.groupName,
            t.payer,
            t.attribution,
            t.claim,
            t.batch,
            t.receipt,
            t.schedule,
            t.adapter,
            t.connection,
            t.remittance,
            t.kind,
            'USD',
            t.cents,
            effect(t),
            t.bankReference,
            String(t.reconstructed),
          ]),
        ]
          .map((row) => row.map(quote).join(','))
          .join('\r\n') + '\r\n';
  return { rows, csv, net: conflict ? null : rows.reduce((total, t) => total + effect(t), 0) };
}
