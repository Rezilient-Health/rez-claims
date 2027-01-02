# Claims workflow index

Open a diagram to follow its branches. Use the source files and checks to verify behavior at this commit. A linked test does not establish a pass or authorize production use.

[Interactive walkthrough](references/wakemed-claims-workflow.html) · [Print catalog](references/claims-workflow-catalog.pdf) · [Scenario inventory](SCENARIO_INVENTORY.md) · [Approval records](workflows/approvals.json)

Search by role, action key or ticket. Approval applies only to the matching diagram revision. Use Git history to compare earlier revisions.

[Employer calls and rejection evidence](CORRESPONDENCE.md) · How an urgent inquiry relates to a rejected file, response evidence and batch reporting.

| Workflow | Roles | Revision |
| --- | --- | --- |
| [Platform overview](#platform) | Integrations → Claims Review → Finance | 4398c586c5b6 pending |
| [837 intake to 835 delivery](#claim-disposition) | Integration → Benefits and Claims → Finance and Integration | 89ed8e393fdb pending |
| [Claim review and payment](#claims) | Finance · Rate review → Claims Review → Finance | 657a133cbe49 pending |
| [Integration routes](#exchange) | Administrator → Integrations | fb6b681924cb pending |
| [837 intake and validation](#intake) | FinThrive → Integrations → Claims Operations | 463dd7ae2661 pending |
| [837 claim types and routing](#submission) | Integrations → Claims Operations → Claims Review | d9679e65731b pending |
| [Duplicate investigation](#duplicates) | Integrations → Claims Review | dffaf18d85b0 pending |
| [Enrollment and patient identity](#enrollment) | Administrator → Benefits → Claims Review | 89f0c7ef7fbe pending |
| [Provider roster correction](#provider) | Claims Review → Benefits | 25af244bc467 pending |
| [Plan versions and corrections](#plans) | Benefits → Benefits or Claims Review → Authorized reviewer | 75ed071b2c4b pending |
| [Service pricing and fee schedule review](#pricing) | Claims Review → Finance · Rate review | 2ee14932c622 pending |
| [Employer priority review](#employer-inquiry) | Claims Review → Current team → Claims Review or Operations | 26d67f05d8d9 pending |
| [Fee schedule processing controls](#schedule-gates) | Administrator → Finance · Rate review → Finance | f71c78b4d15a pending |
| [Fictional benefit comparison](#benefit-comparison) | Benefits | fd0e5e1f8707 pending |
| [Zero-payment resolution](#zero) | Claims Review → Finance · Rate review → Benefits or Claims Review | b85bde2903ce pending |
| [Escalation and assisted review](#review) | Claims Review → Assigned specialist | b821f9ecb8c0 pending |
| [Payment authorization and funding](#funding) | Claims Review → Integration and Finance → Finance approver | 9030e00b8932 pending |
| [835 delivery and response](#remit) | Finance → Integrations → Claims Operations | 6a5976697f55 pending |
| [Settlement, reconciliation and returns](#settlement) | Finance | 0252a70e9a53 pending |
| [Epic posting and financial review](#posting) | Finance | 6445d7489130 pending |
| [Queue ownership and service clocks](#service-clock) | Claims Operations → Team owner | 1a8d7b225a5e pending |
| [Reporting access and evidence](#reporting) | Internal reviewer → Reporting team → Authorized reviewer | 865dd980114f pending |
| [Partner certification](#certification) | Administrator → Integrations → Test owner | 53e90d384a3b pending |
| [Synthetic backup and restore](#recovery) | Operations | 03bad3767919 pending |
| [Direct charge sandbox](#direct-test) | Finance → Seller | b5e0c54e673b pending |

<a id="platform"></a>

## Platform overview

[Open diagram](../README.md) · RP-1718

Follow a claim from FinThrive through provider payment and Epic posting.

**Do the payment, remittance and Epic posting agree?**

- **Yes** — Match the bank trace to the 835 and the separate hospital or professional posting record.
- **No** — Finance tracks the difference. A file acknowledgment alone cannot close the claim.

**Evidence** — Original 837 · Signed schedule and plan · Bank trace, 835 and posting

**Implementation** — [index.ts](../apps/worker/src/index.ts), [managedTick.ts](../apps/worker/src/managedTick.ts)

**Checks** — [managed-processing.mjs](../scripts/managed-processing.mjs)

**Actions** — Overview across workflows

<a id="claim-disposition"></a>

## 837 intake to 835 delivery

[Open diagram](workflows/claim-disposition.md) · RP-1718

Trace an 837 through intake, review and remittance.

**Is there a final, authorized disposition?**

- **Yes** — Apply the release policy. Approved zero amounts and denials skip payout.
- **No** — Hold the claim. A failed eligibility lookup after intake does not trigger a rejection.

**Evidence** — 837 and intake response · Dated coverage and schedule · Decision and 835 controls

**Implementation** — [disposition.ts](../packages/domain/src/disposition.ts), [dispositionWire.ts](../apps/worker/src/dispositionWire.ts)

**Checks** — [disposition-response.test.mjs](../scripts/disposition-response.test.mjs)

**Actions** — Overview across workflows

<a id="claims"></a>

## Claim review and payment

[Open diagram](CLAIMS_AUTOMATION.md) · RP-1790, RP-1757, RP-1742

See which decisions must be confirmed before a claim can move to payment.

**Is the amount supported by the evidence?**

- **Yes** — Record the human decision and proceed to the next authorized step.
- **No** — Keep payment on hold and assign the unresolved question to the responsible specialist.

**Evidence** — Rate comparison · Claim decision · Funding and settlement history

**Implementation** — [reviewGate.ts](../packages/domain/src/reviewGate.ts), [operationsPayout.ts](../packages/db/src/operationsPayout.ts)

**Checks** — [guided.test.mjs](../scripts/guided.test.mjs)

**Actions** — `local/approve`, `local/resolve`, `scenario/professional`, `scenario/facility`, `demo/Start review`, `demo/Mark reviewed`, `demo/Reopen`, `demo/Approve claim`

<a id="exchange"></a>

## Integration routes

[Open diagram](CONNECTOR_MAP.md) · RP-1743, RP-1742

Keep the inbound claim and outbound remittance on their approved routes.

**Does the exchange match the configured route?**

- **Yes** — Record pickup and check the response. Epic posting is a separate check.
- **No** — Stop the affected direction. Verify the configuration and receipt history before replay.

**Evidence** — Profile revision · Archive fingerprint · Pickup and response records

**Implementation** — [mixedReceipt.ts](../apps/worker/src/mixedReceipt.ts), [testDelivery.ts](../apps/worker/src/testDelivery.ts)

**Checks** — [guided.test.mjs](../scripts/guided.test.mjs)

**Actions** — `ops/configure`, `ops/access`, `local/retry_exchange`, `local/refer_exchange`, `flow/inbound`, `flow/outbound`, `flow/remit`, `flow/response`, `flow/archive`, `flow/roster`, `flow/rates`, `flow/funding`, `flow/payout`, `flow/status`

<a id="intake"></a>

## 837 intake and validation

[Open diagram](workflows/intake.md) · RP-1757, RP-1738, RP-1733, RP-1742, RP-1790, RP-1727, RP-1730, RP-1725, RP-1726

Establish exactly what arrived and which claims can enter review.

**Can the claim enter processing?**

- **Yes** — Keep the receipt and acknowledgments. Continue other local runs during retry waits. Roll back interrupted pricing if the worker lease expires.
- **No** — Keep duplicates rejected. For invalid headers or reused controls, select Escalate. Check the draft against the TA1 and receipt. For reused ISA13, verify the rejected CLM01 and both receipt times. Route unclear records to Operations. For a FinThrive reply, match sender, organization and request. Send matches to Operations for source verification and conflicts to its lead. Revalidate corrected submissions separately.

**Evidence** — Receipt and controls · Original file · 999 and 277CA results

**Implementation** — [intake.ts](../packages/domain/src/intake.ts), [intakeDraft.ts](../apps/worker/src/intakeDraft.ts), [intakeTransport.ts](../packages/db/src/intakeTransport.ts), [intakeRejections.ts](../packages/db/src/intakeRejections.ts), [IntakeRejections.tsx](../apps/web/src/IntakeRejections.tsx)

**Checks** — [guided.test.mjs](../scripts/guided.test.mjs), [provider-review-browser.mjs](../scripts/provider-review-browser.mjs), [intake-response.test.mjs](../scripts/intake-response.test.mjs), [managed-intake-proof.mjs](../scripts/managed-intake-proof.mjs)

**Actions** — `reply/record_reply`, `reply/clarify_reply`, `reply/accept_reply`, `reply/withdraw_reply`, `followup/verify_site`, `followup/verify_rate`, `followup/verify_route`, `followup/verify_policy`, `site/confirm_site`, `site/correct_site`, `local/start`, `local/retry`, `scenario/bad-isa`, `scenario/reused-control`, `demo/Archive file`, `demo/Accept interchange`, `demo/Reject interchange`, `demo/Accept claim`, `demo/Resubmit correction`, `demo/Escalate review`, `demo/Simulate missing 837`, `demo/Restart demo`, `ack/CONTENT`, `ack/DELIVERY`, `ack/DIGEST`, `ack/INTAKE`, `ack/MISSING`, `ack/RECEIPT`, `ack/UNEXPECTED`, `intake/CHARGE_MISMATCH`, `intake/INVALID_CLAIM`, `intake/INVALID_FILING_INDICATOR`, `intake/INVALID_NPI_CHECKSUM`, `intake/PAYER_MISMATCH`, `reference/REFERENCE_MISMATCH`, `reference/ROSTER_MISMATCH`, `reference/SCHEDULE_MISMATCH`, `reference/SUBMISSION_MISMATCH`, `replay/CONFLICT`, `replay/OPERATOR`, `replay/ORIGINAL_VERSION`, `replay/RECEIPT`, `replay/REPLAY_VERSION`, `replay/SOURCE`, `replay/START`, `replay/UNVERIFIED`

<a id="submission"></a>

## 837 claim types and routing

[Open diagram](workflows/submission.md) · RP-1724

Route each claim according to the enabled profile and type of submission.

**Is there one supported route?**

- **Yes** — Continue with the checks for that form and frequency.
- **No** — Hold unsupported services or ambiguous originals. Do not infer a payable amount.

**Evidence** — Form and setting · Frequency code · Original payer reference

**Implementation** — [submissionGate.ts](../packages/domain/src/submissionGate.ts)

**Checks** — [submission.test.mjs](../scripts/submission.test.mjs)

**Actions** — `submission/unsupported`, `submission/repair`, `submission/identity`, `submission/provider`, `submission/coordination`, `submission/prior`, `submission/replace`, `submission/void`, `submission/interim`, `submission/late`, `submission/nonpayment`, `submission/dependent`, `submission/inpatient`, `submission/outpatient`, `submission/professional`, `submission/modifier`, `submission/units`, `submission/telehealth`, `submission/span`, `submission/zero`, `submission/authorization`, `submission/time`, `submission/transport`, `submission/lab`, `submission/revenue`, `submission/basis`, `submission/drug`

<a id="duplicates"></a>

## Duplicate investigation

[Open diagram](workflows/duplicates.md) · RP-1790, RP-1727, RP-1757, RP-1738, RP-1730

Distinguish retransmission of a file from a second encounter.

**Is a separate encounter supported?**

- **Yes** — Continue review with the signed comparison attached.
- **No** — Keep a duplicate from paying twice. Request specialist evidence if the match is uncertain.

**Evidence** — Control history · Both submissions · Encounter comparison

**Implementation** — [duplicateEvidence.ts](../packages/db/src/duplicateEvidence.ts), [DuplicateReview.tsx](../apps/web/src/DuplicateReview.tsx)

**Checks** — [guided.test.mjs](../scripts/guided.test.mjs)

**Actions** — `scenario/exact-duplicate`, `scenario/possible-duplicate`, `demo/Reject exact duplicate`, `demo/Close confirmed duplicate`, `hold/POTENTIAL_DUPLICATE`, `intake/EXACT_DUPLICATE`, `reference/DUPLICATE_EVIDENCE_MISMATCH`

<a id="enrollment"></a>

## Enrollment and patient identity

[Open diagram](workflows/enrollment.md) · RP-1757, RP-1743, RP-1790, RP-1738, RP-1730, RP-1732, RP-1747

Link a person to the right employer and coverage on the service date.

**Is there one effective match?**

- **Yes** — Use the dated enrollment to continue the eligibility review.
- **No** — Hold conflicting records for Benefits. Never merge patients based on a shared subscriber alone.

**Evidence** — Claims patient ID · Subscriber relationship · Effective enrollment

**Implementation** — [enrollmentHistory.ts](../packages/db/src/enrollmentHistory.ts)

**Checks** — [guided.test.mjs](../scripts/guided.test.mjs)

**Actions** — `ops/register_employer`, `ops/add_route`, `ops/add_coverage`, `scenario/ineligible`, `demo/Check eligibility`, `demo/Request coverage history`, `demo/Confirm active coverage`, `demo/Reject coverage match`, `demo/Restore earlier 837`, `demo/Simulate patient mismatch`, `demo/Compare 837 and registry`, `demo/Confirm original patient link`, `hold/MEMBER_NOT_FOUND`, `hold/NOT_ELIGIBLE_ON_DOS`, `patient/ARCHIVE`, `patient/DUPLICATE_RECEIPT`, `patient/MEMBER`, `patient/MISSING_LINK`, `patient/PAYER`, `patient/RECEIPT`, `patient/REGISTRY`, `reference/PATIENT_LINK_MISMATCH`, `response/IDENTITY`

<a id="provider"></a>

## Provider roster correction

[Open diagram](workflows/provider.md) · RP-1731, RP-1757, RP-1790, RP-1738

Resolve a missing provider without changing the submitted 837.

**Does the reply support every required match?**

- **Yes** — Confirm the finding. Before Pricing proceeds, verify one Benefits sign-off against the dated findings. Send discrepancies to Operations.
- **No** — Keep unmatched lines on hold. Ask for a corrected or more complete roster.

**Evidence** — 837 provider roles · Service dates · Roster version and reply

**Implementation** — [providerEvidence.ts](../packages/db/src/providerEvidence.ts)

**Checks** — [provider-review-browser.mjs](../scripts/provider-review-browser.mjs), [guided.test.mjs](../scripts/guided.test.mjs)

**Actions** — `scenario/unknown-provider`, `schedule/CONFIRM_PROVIDER`, `roster/RECEIVED`, `roster/CHECKED`, `demo/Request updated provider roster`, `demo/Confirm provider match`, `demo/Reject provider match`, `hold/PROVIDER_NOT_ON_LIST`

<a id="plans"></a>

## Plan versions and corrections

[Open diagram](PLAN_MANAGER.md) · RP-1787

Correct a missing plan provision while preserving prior versions.

**Is the applicable provision verified?**

- **Yes** — Recheck the patient, dated enrollment, fee schedule and roster. Keep prior decisions in history.
- **No** — Request clarification or withdraw the request. Preserve the original hold and decision history.

**Evidence** — Enrollment · Plan section and version · Review and effective dates

**Implementation** — [planManager.ts](../packages/db/src/planManager.ts)

**Checks** — [guided.test.mjs](../scripts/guided.test.mjs)

**Actions** — `plan/propose`, `plan/link`, `plan/publish`, `plan/reject`

<a id="pricing"></a>

## Service pricing and fee schedule review

[Open diagram](workflows/pricing.md) · RP-1743, RP-1738, RP-1790, RP-1757, RP-1742

Determine the allowed amount for each supported service.

**Is each allowance supported?**

- **Yes** — Pass the line comparison to Claims Review for plan and payable checks.
- **No** — Hold unsupported amounts. Admin resolves import errors and saves corrected ranges as a new version before replay.

**Evidence** — 837 service lines · Dated schedule entry · Units and allowance

**Implementation** — [localPricing.ts](../packages/domain/src/localPricing.ts), [contractComparison.ts](../packages/domain/src/contractComparison.ts)

**Checks** — [guided.test.mjs](../scripts/guided.test.mjs)

**Actions** — `ops/schedule`, `ops/review_services`, `local/propose_line`, `scenario/multi-line`, `scenario/multi-unit`, `scenario/modifier`, `scenario/unlisted`, `scenario/below-rate`, `demo/Price claim`, `demo/Request fee schedule entry`, `demo/Confirm schedule entry`, `demo/Reject schedule entry`, `hold/AMBIGUOUS_CODE_MATCH`, `hold/BALANCE_ERROR`, `hold/BILLED_LESS_THAN_ALLOWED`, `hold/CODE_NOT_ON_SCHEDULE`, `hold/INPATIENT_METHOD_UNSET`, `hold/PRICING_REQUIRED`, `hold/SCHEDULE_NOT_EFFECTIVE`, `hold/SCHEDULE_NOT_SIGNED`, `hold/UNSUPPORTED_BILL_TYPE`, `hold/UNSUPPORTED_RATE_OR_UNITS`

<a id="employer-inquiry"></a>

## Employer priority review

[Open diagram](workflows/employer-inquiry.md) · RP-1804

Prioritize an employer call independently of batch rejections and payment decisions.

**Can the caller and the claim be verified?**

- **Yes** — Open one inquiry or append a callback. Preserve the original opening time.
- **No** — Withhold claim details. Ask Operations to verify the employer scope, receipt and archive.

**Evidence** — Caller attestation · Archived 837 and assignment · Callback history

**Implementation** — [employerInquiries.ts](../packages/db/src/employerInquiries.ts), [intakeRejections.ts](../packages/db/src/intakeRejections.ts), [scheduleWorkspace.ts](../packages/db/src/scheduleWorkspace.ts), [EmployerInquiries.tsx](../apps/web/src/EmployerInquiries.tsx)

**Checks** — [provider-review-browser.mjs](../scripts/provider-review-browser.mjs)

**Actions** — `workspace/EMPLOYER_INQUIRY`

<a id="schedule-gates"></a>

## Fee schedule processing controls

[Open diagram](workflows/schedule-gates.md) · RP-1790, RP-1804, RP-1801, RP-1802, RP-1736

Protect rate changes and corrected claims from unverified financial actions.

**Can the correction be recorded once?**

- **Yes** — Verify the trace and interchange controls. Confirm a posting separately or quarantine the authorized 835 chain.
- **No** — Hold reused controls and missing evidence. A corrected posting cannot authorize another payment.

**Evidence** — Signed schedule · Original and revised lines · Approval and control history

**Implementation** — [scheduleTasks.ts](../packages/db/src/scheduleTasks.ts), [scheduleWorkspace.ts](../packages/db/src/scheduleWorkspace.ts)

**Checks** — [guided.test.mjs](../scripts/guided.test.mjs), [managed-processing.mjs](../scripts/managed-processing.mjs), [schedule-inbox-browser.mjs](../scripts/schedule-inbox-browser.mjs), [schedule-gates.test.mjs](../scripts/schedule-gates.test.mjs), [managed-finance-contact.mjs](../scripts/managed-finance-contact.mjs)

**Actions** — `schedule/CONFIRM_COMPARISON`, `schedule/REQUEST_EVIDENCE`, `schedule/SOURCE_CODING`, `schedule/INTERNAL_MAPPING`, `schedule/DISPUTE`, `workspace/ACTIVATE`, `workspace/RECORD`, `workspace/CONFIGURE_MAILBOX`, `workspace/REVIEW_RECEIPT`, `workspace/SAVE_CONTACT_DRAFT`, `workspace/SUBMIT_TEST_REQUEST`, `workspace/RECORD_SECURE_REQUEST`, `workspace/CODING_REPLY`, `workspace/CLOSE_REQUEST`, `workspace/CONFIRM_POSTING`, `workspace/STAGE_CORRECTION`, `workspace/ADJUSTMENT`, `workspace/DISPUTE_DECISION`, `workspace/STEP`, `managed/INSPECT`, `managed/ACCEPT_GUIDANCE`, `managed/DECLINE_GUIDANCE`, `managed/MATCH_SETTLEMENT`, `managed/REVERSE`, `managed/VOID_UNPAID`, `managed/STAGE_835`

<a id="benefit-comparison"></a>

## Fictional benefit comparison

[Open diagram](workflows/benefit-comparison.md) · RP-1737

Test how a fictional plan allocates an allowed charge between the member and the plan.

**Do the shares and balances reconcile?**

- **Yes** — Retain the comparison as a test result. Production plan approval is separate.
- **No** — Check overlapping terms, missing inputs and accumulator history before relying on the result.

**Evidence** — Plan version · Opening credits · Service and reversal history

**Implementation** — [benefitLab.ts](../packages/domain/src/benefitLab.ts)

**Checks** — [copay-browser.mjs](../scripts/copay-browser.mjs)

**Actions** — `benefits/service`, `benefits/reverse`

<a id="zero"></a>

## Zero-payment resolution

[Open diagram](workflows/zero.md) · RP-1738, RP-1757, RP-1790, RP-1787, RP-1737

Determine why a calculated payment is zero before recording a disposition.

**Is zero payment supported by a verified rule?**

- **Yes** — Return the evidence for a human disposition without creating a payout.
- **No** — Keep the claim held. Correct the rate or plan reference and recheck the affected lines.

**Evidence** — Line calculation · Schedule entry · Plan provision and finding

**Implementation** — [ZeroPayment.tsx](../apps/web/src/ZeroPayment.tsx)

**Checks** — [guided.test.mjs](../scripts/guided.test.mjs)

**Actions** — `scenario/zero-pay`, `support/REQUEST`, `support/RECEIVE`, `support/CONFIRM`, `support/DISPUTE`, `support/PRICE_REVIEW`, `support/RATE_DISPUTE`, `support/SOURCE_DISPUTE`, `rule/REQUEST`, `rule/NO_RULE`, `rule/CLARIFY`, `rule/MATCH`, `rule/DRAFT`, `rule/CORRECT`, `rule/REJECT`, `rule/VERIFY`, `rule/CANCEL`, `demo/Resolve hold`, `hold/ZERO_PAY_REVIEW`, `lookup/Ambiguous enrollment`, `lookup/Conflicting provisions`, `lookup/Group conflict`, `lookup/Matched`, `lookup/Missing enrollment`, `lookup/Missing provision`, `lookup/Missing version`, `lookup/No governing rule`, `lookup/Unavailable`, `provision/BUNDLE`, `provision/COST_SHARE`, `provision/EXCLUSION`

<a id="review"></a>

## Escalation and assisted review

[Open diagram](workflows/review.md) · RP-1742, RP-1790, RP-1757, RP-1721, RP-1738

Escalate a specific issue and return a documented finding to the reviewer.

**Is the evidence sufficient to proceed?**

- **Yes** — Record the human decision, responsible role and evidence reviewed.
- **No** — Keep the hold with a named team. Request the missing evidence or transfer the question.

**Evidence** — Escalation reason and evidence comparison · Signed findings, reasons and ledger entries · Export revision, row count and file digest

**Implementation** — [reviewPolicy.ts](../packages/domain/src/reviewPolicy.ts), [reviewTimeline.ts](../packages/db/src/reviewTimeline.ts)

**Checks** — [guided.test.mjs](../scripts/guided.test.mjs), [investigation-drill.mjs](../scripts/investigation-drill.mjs)

**Actions** — `local/investigation_step`, `local/review_update`, `review/EXPORT_REVIEW_HISTORY`, `review/ASSIGN`, `review/NOTE`, `review/ESCALATE`, `review/RETURN`, `investigation/REVIEWED`, `investigation/DECLINED`, `demo/Escalate`, `hold/AI_DISAGREES`, `hold/AI_LOW_CONFIDENCE`

<a id="funding"></a>

## Payment authorization and funding

[Open diagram](workflows/funding.md) · RP-1750, RP-1742, RP-1757, RP-1743

Verify that the approved provider payment can use the employer-funded account.

**Are funds and authority confirmed?**

- **Yes** — Record the reservation and follow the approved payment path once.
- **No** — Keep payment blocked. For missing authority, compare signed revisions with approval and reservation. Operations recovers original evidence or escalates for a re-review decision. Never recreate a signature.

**Evidence** — Approved payable · Funding journal · Payee and approval

**Implementation** — [funding.ts](../packages/domain/src/funding.ts), [payerPosition.ts](../packages/domain/src/payerPosition.ts), [payerRefresh.ts](../packages/db/src/payerRefresh.ts), [operationsPayout.ts](../packages/db/src/operationsPayout.ts), [OperationsPayout.tsx](../apps/web/src/OperationsPayout.tsx), [FinancePolicy.tsx](../apps/web/src/FinancePolicy.tsx)

**Checks** — [enrollment-drill.mjs](../scripts/enrollment-drill.mjs), [guided.test.mjs](../scripts/guided.test.mjs)

**Actions** — `enrollment/prepare`, `enrollment/approve`, `enrollment/revoke`, `local/reserve`, `local/replenish`, `local/flag_audit`, `local/review_payout`, `local/initiate`, `ops/group`, `ops/select_payments`, `ops/release_payments`, `demo/Prepare payment run`, `demo/Confirm funding`, `demo/Report shortfall`, `demo/Restore funding`, `demo/Approve payment`, `demo/Record initiation`

<a id="remit"></a>

## 835 delivery and response

[Open diagram](workflows/remit.md) · RP-1757, RP-1742, RP-1743, RP-1746, RP-1747, RP-1736

Report the provider payment to FinThrive and track the response separately.

**Has the correct file been acknowledged?**

- **Yes** — Retain the response and continue to bank and Epic reconciliation.
- **No** — Investigate the rejection or missing pickup before retrying. Never initiate a second payout to resend a file.

**Evidence** — 835 control number · Payment trace · Pickup and acknowledgment

**Implementation** — [remittanceEvidence.ts](../packages/db/src/remittanceEvidence.ts), [responseEvidence.ts](../packages/db/src/responseEvidence.ts)

**Checks** — [guided.test.mjs](../scripts/guided.test.mjs)

**Actions** — `local/acknowledge`, `ops/review_rejection`, `demo/Send remittance`, `demo/Match 999`, `demo/Simulate unmatched 999`, `demo/Simulate TA1 rejection`, `demo/Simulate 999 rejection`, `demo/Record 835 rejection review`, `demo/Verify replacement 999`, `edi/adjustment`, `edi/balanced`, `edi/charge`, `edi/date`, `edi/duplicate`, `edi/line`, `edi/line-payment`, `edi/missing`, `edi/patient`, `edi/payment`, `edi/provider`, `edi/reference`, `edi/responsibility`, `edi/service`, `edi/subscriber`, `edi/units`, `response/ARCHIVE`, `response/CONTENTS`, `response/DOCUMENT`, `response/PUBLICATION`, `response/REJECTION_REVIEW`, `response/REPLY`, `response/REPLY_AUDIT`, `response/REQUEST`, `response/SERVICE_AUDIT`, `service/ADJUSTMENT`, `service/BILLED`, `service/DATE`, `service/FORMAT`, `service/MODIFIERS`, `service/PRICING`, `service/SERVICE`, `service/UNITS`, `work/SERVICE_AUDIT_REQUIRED`, `work/SERVICE_CORRECTION_PENDING`, `work/SERVICE_REVIEW_REQUIRED`

<a id="settlement"></a>

## Settlement, reconciliation and returns

[Open diagram](workflows/settlement.md) · RP-1742, RP-1757, RP-1743, RP-1747, RP-1736

Reconcile the provider payment and respond to a bank return.

**Does the bank record agree with the ledger?**

- **Yes** — Record reconciliation and retain the settlement and any return history.
- **No** — Keep discrepancies with Finance. A return requires separate review before any reissue.

**Evidence** — Funding journal · Bank settlement · Return reference and net paid

**Implementation** — [SettlementReview.tsx](../apps/web/src/SettlementReview.tsx), [localLedger.ts](../packages/db/src/localLedger.ts)

**Checks** — [guided.test.mjs](../scripts/guided.test.mjs)

**Actions** — `local/settle`, `local/reconcile`, `ops/review_return`, `ops/return_payment`, `demo/Confirm settlement`, `demo/Simulate bank mismatch`, `demo/Request corrected confirmation`, `demo/Confirm corrected settlement`, `demo/Reconcile payment`, `demo/Simulate bank return`, `demo/Record return review`, `demo/Resolve bank return`, `response/PAYMENT`, `response/RECONCILIATION`, `response/RESERVATION`, `service/PAYMENT`

<a id="posting"></a>

## Epic posting and financial review

[Open diagram](workflows/posting.md) · RP-1721, RP-1803

Confirm what Epic applied to hospital and professional balances.

**Is the posting independently verified?**

- **Yes** — Record the matched result and reconcile the outstanding balance.
- **No** — Follow up with the posting owner. Preserve the 835 and keep the unexplained amount open.

**Evidence** — Archived 835 · HB or PB posting report · Balance and adjustment detail

**Implementation** — [posting.ts](../apps/worker/src/posting.ts), [postingConfirmation.ts](../packages/db/src/postingConfirmation.ts)

**Checks** — [posting-followup.mjs](../scripts/posting-followup.mjs), [posting.test.ts](../apps/worker/tests/posting.test.ts)

**Actions** — `posting/FULL`, `posting/PARTIAL`, `posting/ZERO`, `posting/UNMATCHED`, `posting/REVERSED`, `posting/VARIANCE`, `posting/MISSING`, `posting/EXPORT_AUDIT`

<a id="service-clock"></a>

## Queue ownership and service clocks

[Open diagram](workflows/service-clock.md) · RP-1804

Keep a named owner and visible waiting time for each unresolved issue.

**Has the responsible team resolved the issue?**

- **Yes** — Record the outcome and close the applicable clock with the case history intact.
- **No** — Retain ownership and follow up. Do not infer a response deadline from a test example.

**Evidence** — Assignment history · Clock events · Resolution evidence

**Implementation** — [serviceMonitor.ts](../packages/db/src/serviceMonitor.ts), [serviceClock.ts](../packages/contracts/src/serviceClock.ts)

**Checks** — [service-clock-drill.mjs](../scripts/service-clock-drill.mjs)

**Actions** — `clock/acknowledge`, `clock/wait`, `clock/resume`, `clock/transfer`, `clock/close`

<a id="reporting"></a>

## Reporting access and evidence

[Open diagram](workflows/reporting.md) · RP-1756

Limit reports to the approved audience, purpose and employer group.

**Is access appropriate for this report?**

- **Yes** — Record the scope and preview references with the decision. Only the internal sample is available.
- **No** — Withhold the report. Confirm the audience and permissions before using more detailed records.

**Evidence** — Report scope · Source totals · Access and export history

**Implementation** — [registeredReport.ts](../packages/domain/src/registeredReport.ts), [amountAlerts.ts](../packages/contracts/src/amountAlerts.ts), [amountAlerts.ts](../packages/db/src/amountAlerts.ts), [AmountAlerts.tsx](../apps/web/src/AmountAlerts.tsx)

**Checks** — [report-browser.mjs](../scripts/report-browser.mjs)

**Actions** — `audience/employer`, `audience/carrier`, `audience/stop-loss`

<a id="certification"></a>

## Partner certification

[Open diagram](workflows/certification.md) · RP-1805

Track test readiness independently for each partner direction.

**Does the evidence cover this version and direction?**

- **Yes** — Retain the test result for sign-off. Launch still requires separate approval.
- **No** — Keep that direction disabled. Retest changed settings or missing cases.

**Evidence** — Profile revision · Test case results · Partner confirmation

**Implementation** — [certification.ts](../packages/contracts/src/certification.ts), [CertificationPanel.tsx](../apps/web/src/CertificationPanel.tsx)

**Checks** — [certification-drill.mjs](../scripts/certification-drill.mjs)

**Actions** — `certification/prepare`, `certification/test`, `certification/response`

<a id="recovery"></a>

## Synthetic backup and restore

[Open diagram](workflows/recovery.md) · RP-1755

Check that an isolated restore preserves claim history and financial safeguards.

**Did all applicable checks pass?**

- **Yes** — Record the tested version, evidence and results of the rehearsal.
- **No** — Keep the copy stopped and preserve the failure details. A rehearsal cannot authorize deployment.

**Evidence** — Manifest and fingerprint · Restore version · Verification results

**Implementation** — [incidentRecovery.ts](../packages/db/src/incidentRecovery.ts)

**Checks** — [recovery-handoff.test.mjs](../scripts/recovery-handoff.test.mjs)

**Actions** — `recovery/prepare`, `recovery/verify`

<a id="direct-test"></a>

## Direct charge sandbox

[Open diagram](workflows/direct-test.md) · RP-1750

Test direct seller payments independently of claims.

**Is the seller ready for the selected test?**

- **Yes** — Confirm the order and platform fee.
- **No** — Resume onboarding or inspect the outstanding requirements.

**Evidence** — Card payment capability · Order reference · Signed Stripe events

**Implementation** — [StripeConnect.ts](../packages/integrations/src/StripeConnect.ts)

**Checks** — [direct-test.mjs](../scripts/direct-test.mjs)

**Actions** — `merchant/setup`, `merchant/charge`, `merchant/reconcile`

Generated by `npm run inventory` from the [catalog](workflows/catalog.json), [guides](workflows/guides.json) and [implementation links](../scripts/workflow-index.mjs).
