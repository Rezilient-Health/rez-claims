import { bankPosting } from './bankEvidence.js';
import type { BankRecord, BankStep, PreparedPayout } from '@rez-claims/domain';
import type { Prisma } from './generated/prisma/client.js';
import type { EmployeeAudit } from '@rez-claims/contracts';

// The caller holds the batch lock and has checked the current Finance grant,
// claim revision, original reviewer, pricing, acknowledgments and reservation.
export async function dispatchStep(
  tx: Prisma.TransactionClient,
  id: string,
  version: number,
  amount: number,
  employee: EmployeeAudit | undefined,
  step: Exclude<BankStep, { unmatched: BankRecord }> | undefined,
): Promise<PreparedPayout | undefined> {
  const prior = await tx.local_bank_dispatch.findUnique({ where: { claim_id: id } });
  if (!step) {
    if (prior) throw Error('BANK_OUTCOME_UNKNOWN');
    return;
  }
  if (employee?.role !== 'finance') throw Error('EMPLOYEE_EVIDENCE_REQUIRED');
  if (prior && (prior.version !== version || prior.amount !== amount)) throw Error('BANK_MISMATCH');
  if (prior?.outcome === 'REJECTED') throw Error('BANK_REJECTED');
  if (prior?.outcome) throw Error('BANK_MISMATCH');
  if (step === 'inspect')
    return { payment: { clientReference: id, amountCents: amount }, pending: !!prior };
  if (step === 'authorize') {
    if (prior) throw Error('BANK_OUTCOME_UNKNOWN');
    await tx.local_bank_dispatch.create({
      data: { claim_id: id, version, amount, employee_id: employee.employeeId },
    });
    await tx.audit_events.create({
      data: {
        entity: 'local_claim',
        entity_id: id,
        action: 'BANK_DISPATCH_AUTHORIZED',
        actor: 'simulated finance',
        employee_id: employee.employeeId,
        employee_role: employee.role,
      },
    });
    return;
  }
  if (
    !prior ||
    step.clientReference !== id ||
    step.amountCents !== amount ||
    !['ACCEPTED', 'SETTLED', 'REJECTED'].includes(step.state)
  )
    throw Error('BANK_MISMATCH');
  if (await bankPosting(tx, step.bankReference)) throw Error('REFERENCE_CONFLICT');
  await tx.local_bank_dispatch.update({
    where: { claim_id: id, outcome: null },
    data: {
      bank_reference: step.bankReference,
      outcome: step.state === 'REJECTED' ? 'REJECTED' : 'ACCEPTED',
    },
  });
  if (step.state === 'REJECTED') {
    await tx.audit_events.create({
      data: {
        entity: 'local_claim',
        entity_id: id,
        action: 'BANK_DISPATCH_REJECTED',
        actor: 'simulated finance',
        employee_id: employee.employeeId,
        employee_role: employee.role,
      },
    });
  }
}

// Re-read the immutable dispatch under the claim's batch lock. A lookup made
// outside the transaction cannot authorize a posting for another claim.
export async function confirmDispatch(
  tx: Prisma.TransactionClient,
  id: string,
  employee: EmployeeAudit | undefined,
  proof: BankRecord | undefined,
  returnReference?: string,
) {
  const saved = await tx.local_bank_dispatch.findUnique({ where: { claim_id: id } });
  if (!saved && !proof) return;
  if (
    !saved ||
    saved.outcome !== 'ACCEPTED' ||
    employee?.role !== 'finance' ||
    !proof ||
    proof.clientReference !== id ||
    proof.bankReference !== saved.bank_reference ||
    proof.amountCents !== saved.amount ||
    (returnReference === undefined
      ? proof.state !== 'SETTLED'
      : proof.state !== 'RETURNED' || proof.returnReference !== returnReference)
  )
    throw Error('BANK_MISMATCH');
}
