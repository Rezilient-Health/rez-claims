import type { ResponseProblem } from '@rez-claims/contracts';

const guidance: Record<ResponseProblem, [string, string]> = {
  SERVICE_AUDIT: [
    '835 service review history is incomplete',
    'Operations should verify the original review, linked audit event and reviewer role before continuing.',
  ],
  DOCUMENT: [
    '835 document missing or ambiguous',
    'Operations should locate the original 835 and match its claim trace.',
  ],
  IDENTITY: [
    'Claim identity could not be verified',
    'Operations should compare the 837 receipt, patient and payer records.',
  ],
  RESERVATION: [
    'Payment authorization could not be verified',
    'Finance should check the approval, reservation, amounts and actor IDs against the original audit trail.',
  ],
  PAYMENT: [
    'Payment trigger could not be verified',
    'Finance should compare the approved amount with the initiation and settlement events.',
  ],
  CONTENTS: [
    '835 contents could not be verified',
    'Operations should compare the archived file, checksum and service lines with the approved claim.',
  ],
  PUBLICATION: [
    '835 publication could not be verified',
    'Operations should compare the delivery timestamp, worker event and publication audit.',
  ],
  REQUEST: [
    'Reply request could not be verified',
    'Operations should check the exchange request and its sequence after publication.',
  ],
  ARCHIVE: [
    'Archived reply could not be verified',
    'Operations should compare the receipt, archived copy and response checksum.',
  ],
  REPLY: [
    'Reply does not match the recorded history',
    'Operations should compare the 999 or TA1, actor, timestamp and claim status.',
  ],
  REPLY_AUDIT: [
    'Reply audit could not be verified',
    'Operations should compare the reply event and the original audit entry.',
  ],
  REJECTION_REVIEW: [
    'Rejection review could not be verified',
    'Operations should check the reviewer, decision and rejected document.',
  ],
  RECONCILIATION: [
    'Reconciliation could not be verified',
    'Finance should match settlement and the accepted 999 to the reconciliation event.',
  ],
};

export function remittanceGuidance(problem?: ResponseProblem): [string, string] {
  return problem
    ? guidance[problem]
    : [
        '835 verification incomplete',
        'Operations should compare the remittance and reply history.',
      ];
}
