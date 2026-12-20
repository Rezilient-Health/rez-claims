import { DemoAnalysis, DemoRemittanceAnalysis } from './ReceiptExplorer.js';
import { PartnerChecks } from './PartnerChecks.js';
import { ClaimAudit } from './ClaimAudit.js';
import { RejectionFacts } from './RejectionFacts.js';
import { paymentRoute, outstanding835s } from './demoModel.js';
import { demoBillingProvider } from '@rez-claims/contracts';
import { DemoIdentity } from './DemoIdentity.js';
import { useState } from 'react';
import { Drawer } from '@mui/material';
import { Link, useSearchParams } from 'react-router-dom';
import { demoDelivery, type Claim } from '@rez-claims/contracts';
import { Icon } from './Icon.js';
import {
  returnReference,
  settlementReference,
  reviewKey,
  documents,
  money,
  paymentStatus,
  stageLabel,
  totals,
  trace,
} from './demoModel.js';
import { DemoBank } from './DemoBank.js';
import './pipeline.css';

type Document = ReturnType<typeof documents>[number];
type View = 'received' | 'payments' | 'outbound';
type Row = { claim: Claim; doc?: Document; payment?: string };
const labels = { received: 'Received claims', payments: 'Payments', outbound: 'Outbound' };
const descriptions = {
  received:
    'FinThrive drops 837 files in inbound S3 for Rezilient. Choose Review 837 to inspect a submission.',
  payments:
    'WakeMed funds the account. Rezilient administers payments to providers and facilities.',
  outbound: 'Rezilient places acknowledgments and 835 remittances in outbound S3 for FinThrive.',
};
const docNames = {
  TA1: 'Interchange acknowledgment',
  '999': 'Implementation acknowledgment',
  '277CA': 'Claim acknowledgment',
  '835': 'Remittance advice',
};
const format = (claim: Claim) => (claim.type === 'Professional' ? '837P' : '837I');
const submitted = (claim: Claim) => claim.lines.reduce((sum, line) => sum + line.billed, 0);
const date = (value: string) =>
  new Date(value.length === 10 ? value + 'T12:00:00' : value).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
const keyOf = ({ claim, doc, payment }: Row) =>
  reviewKey(claim, payment ? 'payment' : doc?.kind, doc?.run);
const flow = (claim: Claim) => '/demo/flow?claim=' + encodeURIComponent(claim.id);

function Detail({
  row,
  close,
  currentClaim,
  claims,
}: {
  claims: Claim[];
  currentClaim: Claim;
  row: Row;
  close: () => void;
}) {
  const { claim, doc, payment } = row;
  const remittance = doc?.kind === '835';
  const input = !doc && !payment;
  const amount = totals(claim);
  const balanced =
    claim.pricedLines.length > 0 &&
    claim.pricedLines.length === claim.lines.length &&
    amount.billed === submitted(claim) &&
    claim.pricedLines.every((line) => line.billed === line.allowed + line.adjustment) &&
    amount.billed === amount.allowed + amount.adjustment;
  const run = doc?.run ?? claim.run;
  const route = paymentRoute(claim, run);
  const paymentAdvice = payment && documents(claim).find((d) => d.run === run && d.kind === '835');
  return (
    <article className="pipe-detail">
      <div className="row popup-heading">
        <span className="pipe-tag">Demo · Run {run}</span>
        <button type="button" className="claim-button" aria-label="Close" onClick={close}>
          Close
        </button>
      </div>
      <h1>
        {doc
          ? doc.kind + ' · ' + docNames[doc.kind]
          : payment
            ? 'Payment details'
            : 'Inbound ' + format(claim)}
      </h1>
      <p>
        {claim.id} · {claim.facility}
      </p>
      <aside>
        <strong>{doc?.status ?? payment ?? stageLabel(claim.stage)}</strong>
        {doc ? (
          <p>{new Date(doc.at).toLocaleString('en-US')} · Rezilient → S3 → FinThrive · Demo</p>
        ) : (
          <p>
            {payment
              ? 'WakeMed → ' + (route?.payee ?? 'Payee pending verification')
              : '837 · FinThrive → S3 → Rezilient · Demo'}{' '}
            · {claim.type} claim
          </p>
        )}
      </aside>
      {(payment || remittance) && (
        <ClaimAudit key={currentClaim.id + '-' + run} demo={currentClaim} initialRun={run} />
      )}
      <DemoIdentity claim={claim} claims={claims} />
      <dl>
        <div>
          <dt>Billing provider · Demo</dt>
          <dd>{demoBillingProvider(claim)}</dd>
        </div>
        <div>
          <dt>Employer · Funding source</dt>
          <dd>{claim.employer}</dd>
        </div>
        <div>
          <dt>Claims administrator</dt>
          <dd>Rezilient</dd>
        </div>
        {(remittance || payment) && (
          <div className="pipe-wide">
            <dt>Payment recipient · Demo</dt>
            <dd>{route?.payee ?? 'Payee pending verification'}</dd>
          </div>
        )}
        <div>
          <dt>Service date</dt>
          <dd>{date(claim.serviceDate)}</dd>
        </div>
        <div>
          <dt>837 received</dt>
          <dd>{date(claim.received)}</dd>
        </div>
        {(remittance || payment) && (
          <div className="pipe-wide">
            <dt>Payment trace (TRN)</dt>
            <dd>{trace(claim, run)}</dd>
          </div>
        )}
      </dl>
      {payment && <DemoBank claim={claim} />}
      {input ? (
        <>
          <p>Claim reference (CLM01) · {claim.id}</p>
          <DemoAnalysis claim={claim} />
          <h3>Submitted services</h3>
          {claim.lines.map((line, i) => (
            <div className="receipt-service" key={i}>
              <span>{line.label} · {money(line.billed)}</span>
              <DemoAnalysis claim={claim} line={i + 1} />
            </div>
          ))}
          <strong className="row line">
            Total billed (CLM02)<span>{money(submitted(claim))}</span>
          </strong>
        </>
      ) : remittance || payment ? (
        <>
          {remittance && <DemoRemittanceAnalysis claim={claim} run={run} />}
          <h3>{remittance ? '835 line summary' : 'Payment calculation'}</h3>
          {claim.pricedLines.map((line, i) => (
            <div className="row line" key={i}>
              <div>
                {line.label}
                <small>
                  {money(line.billed)} billed · {money(line.adjustment)} adjustment
                </small>
              </div>
              <strong>{money(line.allowed)}</strong>
            </div>
          ))}
          <div className="row line">
            Total billed<span>{money(amount.billed)}</span>
          </div>
          <div className="row line">
            Total adjustments<span>{money(amount.adjustment)}</span>
          </div>
          <strong className="row line">
            {remittance ? '835 payment total (BPR02)' : 'Run amount'}
            <span>{money(amount.allowed)}</span>
          </strong>
          {remittance && (
            <>
              <p>Claim reference (CLP01) · {claim.id}</p>
              {doc.rejection ? (
                <RejectionFacts doc={doc} claim={claim} />
              ) : (
                <p>
                  Delivery · {demoDelivery(claim, run)}
                  <br />
                  {doc.status === 'Acknowledged'
                    ? 'Inbound 999 matched this delivery.'
                    : 'Awaiting a matching 999.'}
                </p>
              )}
              {doc.returnedAt && (
                <p>Payment returned · Net paid $0.00. This 835 shows the original amount.</p>
              )}
              {doc.disputed && (
                <p>
                  Unmatched 999 · {doc.disputed}
                  <br />
                  {doc.verified
                    ? 'Verified replacement · ' + doc.verified
                    : 'Operations must verify the replacement reply.'}
                </p>
              )}
              <p className="pipe-balance">
                {balanced ? 'Balanced' : 'Balance mismatch'} · {money(amount.billed)} billed ={' '}
                {money(amount.allowed)} payable + {money(amount.adjustment)} adjustments
              </p>
              <PartnerChecks />
            </>
          )}
          {payment &&
            (paymentAdvice && paymentAdvice.rejection ? (
              <RejectionFacts doc={paymentAdvice} claim={claim} />
            ) : (
              <p>
                {paymentAdvice ? '835 remittance sent for this run.' : '835 remittance pending.'}
              </p>
            ))}
        </>
      ) : (
        <p>
          {doc?.kind === '277CA'
            ? 'This response reports the intake decision for the claim.'
            : 'This response reports the result of the technical checks on the incoming file.'}
        </p>
      )}
      <p className="hint">
        Read-only summary of synthetic data. No original X12 file is stored in this demo.
      </p>
      <Link className="pipe-action" to={flow(claim)}>
        {run !== claim.run || claim.run !== currentClaim.run
          ? 'Open current run'
          : input && claim.stage === 'receipt'
            ? 'Process claim'
            : 'View claim flow'}{' '}
        <Icon name="next" />
      </Link>
    </article>
  );
}

export function Pipeline({ claims, intake = false }: { claims: Claim[]; intake?: boolean }) {
  const [params, setParams] = useSearchParams();
  const requested = intake ? 'received' : params.get('view');
  const view: View = requested === 'payments' || requested === 'outbound' ? requested : 'received';
  const [filter, search] = useState(params.get('claim') ?? '');
  function setFilter(value: string) {
    search(value);
    if (params.has('claim')) {
      const next = new URLSearchParams(params);
      next.delete('claim');
      setParams(next, { replace: true });
    }
  }
  const selected = params.get('review');
  function setSelected(key: string) {
    const next = new URLSearchParams(params);
    if (key) next.set('review', key);
    else next.delete('review');
    setParams(next, { replace: true });
  }
  const lists: Record<View, Row[]> = {
    received: claims.map((claim) => ({ claim })),
    payments: claims.flatMap((claim) => {
      const payment = paymentStatus(claim);
      const runs: Row[] = [];
      for (const doc of documents(claim)) {
        if (
          doc.run >= claim.run ||
          (!doc.reconciledAt && !doc.returnedAt && !(doc.rejection?.reviewedAt && doc.settledAt))
        )
          continue;
        const past: Claim = {
          ...claim,
          run: doc.run,
          status: doc.rejection ? 'Escalated' : 'Reviewed',
          stage: doc.rejection
            ? 'awaitingCorrection'
            : doc.resolvedAt
              ? 'returnResolved'
              : doc.returnedAt
                ? 'returnReviewed'
                : 'complete',
        };
        runs.push({ claim: past, payment: paymentStatus(past)! });
      }
      if (payment) runs.push({ claim, payment });
      return runs.reverse();
    }),
    outbound: claims
      .flatMap((claim) => documents(claim).map((doc) => ({ claim, doc })))
      .sort((a, b) => b.doc.at.localeCompare(a.doc.at)),
  };
  const holds = outstanding835s(claims);
  const onlyOpen = view !== 'received' && params.get('corrections') === 'open';
  const holdFor = ({ claim, doc, payment }: Row) =>
    payment || doc?.kind === '835'
      ? holds.get(reviewKey(claim, '835', doc?.run ?? claim.run))
      : undefined;
  const scoped = onlyOpen ? lists[view].filter(holdFor) : lists[view];
  const rows = scoped.filter((row) => {
    const { claim, doc, payment } = row;
    const hold = holdFor(row);
    return [
      claim.id,
      hold?.rejection?.kind,
      hold?.rejection?.delivery,
      hold?.status,
      hold?.settledAt && settlementReference(claim, hold.run),
      hold ? '835 rejected' : claim.reason,
      claim.facility,
      claim.employer,
      (payment || doc?.kind === '835') && paymentRoute(claim, doc?.run)?.payee,
      claim.member,
      claim.patient.name,
      claim.patient.id,
      format(claim),
      payment,
      doc?.kind,
      doc?.status,
      doc?.kind === '835' && demoDelivery(claim, doc.run),
      doc?.disputed,
      (payment === 'Returned' || doc?.returnedAt) && returnReference(claim, doc?.run),
      (doc?.settledAt || (payment && ['Settled', 'Reconciled', 'Returned'].includes(payment))) &&
        settlementReference(claim, doc?.run),
      doc && docNames[doc.kind],
      (payment || doc?.kind === '835') && trace(claim, doc?.run ?? claim.run),
      hold ? undefined : stageLabel(claim.stage),
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase()
      .includes(filter.toLowerCase().trim());
  });
  const remittances = new Map(
    lists.outbound.filter((row) => row.doc?.kind === '835').map((row) => [keyOf(row), row]),
  );
  const active =
    lists[view].find((row) => keyOf(row) === selected) ??
    (view === 'payments' && selected ? remittances.get(selected) : undefined);
  const change = (key: View) => {
    if (onlyOpen && key !== 'received') {
      const delivery = [...holds.values()].find((doc) => doc.rejection?.delivery === filter)
        ?.rejection?.delivery;
      setParams({ view: key, corrections: 'open', ...(delivery ? { claim: delivery } : {}) });
    } else {
      search('');
      setParams({ view: key });
    }
  };
  const received = view === 'received';
  const outbound = view === 'outbound';
  return (
    <div className="pipeline">
      {!intake && <div className="pipe-views" role="group" aria-label="Pipeline views">
        {(['received', 'payments', 'outbound'] as const).map((key) => (
          <button key={key} aria-pressed={view === key} onClick={() => change(key)}>
            <span>
              <Icon
                name={key === 'received' ? 'file' : key === 'payments' ? 'Reviewed' : 'history'}
              />
              {labels[key]}
            </span>
            <b>{lists[key].length}</b>
          </button>
        ))}
      </div>}
      <section className="panel">
        <div className="tools">
          <div>
            <h2>{intake ? 'File intake' : labels[view]}</h2>
            <p>{intake ? 'Open a Demo submission to inspect the 837 and submitted services.' : descriptions[view]}</p>
          </div>
          <label>
            <Icon name="search" />
            <input
              type="search"
              value={filter}
              aria-label={'Search ' + labels[view].toLowerCase()}
              placeholder={
                received
                  ? 'Patient, claim or member'
                  : outbound
                    ? 'Claim, reply or trace'
                    : 'Claim, payee or trace'
              }
              onChange={(e) => setFilter(e.target.value)}
            />
          </label>
        </div>
        {!received && (holds.size > 0 || onlyOpen) && (
          <div className="correction-filter">
            <button
              className="claim-button"
              aria-pressed={onlyOpen}
              onClick={() => {
                const next = new URLSearchParams(params);
                next.delete('review');
                if (onlyOpen) next.delete('corrections');
                else next.set('corrections', 'open');
                setParams(next);
              }}
            >
              Open 835 corrections · {holds.size}
            </button>
            {onlyOpen && (
              <span role="status">
                {rows.length} shown · All Demo runs · Reconciliation on hold
              </span>
            )}
          </div>
        )}
        {rows.length ? (
          <>
            <div className="pipe-grid pipe-head" aria-hidden="true">
              <span>{received ? 'Inbound file' : outbound ? 'Document' : 'Payment trace'}</span>
              <span>{received ? 'Facility' : 'Claim'}</span>
              <span>{received ? 'Current step' : 'Status'}</span>
              <span>{received ? 'Billed' : outbound ? 'Sent' : 'Run amount'}</span>
              <span>Action</span>
            </div>
            <ul>
              {rows.map((row) => {
                const { claim, doc, payment } = row;
                const hold = holdFor(row);
                const remitKey = reviewKey(claim, '835');
                const status = doc?.status ?? payment ?? stageLabel(claim.stage);
                return (
                  <li className="pipe-grid" key={keyOf(row)}>
                    <button className="link" onClick={() => setSelected(keyOf(row))}>
                      {doc
                        ? doc.kind + ' · Run ' + doc.run
                        : payment
                          ? trace(claim)
                          : format(claim) + ' · ' + claim.id}
                      <small>
                        {doc ? docNames[doc.kind] : payment ? claim.employer : date(claim.received)}
                      </small>
                    </button>
                    <span>
                      {received ? claim.facility : claim.id}
                      <small>
                        {received
                          ? claim.member + ' · ' + claim.reason
                          : payment || doc?.kind === '835'
                            ? paymentRoute(claim, doc?.run)?.payee
                            : claim.facility}
                      </small>
                    </span>
                    <span>
                      <span className="pipe-tag">{status}</span>
                      {hold && (
                        <>
                          <small>
                            Run {hold.run} ·{' '}
                            {hold.rejection?.reviewedAt
                              ? 'Awaiting correction'
                              : 'Operations review needed'}
                          </small>
                          <small>
                            {outbound
                              ? hold.settledAt
                                ? 'Bank settled'
                                : 'Settlement pending'
                              : hold.status}
                          </small>
                        </>
                      )}
                      {!hold && payment && payment !== stageLabel(claim.stage) && (
                        <small>{stageLabel(claim.stage)}</small>
                      )}
                    </span>
                    <span className="pipe-amount">
                      {payment === 'Returned' && <small>Original payment</small>}
                      {doc
                        ? date(doc.at)
                        : money(received ? submitted(claim) : totals(claim).allowed)}
                    </span>
                    <div className="pipe-review-actions">
                      {received && (
                        <button className="pipe-review" onClick={() => setSelected(keyOf(row))}>
                          Review 837
                        </button>
                      )}
                      {payment && remittances.has(remitKey) && (
                        <button className="pipe-review" onClick={() => setSelected(remitKey)}>
                          Review 835
                        </button>
                      )}
                      {doc ? (
                        <button className="pipe-secondary" onClick={() => setSelected(keyOf(row))}>
                          {doc.kind === '835' ? 'Review' : 'View'} {doc.kind}
                          <Icon name="next" />
                        </button>
                      ) : (
                        <Link className="pipe-secondary" to={flow(claim)}>
                          {payment && claims.find((c) => c.id === claim.id)?.run !== claim.run
                            ? 'Current run'
                            : received && claim.stage === 'receipt'
                              ? 'Process claim'
                              : claim.stage === 'complete' || claim.stage === 'returnResolved'
                                ? 'View flow'
                                : 'Continue'}
                          <Icon name="next" />
                        </Link>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </>
        ) : (
          <div className="empty">
            {onlyOpen && !holds.size ? (
              <p>No open 835 corrections.</p>
            ) : filter ? (
              <>
                <p>No results for this search.</p>
                <button className="link" onClick={() => setFilter('')}>
                  Clear search
                </button>
              </>
            ) : (
              <>
                <h3>
                  {received
                    ? 'No received claims'
                    : outbound
                      ? 'No outbound documents yet'
                      : 'No payment runs yet'}
                </h3>
                <p>
                  {received
                    ? 'Reload the demo to check for available claims.'
                    : outbound
                      ? 'Check an incoming 837 to generate the first acknowledgment. The 835 appears when you send the remittance.'
                      : 'Approve a claim and prepare its payment run to see the funding check here.'}
                </p>
                {!received && (
                  <button className="pipe-action" onClick={() => change('received')}>
                    Browse received claims <Icon name="next" />
                  </button>
                )}
              </>
            )}
          </div>
        )}
      </section>
      <Drawer
        anchor="right"
        open={!!active}
        onClose={() => setSelected('')}
        PaperProps={{
          role: 'dialog', sx: { width: 'min(100%, 510px)' },
          'aria-label': active?.doc?.kind ?? (received ? 'Incoming 837' : 'Payment details'),
        }}
      >
        {active && (
          <Detail
            claims={claims}
            currentClaim={claims.find((c) => c.id === active.claim.id)!}
            row={active}
            close={() => setSelected('')}
          />
        )}
      </Drawer>
    </div>
  );
}
