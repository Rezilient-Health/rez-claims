import { remittanceLinesAgree, type LocalRuns, type paymentRegister } from '@rez-claims/contracts';
import { money } from './demoModel.js';
import './remittanceLines.css';

type Batch = LocalRuns[number];
type Payment = ReturnType<typeof paymentRegister>['rows'][number];

export function RemittanceLines({ claim, payment, trigger, blocked }: {
  claim: Batch['claims'][number];
  payment: Payment;
  trigger: Batch['trigger'];
  blocked: boolean;
}) {
  const file = claim.documents.find(d => d.kind === '835');
  const input = claim.submission;
  const review = claim.review;
  // RemittanceReply provides the specific recovery instructions for a withheld document.
  if (claim.responseIssue) return null;
  if (blocked || claim.acknowledgmentIssue ||
      payment.verification === 'Needs verification' || (file && !remittanceLinesAgree(claim))) {
    return <p>835 comparison on hold. Review the claim and audit trail with Finance before reconciling.</p>;
  }
  if (!file) return <p>The 835 comparison will be available after payment {trigger === 'INITIATION' ? 'initiation' : 'settlement'}.</p>;
  if (!file.summary || !input || !review) return null;
  const delivery = claim.remit === 'ACKNOWLEDGED' ? 'Acknowledged' : file.sent ? 'Sent' : 'Queued';
  return (
    <details className="remittance-lines">
      <summary>Compare 837 and 835 · {delivery} · {money(file.summary.amount)}</summary>
      <p>Simulated remittance for the approved services. {payment.returnedCents
        ? `The bank returned ${money(payment.returnedCents)}. The original 835 is historical. Net paid ${money(payment.paidCents)}.`
        : payment.settledAt ? `Bank settlement recorded · ${money(payment.paidCents)}.`
        : 'Bank settlement is pending.'}</p>
      {file.summary.lines.length > 1 && (
        <div className="remittance-service">
          <h3>Claim totals · {file.summary.lines.length} services</h3>
          <dl>
            <div><dt>837 billed</dt><dd>{money(input.billedCents)}</dd></div>
            <div><dt>835 adjustments</dt><dd>{money(file.summary.lines.reduce((sum, line) => sum + line.adjustment!, 0))}</dd></div>
            <div><dt>Approved payment</dt><dd>{money(payment.approvedCents)}</dd></div>
            <div><dt>835 payment</dt><dd>{money(file.summary.amount)}</dd></div>
          </dl>
        </div>
      )}
      {file.summary.lines.map((line, i) => {
        const service = input.lines[i]!;
        const approved = review.lines[i]!;
        return (
          <div key={i} className="remittance-service">
            <h3>Line {service.lineNo} · {[service.code, ...service.modifiers].join(' · ')} × {service.units}</h3>
            <small>Service date · {service.serviceDate}</small>
            <dl>
              <div><dt>837 billed</dt><dd>{money(service.billedCents)}</dd></div>
              <div><dt>835 billed</dt><dd>{money(line.billed)}</dd></div>
              <div><dt>Approved adjustment</dt><dd>{money(approved.adjustment!)}</dd></div>
              <div><dt>835 adjustment</dt><dd>{money(line.adjustment!)}</dd></div>
              <div><dt>Approved payment</dt><dd>{money(approved.paid!)}</dd></div>
              <div><dt>835 payment</dt><dd>{money(line.paid!)}</dd></div>
            </dl>
          </div>
        );
      })}
    </details>
  );
}
