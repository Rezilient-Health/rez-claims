import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { LocalRuns, scenarios, type LocalCommand } from '@rez-claims/contracts';
import { money } from './demoModel.js';
import { Icon } from './Icon.js';
import './localRun.css';

type Row = LocalRuns[number]['claims'][number];
type Step = Exclude<LocalCommand['action'], 'start' | 'retry' | 'acknowledge'>;
function options(c: Row, funded: boolean): [Step, string][] {
  if (c.documents.some((d) => !d.sent && d.kind !== '835')) return [];
  if (c.claim === 'HELD' && c.reasons.length === 1 && c.reasons[0] === 'POTENTIAL_DUPLICATE')
    return [['resolve', 'Confirm separate encounter']];
  if (c.claim === 'REVIEW') return [['approve', 'Approve as priced']];
  if (c.claim !== 'APPROVED') return [];
  if (c.payment === 'NONE') return [['reserve', 'Reserve funds']];
  if (c.payment === 'AWAITING_FUNDS')
    return funded
      ? [['reserve', 'Recheck and reserve']]
      : [['replenish', 'Add $5,000 in simulated funds']];
  if (c.payment === 'RESERVED') return [['initiate', 'Initiate simulated payout']];
  const steps: [Step, string][] = [];

  if (c.payment === 'INITIATED') steps.push(['settle', 'Simulate settlement']);
  if (c.payment === 'SETTLED' && c.remit === 'ACKNOWLEDGED')
    steps.push(['reconcile', 'Reconcile payment']);
  return steps;
}
const readable = (text: string) =>
  text
    .toLowerCase()
    .replaceAll('_', ' ')
    .replaceAll('-', ' ')
    .replace(/^./, (s) => s.toUpperCase());
const key = ['local-runs'];
export function LocalRunPage() {
  const client = useQueryClient();
  const [empty, setEmpty] = useState(false);
  const [run, setRun] = useState('');
  const [selected, select] = useState('');
  const [trigger, change] = useState<'SETTLEMENT' | 'INITIATION'>('INITIATION');
  const query = useQuery({
    queryKey: key,
    queryFn: async () => {
      const response = await fetch('/api/local-runs');
      if (!response.ok) throw new Error();
      return LocalRuns.parse(await response.json());
    },
    refetchInterval: 3000,
    retry: 1,
  });
  const mutation = useMutation({
    mutationFn: async (command: LocalCommand) => {
      const res = await fetch('/api/local-runs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Synthetic-Run': '1' },
        body: JSON.stringify(command),
      });
      if (!res.ok) throw new Error();
    },
    onSuccess: (_, command) => {
      if (command.action === 'start') {
        setRun(command.id);
        select('');
      }
    },
    onSettled: () => client.invalidateQueries({ queryKey: key }),
  });
  const batch = query.data?.find((r) => r.id === run) ?? query.data?.[0];
  const rows = [...(batch?.claims ?? [])].sort(
    (a, b) => scenarios.indexOf(a.scenario) - scenarios.indexOf(b.scenario),
  );
  const c = rows.find((r) => r.id === selected) ?? rows[0];
  const mismatch = c?.payment === 'INITIATED' && c.events.some((e) => e.action === 'BANK_MISMATCH');
  const payments = rows.filter((r) => r.events.some((e) => e.action === 'RESERVE'));
  const paid = payments
    .filter((r) => ['SETTLED', 'RECONCILED'].includes(r.payment))
    .reduce((sum, r) => sum + r.review!.total!, 0);
  const used = payments.reduce((sum, r) => sum + r.review!.total!, 0);
  return (
    <main className="runs">
      <Link className="link" to="/">
        <Icon name="back" /> Review queue
      </Link>
      <h1>Local claims</h1>
      <p>
        Each run creates 14 synthetic submissions in the local worker. You play the reviewer,
        approver and bank roles. No money or files leave this environment.
      </p>
      <section className="panel run-controls">
        {batch && (
          <label>
            Run
            <select
              value={batch.id}
              onChange={(e) => {
                setRun(e.target.value);
                select('');
                mutation.reset();
              }}
            >
              {query.data?.map((b) => (
                <option value={b.id} key={b.id}>
                  {new Date(b.createdAt).toLocaleString()} · {b.id.slice(0, 6)}
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          New run · send 835
          <select
            value={trigger}
            onChange={(e) => change(e.target.value === 'SETTLEMENT' ? 'SETTLEMENT' : 'INITIATION')}
          >
            <option value="INITIATION">At initiation</option>
            <option value="SETTLEMENT">At settlement</option>
          </select>
        </label>
        <label>
          New run · balance
          <select
            value={empty ? 'empty' : 'full'}
            onChange={(e) => setEmpty(e.target.value === 'empty')}
          >
            <option value="full">$5,000</option>
            <option value="empty">$0 · test shortfall</option>
          </select>
        </label>
        <button
          className="run-button"
          disabled={
            !query.data ||
            query.isError ||
            mutation.isPending ||
            (batch?.ready === false && !batch.problem)
          }
          onClick={() =>
            mutation.mutate({ action: 'start', id: crypto.randomUUID(), empty, trigger })
          }
        >
          Start local run
        </button>
      </section>
      {query.isPending && <p role="status">Loading local claims…</p>}
      {query.isError && (
        <p role="alert">
          Local database unavailable.{' '}
          <button className="link" onClick={() => query.refetch()}>
            Retry
          </button>
        </p>
      )}
      {mutation.isError && (
        <p role="alert">Action unavailable. Review the refreshed status before retrying.</p>
      )}
      {batch?.problem && (
        <div role="alert" className="panel run-detail">
          <h3>Run stopped · {readable(batch.problem)}</h3>
          <p>
            Check local storage and worker health before retrying. Original files stay unchanged.
          </p>
          <button
            className="run-button"
            disabled={mutation.isPending}
            onClick={() => mutation.mutate({ action: 'retry', id: batch.id })}
          >
            Retry run
          </button>
        </div>
      )}
      {batch && !batch.ready && !batch.problem && (
        <p role="status">
          Worker processing · {rows.length} of 14 receipts linked. Waiting for validation and
          pricing.
        </p>
      )}
      {batch && batch.ready && c && (
        <>
          <div className="run-bank">
            <div>
              Local bank<b>Simulated</b>
            </div>
            <div>
              Available<b>{money((batch.funded ? 500000 : 0) - used)}</b>
            </div>
            <div>
              Reserved<b>{money(used - paid)}</b>
            </div>
            <div>
              Paid<b>{money(paid)}</b>
            </div>
            <div>
              835 timing<b>{readable(batch.trigger)}</b>
            </div>
          </div>
          <div className="run-layout">
            <section className="panel run-list">
              <h2>Submissions · {rows.length}</h2>
              {rows.map((r) => (
                <button
                  key={r.id}
                  aria-pressed={c.id === r.id}
                  onClick={() => {
                    select(r.id);
                    mutation.reset();
                  }}
                >
                  <span>{readable(r.scenario)}</span>
                  <small>{readable(r.payment !== 'NONE' ? r.payment : r.claim)}</small>
                </button>
              ))}
            </section>
            <section className="panel run-detail">
              <h2>{readable(c.scenario)}</h2>
              <small>Receipt · {c.receipt}</small>
              <div className="run-states">
                {[
                  ['Claim', c.claim],
                  ['Payment', c.payment],
                  ['Remittance', c.remit],
                ].map(([label, state]) => (
                  <div key={label}>
                    {label}
                    <b>{readable(state!)}</b>
                  </div>
                ))}
              </div>
              {c.reasons.length > 0 && (
                <aside>
                  {c.reasons.map((r) => (
                    <div key={r}>{readable(r)}</div>
                  ))}
                  <p>
                    {c.claim === 'REJECTED'
                      ? 'Stopped before the pricing queue.'
                      : 'Payment is blocked pending review.'}
                  </p>
                </aside>
              )}
              {c.review && (
                <>
                  <h3>Pricing and eligibility</h3>
                  <p>
                    {c.review.eligible
                      ? 'Member and provider verified'
                      : 'Coverage or provider check failed'}{' '}
                    · Synthetic rates
                  </p>
                  <div className="run-lines">
                    <b>Service</b>
                    <b>Billed</b>
                    <b>Adjusted</b>
                    <b>Payable</b>
                    {c.review.lines.map((l, i) => (
                      <div className="run-line" key={i}>
                        <span>
                          {l.code} × {l.units}
                        </span>
                        <span>{money(l.billed)}</span>
                        <span>{l.adjustment === null ? '—' : money(l.adjustment)}</span>
                        <span>{l.paid === null ? '—' : money(l.paid)}</span>
                      </div>
                    ))}
                  </div>
                  <small>
                    Roster · {c.review.roster.slice(0, 8)} · Schedule ·{' '}
                    {c.review.schedule.slice(0, 8)}
                  </small>
                  {c.payment !== 'NONE' && <p>Bank trace · {c.id}</p>}
                </>
              )}
              {c.payment === 'AWAITING_FUNDS' && (
                <aside>
                  {batch.funded
                    ? 'Funds added. Recheck the balance before payout.'
                    : 'Insufficient funds. No money reserved or sent.'}
                </aside>
              )}
              {c.remit === 'REJECTED' && (
                <aside>
                  Response rejected. Reconciliation is blocked. Preserve the published file for
                  investigation.
                </aside>
              )}
              {mismatch && (
                <aside>
                  Bank amount differs from the approved payment. Settlement and reconciliation
                  require a corrected confirmation.
                </aside>
              )}
              <div className="run-actions">
                {c.payment === 'INITIATED' && !mismatch && (
                  <button
                    className="link"
                    disabled={mutation.isPending || query.isError}
                    onClick={() =>
                      mutation.mutate({
                        action: 'settle',
                        id: c.id,
                        version: c.version,
                        bankReference: crypto.randomUUID(),
                        confirmedCents: c.review!.total! - 1,
                      })
                    }
                  >
                    Simulate one cent short
                  </button>
                )}
                {c.remit === 'SENT' &&
                  c.documents
                    .filter((d) => d.kind === '835' && d.sent)
                    .map((doc) => (
                      <div key={doc.id} className="run-actions">
                        {(['999_ACCEPTED', '999_REJECTED', 'TA1_REJECTED'] as const).map(
                          (response) => (
                            <button
                              key={response}
                              className={response === '999_ACCEPTED' ? 'run-button' : 'link'}
                              disabled={mutation.isPending || query.isError}
                              onClick={() => {
                                if (
                                  response !== '999_ACCEPTED' &&
                                  !window.confirm(
                                    'Record a rejection? This blocks reconciliation for this synthetic submission.',
                                  )
                                )
                                  return;
                                mutation.mutate({
                                  action: 'acknowledge',
                                  id: c.id,
                                  version: c.version,
                                  documentId: doc.id,
                                  response,
                                });
                              }}
                            >
                              {response === '999_ACCEPTED'
                                ? 'Simulate matching 999'
                                : 'Reject with ' + response.split('_')[0]}
                            </button>
                          ),
                        )}
                      </div>
                    ))}
                {options(c, batch.funded).map(([action, label]) => (
                  <button
                    className="run-button"
                    key={action}
                    disabled={mutation.isPending || query.isError}
                    onClick={() =>
                      mutation.mutate(
                        action === 'settle'
                          ? {
                              action,
                              id: c.id,
                              version: c.version,
                              bankReference: crypto.randomUUID(),
                              confirmedCents: c.review!.total!,
                            }
                          : { id: c.id, version: c.version, action },
                      )
                    }
                  >
                    {action === 'settle' && mismatch ? 'Confirm corrected settlement' : label}
                  </button>
                ))}
              </div>
              {c.payment === 'RECONCILED' && <strong>Settlement and remittance matched.</strong>}
              <h3>Local outbound</h3>
              {c.documents.map((d) => (
                <div key={d.id} className="row line">
                  <span>
                    {d.kind} · {d.id}.json
                    {d.response && <small>Response · {d.response.replace('_', ' ')}</small>}
                  </span>
                  <span>
                    {d.sent
                      ? 'Published'
                      : d.failed
                        ? 'Publication failed · retry pending'
                        : 'Awaiting worker'}
                  </span>
                </div>
              ))}
              <h3>History</h3>
              {c.events.map((e) => (
                <div className="row line" key={e.action}>
                  <span>
                    {readable(e.action)} {e.amount !== null && money(e.amount)}
                    <small>{e.actor}</small>
                    {e.bank_reference && <small>Confirmation · {e.bank_reference}</small>}
                  </span>
                  <span>{new Date(e.at).toLocaleTimeString()}</span>
                </div>
              ))}
            </section>
          </div>
        </>
      )}
    </main>
  );
}
