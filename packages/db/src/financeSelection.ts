import { localFundingExample, type OpsCommand } from '@rez-claims/contracts';
import { verifyFinanceReservation } from '@rez-claims/domain';
import { requireRunLedger } from './localLedger.js';
import type { StoredPaymentRoutes } from './paymentSetup.js';
import type { Prisma } from './generated/prisma/client.js';

type Tx = Prisma.TransactionClient;
type Selection = Extract<OpsCommand, { action: 'select_payments' }>;

// The local account belongs to one run. Never substitute its payee or policy
// for an enrolled payment route. Compare the submitted terms under the lock.
export async function selectedTerms(
  tx: Tx,
  input: Selection,
  connector: string,
  destination: string,
) {
  const ledger = await requireRunLedger(tx, input.batch);
  const position = {
    employer: localFundingExample.employer,
    payer: localFundingExample.employer,
    account: input.batch,
    currency: 'USD',
    connector,
    clearedCents: ledger.funded,
    obligatedCents: ledger.funded - ledger.available,
    limitCents: localFundingExample.runLimitCents,
  };
  const rows = await tx.local_claims.findMany({
    where: { batch_id: input.batch, id: { in: input.items.map((i) => i.id) } },
    include: { events: { where: { action: 'APPROVE' } } },
  });
  const members = rows.map((c) => {
    const a = c.events[0];
    if (
      !a ||
      a.consumed_at ||
      !a.amount ||
      c.claim_state !== 'APPROVED' ||
      !['NONE', 'AWAITING_FUNDS'].includes(c.payment_state) ||
      c.payment_connection
    )
      throw Error('STALE');
    return {
      claim: c.id,
      revision: c.version,
      approval: c.id + '-' + a.revision,
      cents: a.amount,
      eligible: true,
      employer: position.employer,
      payer: position.payer,
      account: position.account,
      currency: position.currency,
      connector,
      payee: localFundingExample.payee,
      destination,
    };
  });
  return verifyFinanceReservation(
    {
      totalCents: input.total,
      limitCents: input.limitCents,
      members: input.items
        .map((i) => ({
          claim: i.id,
          revision: i.version,
          approval: i.id + '-' + i.approvalRevision,
          cents: i.amount,
          employer: input.employer,
          payer: input.payer,
          account: input.batch,
          currency: input.currency,
          connector: input.connector,
          payee: i.payee,
          destination: i.destination,
        }))
        .sort((a, b) => (a.claim < b.claim ? -1 : 1)),
    },
    members,
    position,
  );
}

export async function checkSelectedRelease(
  tx: Tx,
  trace: string,
  connector: string,
  claim: string,
  version: number,
  preview: boolean,
  routes?: StoredPaymentRoutes,
) {
  const group = await tx.local_reservation_groups.findUniqueOrThrow({ where: { trace } });
  const members = group.items as {
    id: string;
    version: number;
    terms?: {
      employer: string;
      payer: string;
      currency: string;
      connector: string;
      limitCents: number;
      destination: string;
      payee: string;
      approvalRevision: number;
    };
  }[];
  if (!members.some((m) => m.terms)) {
    if (preview) throw Error('INVALID_GROUP_TRACE');
    return;
  }
  const destination = routes
    ? await routes.runDestination(tx, group.batch_id, connector)
    : localFundingExample.destination;
  const member = members.find((m) => m.id === claim);
  const terms = member?.terms;
  if (
    !member ||
    !terms ||
    member.version + 1 !== version ||
    terms.employer !== localFundingExample.employer ||
    terms.payer !== localFundingExample.employer ||
    terms.currency !== 'USD' ||
    terms.connector !== connector ||
    terms.limitCents !== localFundingExample.runLimitCents ||
    group.total > terms.limitCents ||
    terms.destination !== destination ||
    terms.payee !== localFundingExample.payee ||
    !(await tx.local_events.count({
      where: { claim_id: claim, action: 'APPROVE', revision: terms.approvalRevision },
    }))
  )
    throw Error('FINANCE_REVIEW_CHANGED');
  const grants = await tx.audit_events.findMany({
    where: { entity: 'local_operations', entity_id: trace, action: 'GROUP_RELEASE_AUTHORIZED' },
  });
  if (
    preview
      ? grants.length !== 0
      : grants.length !== 1 ||
        grants[0]?.actor !== 'simulated finance' ||
        (grants[0].employee_id
          ? grants[0].employee_role !== 'finance'
          : grants[0].employee_role !== null)
  )
    throw Error('GROUP_RELEASE_REQUIRED');
}
