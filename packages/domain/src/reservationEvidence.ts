export const syntheticPreparer = '00000000-0000-4000-8000-000000000001';
export const syntheticApprover = '00000000-0000-4000-8000-000000000002';
type Posting = {
  actor_id: string | null;
  action: string;
  revision?: number | undefined;
  amount: number | null;
  consumedAt: string | Date | null;
};

// Each approval is the durable result. Only a successful reservation consumes it.
export function reservationEvidence(
  payment: string,
  total: number | null,
  events: readonly Posting[],
) {
  const approvals = events.filter((e) => e.action === 'APPROVE');
  const reservations = events.filter((e) => e.action === 'RESERVE');
  const approval = approvals[0];
  const reserved = reservations[0];
  const pending = payment === 'NONE' || payment === 'AWAITING_FUNDS';
  if (
    !approval ||
    approvals.length !== 1 ||
    approval.actor_id !== syntheticPreparer ||
    !total ||
    !Number.isSafeInteger(total) ||
    total < 0 ||
    approval.amount !== total
  )
    return { valid: false, label: 'Approval needs review' };
  if (pending) {
    if (approval.consumedAt !== null || reserved)
      return { valid: false, label: 'Reservation needs review' };
    return {
      valid: true,
      label: payment === 'NONE' ? 'Ready for reservation' : 'Waiting for funds',
    };
  }
  if (
    !approval.consumedAt ||
    reservations.length !== 1 ||
    reserved?.actor_id !== syntheticApprover ||
    reserved?.amount !== total ||
    // Journal revisions survive unordered reads and tied timestamps.
    approval.revision === undefined || reserved.revision === undefined ||
    !Number.isSafeInteger(approval.revision) ||
    !Number.isSafeInteger(reserved.revision) ||
    approval.revision < 0 ||
    approval.revision >= reserved.revision
  )
    return { valid: false, label: 'Reservation needs review' };
  return { valid: true, label: 'Reservation matched' };
}
