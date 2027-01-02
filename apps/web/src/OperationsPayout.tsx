import { RefreshRequest, useExpiredBalance } from './PayerFunding.js';
import { useEffect, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { PaymentSetupBoard, type LocalCommand, type LocalRuns } from '@rez-claims/contracts';
import { checkCommandAccess, VerificationError, immediateCommand, useWorkspaceSubmit } from './commandAccess.js';
import { money } from './demoModel.js';
import { usePaymentBoard } from './PaymentIntegrations.js';
import './operationsPayout.css';

type Batch = LocalRuns[number];
type Props = {
  batch: Batch;
  claim: Batch['claims'][number];
  can: (action: string) => boolean;
  send: (command: LocalCommand) => void;
  blocked: boolean;
};

export function useClaimRoute(props: Props) {
  return usePaymentBoard(['operations', 'payout', props.batch.id, props.claim.id]);
}

export function OperationsPayout(props: Props) {
  const query = useClaimRoute(props);
  return <ClaimPayout {...props} query={query} />;
}

export function ClaimPayout({
  query,
  ...props
}: Props & { query: ReturnType<typeof useClaimRoute> }) {
  if (query.isError) return <ConnectionRetry retry={query.refetch} busy={query.isFetching} />;
  const row = claimAccount(query, props);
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

export function claimAccount(query: ReturnType<typeof useClaimRoute>, props: Props) {
  return query.data?.rows.find(
    (r) => r.account === props.batch.id && r.stripe?.claim === props.claim.id,
  );
}

export function ConnectionRetry({ retry, busy }: { retry: () => void; busy: boolean }) {
  return (
    <div role="alert">
      <p>Payment connection could not be verified. Payment actions are paused.</p>
      <button className="claim-button" disabled={busy} onClick={() => retry()}>
        Retry connection check
      </button>
    </div>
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
  const submit = useWorkspaceSubmit();
  const cache = useQueryClient();
  const expired = useExpiredBalance(receipt.position?.expires);
  const [confirmFunding, setConfirmFunding] = useState(false);
  const funding = useMutation({
    ...immediateCommand,
    mutationFn: async (action: 'fund' | 'balance' | 'request_funding') => {
      const response = await submit('/api/payment-integrations', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-synthetic-run': '1' },
        body: JSON.stringify({
          action,
          account: batch.id,
          connection: route.id,
          revision: route.revision,
          profileRevision: route.profileRevision,
          ...(action === 'request_funding' && receipt.available !== null
            ? { cents: receipt.amount - receipt.available } : {}),
          ...(action === 'fund' ? { cents: receipt.fundingCents } : {}),
          confirmed: true,
        }),
      });
      if (!response.ok) { await checkCommandAccess(response); throw Error(); }
      PaymentSetupBoard.parse(await response.json());
    },
    onSettled: async (_data, _error, action) => {
      if (action === 'fund') setConfirmFunding(false);
      await cache.invalidateQueries({ queryKey: ['operations', 'payout', batch.id, claim.id] });
    },
  });
  const [confirmation, check] = useState<string | false>(false);
  const recovery = receipt.recovery;
  const retry = recovery?.stage === 'rejected';
  const confirmLog = recovery?.stage === 'review';
  const confirmationKey = [receipt.position?.observed, recovery?.stage, recovery?.request, receipt.events.length].join(':');
  const confirmed = confirmation === confirmationKey;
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
  const beforeReserve = payment === 'NONE' || payment === 'AWAITING_FUNDS';
  const beforeTransfer = payment === 'RESERVED' && receipt.bound && ((!bankDispatch && !last) || (retry && !!bankDispatch));
  const fundingWindow = beforeReserve || beforeTransfer;
  // Verify the retained reservation once per rejection. Never replay a dispatch.
  const recoveryKey = retry && beforeTransfer ? [route.id, id, recovery.request].join(':') : '';
  const started = useRef('');
  const mayRefresh = !!recoveryKey && active && route.current && receipt.enabled &&
    !blocked && !mismatch && !!balances && claim.claim === 'APPROVED' && can('initiate') &&
    receipt.fundingState !== 'requested' && !receipt.refresh?.deposit?.disputed;
  const refreshBalance = funding.mutate;
  useEffect(() => {
    if (!mayRefresh || started.current === recoveryKey || funding.isPending) return;
    started.current = recoveryKey;
    check(false);
    refreshBalance('balance');
  }, [mayRefresh, recoveryKey, funding.isPending, refreshBalance]);
  const verifying = !!recoveryKey && (funding.isPending || (mayRefresh && started.current !== recoveryKey));
  const needsRecheck = !!recoveryKey && (expired || receipt.available === null || funding.isError ||
    !receipt.position?.fresh || receipt.position.pending || !!receipt.position.shortage || receipt.position.reserved < amount);
  const short = !expired && receipt.available !== null && receipt.available < amount;
  const needsFunds = !receipt.refresh &&
    claim.claim === 'APPROVED' &&
    beforeReserve &&
    short &&
    !receipt.bound &&
    receipt.enabled &&
    active &&
    !blocked &&
    !mismatch &&
    !!balances &&
    receipt.fundingState === 'none';
  const canFund = needsFunds && !receipt.requestRecord?.needsSecond && !receipt.position?.pending && (route.independent || receipt.singleOperator) &&
    receipt.fundingCents !== null;
  const step =
    payment === 'RECONCILED'
      ? 4
      : payment === 'SETTLED'
        ? 3
        : payment === 'INITIATED'
          ? 2
          : payment === 'RESERVED' && !(beforeTransfer && (expired || receipt.available === null || receipt.position?.shortage))
            ? 1
            : 0;
  if (claim.claim !== 'APPROVED') message = 'Claims Review must approve this claim first.';
  else if (mismatch || !balances || blocked)
    message = 'Verify the claim, schedule and ledger before continuing.';
  else if (!receipt.enabled && !receipt.bound)
    message = 'This claim has no active sandbox authorization.';
  else if (!active)
    message = 'Integration must complete connection setup and Finance verification.';
  else if (!receipt.bound && !['NONE', 'AWAITING_FUNDS'].includes(payment))
    message = 'Reserved on another connection. Keep the original instruction.';
  else if (last === 'failed' || last === 'canceled')
    message = 'Payout stopped. Finance must reconcile the transfer before recovery. Do not resend.';
  else if (receipt.fundingState === 'requested')
    message =
      'Funding unconfirmed. Reconcile the original request before continuing. Do not resend.';
  else if (fundingWindow && receipt.refresh?.deposit?.disputed)
    message = 'Finance must investigate the disputed deposit in Stripe and recheck the payer balance.';
  else if (verifying) message = 'Checking the payer balance and protected reserve…';
  else if (recoveryKey && (!mayRefresh || !funding.isSuccess || !receipt.position?.fresh))
    message = !mayRefresh ? 'Finance must verify access to the original payment connection.' :
      'A current payer balance is required. The reservation remains in place.';
  else if (fundingWindow && receipt.position?.pending)
    message = 'Funding is pending. Check the payer balance before release.';
  else if (fundingWindow && (expired || receipt.available === null || funding.isError))
    message = beforeTransfer
      ? 'Check the payer balance to verify the existing reservation before payout.'
      : 'Check this payer’s available balance before reserving funds.';
  else if (beforeTransfer && receipt.position?.shortage)
    message = 'Payment on hold. The payer account is short by ' + money(receipt.position.shortage) +
      '. Finance must verify cleared funds. The reservation remains in place.';
  else if (recoveryKey && receipt.position && receipt.position.reserved < amount)
    message = 'Payment on hold. Finance must match the reservation to this claim.';
  else if (beforeReserve && short)
    message = needsFunds || receipt.refresh ? '' : 'Insufficient funds. Verify any pending deposit before continuing.';
  else if (beforeReserve) {
    if (balances.available < amount)
      message = 'Local ledger limit reached. Finance must reconcile this run before reservation.';
    else {
      label = 'Reserve ' + money(amount);
      command = { id, version, action: 'reserve' };
    }
  } else if (payment === 'RESERVED') {
    if (bankDispatch && confirmLog && receipt.enabled) {
      message = 'The matched Stripe log shows a recipient capability rejection. Recording it keeps the reservation and sends no funds.';
      approval = true;
      label = 'Record rejected transfer';
      command = {id, version, action:'initiate', stripeAuthorization:{leg:'review_rejection', connection:route.id, confirmed:true}};
    } else if (bankDispatch && last !== 'transferred' && !retry) {
      message = recovery?.stage === 'retry_rejected'
        ? 'Replacement rejected. Integration must reconcile both attempts with Stripe. Further transfers are blocked.'
        : last === 'sending'
          ? 'Check Stripe status. If no transfer is found, ask Integration to match the original POST /v1/transfers log to this reservation. Keep the funds reserved.'
          : 'Outcome unconfirmed. Check the original instruction without resending.';
      command = { id, version, action: 'initiate', lookupOnly: true };
      label = 'Check Stripe status';
    } else if (!receipt.enabled) message = 'Test transaction authorization required.';
    else {
      approval = true;
      label =
        last === 'transferred' ? 'Authorize ' + money(amount) + ' bank payout' : retry ? 'Approve payment · ' + money(amount) : 'Authorize ' + money(amount) + ' transfer';
      message =
        last === 'transferred'
          ? 'Transfer received. Continue only the connected bank payout.'
          : retry ? 'Balance verified. Approval sends the reserved amount to the provider’s Stripe account. Bank payout is separate.'
          : 'Transfer the approved amount to the provider’s connected account. The bank payout requires a separate confirmation.';
      command = {
        id,
        version,
        action: 'initiate',
        stripeAuthorization: { leg:last==='transferred'?'payout':retry?'retry_transfer':'transfer', connection: route.id, confirmed: true },
      };
    }
  } else if (payment === 'INITIATED' && bankDispatch?.state === 'ACCEPTED') {
    message =
      last === 'pending' || last === 'in_transit'
        ? 'Payout pending. Check again after the bank updates its status.'
        : 'Finance can record settlement only when Stripe confirms the payout was paid.';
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
        <span>
          {receipt.singleOperator ? 'Single operator · Test funds only' : 'Test funds only'}
        </span>
      </div>
      <div className="payer-path">
        <div>
          <small>Payer · …{receipt.platformSuffix}</small>
          <strong>{receipt.payer}</strong>
        </div>
        <div>
          <small>Administrator</small>
          <strong>Rezilient</strong>
        </div>
        <div>
          <small>Provider · …{receipt.providerSuffix}</small>
          <strong>{money(amount)}</strong>
        </div>
      </div>
      <ol className="payment-steps">
        {['Funding', 'Dispatch', 'Settlement', '835 & ledger'].map((name, i) => (
          <li key={name} aria-current={i === step ? 'step' : undefined} data-done={i < step}>
            {name}
          </li>
        ))}
      </ol>
      <div className="ops-event">
        <span>Available for claims at last check</span>
        <strong>
          {expired || receipt.available === null ? 'Awaiting verification' : money(receipt.available)}
        </strong>
      </div>
      {claim.claim === 'APPROVED' &&
        fundingWindow && !recoveryKey &&
        route.current && active &&
        !blocked &&
        (!confirmFunding || expired) && (
          <button
            className="claim-button"
            disabled={funding.isPending}
            onClick={() => { check(false); funding.mutate('balance'); }}
          >
            Check payer balance
          </button>
        )}
      {(beforeReserve || (beforeTransfer && receipt.refresh?.open)) && <RefreshRequest route={route} disabled={blocked || mismatch || funding.isPending || funding.isError} />}
      {receipt.fundingRef && <p>Test funding confirmed · {receipt.fundingRef}</p>}
      {needsFunds && !receipt.position?.pending && receipt.available !== null && !receipt.requestedShortfall && (
        <div className="fund-confirm">
          <p>Record the shortfall for {receipt.payer} in Finance. No external message or payment will be sent.</p>
          <button className="claim-button primary" disabled={funding.isPending}
            onClick={() => funding.mutate('request_funding')}>
            Request funding · {money(amount - receipt.available)}
          </button>
        </div>
      )}
      {receipt.position?.pending && receipt.fundingState === 'none' ?
        <p>Finance must reconcile the pending deposit before requesting more funds.</p> : null}
      {beforeReserve && receipt.requestRecord && short && receipt.fundingState === 'none' && (
        <p>Request {receipt.requestRecord.id.slice(0,8).toUpperCase()} · {receipt.requestRecord.recipients.join(', ')}
          {' · Follow up by ' + new Date(receipt.requestRecord.due).toLocaleString()}
          {receipt.requestRecord.needsSecond && ' · A different Finance reviewer must confirm funding.'}
        </p>
      )}
      {beforeReserve && receipt.requestedShortfall && (
        <p role="status">Funding request recorded · {money(receipt.requestedShortfall)} · {receipt.payer}.
          {short && ' Waiting for funds. Recheck the payer balance after deposit.'}</p>
      )}
      {canFund && receipt.requestedShortfall &&
        receipt.fundingCents !== null &&
        (confirmFunding ? (
          <div className="fund-confirm">
            <p>
              Add {money(receipt.fundingCents)} to {receipt.payer} · …{receipt.platformSuffix} using{' '}
              {receipt.offline ? 'simulated funds' : 'a Stripe test card'}? Test fees may reduce the
              available amount.
            </p>
            <button
              className="claim-button primary"
              disabled={funding.isPending}
              onClick={() => funding.mutate('fund')}
            >
              Confirm test funding
            </button>
            <button
              className="claim-button"
              disabled={funding.isPending}
              onClick={() => setConfirmFunding(false)}
            >
              Cancel
            </button>
          </div>
        ) : (
          <button
            className="claim-button primary"
            disabled={funding.isPending}
            onClick={() => setConfirmFunding(true)}
          >
            Fund test account · {money(receipt.fundingCents)}
          </button>
        ))}
      {funding.isError && (
        <p role="alert">{funding.error instanceof VerificationError ? funding.error.message : 'Unable to verify funding. Check the account history before proceeding.'}</p>
      )}
      <details>
        <summary>Payment details and fee schedule</summary>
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
            <dt>Available for claims</dt>
            <dd>{expired || receipt.available === null ? 'Check payer balance' : money(receipt.available)}</dd>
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
            <dt>835 release policy</dt>
            <dd>{batch.trigger === 'INITIATION' ? 'On initiation' : 'On settlement'}</dd>
          </div>
        </dl>
      </details>
      {!recovery && events.length > 0 && (
        <strong role="status">
          {receipt.offline ? 'Offline test' : 'Stripe sandbox'}{' · '}
          {last === 'paid' && !mismatch && receipt.bound && !blocked
            ? 'Payout confirmed paid · ' + money(amount)
            : last === 'failed' || last === 'canceled'
              ? 'Payout ' + last
              : 'Payment activity · Verify payout status'}
        </strong>
      )}
      {events.map((e) => (
        <div className="ops-event" key={e.stage}>
          <strong>
            {recovery && e.stage==='sending' ? 'Original attempt' : e.stage[0]?.toUpperCase()+e.stage.slice(1).replace('_', ' ')} {e.reference}
          </strong>
          <time>{new Date(e.at).toLocaleString()}</time>
        </div>
      ))}
      {claim.documents
        .filter((d) => d.kind === '835')
        .map((d) => (
          <div className="ops-event" key={d.id}>
            <span>835 · {d.id.slice(0, 8)}</span>
            <strong>{d.sent ? 'Published locally' : 'Awaiting publication'}</strong>
          </div>
        ))}
      {recovery && <div className="fund-confirm">
        <strong>{confirmLog ? 'Review rejection' : retry ? 'Original transfer rejected' : recovery.stage==='retrying' ? 'Replacement submitted for processing' : 'Replacement rejected'} · {recovery.request}</strong>
        {(retry || confirmLog) && <p>Stripe rejected the first attempt because …{receipt.recipient} couldn’t receive transfers. {money(amount)} remains reserved.</p>}

      </div>}
      {message && <p role="status">{message}</p>}
      {mayRefresh && needsRecheck && !verifying && (
        <button className="claim-button" onClick={() => { check(false); refreshBalance('balance'); }}>
          Recheck payer balance
        </button>
      )}
      {approval && (
        <label className="ops-confirm">
          <input type="checkbox" checked={confirmed} onChange={(e) => check(e.target.checked ? confirmationKey : false)} />
          <span>{confirmLog ? 'I matched the Stripe rejection, recipient and amount to this attempt.' : retry ? 'I verified the recipient and authorize one replacement transfer.' : last==='transferred' ? 'I verified the transfer and the provider’s bank destination.' : 'I verified the provider, funding and reimbursement.'}</span>
        </label>
      )}
      {command && (
        <button
          className="claim-button primary"
          disabled={funding.isPending || !can(command.action) || (approval && !confirmed)}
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
