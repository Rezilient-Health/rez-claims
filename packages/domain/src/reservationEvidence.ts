type Posting = { action: string; amount: number | null; consumedAt: string | Date | null };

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
    !total ||
    total < 0 ||
    (approval.amount !== null && approval.amount !== total)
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
  if (!approval.consumedAt || reservations.length !== 1 || reserved?.amount !== total)
    return { valid: false, label: 'Reservation needs review' };
  return { valid: true, label: 'Reservation matched' };
}
