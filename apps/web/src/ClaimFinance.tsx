import { claimTasks, investigationStep } from './claimTasks.js';
import { PayerFunding } from './PayerFunding.js';
import { usePaymentBoard } from './PaymentIntegrations.js';
import { QueueNavigation } from './queueNavigation.js';
import { claimUrl } from './ClaimEvent.js';
import { Icon } from './Icon.js';
import './financeQueue.css';
import { useContext, useState, type ComponentProps, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  bankReferenceConflicts,
  Overview,
  paymentRecordsAgree,
  paymentRegister,
  type CaseRow, type LocalRuns, type PaymentSetupBoard,
} from '@rez-claims/contracts';
import { useWorkspaceEvidence, immediateCommand } from './commandAccess.js';
import {
  OperationsPayout,
  useClaimRoute,
  ClaimPayout,
  claimAccount,
  ConnectionRetry,
} from './OperationsPayout.js';
import { setupHold } from './paymentRouting.js';
import { money } from './demoModel.js';

type Props = ComponentProps<typeof OperationsPayout> & { children: ReactNode };

export function ClaimFinance({
  enabled,
  role,
  ...props
}: Props & { enabled: boolean; role: string }) {
  const pending = props.batch.reservationGroups?.find(g => g.release === 'REQUIRED' &&
    g.verified && g.items.some(i => i.id === props.claim.id));
  if (pending && props.claim.payment === 'RESERVED' && !props.blocked && !props.claim.approvalAuditIssue)
    return <div className="next-step">
      <h3>Awaiting Finance release</h3>
      <p>Funds are reserved. Finance must authorize run {pending.trace.slice(0,8).toUpperCase()} before reviewing individual payouts.</p>
      {['finance','sandbox','admin'].includes(role) && <Link className="claim-button" to={'/operations?tab=Payments&view=Finance&ledger='+props.batch.id+'#run-'+pending.trace}>Review reserved run</Link>}
    </div>;
  if (
    !enabled ||
    (role !== 'finance' && role !== 'admin') ||
    props.batch.s3Demo ||
    props.claim.claim !== 'APPROVED'
  )
    return props.children;
  return <Account {...props} role={role} />;
}

function Account({ role, children, ...props }: Props & { role: 'finance' | 'admin' }) {
  const route = useClaimRoute(props);
  if (route.isError) return <ConnectionRetry retry={route.refetch} busy={route.isFetching} />;
  if (route.isPending) return <p role="status">Checking the claim’s payment account…</p>;
  const row = claimAccount(route, props);
  const hold = props.claim.payment === 'NONE' && setupHold(route.data.rows, props.batch.id, props.claim.id);
  if (hold) {
    const mine = role === (hold.owner === 'Finance' ? 'finance' : 'admin');
    return (
      <section className="claim-finance payment-hold" role="status">
        <strong>Payment on hold · {hold.owner}</strong>
        <div>{hold.payer} · {hold.provider} · Sandbox</div>
        <p>{hold.reason} The claim stays approved.</p>
        {mine && <Link className="claim-button" to={hold.url}>{hold.connection ? 'Open payment configuration' : 'Review organization'}</Link>}
        <button className="claim-button" disabled={route.isFetching} onClick={() => route.refetch()}>Refresh status</button>
      </section>
    );
  }
  if (!row?.stripe) return children;
  if (role === 'admin') return children;
  return <VerifiedPayment {...props} query={route} />;
}

function VerifiedPayment(props: ComponentProps<typeof ClaimPayout>) {
  const { read } = useWorkspaceEvidence();
  const { claim, batch } = props;
  const index = useQuery({
    ...immediateCommand,
    queryKey: ['operations'],
    queryFn: async ({ signal }) => {
      const result = await read('/api/operations', {
        signal,
        cache: 'no-store',
      });
      if (!result.ok) throw Error();
      return Overview.parse(await result.json());
    },
    refetchInterval: 15000,
  });
  if (index.isPending) return <p role="status">Checking the ledger…</p>;
  const rows = index.data?.rows ?? [];
  const row = rows.find((r) => r.id === claim.id && r.batch === batch.id);
  const run = index.data?.runs.find((r) => r.id === batch.id);
  const route = claimAccount(props.query, props);
  if (row && (row.patientLinkProblems?.length || (row.financeGroup && row.financeGroup.id !== route?.provisionedGroup)))
    return <p role="alert">Blocked pending Benefits &amp; Claims. Verify the patient’s organization before payment.</p>;
  const blocked =
    props.blocked ||
    index.isError ||
    !run ||
    index.data?.role !== 'finance' ||
    run.revoked.includes('payment_approver') ||
    !row ||
    !!row.reservationIssue ||
    !!row.approvalAuditIssue ||
    !!claim.bankIssue ||
    !!row.submissionIssue ||
    rows.some((r) => r.batch === batch.id && r.ledgerIssue) ||
    bankReferenceConflicts(rows).has(claim.id) ||
    !paymentRecordsAgree(batch.id, claim, row) ||
    paymentRegister(batch).rows.find((r) => r.trace === claim.id)?.approvedCents !== row.amount;
  return (
    <div className="claim-finance" role="region" aria-label="Claim actions">
      <ClaimPayout {...props} blocked={blocked} />
      {blocked && (
        <button className="claim-button" onClick={() => void index.refetch()}>
          Refresh Finance checks
        </button>
      )}
    </div>
  );
}

export function FinanceQueue({ organization, rows, history, connections, run, holds, routingPending }: {
  organization: (r: CaseRow) => string | undefined;
  history: CaseRow[];
  connections: PaymentSetupBoard;
  rows: CaseRow[];
  run: string | undefined;
  holds: ReadonlyMap<string, {owner: string}>;
  routingPending: boolean;
}) {
  const { workspace } = useContext(QueueNavigation);
  const [limit, setLimit] = useState(10);
  const [filter, setFilter] = useState('');
  const [selected, select] = useState(false);
  const search = filter.trim().toLowerCase();
  const [view, setView] = useState('open');
  const routes = new Map(connections.flatMap(c => c.stripe
    ? [[c.account + '/' + c.stripe.claim, c.stripe] as const] : []));
  const receipt = (r: CaseRow) => routes.get(r.batch + '/' + r.id);
  const sandbox = [...rows, ...history].filter(r => receipt(r)?.offline === false);
  const investigations = [...rows, ...history].filter(r =>
    claimTasks(r).some(t => investigationStep(t.title, r.reasons)));
  const source = view === 'audit' ? investigations : view === 'history' ? history : view === 'stripe' ? sandbox : rows;
  const title = view === 'audit' ? 'Audit review' : view === 'history' ? 'Payment history' : view === 'stripe' ? 'Stripe sandbox' : 'Outstanding claims';
  const matches = source.filter(r => (!selected || r.batch === run) &&
    (r.id.toLowerCase().startsWith(search) || r.batch.toLowerCase().startsWith(search)));
  const total = matches.some(r => r.amount === null) ? 'Total unavailable'
    : money(matches.reduce((n,r) => n + (r.amount ?? 0), 0));
  function stage(r: CaseRow) {
    const audit = claimTasks(r).find(t => investigationStep(t.title, r.reasons));
    if (r.approvalAuditIssue && r.auditReferredAt) return 'Pending Operations';
    if (audit) return audit.title;
    if (r.returned) return 'Returned · Review';
    const hold = holds.get(r.id);
    if (hold) return 'Blocked · ' + hold.owner;
    if (r.bankIssue || r.reservationIssue || r.approvalAuditIssue || r.ledgerIssue ||
        r.referenceIssues?.length || r.acknowledgmentIssue || r.submissionIssue) return 'Review hold';
    if (r.payment === 'RECONCILED') return 'Reconciled';
    if (r.payment === 'SETTLED') return 'Settled';
    if (r.payment === 'INITIATED') return 'In transit';
    if (r.payment === 'RESERVED') return 'Review payment';
    if (r.payment === 'AWAITING_FUNDS') return 'Funding needed';
    const account = receipt(r);
    if (account?.refresh?.deposit?.cleared && account.available === null) return 'Check payer balance';
    if (account?.requestedShortfall && account.available === null) return 'Funding requested · Check balance';
    if (account && account.available !== null && account.available < account.amount)
      return account.requestedShortfall ? 'Funding requested' : 'Funding needed';
    return routingPending ? 'Check connection' : 'Check funding';
  }
  return <section className="panel finance-inbox" aria-label={title}>
    <div className="cash-tools">
      <div><h2>{title}</h2>
        <small>{matches.length} {view === 'open' ? 'unpaid' : 'approved'} · {total} · {selected ? 'Selected run' : 'All runs'}</small>
      </div>
      <select aria-label="Payment view" value={view} onChange={e => {setView(e.target.value); setLimit(10);}}>
        <option value="open">Outstanding</option>
        <option value="history">Payment history</option>
        <option value="audit">Audit review ({investigations.length})</option>
        {(sandbox.length > 0 || view === 'stripe') && <option value="stripe">Stripe sandbox</option>}
      </select>
      <input type="search" aria-label="Find approved claim" placeholder="Claim or run ID" value={filter}
        onChange={e => {setFilter(e.target.value); setLimit(10);}} />
      <select aria-label="Outstanding claim scope" value={selected ? 'run' : 'all'}
        onChange={e => {select(e.target.value === 'run'); setLimit(10);}}>
        <option value="all">All runs</option>
        {run && <option value="run">Selected run</option>}
      </select>
    </div>
    {!matches.length && <p>{view === 'open' && !rows.length ? 'No outstanding claims.' : 'No matching claims. Check the run or search filter.'}</p>}
    {matches.slice(0,limit).map(r =>
      <Link key={r.id} to={claimUrl(r)} state={{workspace,source:'Finance'}}>
        <div><strong>{r.id.slice(0,8).toUpperCase()}</strong><small>{organization(r)} · {r.type} · Run {r.batch.slice(0,8)}</small></div>
        <span>{stage(r)}{receipt(r) && <small>{receipt(r)?.offline ? 'Offline test' : 'Stripe sandbox'}</small>}</span>
        <b>{r.amount === null ? 'Verify amount' : money(r.amount)}</b>
        <Icon name="next" />
      </Link>)}
    {matches.length > limit && <button className="claim-button" onClick={() => setLimit(n => n + 10)}>
      Show more ({matches.length - limit} remaining)
    </button>}
  </section>;
}

type Run = LocalRuns[number];
export function LedgerPreview({batch, claim, blocked, connected}: {
  connected: boolean;
  batch: Run; claim: Run['claims'][number]; blocked: boolean;
}) {
  const [preview, setPreview] = useState<'reserve' | 'settle'>('reserve');
  const board = usePaymentBoard(['operations','payout',batch.id,claim.id], connected);
  if (connected) {
    if (board.isError) return <p role="alert">Funding source unavailable.</p>;
    if (!board.data) return <p role="status">Checking funding source…</p>;
    const route = board.data.rows.find(r => r.account === batch.id && r.stripe?.claim === claim.id);
    if (!route && ['NONE','AWAITING_FUNDS'].includes(claim.payment))
      return <p role="status">No verified funding account for this claim. Integration must check the payer mapping.</p>;
    if (route?.stripe) {
      if (blocked || !route.available || (!route.stripe.enabled && !route.stripe.bound) || route.stripe.amount !== claim.review?.total || route.stripe.schedule !== claim.review.schedule ||
          !claim.submission?.billingNpi?.endsWith(route.stripe.providerSuffix) || !(route.current || route.stripe.bound))
        return <p role="status">Verify funding and claim details before payment.</p>;
      return <PayerFunding route={route} disabled={blocked} claim={{
        amount: route.stripe.amount, dispatched: !!claim.bankDispatch || ['INITIATED','SETTLED','RECONCILED'].includes(claim.payment)
      }} />;
    }
  }
  const balance = batch.ledger?.balances;
  const amount = claim.review?.total;
  const returned = claim.events.some(e => e.action === 'PAYMENT_RETURNED');
  const paid = ['SETTLED','RECONCILED'].includes(claim.payment);
  const reserved = ['RESERVED','INITIATED'].includes(claim.payment);
  if (blocked || !balance || !amount || claim.referenceIssues?.length || claim.bankIssue || claim.escalated ||
      claim.approvalAuditIssue || claim.acknowledgmentIssue || claim.bankDispatch?.state === 'REJECTED')
    return <p role="status">Ledger preview paused. Verify the payment evidence before continuing.</p>;
  const shortfall = reserved ? 0 : amount - balance.available;
  const project = !paid && !returned && shortfall <= 0 && (!reserved || balance.reserved >= amount);
  const simulateReserve = !reserved && preview === 'reserve';
  const after = [
    ['Available', balance.available, balance.available - (reserved ? 0 : amount)],
    ['Reserved', balance.reserved, balance.reserved + (simulateReserve ? amount : reserved ? -amount : 0)],
    ['Net paid', balance.netPaid, balance.netPaid + (simulateReserve ? 0 : amount)],
  ] as const;
  return <div className="local-claim-funding">
    <strong>Local test only</strong>
    <p>This run uses a separate test ledger. It cannot show or reserve employer funds.</p>
    <details>
    <summary>View local ledger · Run {batch.id.slice(0,8)}</summary>
    <section className="ledger-preview" aria-label="Payment preview">
    <div><strong>{returned ? 'Returned payment' : paid ? 'Payment settled' : 'Payment preview'}</strong>
      <strong>{money(amount)}</strong></div>
    <small>Local projection only · No Stripe transfer</small>
    {project && !reserved && <div className="projection-options" role="group" aria-label="Preview ledger change">
      <button type="button" aria-label="Preview reservation" aria-pressed={simulateReserve} onClick={() => setPreview('reserve')}>Reservation</button>
      <button type="button" aria-label="Preview settlement" aria-pressed={!simulateReserve} onClick={() => setPreview('settle')}>Settlement</button>
    </div>}
    <table aria-live="polite">
      <thead><tr><th>Balance</th><th>Current</th>{project && <th>{simulateReserve ? 'After reservation' : 'After settlement'}</th>}</tr></thead>
      <tbody>{after.map(([name, now, next]) =>
        <tr key={name}><th scope="row">{name}</th><td>{money(now)}</td>{project && <td>{money(next)}</td>}</tr>)}</tbody>
    </table>
    <small>{returned ? 'Returned funds are held for Finance review.' : paid ? 'Settlement is included in the current balance.'
      : shortfall > 0 ? money(shortfall) + ' more funding needed before reservation.'
      : !project ? 'Verify the reservation before settlement.'
      : reserved ? 'Already reserved. Settlement moves these funds to net paid.'
      : simulateReserve ? 'Funds would be set aside for this claim. No payment is sent.'
      : 'Preview only. The claim amount moves from available to net paid after settlement.'}</small>
  </section>
    </details>
  </div>;
}
