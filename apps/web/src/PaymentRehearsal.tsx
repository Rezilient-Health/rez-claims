import { useWorkspaceEvidence, useWorkspaceSubmit } from './commandAccess.js';
import { useEffect, useState } from 'react';
import { TestPayment } from '@rez-claims/contracts';

const messages = {
  idle: 'Check the recipient and test balance to begin.',
  ready: 'Recipient and test funds checked. Review the destination before confirming.',
  shortfall: 'Insufficient test funds. Add sandbox funds and check again.',
  expired: 'The two-minute confirmation expired. Check again to continue.',
  accepted: 'Transfer accepted and verified by reference. Bank settlement is outside this test.',
  unknown: 'Outcome uncertain. Check the same reference before taking any further action.',
  unavailable:
    'Unable to verify the recipient or funds. Check the test configuration and try again.',
};

const payoutMessages = {
  idle: 'Check the connected account balance and payout status before continuing.',
  ready: 'Confirm the test bank destination within two minutes.',
  shortfall:
    'The connected account needs $1.00 in available test funds. Check again after funds clear.',
  expired: 'Confirmation expired. Check the payout again.',
  unavailable: 'Unable to verify the test bank or balance. Check the sandbox configuration.',
  unknown: 'Payout uncertain. Recheck the original reference. No second payout will be sent.',
  pending: 'Payout pending in Stripe.',
  in_transit: 'Test payout in transit.',
  paid: 'Stripe reports this test payout as paid. No real money moved.',
  failed: 'Test payout failed. Finance should review the failure in Stripe.',
  canceled: 'Stripe canceled the test payout. Finance should review the original reference.',
};

export function PaymentRehearsal({ finance }: { finance: boolean }) {
  const { read: readEvidence } = useWorkspaceEvidence();
  const submitAction = useWorkspaceSubmit();
  const [data, set] = useState<TestPayment>();
  const [busy, wait] = useState(false);
  const [error, fail] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    readEvidence('/api/payment-rehearsal', { signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) throw Error();
        const current = TestPayment.parse(await res.json());
        if (!controller.signal.aborted) set(current);
      })
      .catch(() => {
        if (!controller.signal.aborted) fail('Payment test unavailable.');
      });
    return () => controller.abort();
  }, []);
  async function run(action: string) {
    wait(true);
    fail('');
    try {
      const res = await submitAction('/api/payment-rehearsal', {
        method: 'POST',
        headers: {
          'x-synthetic-run': '1',
          'x-rehearsal-action': action,
          ...(['confirm', 'cancel', 'confirm-payout', 'cancel-payout'].includes(action) &&
          data?.confirmation
            ? { 'x-rehearsal-confirmation': data.confirmation }
            : {}),
        },
      });
      if (!res.ok) throw Error();
      set(TestPayment.parse(await res.json()));
    } catch {
      set(undefined);
      fail(
        'Check access and retry the status check. Stripe sandbox requires the Finance role in local simulation.',
      );
    } finally {
      wait(false);
    }
  }
  const payout = data?.payout;
  const payoutReady = payout?.status === 'ready' && !!data?.confirmation;
  const ready = data?.state === 'ready' && !!data.confirmation;
  const needsFinance = data?.mode === 'stripe' && !finance;
  const finished = data?.state === 'accepted';
  return (
    <section className="panel payment-rehearsal" aria-label="Payment authorization test">
      <div className="tools">
        <h2>Payment authorization test</h2>
        <strong>$1.00 USD · Test only</strong>
      </div>
      <div className="op-line">
        <strong>
          {data?.mode === 'stripe'
            ? 'Stripe Connect sandbox'
            : data
              ? 'Local bank simulation'
              : 'No real funds move'}
        </strong>
        <span>No claim, ledger or 835 changes. No email is sent by this app.</span>
        {data && <span>Recipient · {data.recipient}</span>}
        {data?.reference && <span>Test reference · {data.reference}</span>}
        {data?.receipt && <span>Receipt · {data.receipt}</span>}
        <span role="status">
          {busy
            ? 'Checking test payment…'
            : needsFinance
              ? 'Switch to Finance to rehearse a Stripe transfer.'
              : payout
                ? 'Step 1 · Stripe transfer verified'
                : messages[data?.state === 'ready' && !ready ? 'idle' : (data?.state ?? 'idle')]}
        </span>
        {error && <span role="alert">{error}</span>}
      </div>
      {!needsFinance && payout && (
        <div className="op-line">
          <strong>Step 2 · Test bank payout</strong>
          <span>{payout.destination} · $1.00 USD</span>
          {payout.id && <span>Payout receipt · {payout.id}</span>}
          <span role="status">
            {payoutMessages[payout.status === 'ready' && !payoutReady ? 'idle' : payout.status]}
          </span>
          <div className="tools">
            {payoutReady ? (
              <>
                <button
                  disabled={busy}
                  className="run-button"
                  onClick={() => run('confirm-payout')}
                >
                  Confirm $1.00 test payout
                </button>
                <button disabled={busy} className="link" onClick={() => run('cancel-payout')}>
                  Cancel
                </button>
              </>
            ) : (
              <button disabled={busy} className="run-button" onClick={() => run('check-payout')}>
                Check payout status
              </button>
            )}
          </div>
        </div>
      )}
      {!needsFinance && !payout && (data || error) && (
        <div className="tools">
          {ready && (
            <button disabled={busy} className="run-button" onClick={() => run('confirm')}>
              Confirm $1.00 test transfer
            </button>
          )}
          {!ready && (
            <button disabled={busy} className="run-button" onClick={() => run('check')}>
              {finished || data?.state === 'unknown' || error
                ? 'Check transfer status'
                : 'Check recipient and funds'}
            </button>
          )}
          {ready && (
            <button disabled={busy} className="link" onClick={() => run('cancel')}>
              Cancel
            </button>
          )}
          {finished && data?.mode === 'local' && (
            <button disabled={busy} className="link" onClick={() => run('reset')}>
              New simulation
            </button>
          )}
        </div>
      )}
    </section>
  );
}
