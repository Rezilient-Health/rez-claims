import { useWorkspaceEvidence } from './commandAccess.js';
import { traceBlocked } from './ReservationGroups.js';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  bankReferences,
  LocalRuns,
  paymentRecordsAgree,
  paymentRegister,
  payoutReview,
  type CaseRow,
} from '@rez-claims/contracts';
import { money } from './demoModel.js';
import { RemittanceReply } from './RemittanceReply.js';

const labels: Record<string, string> = {
  SETTLE: 'Settlement',
  PAYMENT_RETURNED: 'Return',
  BANK_AUTHORIZATION_MISSING: 'Missing local authorization',
  BANK_MISMATCH: 'Amount discrepancy',
};

type Match = { row: CaseRow; reference: string };
function OtherRun({ row, reference }: Match) {
  const { read: readEvidence } = useWorkspaceEvidence();
  const result = useQuery({
    queryKey: ['operations', 'bank-lookup', row.batch],
    queryFn: async () => {
      const res = await readEvidence('/api/local-runs?batch=' + row.batch, { cache: 'no-store' });
      if (!res.ok) throw Error();
      const runs = LocalRuns.parse(await res.json());
      if (runs.length !== 1 || runs[0]?.id !== row.batch) throw Error();
      return runs[0];
    },
    retry: false,
    refetchInterval: 5000,
    gcTime: 0,
  });
  if (result.isError)
    return <p role="alert">Payment history unavailable. Refresh before comparing the statement.</p>;
  const batch = result.data;
  if (!batch) return <p role="status">Checking payment history…</p>;
  return <RecordedPayment row={row} reference={reference} batch={batch} />;
}

function RecordedPayment({ row, reference, batch }: Match & { batch: LocalRuns[number] }) {
  if (row.detachedReferences?.includes(reference))
    return (
      <p role="alert">
        The ledger reserves this reference, but the payment history does not match.
        Finance must verify the original posting before proceeding.
      </p>
    );
  const claim = batch.claims.find((c) => c.id === row.id);
  const payment = paymentRegister(batch).rows.find((r) => r.trace === row.id);
  const events = claim?.events.filter(
    (e) =>
      labels[e.action] &&
      (['PAYMENT_RETURNED', 'BANK_AUTHORIZATION_MISSING'].includes(e.action)
        ? e.evidence_ref
        : e.bank_reference
      )?.toLowerCase() === reference,
  );
  const dispatch = claim?.bankDispatch;
  const instruction =
    dispatch && dispatch.state !== 'PENDING' && dispatch.reference === reference
      ? dispatch
      : undefined;
  const event = events?.[0];
  const unmatched = event?.action === 'BANK_AUTHORIZATION_MISSING';
  const instructionOnly = instruction && !event;
  const doc = claim?.documents.find((d) => d.kind === '835');
  if (
    !claim ||
    !payment ||
    unmatched !== (row.unmatchedReference === reference) ||
    (unmatched &&
      (!claim.bankIssue ||
        !row.bankIssue ||
        dispatch ||
        event.amount !== row.amount ||
        claim.payment !== 'RESERVED' ||
        claim.remit !== 'NONE' ||
        doc)) ||
    (!instructionOnly && (!event || events?.length !== 1)) ||
    (row.dispatchReference === reference &&
      (!instruction || instruction.state !== row.dispatchOutcome)) ||
    (instruction && row.dispatchReference !== reference) ||
    (instruction && event && (event.action !== 'SETTLE' || instruction.state !== 'ACCEPTED')) ||
    claim.receipt !== row.receipt ||
    claim.payment !== row.payment ||
    payment.approvedCents !== row.amount ||
    row.returned !== (payment.payment === 'RETURNED') ||
    doc?.id !== row.docs.find((d) => d.kind === '835')?.id
  )
    return (
      <p role="alert">
        Payment records disagree. Refresh Operations and check the original history.
      </p>
    );

  if (
    row.approvalAuditIssue ||
    claim.approvalAuditIssue ||
    row.reservationIssue ||
    traceBlocked(batch, claim.id)
  ) {
    return (
      <article>
        <strong>Check approval and reservation records</strong>
        <p role="alert">
          Finance must verify the claim history with Operations before using this bank reference.
          Keep payment and reconciliation paused.
        </p>
        <Link className="claim-button" to={'/runs?batch=' + batch.id + '&claim=' + claim.id}>
          Open original claim and history
        </Link>
      </article>
    );
  }

  if (!paymentRecordsAgree(batch.id, claim, row))
    return (
      <p role="alert">
        Payment records disagree. Refresh Operations and check the original history.
      </p>
    );

  return (
    <article>
      {instructionOnly ? (
        <>
          <strong>
            {instruction.state === 'ACCEPTED'
              ? 'Bank instruction accepted'
              : 'Bank instruction rejected'}
          </strong>
          <p>
            {instruction.state === 'ACCEPTED'
              ? 'Awaiting settlement. Verify the bank confirmation before recording payment.'
              : claim && payoutReview(claim)
                ? 'Finance reviewed the rejection. Funds remain reserved pending a decision.'
                : 'No payment was initiated. Ask Finance to review the rejection before any new attempt.'}
          </p>
          <p>
            Authorized {new Date(instruction.authorizedAt).toLocaleString()} · {payment.scenario} ·
            Run {batch.id.slice(0, 8)}
          </p>
        </>
      ) : (
        event && (
          <>
            <strong>
              {labels[event.action]} ·{' '}
              {event.amount === null ? 'Amount unavailable' : money(event.amount)}
            </strong>
            <p>
              {new Date(event.at).toLocaleString()} · {payment.scenario} · Run{' '}
              {batch.id.slice(0, 8)}
            </p>
          </>
        )
      )}
      {unmatched && (
        <p>
          Finance must verify the original authorization and bank statement. Funds remain reserved.
          Do not repeat the payout.
        </p>
      )}
      <p>Claim trace · {claim.id}</p>
      {(row.bankIssue || row.responseIssue || payment.verification === 'Needs verification') && (
        <p role="alert">Check payment evidence · {payment.issues || 'Refresh Operations'}</p>
      )}
      <p>
        Approved {money(payment.approvedCents)} · Returned {money(payment.returnedCents)} · Net paid{' '}
        {money(payment.paidCents)}
      </p>
      {payment.reference && <p>Settlement reference · {payment.reference}</p>}
      {payment.returnReference && <p>Return reference · {payment.returnReference}</p>}
      {doc ? (
        <>
          <p>835 document · {doc.id}</p>
          <RemittanceReply claim={claim} />
          <Link className="claim-button" to={'/operations?tab=Payments&run=' + batch.id + '&claim=' + claim.id}>
            Review payment and 835
          </Link>
        </>
      ) : (
        <p>No 835 recorded.</p>
      )}
      <Link className="claim-button" to={'/runs?batch=' + batch.id + '&claim=' + claim.id}>
        Open original claim and history
      </Link>
    </article>
  );
}

export function BankLookup({
  conflicts,
  batch,
  stale,
  rows,
  query,
  search,
}: {
  batch: LocalRuns[number];
  stale: boolean;
  conflicts: ReadonlyMap<string, string>;
  rows: CaseRow[];
  query: string;
  search: (s: string) => void;
}) {
  const ref = query.trim().toLowerCase();
  const matches = ref
    ? rows.filter((row) => bankReferences(row).some((value) => value.toLowerCase() === ref))
    : [];
  const linked = matches.length === 1 ? conflicts.get(matches[0]!.id) : undefined;
  return (
    <section className="bank-lookup" aria-label="Bank reference history">
      <label htmlFor="posted-reference">Find a bank reference across runs</label>
      <input
        id="posted-reference"
        type="search"
        autoComplete="off"
        placeholder="Full bank or return reference"
        value={query}
        onChange={(e) => search(e.target.value)}
      />
      {ref &&
        (stale ? (
          <p role="alert">Payment history unavailable. Refresh before comparing the statement.</p>
        ) : matches.length === 0 ? (
          <p role="status">
            No exact posting found. Check the full reference and refresh Operations.
          </p>
        ) : matches.length > 1 ? (
          <SharedReference matches={matches} reference={ref} />
        ) : linked ? (
          <>
            <p role="alert">
              Another claim uses a linked bank reference. Verify both histories before continuing.
            </p>
            <button className="claim-button" onClick={() => search(linked)}>
              Compare linked claims
            </button>
          </>
        ) : matches[0]!.batch === batch.id ? (
          <RecordedPayment row={matches[0]!} reference={ref} batch={batch} />
        ) : (
          <OtherRun row={matches[0]!} reference={ref} />
        ))}
    </section>
  );
}

export function SharedReference({
  matches,
  reference: ref,
}: {
  matches: CaseRow[];
  reference: string;
}) {
  return (
    <>
      <p role="alert">
        Multiple claims use this reference. Pause settlement and review bank history.
      </p>
      {matches.map((row) => (
        <article key={row.id}>
          <strong>
            Run {row.batch.slice(0, 8)} · Claim {row.id.slice(0, 8)}
          </strong>
          <p>
            {[
              row.dispatchReference?.toLowerCase() === ref && 'Bank instruction',
              row.bank.some((value) => value.toLowerCase() === ref) && 'Bank event',
              row.returnReference?.toLowerCase() === ref && 'Return',
              row.unmatchedReference?.toLowerCase() === ref && 'Missing authorization',
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
          <Link className="claim-button" to={'/runs?batch=' + row.batch + '&claim=' + row.id}>
            Review claim {row.id.slice(0, 8)}
          </Link>
        </article>
      ))}
    </>
  );
}
