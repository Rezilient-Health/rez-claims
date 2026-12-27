import { buildTestRemittance, inspectEnvelope } from '@rez-claims/x12';
import { checkTest835Output, exampleRemittance } from '@rez-claims/x12/examples';

// Run both source forms through the same generator used by the delivery rehearsal.
// Each fault is isolated. Any changed outcome must be reviewed before regeneration.
const cases = [
  [
    'Balanced batch',
    'Ready for review',
    'Finance',
    'Compare payment, two claims and three service lines before release',
  ],
  [
    'Denied claim in paid batch',
    'UNSUPPORTED_OUTCOME',
    'Finance',
    'Hold the batch and ask Claims Review to verify the disposition before rebuilding',
    ({ batch }) => { batch.claims[0].status = 'DENIED'; },
  ],
  [
    'Deductible submitted as copay',
    'UNSUPPORTED_OUTCOME',
    'Benefits',
    'Verify the plan provision and return a corrected allocation to Finance without changing liability',
    ({ profile }) => { profile.approvedCopay[0].service.adjustments = [{ group: 'PR', reason: '1', cents: 1000 }]; },
  ],
  [
    'Changed copay reason in output',
    'OUTPUT_MISMATCH',
    'Finance',
    'Hold the file and compare the 835 adjustment group, reason and amount with Benefits approval',
    undefined,
    (text) => text.replace('CAS*PR*3*', 'CAS*PR*1*'),
  ],
  [
    'Archived amount and file agree but exceed claim payments',
    'OUTPUT_MISMATCH',
    'Finance',
    'Hold release and compare the bank trace and original allocation to each claim before rebuilding',
    undefined,
    (text, archived) => {
      archived.amount++;
      return text.replace('BPR*I*175.00', 'BPR*I*175.01');
    },
  ],
  [
    'No profile',
    'TEST_SCOPE_REQUIRED',
    'Admin',
    'Confirm the authorized profile and payee before retrying',
    (x) => {
      x.profile = undefined;
    },
  ],
  [
    'Zero payment',
    'TEST_SCOPE_REQUIRED',
    'Pricing',
    'Obtain a zero-payment decision and keep release disabled',
    ({ batch, profile }) => {
      batch.amount = profile.payment.cents = 0;
      for (const claim of batch.claims) {
        claim.paid = 0;
        for (const line of claim.lines) {
          line.contractual = line.billed - line.responsibility;
          line.paid = 0;
        }
      }
    },
  ],
  [
    'Different payee',
    'CLAIM_SCOPE',
    'Finance',
    'Verify the enrolled recipient for each claim and regroup',
    ({ batch }) => {
      batch.claims[1].payee = 'SYN-OTHER';
    },
  ],
  [
    'Repeated control',
    'DUPLICATE_REFERENCE',
    'Claims Review',
    'Match the original claims and controls before rebuilding',
    ({ batch }) => {
      batch.claims[1].control = batch.claims[0].control;
    },
  ],
  [
    'Invalid reference',
    'TEST_REFERENCE',
    'Operations',
    'Check the archived claim reference against the profile',
    ({ batch }) => {
      batch.claims[0].reference = 'INVALID';
    },
  ],
  [
    'Negative amount',
    'TEST_AMOUNT',
    'Finance',
    'Verify the adjustment and route any reversal separately',
    ({ batch }) => {
      batch.claims[0].lines[0].contractual = -1;
    },
  ],
  [
    'Changed service modifiers',
    'ALLOCATION_MISMATCH',
    'Pricing',
    'Compare the ordered 837 modifiers with the approved service and reprice any correction',
    ({ batch, profile }) => {
      batch.claims[0].lines[0].modifiers = ['GT', '25'];
      profile.payment.claims[0].lines[0].modifiers = ['25', 'GT'];
    },
  ],
  [
    'Invalid date',
    'SERVICE_EVIDENCE',
    'Claims Review',
    'Compare service dates to the archived 837 and request correction',
    ({ batch }) => {
      batch.claims[0].lines[0].date = '2026-02-29';
    },
  ],
  [
    'Copay moved between services',
    'COPAY_AUTHORITY',
    'Benefits',
    'Match responsibility to the approved claim, service and revision before release',
    ({ batch }) => {
      const [first, second] = batch.claims[0].lines;
      second.responsibility = first.responsibility;
      second.contractual -= first.responsibility;
      first.contractual += first.responsibility;
      first.responsibility = 0;
    },
  ],
  [
    'Corrected service with prior copay',
    'COPAY_AUTHORITY',
    'Benefits',
    'Compare the corrected service to the original approval and obtain a new decision before release',
    ({ batch, profile }) => {
      batch.claims[0].lines[0].date = '2026-12-09';
      profile.payment.claims = structuredClone(batch.claims);
    },
  ],
  [
    'Stale copay',
    'COPAY_AUTHORITY',
    'Benefits',
    'Obtain responsibility approval for the current version',
    ({ profile }) => {
      profile.revision = 'SYN-V2';
    },
  ],
  [
    'Line variance',
    'LINE_BALANCE',
    'Pricing',
    'Reconcile the service charge, adjustment and responsibility',
    ({ batch }) => {
      batch.claims[0].lines[0].contractual++;
    },
  ],
  [
    'Claim variance',
    'CLAIM_BALANCE',
    'Finance',
    'Tie claim totals to the accepted service lines',
    ({ batch }) => {
      batch.claims[0].paid++;
    },
  ],
  [
    'Balanced line substitution',
    'ALLOCATION_MISMATCH',
    'Finance',
    'Compare each service payment and adjustment with the approved allocation before release',
    ({ batch }) => {
      const [a, b] = batch.claims[0].lines;
      a.paid++;
      a.contractual--;
      b.paid--;
      b.contractual++;
    },
  ],
  [
    'Trace mismatch',
    'PAYMENT_EVIDENCE',
    'Finance',
    'Verify the original bank trace without resubmitting payment',
    ({ batch }) => {
      batch.trace = 'SYN-T2';
    },
  ],
  [
    'Batch variance',
    'PAYMENT_BALANCE',
    'Finance',
    'Compare the approved batch amount to all claim payments',
    ({ batch, profile }) => {
      batch.amount++;
      profile.payment.cents++;
    },
  ],
];

export function remittanceInventory() {
  return ['837P', '837I'].flatMap((form) =>
    cases.map(([name, expected, owner, next, change, changeOutput]) => {
      const input = exampleRemittance(form);
      change?.(input);
      let result = 'Ready for review';
      let bytes;
      try {
        const generated = buildTestRemittance(input.batch, input.profile);
        if (changeOutput) {
          const candidate = new TextEncoder().encode(changeOutput(new TextDecoder().decode(generated), input.batch));
          checkTest835Output(candidate, input.batch);
        }
        bytes = generated;
      } catch (error) {
        result = error.message;
      }
      if (result !== expected) throw Error(form + ' ' + name + ' returned ' + result);
      if (bytes) {
        const { segments } = inspectEnvelope(bytes, { usage: 'T', versions: ['005010X221A1'] });
        const rows = (tag) => segments.filter((row) => row[0] === tag);
        if (
          rows('CLP').length !== 2 ||
          rows('SVC').length !== 3 ||
          rows('BPR')[0]?.[2] !== '175.00' ||
          rows('SVC').some((row) => row[4] !== (form === '837I' ? '0450' : ''))
        )
          throw Error('Unexpected remittance evidence');
      }
      return { form, name, result, owner, next };
    }),
  );
}
