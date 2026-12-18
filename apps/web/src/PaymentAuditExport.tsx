import { demoPaymentAudit, PreviewQueue, type Claim } from '@rez-claims/contracts';
import { useEffect, useState, useRef } from 'react';
import { demoRole } from './demoRoles.js';
import { money } from './demoModel.js';

export function PaymentAuditExport({ claim, run }: { claim: Claim; run: number }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(false);
  const request = useRef<AbortController>();
  useEffect(() => () => request.current?.abort(), []);
  if (!run) return <p>Select one run to export payment evidence.</p>;
  const report = demoPaymentAudit(claim, run);
  if (!report)
    return (
      <p>Payment export requires a complete settlement and review history with a recorded payee.</p>
    );
  async function download() {
    if (!report || pending) return;
    const controller = new AbortController();
    request.current = controller;
    setPending(true);
    setError(false);
    try {
      const response = await fetch('/api/preview', {
        cache: 'no-store',
        signal: controller.signal,
      });
      if (!response.ok) throw Error();
      const matches = PreviewQueue.parse(await response.json()).filter((c) => c.id === claim.id);
      const fresh = matches[0];
      if (
        matches.length !== 1 ||
        !fresh ||
        fresh.history.length !== claim.history.length ||
        JSON.stringify(demoPaymentAudit(fresh, run)) !== JSON.stringify(report)
      )
        throw Error();
      if (controller.signal.aborted) return;
      const data = {
        scope:
          'Demo only. Roles are simulated. No employee identity or real transaction is verified.',
        ...report,
        events: report.events.map((e) => ({ ...e, role: demoRole(e.action, e.before) })),
      };
      const link = document.createElement('a');
      link.href = URL.createObjectURL(
        new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }),
      );
      link.download = claim.id + '-run-' + run + '-demo-payment.json';
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    } catch {
      setError(true);
    } finally {
      setPending(false);
    }
  }
  return (
    <section aria-label="Demo payment evidence">
      <p>
        Run {run} · Net paid {money(report.netPaid)} ·{' '}
        {report.stage === 'awaitingCorrection'
          ? '835 correction pending'
          : report.stage === 'returnResolved'
            ? 'Payment returned'
            : 'Reconciled'}
      </p>
      <button className="claim-button" disabled={pending} onClick={download}>
        {pending ? 'Checking history…' : 'Export payment evidence'}
      </button>
      {error && (
        <p role="alert">
          Could not verify the latest payment history. Refresh the claim and try again.
        </p>
      )}
    </section>
  );
}
