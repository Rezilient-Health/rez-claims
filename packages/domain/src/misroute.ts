// Decision support only. No partner policy, transmission or denial authority is installed.
export type IntakeReview = {
  stage: 'pending' | 'accepted' | 'rejected';
  role: 'benefits' | 'reviewer' | 'other';
  confirmed: boolean;
  eligibility: 'unverified' | 'active' | 'inactive' | 'outside-all-groups';
  feedCurrent: boolean;
  dependentChecked: boolean;
  routingVerified: boolean;
  datedMembershipChecked: boolean;
  decisionTime: number;
  responseDeadline: number;
  agreement?: {
    revision: string;
    codes: readonly string[];
    ownership: boolean;
    timing: boolean;
    correction: boolean;
    rerouting: boolean;
    acceptedClaimPolicy: boolean;
  };
};

export function reviewMisroute(review: IntakeReview) {
  const result = (
    next:
      | 'PRESERVE_REJECTION'
      | 'POST_ACCEPTANCE_REVIEW'
      | 'VERIFY_ROUTE'
      | 'RESUME_INTAKE'
      | 'REVIEW_COVERAGE'
      | 'CONFIRM_POLICY'
      | 'ESCALATE_DEADLINE'
      | 'PROPOSE_277CA',
  ) => ({ next, paymentAllowed: false, release835: false, sendResponse: false }) as const;
  if (review.stage === 'accepted') return result('POST_ACCEPTANCE_REVIEW');
  if (review.stage === 'rejected') return result('PRESERVE_REJECTION');
  if (
    review.stage !== 'pending' ||
    !Number.isSafeInteger(review.decisionTime) ||
    review.decisionTime <= 0 ||
    !Number.isSafeInteger(review.responseDeadline) ||
    review.decisionTime >= review.responseDeadline
  )
    return result('ESCALATE_DEADLINE');
  if (
    !['reviewer', 'benefits'].includes(review.role) ||
    ![
      review.confirmed,
      review.feedCurrent,
      review.dependentChecked,
      review.routingVerified,
      review.datedMembershipChecked,
    ].every((value) => value === true)
  )
    return result('VERIFY_ROUTE');
  if (review.eligibility === 'active') return result('RESUME_INTAKE');
  if (review.eligibility !== 'outside-all-groups') return result('REVIEW_COVERAGE');
  const a = review.agreement;
  if (
    typeof a?.revision !== 'string' ||
    !a.revision.trim() ||
    !Array.isArray(a.codes) ||
    !a.codes.length ||
    Array.from(a.codes).some((code) => typeof code !== 'string' || !code.trim()) ||
    ![a.ownership, a.timing, a.correction, a.rerouting, a.acceptedClaimPolicy].every(
      (value) => value === true,
    )
  )
    return result('CONFIRM_POLICY');
  return result('PROPOSE_277CA');
}
