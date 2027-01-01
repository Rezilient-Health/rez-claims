import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { SetupAdvice, setupDiagnostics, paymentChecks as required, paymentReadiness, setupChecklist, PaymentSetupBoard, type PaymentSetupCommand, localFundingExample } from '@rez-claims/contracts';
import { checkCommandAccess, VerificationError, immediateCommand, useWorkspaceEvidence, useWorkspaceSubmit } from './commandAccess.js';
import type { SetupHold } from './paymentRouting.js';
import './paymentIntegrations.css';

const path = '/api/payment-integrations';
type Row = PaymentSetupBoard[number];
type Action = Exclude<PaymentSetupCommand['action'],'set_funding_policy'|'refresh_funds'|'fund'|'balance'|'request_funding'>;
const banks = { 'stripe-connect-test': 'Stripe Connect test', 'sandbox-bank': 'Test bank', 'sandbox-alternate': 'Alternate test bank' };
const statuses = {
  new: 'Setup required', connected: 'Test required', failed: 'Test failed', tested: 'Finance review',
  verified: 'Connection verified · Activation pending', selected: 'Active for new payments', disabled: 'Disabled',
};
const outcomes = {
  connected: 'Connected', tested: 'Connection test passed', failed: 'Connection test failed',
  verified: 'Readiness verified', selected: 'Selected for payments', disabled: 'Connection disabled',
};
const labels = {
  connect: 'Connect', reconnect: 'Reconnect', test: 'Test connection', verify: 'Verify readiness',
  select: 'Activate connection', disable: 'Disable connection',
};
const guidance = {
  connect: 'Confirm the organization and masked destination before connecting this sandbox bank.',
  reconnect: 'Reconnect the same destination, then test access and repeat Finance review.',
  test: 'Check funding access and support for payouts, status, settlement and returns. No money moves.',
  verify: 'Compare the funding source and destination with the approved enrollment. Verify readiness only if all three checks pass.',
  select: 'Activate this connection for new reservations. Existing payments stay with their original bank. Finance must still authorize payment.',
  disable: 'This pauses new use and access to pending payments. Reconnection requires a new test and Finance review.',
};
export function usePaymentBoard(queryKey: string[], enabled = true) {
  const { read, confirm } = useWorkspaceEvidence();
  return useQuery({
    queryKey, enabled, gcTime: 0, refetchInterval: 15000,
    retry: (failures, error) => failures === 0 && error instanceof TemporaryReadFailure,
    retryDelay: 750,
    queryFn: async ({ signal }) => {
      const response = await read(path, { signal, cache: 'no-store' }).catch(error => {
        if (!signal.aborted && error instanceof TypeError) throw new TemporaryReadFailure();
        throw error;
      });
      if (response.status >= 500) throw new TemporaryReadFailure();
      if (!response.ok) throw Error();
      const rows = PaymentSetupBoard.parse(await response.json());
      await confirm(signal);
      return { rows, diagnostic: response.headers.get('x-setup-diagnostic') === 'available' };
    },
  });
}
class TemporaryReadFailure extends Error {}

export function PaymentIntegrations({ role, hold }: { role: 'finance' | 'admin'; hold?: SetupHold }) {
  const query = usePaymentBoard(['operations', 'payment-routing', role]);
  const [params] = useSearchParams();
  const selected = params.get('connection') ?? '';
  const integration = params.get('view') === 'Integration' || role === 'admin';
  return <>
    <Link className="connection-back" to={integration ? '/operations?tab=Claims&view=Integration' : '/operations?tab=Payments&view=Finance'}>
      ← {integration ? 'Integration work queue' : 'Finance queue'}
    </Link>
    <PaymentSetupPanel key={selected} initial={selected} hold={hold} role={role} query={query} />
  </>;
}

export function PaymentSetupPanel({ role, connection, query, initial, hold }: {
  hold?: SetupHold;
  initial?: string;
  role: 'finance' | 'admin'; connection?: string; query: ReturnType<typeof usePaymentBoard>;
}) {
  const submit = useWorkspaceSubmit();
  const [selected, pick] = useState(initial ?? '');
  const list = { data: query.data?.rows, refetch: query.refetch, isFetching: query.isFetching, isError: query.isError };
  const update = useMutation({
    ...immediateCommand,
    mutationFn: async (command: PaymentSetupCommand) => {
      if (!navigator.onLine) throw Error();
      const result = await submit(path, {
        method: 'POST', body: JSON.stringify(command),
        headers: { 'content-type': 'application/json', 'x-synthetic-run': '1' },
      });
      if (!result.ok) throw Error();
      PaymentSetupBoard.parse(await result.json());
    },
    onSettled: async () => { await list.refetch(); },
  });
  const row = connection ? list.data?.find(item => item.id === connection) : selected ? list.data?.find(item => item.id === selected) : list.data?.find(item => item.stripe?.singleOperator) ?? list.data?.[0];
  const accounts = [...new Map(list.data?.map(item => [item.account, item.organization])).entries()];
  const connections = list.data?.filter(item => item.account === row?.account) ?? [];
  const busy = update.isPending || list.isFetching;
  return <section className="panel payment-settings" aria-label="Payment integrations">
    <header><h2>{connection ? "Payment setup" : "Connections setup"}</h2>
      <button className="claim-button" disabled={busy} onClick={() => void list.refetch()}>Refresh</button>
    </header>
    {list.isError ? <p role="alert">Unable to verify your connections. Refresh to try again.</p> :
      !list.data ? <p role="status">Checking connections…</p> :
      !list.data.length ? <p>No sandbox connections are assigned to your organizations.</p> : <>
        {hold && hold.connection === row?.id && <div role="status" className="connection-payment-hold">
          <strong>Payment on hold</strong>
          <span>Claim {hold.claim.slice(0, 8).toUpperCase()} · Approved · {hold.owner}</span>
          <p>{hold.title === 'Activate verified connection'
            ? 'Finance verified the connection. Integration must activate it before Finance can reserve funds. Activation does not send a payment.'
            : hold.reason}</p>
        </div>}
        {!connection && !initial && (list.data.length > 1 || !row) && <div className="connection-selectors">
          {(accounts.length > 1 || !row) && <label>Funding account
            <select value={row?.account ?? ''} disabled={busy} onChange={e => {
              const first = list.data?.find(item => item.account === e.target.value);
              if (first) { update.reset(); pick(first.id); }
            }}>
              {!row && <option value="">Choose an account</option>}
              {accounts.map(([id, organization]) => <option key={id} value={id}>
                {organization} · {id.slice(0, 8)}
              </option>)}
            </select>
          </label>}
          {connections.length > 1 && <label>Bank connection
            <select value={row?.id} disabled={busy} onChange={e => { update.reset(); pick(e.target.value); }}>
              {connections.map(item => <option key={item.id} value={item.id}>
                {banks[item.provider]} · {item.destination}
              </option>)}
            </select>
          </label>}
        </div>}
        {update.isError && <p role="alert">Update unconfirmed. Review the latest status and your role before trying again.</p>}
        {(connection || selected) && !row && <p role="alert">Payment account unavailable. Refresh the connection list.</p>}
        {row && <Connection key={[row.id, row.revision, row.profileRevision, row.available, row.independent, role, query.data?.diagnostic, update.failureCount].join(':')}
          targeted={!!initial} focused={!!connection} diagnostic={!!query.data?.diagnostic} row={row} finance={role === 'finance'} busy={busy} save={update.mutate} />}
      </>}
  </section>;
}

function Connection({ row, finance, busy, save, diagnostic, focused, targeted }: {
  targeted: boolean;
  focused: boolean;
  diagnostic: boolean;
  row: Row; finance: boolean; busy: boolean; save: (command: PaymentSetupCommand) => void;
}) {
  const [choice, choose] = useState<Action>();
  const [checks, setChecks] = useState([false, false, false]);
  const evidence = paymentReadiness(row, finance ? 'finance' : 'admin');
  const { action, conflict, missing } = evidence;
  const owner = evidence.owner === 'finance' ? 'Finance' : 'Integration admin';
  const instructions = row.stripe?.singleOperator && row.status === 'tested' && !finance && !evidence.conflict
    ? ['Open Finance to verify the funding account and destination.', 'Return here to select the verified account.']
    : setupChecklist(evidence);
  const submit = useWorkspaceSubmit();
  const advice = useMutation({
    ...immediateCommand,
    mutationFn: async () => {
      const response = await submit(path + '/diagnostic', {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-synthetic-run': '1' },
        body: JSON.stringify({
          account: row.account, connection: row.id, revision: row.revision, profileRevision: row.profileRevision,
        }),
      });
      if (!response.ok) throw Error();
      return SetupAdvice.parse(await response.json());
    },
  });
  const readiness = useMutation({
    ...immediateCommand,
    mutationFn: async () => {
      const response = await submit(path, {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-synthetic-run': '1' },
        body: JSON.stringify({
          action: 'balance', readiness: true, confirmed: true, account: row.account,
          connection: row.id, revision: row.revision, profileRevision: row.profileRevision,
        }),
      });
      if (!response.ok) { await checkCommandAccess(response); throw Error(); }
      const checked = PaymentSetupBoard.parse(await response.json()).find(item =>
        item.id === row.id && item.account === row.account && item.status === 'tested' &&
        item.revision === row.revision && item.profileRevision === row.profileRevision &&
        item.stripe?.claim === row.stripe?.claim && item.stripe?.amount === row.stripe?.amount);
      if (checked?.stripe?.readinessCents === undefined) throw Error();
      return checked.stripe.readinessCents;
    },
  });
  const stripeReview = action === 'verify' && row.stripe;
  const disable = !targeted && !focused && !finance && row.status !== 'new' && row.status !== 'disabled';
  const blocked = !row.available || missing.length > 0;
  const test = row.history.find(event => event.command === 'test');
  function confirm() {
    if (!choice || busy) return;
    const base = {
      account: row.account, connection: row.id, revision: row.revision,
      profileRevision: row.profileRevision, confirmed: true as const,
    };
    if (choice === 'verify' && row.stripe) {
      if (!stripeReview || !readiness.isSuccess) return;
      save({ ...base, action: choice, automatic: true });
    } else if (choice === 'verify') {
      if (!checks.every(Boolean)) return;
      save({ ...base, action: choice, fundingVerified: true, payeeVerified: true, payoutVerified: true });
    } else save({ ...base, action: choice });
    choose(undefined);
    setChecks([false, false, false]);
  }
  return <>
    <div className="connection-grid">
    <div className="connection-summary">
      <header><strong>{banks[row.provider]} · Sandbox</strong>
        <span role="status" data-connection-state={row.status}>{statuses[row.status]}</span></header>
      {focused && row.stripe ? <p>{row.stripe.payer} · Account …{row.stripe.platformSuffix}<br/>Provider …{row.stripe.providerSuffix} · Recipient …{row.stripe.recipient}<br/>Test bank {row.destination}</p> : <>
      {row.stripe?.singleOperator && <p>One sandbox operator can complete setup and payment. Each step requires confirmation.</p>}
      <dl>
        <div><dt>Funding account</dt><dd>{row.organization} · {row.account.slice(0, 8)}</dd></div>
        {row.stripe ? <div><dt>Payer · Stripe account</dt><dd>{row.stripe.payer} · …{row.stripe.platformSuffix}</dd></div> :
          <div><dt>Provider</dt><dd>{localFundingExample.payee}</dd></div>}
        {row.stripe && <><div><dt>Claim</dt><dd>{row.stripe.claim.slice(0,8)}</dd></div>
          <div><dt>Provider NPI · Recipient</dt><dd>…{row.stripe.providerSuffix} · …{row.stripe.recipient}</dd></div></>}
        <div><dt>Destination</dt><dd>{row.destination}</dd></div>
      </dl>
      {row.stripe && <p>Manual test payouts only. Finance investigates failures and returns separately.</p>}
      <div className="connection-capabilities">
        {required.filter(([key]) => key !== 'returns' || !row.stripe).map(([key, label]) => <span key={key} data-supported={row.capabilities.includes(key)}>
          {row.capabilities.includes(key) ? '✓ ' : 'Missing · '}{label}
        </span>)}
      </div>
      {test && row.status !== 'connected' && row.status !== 'disabled' &&
        <p>Last access test · {test.result === 'tested' ? 'Passed' : 'Failed'} · {new Date(test.at).toLocaleString()}</p>}
      </>}
    </div>
    <div className="connection-step">
      <header><strong>{choice ? labels[choice] : blocked ? 'Integration review required' : conflict ? 'Independent review needed' : evidence.step ? 'Next step · ' + owner : 'Ready for Finance'}</strong>
      </header>
      {blocked && <p role="alert">{!row.available ? 'Connection unavailable. ' : ''}
        {missing.length ? 'Missing capabilities. ' : ''}Integration must restore access before use.</p>}
      {choice ? <>
        {choice === 'verify' && row.stripe ? <>
          {readiness.isPending && <p role="status">Checking payer, provider and bank…</p>}
          {readiness.isError && <>
            <p role="alert">{readiness.error instanceof VerificationError ? readiness.error.message : 'Could not verify the payment route. Check the payer and provider enrollment with Integration before continuing.'}</p>
            <button className="claim-button" disabled={busy} onClick={() => readiness.mutate()}>Retry checks</button>
          </>}
          {readiness.isSuccess && <RouteChecks stripe={row.stripe} available={readiness.data} destination={row.destination} />}
        </> : <p>{guidance[choice]}</p>}
        {choice === 'verify' && !row.stripe && ['I verified the funding account.', 'I matched the provider and destination.', 'I verified payout readiness.'].map((text, i) =>
          <label className="payment-attestation" key={text}>
            <input type="checkbox" checked={checks[i]} disabled={busy}
              onChange={() => setChecks(checks.map((value, index) => index === i ? !value : value))} />
            <span>{text}</span>
          </label>)}
        <div className="connection-actions">
          <button className="claim-button" disabled={busy} onClick={() => { choose(undefined); setChecks([false,false,false]); }}>Cancel</button>
          <button className="claim-button primary" disabled={busy || (choice === 'verify' && (row.stripe ? !stripeReview || !readiness.isSuccess : !checks.every(Boolean)))}
            onClick={confirm}>Confirm {choice === 'verify' ? 'verification' : ({select:'activation', connect:'connection', reconnect:'reconnection', disable:'deactivation', test:'test'} as const)[choice]}</button>
        </div>
      </> : <>
        {row.current && row.status === 'selected' && !blocked
          ? <p>Eligible approved claims return to the Finance queue automatically. Finance checks funding and authorizes each payment.</p>
          : stripeReview ? <p>Check the payer balance, provider and bank automatically. No funds move.</p>
          : !row.stripe && !focused && row.status !== 'failed' ? <ol aria-label="Setup checklist">
          {instructions.map(line => <li key={line}>{line}</li>)}
        </ol> : <p>{blocked ? 'Keep affected payments on hold.' : conflict ? instructions[1]
          : action ? guidance[action] : instructions[0]}</p>}
        {row.status === 'failed' && action === 'test' && <>
          {diagnostic && !advice.isSuccess && <button className="claim-button"
            disabled={busy || advice.isPending} onClick={() => advice.mutate()}>
            {advice.isPending ? 'Checking…' : 'Prioritize checks with AI'}
          </button>}
          {advice.isError && <p role="alert">Guidance unavailable. Use the checks below or refresh.</p>}
          <strong>{advice.data ? 'AI suggested order · Cause unconfirmed' : 'Before retrying'}</strong>
          <ol>{Object.entries(setupDiagnostics)
            .sort(([a], [b]) => Number(b === advice.data?.first) - Number(a === advice.data?.first))
            .map(([key, line]) => <li key={key}>{line}</li>)}</ol>
        </>}
        <div className="connection-actions">
          {disable && <button className="claim-button" disabled={busy} onClick={() => choose('disable')}>{labels.disable}</button>}
          {action && <button className="claim-button primary" disabled={busy}
            onClick={() => {
              choose(action);
              if (stripeReview) readiness.mutate();
            }}>{stripeReview ? 'Check readiness' : labels[action]}</button>}
        </div>
      </>}
    </div>
    </div>
  </>;
}

function ConnectionEvents({ row }: { row: Row }) {
  return <>{row.history.map(event => <div className="connection-event" key={event.revision}>
    <strong>{event.role === 'admin' ? 'Integration' : 'Finance'} · {outcomes[event.result]}</strong>
    <time dateTime={event.at}>{new Date(event.at).toLocaleString()}</time>
  </div>)}</>;
}

export function PaymentSetupAudit({ batch, claim }: { batch: string; claim: string }) {
  const query = usePaymentBoard(['operations', 'payout', batch, claim]);
  if (query.isError) return <p role="alert">Payment setup history unavailable.</p>;
  if (query.isPending) return <p role="status">Checking payment setup history…</p>;
  const row = query.data.rows.find(r => r.account === batch && r.stripe?.claim === claim);
  if (!row?.history.length) return null;
  return <details className="payment-setup-audit">
    <summary>Payment setup · {row.history.length} recent events</summary>
    <ConnectionEvents row={row} />
  </details>;
}

function RouteChecks({ stripe, available, destination }: {
  stripe: NonNullable<Row['stripe']>; available: number; destination: string;
}) {
  const usd = (cents: number) => '$' + (cents / 100).toFixed(2);
  return <div className="route-checks" role="status">
    <strong>{stripe.offline ? 'Simulated checks' : 'Stripe sandbox checks'}</strong>
    <span>Funding account matched · {stripe.payer} …{stripe.platformSuffix}</span>
    <span>Provider …{stripe.providerSuffix} matched to recipient …{stripe.recipient}</span>
    <span>Bank verified · {destination} · Payouts enabled</span>
    <strong>{usd(available)} available · {usd(stripe.amount)} payable</strong>
    <span>{available < stripe.amount
      ? 'Request ' + usd(stripe.amount - available) + ' more after setup. Payment stays on hold.'
      : 'Funds available. Confirming setup does not authorize payment.'}</span>
  </div>;
}
