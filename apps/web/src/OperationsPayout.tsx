import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { PaymentSetupBoard, type LocalCommand, type LocalRuns } from '@rez-claims/contracts';
import { useWorkspaceEvidence } from './commandAccess.js';
import { money } from './demoModel.js';
import './operationsPayout.css';

type Batch = LocalRuns[number];
type Props = {
  batch: Batch;
  claim: Batch['claims'][number];
  can: (action: string) => boolean;
  send: (command: LocalCommand) => void;
  blocked: boolean;
};

export function OperationsPayout(props: Props) {
  const { read, confirm } = useWorkspaceEvidence();
  const query = useQuery({
    queryKey: ['operations', 'payout', props.batch.id, props.claim.id],
    gcTime: 0,
    retry: false,
    queryFn: async ({ signal }) => {
      const response = await read('/api/payment-integrations', { signal, cache: 'no-store' });
      if (!response.ok) throw Error();
      const rows = PaymentSetupBoard.parse(await response.json());
      await confirm(signal);
      return rows.filter((r) => r.account === props.batch.id && r.stripe?.claim === props.claim.id);
    },
  });
  if (query.isError)
    return <p role="alert">Payment connection unavailable. Refresh before authorizing.</p>;
  const row = query.data?.[0];
  if (!row?.stripe) return null;
  return (
    <Instruction
      {...props}
      blocked={props.blocked || query.isFetching}
      key={[props.claim.id, props.claim.version, row.revision, row.stripe.events.length].join('-')}
      route={row}
      receipt={row.stripe}
    />
  );
}

type Row = PaymentSetupBoard[number];
function Instruction({
  batch,
  claim,
  blocked,
  send,
  can,
  route,
  receipt,
}: Props & {
  route: Row;
  receipt: NonNullable<Row['stripe']>;
}) {
  const [confirmed, check] = useState(false);
  const { id, version, review, payment, bankDispatch } = claim;
  const { amount, events } = receipt;
  const last = events.at(-1)?.stage;
  const mismatch =
    !review ||
    review.total !== amount ||
    review.schedule !== receipt.schedule ||
    !claim.submission?.billingNpi?.endsWith(receipt.providerSuffix);
  const active =
    route.available &&
    (receipt.bound ? ['selected', 'verified'].includes(route.status) : route.current);
  const balances = batch.ledger?.balances;
  const adjustment =
    review && review.lines.every((l) => l.adjustment !== null)
      ? review.lines.reduce((n, l) => n + (l.adjustment ?? 0), 0)
      : null;
  let message = '';
  let label = '';
  let command: LocalCommand | undefined;
  let approval = false;
  if (mismatch || !balances || blocked)
    message = 'Verify the claim, schedule and ledger before continuing.';
  else if (!receipt.enabled && !receipt.bound)
    message = 'This claim has no active sandbox authorization.';
  else if (!active)
    message = 'Integration must complete connection setup and Finance verification.';
  else if (!receipt.bound && !['NONE', 'AWAITING_FUNDS'].includes(payment))
    message = 'Reserved on another connection. Keep the original instruction.';
  else if (last === 'failed' || last === 'canceled')
    message = 'Payout stopped. Finance must reconcile the transfer before recovery. Do not resend.';
  else if (payment === 'NONE' || payment === 'AWAITING_FUNDS') {
    if (balances.available < amount)
      message = 'Insufficient employer funds. Review funding with Finance.';
    else {
      label = 'Reserve ' + money(amount);
      command = { id, version, action: 'reserve' };
    }
  } else if (payment === 'RESERVED') {
    if (bankDispatch && last !== 'transferred') {
      message = 'Outcome unconfirmed. Check the original instruction without resending.';
      command = { id, version, action: 'initiate', lookupOnly: true };
      label = 'Check Stripe status';
    } else if (!receipt.enabled) message = 'Test transaction authorization required.';
    else {
      approval = true;
      label =
        last === 'transferred' ? 'Continue bank payout' : 'Authorize ' + money(amount) + ' payout';
      message =
        last === 'transferred'
          ? 'Transfer received. Continue only the connected bank payout.'
          : 'Confirm the approved amount and destination. This sends a test transfer and connected payout.';
      command = {
        id,
        version,
        action: 'initiate',
        stripeAuthorization: { connection: route.id, confirmed: true },
      };
    }
  } else if (payment === 'INITIATED' && bankDispatch?.state === 'ACCEPTED') {
    message = 'Finance can record settlement only when Stripe confirms the payout was paid.';
    label = 'Check and record settlement';
    command = {
      id,
      version,
      action: 'settle',
      confirmedCents: amount,
      bankReference: bankDispatch.reference,
    };
  } else if (payment === 'SETTLED' && claim.remit === 'ACKNOWLEDGED') {
    label = 'Reconcile payment';
    command = { id, version, action: 'reconcile' };
  } else
    message =
      payment === 'RECONCILED'
        ? 'Ledger reconciled. Epic posting is a separate check.'
        : 'Review the linked 835 and acknowledgment before reconciliation.';
  return (
    <section className="ops-payout" aria-label="Stripe sandbox payout">
      <div className="ops-event">
        <strong>
          {receipt.offline
            ? 'Offline test · Simulated Stripe responses'
            : 'Stripe Connect · Sandbox'}
        </strong>
        <span>Test funds only</span>
      </div>
      <p>
        WakeMed funds this claim. Rezilient administers payment to the synthetic billing provider.
      </p>
      <dl>
        <div>
          <dt>Provider NPI</dt>
          <dd>…{receipt.providerSuffix}</dd>
        </div>
        <div>
          <dt>Recipient · Test bank</dt>
          <dd>
            …{receipt.recipient} · …{route.destination.slice(-4)}
          </dd>
        </div>
        <div>
          <dt>Synthetic schedule</dt>
          <dd>
            {receipt.schedule.slice(0, 8)} · {review?.lines.map((l) => l.entryId).join(', ')}
          </dd>
        </div>
        <div>
          <dt>Employer available</dt>
          <dd>{balances ? money(balances.available) : 'Check ledger'}</dd>
        </div>
        <div>
          <dt>Billed</dt>
          <dd>{claim.submission ? money(claim.submission.billedCents) : 'Check 837'}</dd>
        </div>
        <div>
          <dt>Adjusted</dt>
          <dd>{adjustment === null ? 'Check schedule' : money(adjustment)}</dd>
        </div>
        <div>
          <dt>Member responsibility</dt>
          <dd>
            {claim.submission && adjustment !== null
              ? money(claim.submission.billedCents - adjustment - amount)
              : 'Check 837'}
          </dd>
        </div>
        <div>
          <dt>Approved payable</dt>
          <dd>{money(amount)}</dd>
        </div>
        <div>
          <dt>Stripe at last funding check</dt>
          <dd>{receipt.available === null ? 'Refresh at next check' : money(receipt.available)}</dd>
        </div>
        <div>
          <dt>835 release policy</dt>
          <dd>{batch.trigger === 'INITIATION' ? 'On initiation' : 'On settlement'}</dd>
        </div>
      </dl>
      {events.map((e) => (
        <div className="ops-event" key={e.stage}>
          <strong>
            {e.stage[0]?.toUpperCase()}
            {e.stage.slice(1).replace('_', ' ')} {e.reference}
          </strong>
          <time>{new Date(e.at).toLocaleString()}</time>
        </div>
      ))}
      {message && <p role="status">{message}</p>}
      {approval && (
        <label className="ops-confirm">
          <input type="checkbox" checked={confirmed} onChange={(e) => check(e.target.checked)} />
          <span>I independently verified the provider, funding and reimbursement.</span>
        </label>
      )}
      {command && (
        <button
          className="claim-button primary"
          disabled={!can(command.action) || (approval && !confirmed)}
          onClick={() => {
            if (command) {
              check(false);
              send(command);
            }
          }}
        >
          {label}
        </button>
      )}
    </section>
  );
}
