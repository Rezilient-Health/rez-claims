import { z } from 'zod';
import { claimLedgerIssue, type LocalRuns } from './localRun.js';
import { paymentRegister } from './register.js';

export const PaymentAuditQuery = z.strictObject({ batch: z.uuid(), claim: z.uuid() });
export function mayExportPaymentAudit(role?: string) {
  return role === 'admin' || role === 'observer' || role === 'sandbox';
}

const actions = new Set([
  'APPROVE',
  'FUNDING_SHORTFALL',
  'REPLENISH',
  'RESERVE',
  'INITIATE',
  'BANK_MISMATCH',
  'SETTLE',
  'REMITTANCE_SENT',
  '999_ACCEPTED',
  'RECONCILE',
  'PAYMENT_RETURNED',
  'RETURN_REVIEWED',
]);

// Keep this projection independent of patient data, reviewer notes and employee identifiers.
export function localPaymentAuditCsv(batch: LocalRuns[number], id: string) {
  const matches = batch.claims.filter((c) => c.id === id);
  const c = matches[0];
  if (!batch.ready || !c || matches.length !== 1 || c.approvalAuditIssue) return;
  if (batch.ledger !== undefined && claimLedgerIssue(batch.ledger, id)) return;
  const payment = paymentRegister(batch).rows.find((r) => r.trace === id);
  const docs = c.documents.filter((d) => d.kind === '835');
  const doc = docs[0];
  if (
    !payment ||
    payment.verification === 'Needs verification' ||
    !payment.reference ||
    docs.length !== 1 ||
    !doc?.sent ||
    !doc.sha256 ||
    !doc.sentAt
  )
    return;
  const events = c.events.filter((e) => actions.has(e.action));
  if (
    ['APPROVE', 'RESERVE', 'INITIATE', 'SETTLE', 'REMITTANCE_SENT'].some(
      (action) => events.filter((e) => e.action === action).length !== 1,
    )
  )
    return;
  const rows = events.map((e) => [
    'Synthetic',
    batch.id,
    c.id,
    c.version,
    e.revision,
    e.at,
    e.action,
    e.actor,
    e.amount,
    e.bank_reference,
    e.evidence_ref,
    payment.payment,
    payment.paidCents,
    doc.id,
    doc.sha256,
    payment.remittance,
    doc.response,
    doc.respondedAt,
  ]);
  const header = [
    'scope',
    'batch',
    'claim',
    'claimVersion',
    'revision',
    'atUTC',
    'action',
    'recordedRole',
    'eventCents',
    'bankReference',
    'evidenceReference',
    'paymentState',
    'netPaidCents',
    'remittanceId',
    'remittanceSha256',
    'remittanceState',
    'response',
    'responseAtUTC',
  ];
  return (
    [header, ...rows]
      .map((row) =>
        row
          .map((cell) => {
            const value = String(cell ?? '');
            return '"' + (/^[=+@\s-]/.test(value) ? "'" : '') + value.replaceAll('"', '""') + '"';
          })
          .join(','),
      )
      .join('\r\n') + '\r\n'
  );
}
