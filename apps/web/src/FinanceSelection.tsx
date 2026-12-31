import { QueueNavigation } from './queueNavigation.js';
import { useState, useContext, useEffect } from 'react';
import { Link } from 'react-router-dom';
import {
  localFundingExample as policy,
  type PaymentSetupBoard,
  type LocalRuns,
  type OpsCommand,
} from '@rez-claims/contracts';
import { money } from './demoModel.js';
import { human } from './ReviewReason.js';
import './financeSelection.css';

type Batch = LocalRuns[number];
type Claim = Batch['claims'][number];
type Props = {
  routes: PaymentSetupBoard;
  batch: Batch;
  blocked: (c: Claim) => boolean;
  disabled: boolean;
  send: (input: OpsCommand) => void;
};

function issue(c: Claim, blocked: Props['blocked']) {
  if (
    c.acknowledgmentIssue ||
    c.submissionIssue ||
    c.referenceIssues?.includes('SUBMISSION_MISMATCH')
  )
    return 'Integration · Verify intake';
  if (c.approvalAuditIssue || blocked(c) || !c.events.find((e) => e.action === 'APPROVE')?.revision)
    return 'Finance · Verify approval and reservation';
  if (c.referenceIssues?.length || !c.review?.total || c.reasons.length)
    return 'Benefits & Claims · Check the claim evidence';
  return '';
}

function nextAction(c: Claim, pending: boolean, blocked: Props['blocked']) {
  if (c.events.some((e) => e.action === 'PAYMENT_RETURNED')) return 'Review return';
  if (c.bankDispatch?.state === 'PENDING') return 'Look up original instruction';
  if (c.bankDispatch?.state === 'REJECTED') return 'Investigate rejection';
  const reason = issue(c, blocked);
  if (reason) return reason;
  if (c.payment === 'RESERVED') return pending ? 'Reserved' : 'Review payout';
  if (c.payment === 'INITIATED') return 'Verify settlement';
  return human(c.payment);
}

export function FinanceSelection({ batch, blocked, disabled, send, routes }: Props) {
  const { workspace } = useContext(QueueNavigation);
  useEffect(() => {
    const target = batch.reservationGroups?.find((g) => '#run-' + g.trace === window.location.hash);
    if (target) document.getElementById('run-' + target.trace)?.scrollIntoView({ block: 'center' });
  }, [batch.id]);
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [review, setReview] = useState('');
  const [release, setRelease] = useState('');
  const groups = batch.reservationGroups?.filter((g) => g.release) ?? [];
  const active = routes.find((r) => r.current && r.available && r.status === 'selected');
  const connector = active?.id ?? batch.selectionConnector;
  const destination = active?.destination ?? policy.destination;
  const candidates = !connector
    ? []
    : batch.claims.filter(
        (c) => c.claim === 'APPROVED' && ['NONE', 'AWAITING_FUNDS'].includes(c.payment),
      );
  const ledger = batch.ledger?.balances;
  if (!ledger || (!groups.length && !candidates.length)) return null;
  const chosen = candidates.filter((c) => selected.includes(c.id));
  const total = chosen.reduce((sum, c) => sum + (c.review?.total ?? 0), 0);
  const remaining = ledger.available - total;
  const items = chosen.map((c) => ({
    id: c.id,
    version: c.version,
    amount: c.review?.total ?? 0,
    approvalRevision: c.events.find((e) => e.action === 'APPROVE')?.revision ?? 0,
    payee: policy.payee,
    destination,
  }));
  const request = {
    action: 'select_payments',
    batch: batch.id,
    connector,
    ...(active ? { routeRevision: active.revision } : {}),
    confirmed: true,
    items,
    total,
    limitCents: policy.runLimitCents,
    employer: policy.employer,
    payer: policy.employer,
    currency: 'USD',
  } as const;
  const key = JSON.stringify([request, ledger.available]);
  const reviewing = key === review;
  const eligible =
    chosen.length > 0 &&
    chosen.length === selected.length &&
    !chosen.some((c) => issue(c, blocked));
  const limit = total > policy.runLimitCents;
  const claimLink = (c: Claim) => '/runs?batch=' + batch.id + '&claim=' + c.id;
  return (
    <section className="panel finance-selection" aria-label="Finance runs">
      <div className="fs-title">
        <h3>Payment runs</h3>
        {!!candidates.length && (
          <button
            className="claim-button"
            aria-expanded={open}
            onClick={() => {
              setOpen(!open);
              setReview('');
              setSelected([]);
            }}
          >
            {open ? 'Cancel selection' : 'Select claims'}
          </button>
        )}
      </div>
      {open && connector && !!candidates.length && (
        <>
          <p>
            {policy.employer} · {connector === 'local' ? 'Local ledger' : 'Test bank'} ·{' '}
            {policy.payee} / {destination}
          </p>
          {candidates.map((c) => {
            const hold = issue(c, blocked);
            return (
              <label className="fs-choice" key={c.id}>
                <input
                  type="checkbox"
                  checked={selected.includes(c.id)}
                  disabled={disabled || reviewing || !!hold}
                  onChange={(e) => {
                    setReview('');
                    setSelected(
                      e.target.checked ? [...selected, c.id] : selected.filter((id) => id !== c.id),
                    );
                  }}
                />
                <span>
                  {human(c.scenario.toUpperCase().replaceAll('-', '_'))} ·{' '}
                  {c.id.slice(0, 8).toUpperCase()}
                  {hold && <small>{hold}</small>}
                </span>
                <b>{money(c.review?.total ?? 0)}</b>
              </label>
            );
          })}
          <div className="fs-totals">
            <span>
              Cleared<b>{money(ledger.funded)}</b>
            </span>
            <span>
              Committed<b>{money(ledger.funded - ledger.available)}</b>
            </span>
            <span>
              Available<b>{money(ledger.available)}</b>
            </span>
            <span>
              Selected · {chosen.length}
              <b>{money(total)}</b>
            </span>
            <span>
              {remaining < 0 ? 'Shortfall' : 'After reservation'}
              <b>{money(Math.abs(remaining))}</b>
            </span>
          </div>
          {review && !reviewing && (
            <p role="alert">Selection or balance changed. Review again before reserving.</p>
          )}
          {remaining < 0 ? (
            <p role="status">Finance · Verify cleared funding before reserving these claims.</p>
          ) : limit ? (
            <p>Finance · Above the run limit of {money(policy.runLimitCents)}.</p>
          ) : reviewing ? (
            <p>
              Reserve {money(total)} for {chosen.length} claims? Release requires a separate
              decision.
            </p>
          ) : null}
          <div className="fs-actions">
            {reviewing && (
              <button className="claim-button" disabled={disabled} onClick={() => setReview('')}>
                Edit selection
              </button>
            )}
            <button
              className="run-button"
              disabled={!eligible || disabled || limit || remaining < 0}
              onClick={() => {
                if (reviewing) {
                  if (request.connector) send({ ...request, connector: request.connector });
                  setReview('');
                  setOpen(false);
                  setSelected([]);
                } else setReview(key);
              }}
            >
              {reviewing ? 'Confirm reservation' : 'Review selection'}
            </button>
          </div>
        </>
      )}
      {groups.map((g) => {
        const members = g.items.map((i) => batch.claims.find((c) => c.id === i.id));
        const terms = g.items[0]?.terms;
        const pinned =
          terms &&
          routes.find(
            (r) =>
              r.id === terms.connector &&
              r.destination === terms.destination &&
              r.available &&
              ['selected', 'verified'].includes(r.status),
          );
        const complete = members.every(
          (c) =>
            c?.payment === 'RECONCILED' && !c.events.some((e) => e.action === 'PAYMENT_RETURNED'),
        );
        const routeHold =
          !complete && terms && terms.connector !== batch.selectionConnector && !pinned;
        const hold = !g.verified || !g.total || members.some((c) => !c || issue(c, blocked));
        const pending = g.release === 'REQUIRED';
        const confirm = release === g.trace;
        return (
          <div key={g.trace} id={'run-' + g.trace} className="fs-run">
            <div className="fs-title">
              <strong>
                Run {g.trace.slice(0, 8).toUpperCase()} · {g.items.length}{' '}
                {g.items.length === 1 ? 'claim' : 'claims'}
              </strong>
              <b>{money(g.total ?? 0)}</b>
            </div>
            <p>
              {!g.verified
                ? 'Finance · Verify the run audit'
                : complete
                  ? 'Reconciled'
                  : pending
                    ? 'Reserved · Awaiting Finance release'
                    : 'Release authorized · Review each payment separately'}
            </p>
            {terms && (
              <p>
                {terms.payee} · {terms.destination}
              </p>
            )}
            {routeHold && (
              <p role="status">
                Integration · Verify the original payment connection before continuing.
              </p>
            )}
            {members.map(
              (c, i) =>
                c && (
                  <Link
                    key={c.id}
                    to={claimLink(c)}
                    state={{ workspace, source: 'Finance' }}
                    className="fs-line"
                  >
                    <span>
                      {c.id.slice(0, 8).toUpperCase()}
                      <small>{nextAction(c, pending, blocked)}</small>
                    </span>
                    <b>{money(g.items[i]!.amount)}</b>
                  </Link>
                ),
            )}
            {pending &&
              !routeHold &&
              (hold ? (
                <p>Finance · Check the approval audit before release.</p>
              ) : (
                <>
                  {confirm && (
                    <p>
                      Authorize the reserved claims for individual payout review? No bank
                      instructions will be sent.
                    </p>
                  )}
                  <div className="fs-actions">
                    {confirm && (
                      <button className="claim-button" onClick={() => setRelease('')}>
                        Cancel
                      </button>
                    )}
                    <button
                      className="run-button"
                      disabled={disabled}
                      onClick={() => {
                        if (confirm && g.total) {
                          send({
                            action: 'release_payments',
                            batch: batch.id,
                            trace: g.trace,
                            total: g.total,
                            confirmed: true,
                          });
                          setRelease('');
                        } else setRelease(g.trace);
                      }}
                    >
                      {confirm ? 'Authorize release' : 'Review release'}
                    </button>
                  </div>
                </>
              ))}
          </div>
        );
      })}
    </section>
  );
}
