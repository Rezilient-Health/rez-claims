import { setupAdvice } from '@rez-claims/contracts';
import { useEffect, useState } from 'react';
import { MerchantView, type MerchantCommand } from '@rez-claims/contracts';
import { useWorkspaceEvidence, useWorkspaceSubmit } from './commandAccess.js';
import type { z } from 'zod';
import './stripeConnect.css';

type Action = z.infer<typeof MerchantCommand>;
const labels: Record<Action, string> = {
  create: 'Create test seller',
  onboard: 'Continue with Stripe',
  payment: 'Test purchase',
  refund: 'Refund purchase',
  decline: 'Test declined card',
  dispute: 'Test disputed purchase',
};
const descriptions: Record<string, string> = {
  paid: 'Payment succeeded',
  declined: 'Card declined. Try another test scenario.',
  disputed: 'Dispute opened · review in Stripe',
  refunded: 'Purchase refunded',
  pending: 'Check payment status before retrying',
  refunding: 'Refund pending',
};
const money = (cents: number) => '$' + (cents / 100).toFixed(2);
export function StripeConnectPanel() {
  const { read } = useWorkspaceEvidence();
  const submit = useWorkspaceSubmit();
  const [data, set] = useState<z.infer<typeof MerchantView>>();
  const [choice, choose] = useState<Action>();
  const [guide, show] = useState(false);
  const [busy, wait] = useState(false);
  const [error, fail] = useState(false);
  const path = '/api/direct-test';
  async function load(action?: Action) {
    wait(true);
    fail(false);
    choose(undefined);
    try {
      const res = action
        ? await submit(path, {
            method: 'POST',
            headers: { 'x-synthetic-run': '1', 'x-merchant-action': action },
          })
        : await read(path);
      if (res.status === 404) {
        set(undefined);
        return;
      }
      if (!res.ok) throw Error();
      const { url, ...view } = MerchantView.parse(await res.json());
      set(view);
      if (url && action === 'onboard') window.location.assign(url);
    } catch {
      fail(true);
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    void load();
  }, []);
  if (!data && !error) return null;
  const purchase = data?.orders.find((o) => o.kind === 'payment');
  const button = (action: Action) => (
    <button type="button" key={action} disabled={busy} onClick={() => choose(action)}>
      {labels[action]}
    </button>
  );
  return (
    <section className="panel merchant-test" aria-label="Direct charge sandbox">
      <div className="merchant-heading">
        <div>
          <small>Stripe Connect · Sandbox</small>
          <h2>Direct charge test</h2>
        </div>
        <button className="secondary" disabled={busy} onClick={() => void load()}>
          Refresh status
        </button>
      </div>
      <p>Test a purchase from a connected seller. This does not pay a claim or create an 835.</p>
      {error && (
        <p role="alert">
          Unable to verify the result. Refresh status and check the original test in Stripe before
          retrying.
        </p>
      )}
      {data && (
        <>
          <div className="merchant-summary">
            <div>
              Seller
              <strong>
                {data.ready
                  ? 'Card payments active'
                  : data.created
                    ? 'Onboarding required'
                    : 'Not connected'}
              </strong>
            </div>
            <div>
              Test order<strong>$1.00 USD</strong>
            </div>
            <div>
              Platform fee<strong>{money(data.fee)}</strong>
            </div>
          </div>
          <div className="merchant-row">
            <strong>Seller bank</strong>
            <span>
              {data.bank === 'linked'
                ? 'USD account linked'
                : data.bank === 'missing'
                  ? 'Setup needed'
                  : 'Verify in Stripe'}
            </span>
          </div>
          <div className="merchant-row">
            <strong>Payout capability</strong>
            <span>{data.payouts ? 'Active' : 'Pending'}</span>
          </div>
          <div className="merchant-tools">
            <button className="secondary" aria-expanded={guide} onClick={() => show(!guide)}>
              {guide ? 'Hide setup guide' : 'Guide me through setup'}
            </button>
            {!choice &&
              data.created &&
              data.ready &&
              (data.bank !== 'linked' || !data.payouts) &&
              button('onboard')}
          </div>
          {guide && (
            <div className="merchant-confirm" role="status">
              <strong>{setupAdvice(data).title}</strong>
              <p>{setupAdvice(data).detail}</p>
            </div>
          )}
          {data.failedPayout && !guide && (
            <p role="alert">
              A test payout failed. Review it in Stripe before retrying any payout.
            </p>
          )}
          {data.orders.map((o) => (
            <div key={o.kind} className="merchant-row">
              <strong>{labels[o.kind as Action]}</strong>
              <span>{descriptions[o.state] ?? o.state}</span>
            </div>
          ))}
          {choice ? (
            <div className="merchant-confirm">
              <strong>{labels[choice]}</strong>
              <p>
                {choice === 'create'
                  ? 'Create one synthetic seller with a full Stripe Dashboard.'
                  : choice === 'onboard'
                    ? 'Open Stripe-hosted onboarding for the test seller.'
                    : choice === 'refund'
                      ? 'Return $1.00 to the test buyer. The platform fee stays with the platform.'
                      : 'Submit a $1.00 test payment to the seller with a ' +
                        money(data.fee) +
                        ' platform fee.'}
              </p>
              <div className="merchant-tools">
                <button disabled={busy} onClick={() => void load(choice)}>
                  Confirm
                </button>
                <button className="secondary" onClick={() => choose(undefined)}>
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <div className="merchant-tools">
              {!data.created
                ? button('create')
                : !data.ready
                  ? button('onboard')
                  : (['payment', 'decline', 'dispute'] as const)
                      .filter(
                        (k) => !data.orders.some((o) => o.kind === k && o.state !== 'pending'),
                      )
                      .map(button)}
              {purchase?.state === 'paid' && button('refund')}
            </div>
          )}
          {data.history.length > 0 && (
            <details>
              <summary>Test activity</summary>
              {data.history.map((h, i) => (
                <div className="merchant-row" key={i}>
                  <span>{h.action}</span>
                  <time>{new Date(h.created).toLocaleString()}</time>
                </div>
              ))}
            </details>
          )}
        </>
      )}
    </section>
  );
}
