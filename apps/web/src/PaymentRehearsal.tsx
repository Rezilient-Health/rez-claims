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
          ...((action === 'confirm' || action === 'cancel') && data?.confirmation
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
              : messages[data?.state === 'ready' && !ready ? 'idle' : (data?.state ?? 'idle')]}
        </span>
        {error && <span role="alert">{error}</span>}
      </div>
      {!needsFinance && (data || error) && (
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
