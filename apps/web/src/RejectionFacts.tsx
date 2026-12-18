import type { Claim } from '@rez-claims/contracts';
import {
  type documents,
  money,
  paymentRoute,
  totals,
  trace,
  settlementReference,
} from './demoModel.js';

export function RejectionFacts({
  doc,
  claim,
}: {
  doc: ReturnType<typeof documents>[number];
  claim: Claim;
}) {
  const reply = doc.rejection;
  if (!reply) return null;
  return (
    <section aria-label="835 rejection evidence">
      <h3>835 rejection evidence</h3>
      <div className="resolution-records">
        <div>
          <strong>Outbound 835</strong>
          <p>
            {reply.delivery}
            <br />
            {money(totals(claim).allowed)} payable to {paymentRoute(claim, doc.run)?.payee}
          </p>
        </div>
        <div>
          <strong>FinThrive · {reply.kind} rejected</strong>
          <p>
            {new Date(reply.at).toLocaleString()}
            <br />
            {reply.kind === 'TA1'
              ? 'Check the interchange controls.'
              : 'Check the group and transaction controls.'}
          </p>
        </div>
        <div>
          <strong>Demo Bank · {doc.settledAt ? 'Settled' : 'Awaiting settlement'}</strong>
          <p>
            Trace · {trace(claim, doc.run)}
            {doc.settledAt && (
              <>
                <br />
                Reference · {settlementReference(claim, doc.run)}
              </>
            )}
          </p>
        </div>
      </div>
      <p>
        {reply.reviewedAt
          ? 'Operations reviewed this reply on ' + new Date(reply.reviewedAt).toLocaleString() + '.'
          : 'Operations review pending.'}{' '}
        Keep reconciliation on hold. Do not repeat the payment or resend the file.
      </p>
    </section>
  );
}
