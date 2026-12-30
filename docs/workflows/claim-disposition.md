# 837 intake to 835 delivery

Target workflow for each claim within an 837P or 837I. The diagram shows the main decisions. Partner response rules and release timing require approval before use.

```mermaid
flowchart TD
A[Receive 837] --> B{Valid transaction?}
B -->|No| C[TA1 or 999 response]
B -->|Yes| D[Claim intake validation]
D -->|Rejected| E[277CA rejection]
D -->|Possible wrong payer before acceptance| Q{Benefits and Claims review}
Q -->|Confirmed misroute and approved intake rule| E
Q -->|Correct payer verified| D
Q -->|Needs correction| J
Q -->|Unresolved or rule pending| K
D -->|Accepted| F[Eligibility and fee schedule]
F -->|Match| G[Calculate reimbursement]
F -->|Exception| H[Benefits and Claims review]
H --> I{Resolution}
I -->|Correct reference| F
I -->|Request correction| J[WakeMed follow-up]
I -->|Unresolved| K[Maintain hold]
I -->|Approved denial| L[Assign approved reason codes]
G --> M[Payment authorization if payable]
M --> N[Generate 835]
L --> N
N --> O[Validate response codes and balances]
O --> P[Deliver through FinThrive]
```

## Which response is due?

| Decision | Owner and next action | Release rule |
| --- | --- | --- |
| Interchange or transaction fails | Integration records the failed envelope or syntax check and follows the agreed TA1 or 999 policy. | Stop the rejected scope before pricing. |
| Claim fails intake | Integration records the claim control and agreed 277CA status codes. | No 835 for a pre-acceptance rejection. Retain the original and link any corrected submission. |
| Possible wrong payer before acceptance | Benefits and Claims verifies employee and dependent coverage across authorized groups for the service date. Check feed completeness and routing. | Proposed option pending partner approval. A reviewer may select 277CA rejection only for a confirmed misroute under an approved rule within the response window. Otherwise hold and escalate before the deadline. No payment or 835 on rejection. |
| Intake accepts the claim | Record required positive acknowledgments. Check the patient, subscriber, employer, engagement, provider, dates and applicable schedule. | Acceptance confirms intake only. |
| Eligibility file has no unique match | Benefits and Claims checks the dated file, dependent relationship, group and coverage. Integration investigates a missing or stale feed. | Keep payment and final 835 pending. Do not convert a lookup failure after acceptance into a 277CA rejection or denial. Confirm any intake-level member rejection rule with FinThrive. |
| Missing rate or disputed reference | Benefits and Claims obtains a dated correction or requests WakeMed follow-up. Record the owner and due date. Recheck affected decisions after verified evidence arrives. | Preserve the original 837. No invented rate, automatic denial or payment during the hold. |
| Approved payable or valid zero | Claims Review confirms the disposition. Finance verifies funding, destination and authorization for a positive payment. | A valid zero requires an approved reason and no payout. A zero caused by missing evidence stays held. |
| Approved denial | An authorized reviewer records the policy revision and permitted adjustment and remark codes. | No payout. Keep this path disabled without approved policy. |
| Remittance due | Integration checks claim and service totals, reason codes, payment references and the configured release trigger. | Hold failed checks. Record publication, pickup, acknowledgment, bank settlement and Epic posting separately. |

A reviewer can complete every step manually. Assistance may compare evidence and draft a follow-up. It cannot confirm review or authorize a disposition. Record actor, timestamps, source version and outcome at each transition.

Related diagrams cover [intake](intake.md), [funding](funding.md) and [remittance](remit.md).
