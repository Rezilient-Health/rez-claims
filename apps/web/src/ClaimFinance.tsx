import { useState, type ComponentProps, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  bankReferenceConflicts,
  Overview,
  paymentRecordsAgree,
  paymentRegister,
  type CaseRow,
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
        <p>{hold.title === 'Activate verified connection'
          ? 'The connection is verified. Integration needs to activate it for payments.'
          : hold.owner + ' must complete payment setup.'} The claim stays approved.</p>
        {mine && <Link className="claim-button" to={hold.url}>Open payment configuration</Link>}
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

export function FinanceQueue({ rows }: { rows: CaseRow[] }) {
  const [limit, setLimit] = useState(5);
  const [filter, setFilter] = useState('');
  const pending = rows.filter((r) => ['NONE', 'AWAITING_FUNDS', 'RESERVED'].includes(r.payment));
  const matches = pending.filter((r) => r.id.toLowerCase().startsWith(filter.trim().toLowerCase()));
  if (!pending.length) return null;
  return (
    <section className="panel finance-inbox">
      <h2>Awaiting Finance · {pending.length}</h2>
      <input
        type="search"
        aria-label="Find approved claim"
        placeholder="Search by claim ID"
        value={filter}
        onChange={(e) => {
          setFilter(e.target.value);
          setLimit(5);
        }}
      />
      {!matches.length && <p>No matching approved claims.</p>}
      {matches.slice(0, limit).map((r) => (
        <Link key={r.id} to={'/runs?batch=' + r.batch + '&claim=' + r.id}>
          <strong>{r.id.slice(0, 8).toUpperCase()}</strong>
          <span>
            {r.bankIssue || r.reservationIssue || r.approvalAuditIssue || r.ledgerIssue
              ? 'Review hold'
              : r.payment === 'RESERVED'
                ? 'Review payout'
                : r.payment === 'AWAITING_FUNDS'
                  ? 'Funding needed'
                  : 'Check funding'}
          </span>
          <strong>{money(r.amount ?? 0)}</strong>
        </Link>
      ))}
      {matches.length > limit && (
        <button className="claim-button" onClick={() => setLimit((n) => n + 10)}>
          Show more ({matches.length - limit} remaining)
        </button>
      )}
    </section>
  );
}
