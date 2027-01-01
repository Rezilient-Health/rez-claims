# Claims platform readiness · December 28, 2026

**Release on hold.** The nine lane reviews reached main through `3ea49baa`, followed by the payment integration and Operations changes at `a4ef1863`. The platform can rehearse a synthetic claim from receipt to provider payment, remittance and reconciliation. No original package has final business acceptance. No signed workflow approval is recorded. No partner direction or Epic posting result is certified here.

## What is ready to review

- FinThrive supplies 837P and 837I. The local exchange preserves original bytes, links corrections and keeps receipts separate from acceptance. Rezilient returns an 835 for pickup. External parties have no employee workspace.
- Claims Review examines the failed check. Benefits verifies dated coverage and records external replies. Finance owns the pricing function and applies approved schedule terms. Missing authority or ambiguous evidence keeps the affected work on hold.
- WakeMed funds the account. Rezilient administers payments to independently verified recipients. Funding, payment, 835 receipt and Epic posting each require separate evidence. A return remains visible against the original transfer.
- Reports and correction exports preserve claim history. The operator must check audience restrictions and source completeness before sharing any output. Use only controlled synthetic examples until data use is authorized.

### Review Operations by team

Use [Team view](OPERATIONS_WORKSPACE.md#team-views) to open Integration, Operations, Benefits, Claims Review or Finance. Check that **Pipeline** shows claim stages, assigned roles and actions across teams. Open **Team queue** and inspect one claim before changing teams. On mobile use **Section**. Only permitted sessions have **Activity → Audit**. Verify that changing the view cannot expand access or move a task to another owner.

## Evidence boundaries

Use the [original requirements](PHASES.md), [item criteria and earlier PRs](SCOPE_LANES.md), [risk owners](RISK_REGISTER.md) and [release checks](READINESS.md) together. The lane headers below link the combined review, merge and validations. Earlier work remains attributed to the individual PRs in the scope index. The release review of main at `a4ef1863` verified matching content and passing head and main runs for #473 through #482. Earlier stacked work and unavailable checks require separate historical review. A later passing build does not verify a missing earlier run. This assessment records engineering evidence. It cannot approve a release.

**Every row** inherits pending human acceptance, no production authorization and no partner validation credit. For internal controls, the next review is internal. For exchange, coding, payer and posting decisions, obtain the applicable independent external record. Each workflow link identifies the review surface. Run `node scripts/release-review.mjs` on the clean candidate to inspect its exact revisions. The catalog contains 25 workflows. See the [current workflow index](WORKFLOW_INDEX.md) for revision status and regression checks. The [837 intake to 835 delivery diagram](workflows/claim-disposition.md) and revised funding flow await approval. Check the current register before making a decision.

**How to read the checks.** Synthetic means a local implementation or rehearsal exists. Offline only means employee integration preparation with no live connection. Decision open means the supporting controls can be inspected while policy or authorization remains unresolved. Links identify tests, drills and supporting implementation. Review the named role and next action before signing. A file link alone does not prove a scenario passed.

[Guided checks](../scripts/guided.test.mjs) cover all 17 hold reasons. Seven have standalone investigation drafts. All have manual instructions in the [inventory](SCENARIO_INVENTORY.md). Missing evidence, external replies and policy decisions cannot be replaced by generating a draft. [Persisted parity](../scripts/review-parity.mjs) compares five holds with assistance off, accepted, declined and interrupted. [Schedule parity](../scripts/schedule-parity.mjs) checks signed decisions separately. These results cover their tested paths only. For deterministic transport, accounting and access checks, the same controls apply regardless of assistance. No AI authorization path exists.

## Review paths and dependencies

Start with the coordinator’s action in the last column. Use the referenced workflow for the manual steps and the [decision table](GUIDED_ASSISTANCE.md#decision-table) to check whether assistance applies to the current step. A declined or interrupted suggestion leaves the same evidence, permissions and sign-off requirements in place.

| Path | Manual action | Assistance boundary |
| --- | --- | --- |
| Compare | Compare the original record with dated evidence. Record the discrepancy and request missing evidence. | Only offer a comparison for an eligible discrepancy. The reviewer checks cited evidence before deciding. |
| Review | Inspect the check and record a decision or route it to the named team. | Check the applicable guide or proposal against the manual result. Human-only steps stay manual. |
| Setup | Select the adapter, verify the required settings and run the local checks. | Guidance may identify missing setup steps. Finance retains control of credentials and approval. |
| Control | Verify inputs and apply the documented rule or obtain a signed decision. | Use deterministic checks and authorized actions. No model decision is required. |
| Recovery | Rehearse the runbook and capture independent recovery evidence. | Operator verification is required. |
| Access | Verify grants, denials and revocation offline. | Only an authorized administrator can approve access. Live Okta remains last. |

Numbers refer to the [risk register](RISK_REGISTER.md). Access and recovery use the [release gates](READINESS.md) directly where there is no numbered partner risk.

## 1. Investigation and resolution

[#473](https://github.com/Rezilient-Health/rez-claims/pull/473) · [`f48a754a`](https://github.com/Rezilient-Health/rez-claims/commit/f48a754aadc6d1a07ef5be308fbc003ee877247c) · [PR passed](https://github.com/Rezilient-Health/rez-claims/actions/runs/52042952663) · [Main passed](https://github.com/Rezilient-Health/rez-claims/actions/runs/52044324834)

Claims Review and specialists retain signed handoffs across the five parity cases. Check manual intervention for conflicts and new evidence. Inspect the role queue and held claim before and after transfer.

| Scope | Jira · package | State · diagram | Evidence | Path · risks | Coordinator · next action |
| --- | --- | --- | --- | --- | --- |
| 1.1 Missing-rate review | RP-1790 · D2 | Synthetic · [pricing](../docs/workflows/pricing.md) | [schedule-scope-browser](../scripts/schedule-scope-browser.mjs) · [schedule-parity](../scripts/schedule-parity.mjs) | Compare · R07 | Finance · Compare the dated amendment with the archived service. Sign the finding and recheck before lifting the hold. |
| 1.2 Scenario inventory | RP-1790 · D4 | Synthetic · [review](../docs/workflows/review.md) | [orchestration-audit](../scripts/orchestration-audit.mjs) · [guided](../scripts/guided.test.mjs) | Review · R08 | Claims Review · Obtain remaining source examples and verify each unresolved route against its named evidence. |
| 1.3 Evidence retrieval | RP-1790 · D4 | Synthetic · [review](../docs/workflows/review.md) | [workspace-evidence-browser](../scripts/workspace-evidence-browser.mjs) · [schedule-access](../scripts/schedule-access.mjs) | Review · R13 | Operations · Repeat cross-employer and stale-revision denials with authorized pilot identities. |
| 1.4 AI instructions and adapters | RP-1790 · D4 | Synthetic · [review](../docs/workflows/review.md) | [guided](../scripts/guided.test.mjs) · [advice](../packages/domain/tests/advice.test.ts) | Review · R13 | Claims Review · Approve provider and data scope before any live investigation. Require citations and a new question for further research. |
| 1.5 Manual parity | RP-1739 · D4 | Synthetic · [review](../docs/workflows/review.md) | [review-parity](../scripts/review-parity.mjs) · [investigation-drill](../scripts/investigation-drill.mjs) | Review · R13 | Claims Review · Compare the same signed outcome after decline, interruption and manual review. |
| 1.6 Specialist handoff | RP-1742 · E1 | Synthetic · [review](../docs/workflows/review.md) | [specialist-return-browser](../scripts/specialist-return-browser.mjs) · [review-parity](../scripts/review-parity.mjs) | Review · R13 | Benefits · Verify referral, transfer and signed handback preserve the original hold. |
| 1.7 Revenue Integrity | RP-1801 · D3 | Synthetic · [review](../docs/workflows/review.md) | [managed-processing](../scripts/managed-processing.mjs) · [codingResponse](../packages/db/src/codingResponse.ts) | Review · R08, R13 | Claims Review · Agree who handles source edits and verify a dated reply before revalidation. |
| 1.8 Role-specific review | RP-1743 · E2 | Synthetic · [review](../docs/workflows/review.md) | [manual-roles-browser](../scripts/manual-roles-browser.mjs) · [queue-aging-browser](../scripts/queue-aging-browser.mjs) | Review · R13 | Operations · Approve role assignments and verify reopened work returns to the correct queue. |
| 1.9 Coding ownership | RP-1801 · B5 | Decision open · [intake](../docs/workflows/intake.md) | [managed-processing](../scripts/managed-processing.mjs) · [codingHistory](../packages/db/src/codingHistory.ts) | Control · R08 | Claims Review · Agree Epic, clearinghouse and internal edit ownership before enabling denial policies. |

## 2. Corrections and disputes

[#474](https://github.com/Rezilient-Health/rez-claims/pull/474) · [`953da965`](https://github.com/Rezilient-Health/rez-claims/commit/953da9655d568d0057051e83443f214feaa63397) · [PR passed](https://github.com/Rezilient-Health/rez-claims/actions/runs/52048953474) · [Main passed](https://github.com/Rezilient-Health/rez-claims/actions/runs/52050540143)

For each form, replay a conflict and a changed, added and removed line. The local replay exercised a 400-cent supplement and 500-cent recovery without a new posting. Check the Finance handoff and original history on screen.

| Scope | Jira · package | State · diagram | Evidence | Path · risks | Coordinator · next action |
| --- | --- | --- | --- | --- | --- |
| 2.1 Original claim linkage | RP-1724 · B2 | Synthetic · [submission](../docs/workflows/submission.md) | [settlement-replay](../scripts/settlement-replay.mjs) · [correctionChain](../packages/db/src/correctionChain.ts) | Control · R08 | Claims Review · Confirm the partner control reference convention for each form and employer. |
| 2.2 Unpaid replacement comparison | RP-1736 · D2 | Synthetic · [submission](../docs/workflows/submission.md) | [settlement-replay](../scripts/settlement-replay.mjs) · [schedule-inbox-browser](../scripts/schedule-inbox-browser.mjs) | Control · R08 | Finance · Confirm signed rates for the unpaid comparison and preserve the original. |
| 2.3 Corrected line disposition | RP-1736 · D2 | Synthetic · [submission](../docs/workflows/submission.md) | [settlement-replay](../scripts/settlement-replay.mjs) · [correctionChain](../packages/db/src/correctionChain.ts) | Control · R08 | Finance · Verify the contract outcome for changed, removed and added lines before disposition. |
| 2.4 Prior financial exposure | RP-1752 · G3 | Synthetic · [settlement](../docs/workflows/settlement.md) | [settlement-replay](../scripts/settlement-replay.mjs) · [managed-processing](../scripts/managed-processing.mjs) | Control · R09, R12 | Finance · Resolve prior transfers and remittance exposure before independent release. |
| 2.5 Voids and reversals | RP-1751 · G2 | Synthetic · [settlement](../docs/workflows/settlement.md) | [managed-processing](../scripts/managed-processing.mjs) · [finance-adjustment](../scripts/finance-adjustment.mjs) | Control · R09, R12 | Finance · Confirm offset and reversal authority and retest already reversed claims. |
| 2.6 Dispute case | RP-1802 · E1 | Synthetic · [settlement](../docs/workflows/settlement.md) | [managed-processing](../scripts/managed-processing.mjs) · [dispute](../packages/db/src/dispute.ts) | Compare · R09 | Finance · Set dispute clocks, closure reasons and evidence retention with Operations. |
| 2.7 Underpayment and overpayment | RP-1802 · G3 | Synthetic · [settlement](../docs/workflows/settlement.md) | [settlement-replay](../scripts/settlement-replay.mjs) · [finance-adjustment](../scripts/finance-adjustment.mjs) | Control · R09 | Finance · Sign off supplement and recovery authority separately from the dispute decision. |
| 2.8 Corrected remittance | RP-1746 · F1 | Synthetic · [remit](../docs/workflows/remit.md) | [finance-adjustment](../scripts/finance-adjustment.mjs) · [testCorrectionEnvelope](../packages/db/src/testCorrectionEnvelope.ts) | Control · R09, R11 | Integrations · Obtain corrected 835 and posting confirmation for each original chain. |
| 2.9 Authority | RP-1802 · G3 | Decision open · [settlement](../docs/workflows/settlement.md) | [release-review](../scripts/release-review.test.mjs) · [dispute](../packages/db/src/dispute.ts) | Control · R09, R12 | Finance · Document named signers, limits, deadlines and independent recovery checks. |

## 3. Plan and fee schedule control

[#475](https://github.com/Rezilient-Health/rez-claims/pull/475) · [`fa66583c`](https://github.com/Rezilient-Health/rez-claims/commit/fa66583c5452e75329b19e27935ae5ee38088e18) · [PR passed](https://github.com/Rezilient-Health/rez-claims/actions/runs/52148587956) · [Main passed](https://github.com/Rezilient-Health/rez-claims/actions/runs/52150302866)

Plan screens were exercised on phone, tablet and desktop. Change an unrelated rate or roster after preview and verify stale authorization cannot publish. A written response alone cannot approve the shared version.

| Scope | Jira · package | State · diagram | Evidence | Path · risks | Coordinator · next action |
| --- | --- | --- | --- | --- | --- |
| 3.1 Schedule intake | RP-1730 · C1 | Synthetic · [schedule-gates](../docs/workflows/schedule-gates.md) | [test-stage-schedules.py](../scripts/test-stage-schedules.py) · [schedule-integrity](../scripts/schedule-integrity.mjs) | Control · R07 | Finance · Compare the staged source with the signed workbook and exclude proposals. |
| 3.2 Plan resolution | RP-1787 · C2 | Synthetic · [enrollment](../docs/workflows/enrollment.md) | [schedule-scope-browser](../scripts/schedule-scope-browser.mjs) · [planLookup](../packages/domain/tests/planLookup.test.ts) | Compare · R06, R07 | Benefits · Confirm the effective employer, site, roster and plan mapping. |
| 3.3 Written clarification | RP-1738 · D3 | Synthetic · [plans](../docs/PLAN_MANAGER.md) | [plan-rule-browser](../scripts/plan-rule-browser.mjs) · [planRule](../packages/contracts/tests/planRule.test.ts) | Compare · R06, R07 | Benefits · Obtain a dated response and verify its authority and scope. |
| 3.4 Rule authoring | RP-1787 · C1 | Synthetic · [plans](../docs/PLAN_MANAGER.md) | [plan-manager-browser](../scripts/plan-manager-browser.mjs) · [planDecision](../packages/contracts/tests/planDecision.test.ts) | Compare · R06, R07 | Benefits · Review shared versions separately from claim-only references. |
| 3.5 Impact preview | RP-1788 · D2 | Synthetic · [plans](../docs/PLAN_MANAGER.md) | [plan-approval-drill](../scripts/plan-approval-drill.mjs) · [planImpact.postgres](../packages/db/tests/planImpact.postgres.test.ts) | Control · R07 | Benefits · Check included and excluded lines against independent expected values. |
| 3.6 Independent approval | RP-1788 · E1 | Synthetic · [plans](../docs/PLAN_MANAGER.md) | [plan-approval-drill](../scripts/plan-approval-drill.mjs) · [plan-manager-browser](../scripts/plan-manager-browser.mjs) | Control · R07 | Benefits · Name an independent approver and repeat changed-evidence checks. |
| 3.7 Activation and reassessment | RP-1788 · D5 | Synthetic · [plans](../docs/PLAN_MANAGER.md) | [plan-approval-drill](../scripts/plan-approval-drill.mjs) · [planRecheck](../packages/db/src/planRecheck.ts) | Control · R07 | Benefits · Authorize publication and verify only affected lines are reassessed. |
| 3.8 Historical correction | RP-1788 · D3 | Synthetic · [plans](../docs/PLAN_MANAGER.md) | [plan-manager-browser](../scripts/plan-manager-browser.mjs) · [planHistory](../packages/db/src/planHistory.ts) | Control · R07, R09 | Benefits · Confirm retroactive authority and preserve the previous decision on rollback. |
| 3.9 Contract decisions | RP-1730 · C1 | Decision open · [schedule-gates](../docs/workflows/schedule-gates.md) | [scheduleReadiness](../packages/domain/tests/scheduleReadiness.test.ts) · [schedule-gates](../scripts/schedule-gates.test.mjs) | Control · R06, R07, R08 | Finance · Obtain approved effective terms, cost-sharing policy and amendment authority. |

## 4. Eligibility and adjudication

[#476](https://github.com/Rezilient-Health/rez-claims/pull/476) · [`9b90b8d0`](https://github.com/Rezilient-Health/rez-claims/commit/9b90b8d050f0a8c385c42191e3305b134381dc2b) · [PR passed](https://github.com/Rezilient-Health/rez-claims/actions/runs/52164253481) · [Main passed](https://github.com/Rezilient-Health/rez-claims/actions/runs/52166096897)

The mixed receipt drill separates dependents and service dates. Compare the two independent $300 visits at $125 and $110 allowed. Inspect held lines on a narrow screen and verify the keyboard path to the dated reason.

| Scope | Jira · package | State · diagram | Evidence | Path · risks | Coordinator · next action |
| --- | --- | --- | --- | --- | --- |
| 4.1 Patient registry | RP-1732 · C2 | Synthetic · [enrollment](../docs/workflows/enrollment.md) | [mixed-receipt-drill](../scripts/mixed-receipt-drill.mjs) · [patient-link-browser](../scripts/patient-link-browser.mjs) | Control · R15 | Benefits · Confirm identity ownership and MPI rules before linking live patients. |
| 4.2 Mixed batches | RP-1733 · B2 | Synthetic · [enrollment](../docs/workflows/enrollment.md) | [mixed-dependent-proof](../scripts/mixed-dependent-proof.mjs) · [mixed-receipt-browser](../scripts/mixed-receipt-browser.mjs) | Control · R10 | Benefits · Validate dependent separation in a representative employer batch. |
| 4.3 Eligibility | RP-1735 · D1 | Synthetic · [enrollment](../docs/workflows/enrollment.md) | [mixedEligibility](../packages/domain/tests/mixedEligibility.test.ts) · [mixed-receipt-browser](../scripts/mixed-receipt-browser.mjs) | Compare · R15 | Benefits · Approve freshness limits and eligibility criteria for each service date. |
| 4.4 Provider participation | RP-1731 · C2 | Synthetic · [provider](../docs/workflows/provider.md) | [roster-reply-browser](../scripts/roster-reply-browser.mjs) · [submission](../scripts/submission.test.mjs) | Compare · R15 | Benefits · Verify effective billing, attending and rendering participation with the roster owner. |
| 4.5 Payee matching | RP-1735 · D1 | Synthetic · [provider](../docs/workflows/provider.md) | [provider-review-browser](../scripts/provider-review-browser.mjs) · [managed-processing](../scripts/managed-processing.mjs) | Control · R01, R02, R03 | Finance · Require separately verified enrollment for the recipient and account. |
| 4.6 Professional and facility pricing | RP-1736 · D2 | Synthetic · [pricing](../docs/workflows/pricing.md) | [schedule-gates](../scripts/schedule-gates.test.mjs) · [schedule-inbox-browser](../scripts/schedule-inbox-browser.mjs) | Compare · R06, R07, R08 | Finance · Approve professional and facility method examples to the cent. Hold unsupported methods. |
| 4.7 Duplicate prevention | RP-1727 · B5 | Synthetic · [duplicates](../docs/workflows/duplicates.md) | [duplicate-review-drill](../scripts/duplicate-review-drill.mjs) · [acknowledgment-drill](../scripts/acknowledgment-drill.mjs) | Compare · R08 | Claims Review · Confirm duplicate policy and recheck ambiguous encounters independently. |
| 4.8 Zero-pay resolution | RP-1738 · D3 | Synthetic · [zero](../docs/workflows/zero.md) | [specialist-return-browser](../scripts/specialist-return-browser.mjs) · [plan-rule-browser](../scripts/plan-rule-browser.mjs) | Review · R07, R11, R12 | Benefits · Confirm the zero-pay provision and require a separate recheck after the finding. |
| 4.9 Benefit design | RP-1737 · D2 | Synthetic · [benefit-comparison](../docs/workflows/benefit-comparison.md) | [benefitLab](../packages/domain/tests/benefitLab.test.ts) · [copay-browser](../scripts/copay-browser.mjs) | Control · R06, R15 | Benefits · Obtain plan-specific deductible and family accumulator source authority. |
| 4.10 Finalization | RP-1740 · D5 | Synthetic · [pricing](../docs/workflows/pricing.md) | [balance](../packages/domain/tests/balance.test.ts) · [local-scenarios](../scripts/local-scenarios.mjs) | Control · R06, R07 | Claims Review · Approve balancing and finalization criteria. Keep unauthorized cases held. |
| 4.11 Ownership and scope | RP-1731 · C2 | Decision open · [enrollment](../docs/workflows/enrollment.md) | [employerReadiness](../packages/domain/tests/employerReadiness.test.ts) · [enrollment-drill](../scripts/enrollment-drill.mjs) | Control · R06, R15 | Benefits · Confirm pilot populations, identity authority and covered service types. |

## 5. Funding through posting

[#477](https://github.com/Rezilient-Health/rez-claims/pull/477) · [`898f4cc9`](https://github.com/Rezilient-Health/rez-claims/commit/898f4cc9d16213abc0a743eacba5c9cf5a5c582f) · [PR passed](https://github.com/Rezilient-Health/rez-claims/actions/runs/52175868508) · [Main passed](https://github.com/Rezilient-Health/rez-claims/actions/runs/52178038708)

[Payment integrations and Operations navigation](https://github.com/Rezilient-Health/rez-claims/pull/482) merged at [`a4ef1863`](https://github.com/Rezilient-Health/rez-claims/commit/a4ef18637967964042194b37fef3a351f6f2a79c). [PR checks](https://github.com/Rezilient-Health/rez-claims/actions/runs/52422919995) and [main checks](https://github.com/Rezilient-Health/rez-claims/actions/runs/52427137185) passed on the same tree.

- [Managed settings](../scripts/payment-settings-browser.mjs) exercise setup, independent Finance verification and connection selection. [Role navigation](OPERATIONS_WORKSPACE.md#team-views) preserves signed permissions when changing teams.
- [Payment rehearsal](PAYMENT_REHEARSAL.md#compare-a-scheduled-payment-locally) uses synthetic approved amounts for claim transfers. The [direct-charge workflow](workflows/direct-test.md) tests a separate seller path. Hosted Stripe onboarding and transactions are deferred. No accounting connector or production bank has been selected.
- [Local S3 rehearsal](../scripts/payment-s3-rehearsal.mjs) exercises delayed upload replies without a live partner connection. Receipt, payment, bank confirmation and posting require separate evidence.

Review payment and remittance side by side. Trace the original payment after reversal and compare the trace and line amounts to posting evidence. Verify shortfall, self-approval denial and uncertain status before trying any retry.

| Scope | Jira · package | State · diagram | Evidence | Path · risks | Coordinator · next action |
| --- | --- | --- | --- | --- | --- |
| 5.1 Funding and payees | RP-1750 · G1 | Synthetic · [funding](../docs/workflows/funding.md) | [provider-review-browser](../scripts/provider-review-browser.mjs) · [reservationEvidence](../packages/domain/tests/reservationEvidence.test.ts) | Control · R01, R02, R03, R05 | Finance · Verify WakeMed funding, provider recipient and independent bank enrollment. |
| 5.2 Payment runs | RP-1750 · G1 | Synthetic · [funding](../docs/workflows/funding.md) | [batch-shortfall](../scripts/batch-shortfall.mjs) · [funding](../packages/domain/tests/funding.test.ts) | Control · R04, R12 | Finance · Approve account grouping, funding thresholds and separate release roles. |
| 5.3 Bank connector | RP-1750 · G1 | Synthetic · [settlement](../docs/workflows/settlement.md) | [bank-dispatch-drill](../scripts/bank-dispatch-drill.mjs) · [bank-review-browser](../scripts/bank-review-browser.mjs) | Setup · R05, R12 | Finance · Obtain bank enrollment and test lookup before retrying uncertain transfers. |
| 5.4 Ledger and settlement | RP-1751 · G2 | Synthetic · [settlement](../docs/workflows/settlement.md) | [ledger-drill](../scripts/ledger-drill.mjs) · [finance-adjustment](../scripts/finance-adjustment.mjs) | Compare · R12 | Finance · Compare postings with independent statement and reversal totals. |
| 5.5 Remittance generation | RP-1746 · F1 | Synthetic · [remit](../docs/workflows/remit.md) | [testRemittance](../packages/x12/tests/testRemittance.test.ts) · [remittance-inventory](../scripts/remittance-inventory.mjs) | Control · R04, R11 | Integrations · Validate balanced professional and institutional files against licensed examples. |
| 5.6 Release and delivery | RP-1747 · F2 | Synthetic · [remit](../docs/workflows/remit.md) | [synthetic-exchange](../scripts/synthetic-exchange.mjs) · [testDelivery](../apps/worker/tests/testDelivery.test.ts) | Control · R10, R12 | Integrations · Agree release timing, pickup evidence, response clock and recovery route. |
| 5.7 Epic crosswalk | RP-1803 · F3 | Synthetic · [posting](../docs/workflows/posting.md) | [posting](../apps/worker/tests/posting.test.ts) · [ledger-drill](../scripts/ledger-drill.mjs) | Control · R11 | Integrations · Obtain separate Epic HB and PB posting results and trace mappings. |
| 5.8 Posting exceptions | RP-1803 · H1 | Synthetic · [posting](../docs/workflows/posting.md) | [posting-followup](../scripts/posting-followup.mjs) · [ledger-drill](../scripts/ledger-drill.mjs) | Control · R11, R13 | Finance · Verify partial, reversed and unmatched postings against the external workqueue. |
| 5.9 Financial close | RP-1752 · G3 | Synthetic · [settlement](../docs/workflows/settlement.md) | [bank-reference-drill](../scripts/bank-reference-drill.mjs) · [settlements](../packages/contracts/tests/settlements.test.ts) | Control · R09, R11, R12 | Finance · Require matched trace, payment and posting evidence before close. |
| 5.10 Finance decisions | RP-1750 · G1 | Decision open · [funding](../docs/workflows/funding.md) | [release-review](../scripts/release-review.test.mjs) · [employee-audit](../scripts/employee-audit.mjs) | Control · R05, R12 | Finance · Name signers and document limits, bank controls and adjustment authority. |

## 6. Exchange and certification

[#478](https://github.com/Rezilient-Health/rez-claims/pull/478) · [`1fd9bacb`](https://github.com/Rezilient-Health/rez-claims/commit/1fd9bacb5efc63773aae3ab287d2e5f1d96fa683) · [PR passed](https://github.com/Rezilient-Health/rez-claims/actions/runs/52190223156) · [Main passed](https://github.com/Rezilient-Health/rez-claims/actions/runs/52192026636)

Inspect connector conflicts and exact EDI field selection at phone, tablet and desktop widths. Local HTTP and SFTP exercised both forms, delayed replies, rejection and restoration. Confirm the three partner directions independently.

| Scope | Jira · package | State · diagram | Evidence | Path · risks | Coordinator · next action |
| --- | --- | --- | --- | --- | --- |
| 6.1 Employer setup | RP-1733 · C2 | Synthetic · [enrollment](../docs/workflows/enrollment.md) | [enrollment-drill](../scripts/enrollment-drill.mjs) · [employerReadiness](../packages/domain/tests/employerReadiness.test.ts) | Control · R15 | Benefits · Verify employer, roster, plan, schedule and funding source dates before enablement. |
| 6.2 Partner profiles | RP-1723 · B1 | Synthetic · [exchange](../docs/CONNECTOR_MAP.md) | [edi-template-drill](../scripts/edi-template-drill.mjs) · [claimRoute](../packages/x12/tests/claimRoute.test.ts) | Control · R10 | Integrations · Obtain approved identifiers, environment settings and companion guides. |
| 6.3 Connector administration | RP-1728 · B3 | Synthetic · [exchange](../docs/CONNECTOR_MAP.md) | [routes](../apps/api/tests/routes.test.ts) · [connections](../packages/contracts/tests/connections.test.ts) | Control · R10 | Operations · Verify partner directories, retention, credentials and restricted access. |
| 6.4 File lifecycle | RP-1725 · B3 | Synthetic · [intake](../docs/workflows/intake.md) | [claim-archive-drill](../scripts/claim-archive-drill.mjs) · [submission](../scripts/submission.test.mjs) | Control · R10 | Integrations · Test stable delivery and immutable archive controls on authorized storage. |
| 6.5 Intake and acknowledgments | RP-1726 · B4 | Synthetic · [intake](../docs/workflows/intake.md) | [acknowledgment-drill](../scripts/acknowledgment-drill.mjs) · [envelope](../packages/x12/tests/envelope.test.ts) | Compare · R08, R10 | Integrations · Confirm acknowledgment ownership, response clocks and edit rules. |
| 6.6 EDI inspection | RP-1724 · B2 | Synthetic · [submission](../docs/workflows/submission.md) | [mixed-receipt-browser](../scripts/mixed-receipt-browser.mjs) · [edi-template-drill](../scripts/edi-template-drill.mjs) | Review · R10 | Integrations · Compare field positions and omitted elements with representative partner pairs. |
| 6.7 Certification preparation | RP-1805 · H1 | Synthetic · [certification](../docs/workflows/certification.md) | [certification-drill](../scripts/certification-drill.mjs) · [certification](../packages/contracts/tests/certification.test.ts) | Control · R10 | Integrations · Secure enrollment, named testers, planned dates and expected outcomes. |
| 6.8 Certification execution | RP-1805 · F3 | Decision open · [certification](../docs/workflows/certification.md) | [certification-drill](../scripts/certification-drill.mjs) · [synthetic-exchange](../scripts/synthetic-exchange.mjs) | Control · R10 | Integrations · Collect signed partner results for 837P, 837I and 835 separately. |

## 7. Reporting and audit

[#479](https://github.com/Rezilient-Health/rez-claims/pull/479) · [`0145aa3d`](https://github.com/Rezilient-Health/rez-claims/commit/0145aa3d558f6d3d480e97c462c0ccb3d68df0d0) · [PR passed](https://github.com/Rezilient-Health/rez-claims/actions/runs/52197893451) · [Main passed](https://github.com/Rezilient-Health/rez-claims/actions/runs/52206301085)

Check queue aging and the scoped report preview against the downloaded rows. Compare carrier amounts and dates, employer cohorts and correction receipts. Withhold incomplete or cross-employer output.

| Scope | Jira · package | State · diagram | Evidence | Path · risks | Coordinator · next action |
| --- | --- | --- | --- | --- | --- |
| 7.1 Operations | RP-1743 · E2 | Synthetic · [service-clock](../docs/workflows/service-clock.md) | [queue-aging-browser](../scripts/queue-aging-browser.mjs) · [dailyReport](../packages/contracts/tests/dailyReport.test.ts) | Control · R13 | Operations · Confirm reporting cutoffs, queue clocks and ownership. |
| 7.2 Financial reporting | RP-1752 · G3 | Synthetic · [reporting](../docs/workflows/reporting.md) | [ledger-drill](../scripts/ledger-drill.mjs) · [report-browser](../scripts/report-browser.mjs) | Control · R09, R14 | Finance · Reconcile opening, net, disputed and outstanding amounts with signed statements. |
| 7.3 Employer reporting | RP-1756 · H2 | Synthetic · [reporting](../docs/workflows/reporting.md) | [registered-report-browser](../scripts/registered-report-browser.mjs) · [registeredReport](../packages/domain/tests/registeredReport.test.ts) | Control · R14 | Operations · Confirm permitted employer cohorts and savings methodology. |
| 7.4 Carrier and stop-loss | RP-1756 · H2 | Synthetic · [reporting](../docs/workflows/reporting.md) | [reportLab](../packages/domain/tests/reportLab.test.ts) · [reportAccess](../apps/api/tests/reportAccess.test.ts) | Control · R14 | Operations · Verify minimum carrier and stop-loss fields and recipient authorization. |
| 7.5 Claim audit | RP-1721 · A2 | Synthetic · [review](../docs/workflows/review.md) | [investigation-drill](../scripts/investigation-drill.mjs) · [finance-adjustment](../scripts/finance-adjustment.mjs) | Control · R13, R14 | Claims Review · Reconstruct decisions, employee confirmations, remediations and payout history. |
| 7.6 Audit export | RP-1721 · A2 | Synthetic · [reporting](../docs/workflows/reporting.md) | [correctionAudit](../packages/db/src/correctionAudit.ts) · [finance-adjustment](../scripts/finance-adjustment.mjs) | Control · R14 | Finance · Verify export completeness, access and retention with the designated reviewer. |
| 7.7 Reporting agreement | RP-1756 · H2 | Decision open · [reporting](../docs/workflows/reporting.md) | [report-browser](../scripts/report-browser.mjs) · [reportAccess](../apps/api/tests/reportAccess.test.ts) | Control · R14 | Operations · Document recipients, permitted fields, cadence and retention. |

## 8. Operations and recovery

[#480](https://github.com/Rezilient-Health/rez-claims/pull/480) · [`520be457`](https://github.com/Rezilient-Health/rez-claims/commit/520be457a99407674912025bc59847a6e6f15b63) · [PR passed](https://github.com/Rezilient-Health/rez-claims/actions/runs/52213095520) · [Main passed](https://github.com/Rezilient-Health/rez-claims/actions/runs/52215840446)

Mobile service amounts and the returned payment were reviewed separately. The contention drill covered 210 claims. Verify the recovery manifest, sign-outs and outstanding alerts before restarting. Repeat with the selected deployment and approved targets.

| Scope | Jira · package | State · diagram | Evidence | Path · risks | Coordinator · next action |
| --- | --- | --- | --- | --- | --- |
| 8.1 Ownership | RP-1804 · E2 | Synthetic · [service-clock](../docs/workflows/service-clock.md) | [posting-followup](../scripts/posting-followup.mjs) · [manual-roles-browser](../scripts/manual-roles-browser.mjs) | Control · R13 | Operations · Assign primary and backup owners and rehearse escalation coverage. |
| 8.2 Service clocks | RP-1804 · E2 | Synthetic · [service-clock](../docs/workflows/service-clock.md) | [serviceClock](../packages/contracts/tests/serviceClock.test.ts) · [service-monitor-browser](../scripts/service-monitor-browser.mjs) | Control · R13 | Operations · Approve clocks, holiday coverage, pauses and response dates. |
| 8.3 Worker reliability | RP-1721 · A2 | Synthetic · [recovery](../docs/workflows/recovery.md) | [pricing-job-browser](../scripts/pricing-job-browser.mjs) · [worker-rollback](../scripts/worker-rollback.test.mjs) | Control · R13 | Operations · Confirm lease policy and retry limits using the selected deployment. |
| 8.4 Monitoring | RP-1755 · H2 | Synthetic · [service-clock](../docs/workflows/service-clock.md) | [alert-browser](../scripts/alert-browser.mjs) · [paymentAlerts](../packages/contracts/tests/paymentAlerts.test.ts) | Control · R13 | Operations · Test actual alert channels and obtain acknowledgment from on-call roles. |
| 8.5 Disaster recovery | RP-1755 · H2 | Synthetic · [recovery](../docs/workflows/recovery.md) | [recovery-handoff](../scripts/recovery-handoff.test.mjs) · [schedule-inbox-browser](../scripts/schedule-inbox-browser.mjs) | Recovery · Release gate | Operations · Confirm restore targets, retention and operator recovery times. |
| 8.6 Performance and isolation | RP-1720 · A1 | Synthetic · [review](../docs/workflows/review.md) | [contention](../scripts/contention.mjs) · [isolated-operations](../scripts/isolated-operations.mjs) | Recovery · Release gate | Operations · Repeat at representative load with approved response targets and tenant scope. |
| 8.7 UI and accessibility | RP-1743 · E2 | Synthetic · [review](../docs/workflows/review.md) | [manual-roles-browser](../scripts/manual-roles-browser.mjs) · [mixed-receipt-browser](../scripts/mixed-receipt-browser.mjs) | Review · R13 | Operations · Perform role-specific accessibility review on supported devices. |
| 8.8 Demo and regression | RP-1757 · H1 | Synthetic · [claims](../docs/CLAIMS_AUTOMATION.md) | [demo-parity](../scripts/demo-parity.mjs) · [demoFlow](../apps/api/tests/demoFlow.test.ts) | Review · R13 | Claims Review · Review training scenarios separately from the operational pilot. |
| 8.9 Launch evidence | RP-1755 · H2 | Decision open · [recovery](../docs/workflows/recovery.md) | [pilot-evidence](../scripts/pilot-evidence.mjs) · [release-review](../scripts/release-review.test.mjs) | Recovery · Release gate | Operations · Collect dated candidate evidence, support contacts and launch decisions. |

## 9. Employee access

[#481](https://github.com/Rezilient-Health/rez-claims/pull/481) · [`3ea49baa`](https://github.com/Rezilient-Health/rez-claims/commit/3ea49baadfd97f1851398e7610bac5f32fe722b8) · [PR passed](https://github.com/Rezilient-Health/rez-claims/actions/runs/52320292059) · [Main passed](https://github.com/Rezilient-Health/rez-claims/actions/runs/52323058694)

The 320 and 1440 pixel dialogs showed the current role, expiry, close and sign-out controls. The managed API exercised six roles. Cancellation, lost grants and interrupted exchange required fresh access. Tenant and device acceptance remain open.

| Scope | Jira · package | State · diagram | Evidence | Path · risks | Coordinator · next action |
| --- | --- | --- | --- | --- | --- |
| 9.1 Internal access foundation | RP-1744 · E1 | Offline only · [review](../docs/workflows/review.md) | [employeeDirectory](../packages/contracts/tests/employeeDirectory.test.ts) · [managed-processing](../scripts/managed-processing.mjs) | Access · Release gate | Security · Confirm internal grants and sign-out persistence with approved employees. |
| 9.2 Registration | RP-1744 · E1 | Offline only · [review](../docs/workflows/review.md) | [employeeRegistration](../packages/contracts/tests/employeeRegistration.test.ts) · [employee-registration](../scripts/employee-registration.mjs) | Access · Release gate | Security · Obtain dated tenant registration and compare environment-specific values. |
| 9.3 Employee login | RP-1744 · E1 | Offline only · [review](../docs/workflows/review.md) | [employeeRehearsal](../apps/api/tests/employeeRehearsal.test.ts) · [employeeRehearsal](../apps/api/src/employeeRehearsal.ts) | Access · Release gate | Security · Test the authorized live callback, key rotation and browser session boundary. |
| 9.4 Authorization tests | RP-1744 · E1 | Offline only · [review](../docs/workflows/review.md) | [employeeRehearsal](../apps/api/tests/employeeRehearsal.test.ts) · [isolated-operations](../scripts/isolated-operations.mjs) | Access · Release gate | Security · Repeat role and revocation denials in the assigned tenant. |
| 9.5 Cutover | RP-1744 · H2 | Offline only · [recovery](../docs/workflows/recovery.md) | [employeeRehearsal](../apps/api/tests/employeeRehearsal.test.ts) · [signout-backup](../scripts/signout-backup.mjs) | Access · Release gate | Security · Rehearse authorized rollback and obtain revision-specific cutover approval. |

## Original package reconciliation

The remaining work below is required for acceptance. Original subtask checkboxes and the independent sign-off process remain in [PHASES](PHASES.md). Match each package to the individual checks, roles, revisions and lane deliveries above. A package can span several lanes.

| Package | Scope items | Local evidence | Remaining acceptance requirement |
| --- | --- | --- | --- |
| A1 | 8.6 | Workspace build, Compose, CI workflow and browser scripts | Review deployment and CI evidence for latest commits |
| A2 | 7.5, 7.6, 8.3 | Queue tests cover leases and retry. The restore drill consumed a pending facility approval once after recovery (D5.6) | Review production schema and grants |
| B1 | 6.2 | packages/x12/src/index.ts and envelope tests | Validate implementation-guide versions and controls |
| B2 | 2.1, 4.2, 6.6 | [Archive routing checks](LOCAL_EVIDENCE.md#archived-837-route-checks), canonical contract and generated companion fields | Real 837P/I mappings and golden samples require licensed guides and approved examples |
| B3 | 6.3, 6.4 | S3ExchangeAdapter, receipt tests and [isolated rehearsals](S3_READINESS.md) | Confirm partner folders, retention and immutable archive policy |
| B4 | 6.5 | DeliveryStore and delivery.postgres.test correlate simulated controls | Guide-backed TA1 and 999 generation and partner outcomes |
| B5 | 1.9, 4.7 | intake.ts and the 14-case baseline distinguish exact and possible duplicates | Validate edits and 277CA against approved samples |
| C1 | 3.1, 3.4, 3.9 | ScheduleStore, stage-schedules.py and schedulePreview.ts | Private proposals staged. Confirm signed versions, effective dates, rate bases and rounding |
| C2 | 3.2, 4.1, 4.4, 4.11, 6.1 | Dated enrollment, patient histories and read-only routing comparisons across plans and funding accounts (C2.10, C2.20–25) | Confirm identity ownership, field mappings, group identifiers and future MPI authority |
| D1 | 4.3, 4.5 | eligibility.ts, roster tests and [identity comparison](READINESS.md#identity-comparison) | Confirm authoritative identifiers and repeat against independently labeled partner examples |
| D2 | 1.1, 2.2, 2.3, 3.5, 4.6, 4.9 | localPricing, schedulePreview and benefitLab | Confirm independent cent expectations, assignment of benefit responsibility and accumulator source |
| D3 | 1.7, 3.3, 3.8, 4.8 | reviewGate and synthetic duplicate holds | The local hold console covers 13 reasons. Approved adjustments, denial evidence and reasons remain external |
| D4 | 1.2, 1.3, 1.4, 1.5 | [Signed schedule comparison](../scripts/schedule-parity.mjs) after disabled, unavailable, declined and interrupted guidance. Offline fee schedule comparison against the same service ranges, settings and modifiers as local pricing ([D4 checks](../packages/domain/tests/advice.test.ts)). Synthetic investigation drafts, reviewer confirmation, preservation of manual notes and unresolved follow-up (E2.35) | Codex CLI examples use fixed fictional issues. Live model use requires separate approval |
| D5 | 3.7, 4.10 | The unique APPROVE event records the result. D5.6 verified consumption after restore, replay protection and batch rollback on a one-cent discrepancy | Review finalization and balancing rules. Keep automatic finalization disabled |
| E1 | 1.6, 2.6, 3.6, 9.1, 9.2, 9.3, 9.4 | [Signed employee drills](INTEGRATIONS.md) test role changes, revocation, mobile expiry, cache isolation and attribution | [Line proposals](OPERATIONS_WORKSPACE.md#propose-a-line-change) pause approval. Confirm override rules, denial list and employee directory policy |
| E2 | 1.8, 7.1, 8.1, 8.2, 8.7 | operations-browser and employee-browser exercise role-owned escalation, expiry and mobile recovery | [Coverage comparison](EMPLOYER_SCENARIOS.md#review-queue-coverage-comparison) uses recorded service dates. Confirm live group authority |
| F1 | 2.8, 5.5 | balance.ts and synthetic document lifecycle | Guide-backed 835 with independently verified controls, denial and zero-pay cases |
| F2 | 5.6 | Six loopback HTTP/SFTP drills cover archived 999 acceptance, 999 rejection and TA1 rejection. Pilot evidence separates Operations confirmation from Finance settlement (H2.39) | Confirm release trigger, destination and partner acknowledgments |
| F3 | 5.7, 6.8 | [Scenario inventory](LOCAL_EVIDENCE.md) and sample staging | [Synthetic review packet](REMITTANCE_REVIEW.md) covers both cases. Real 835 needs approved samples and pricing |
| G1 | 5.1, 5.2, 5.3, 5.10 | [Funding simulation](EMPLOYER_SCENARIOS.md#funding-simulation) compares payees and account balances. The [employee audit drill](CONNECTOR_MAP.md#signed-payment-separation) checks separate employees and batch rollback. The [payment rehearsal](PAYMENT_REHEARSAL.md) uses a local bank or an optional Stripe test adapter | Stripe test account verification remains open. Finance approves grouping, trace and release policy |
| G2 | 2.5, 5.4 | LocalClaims events and contention.mjs | Independent posting expectations and authorized reversal policy |
| G3 | 2.4, 2.7, 2.9, 5.9, 7.2 | SettlementReview, return handling and scoped site reports with period journal checks | Bank contract, reference format and finance reconciliation review |
| H1 | 5.8, 6.7, 8.8 | [14-case walkthrough](LOCAL_EVIDENCE.md#following-a-scenario-after-intake), scoped employer and carrier downloads, independent Demo | Verify partner scenarios separately from the 14 generated baseline cases |
| H2 | 7.3, 7.4, 7.7, 8.4, 8.5, 8.9, 9.5 | [Runbook](OPERATIONS.md), recovery.mjs and local-health.mjs | Confirm alert owners, employee pilot, security and launch sign-offs |

## Recommended launch sequence

1. Obtain written source, edit and rate authority. Confirm enrollment, service coverage, modifier rules, payees and independent cent expectations. Keep unsupported methods, shared plan publication and automatic decisions disabled.
2. Verify partner directories, retention, permissions, acknowledgments and signed guide versions. Run both inbound forms and outbound 835 certification. Collect HB and PB Epic posting evidence separately from acknowledgment.
3. Reconcile approved sandbox examples against bank, ledger and posting records. Confirm dual authorization, limits and response windows. Keep real release and recovery disabled pending financial authority.
4. Complete role-specific pilot QA, reporting agreements and incident exercises. Repeat backup, fresh restore and rollback on the candidate with named operators. Confirm revocation persists, no duplicate publication occurs and funds reconcile. On discrepancy keep processing stopped and preserve evidence.
5. Complete the [employee gate](EMPLOYEE_ACCESS.md) last. Require tenant approval, sign-in and logout evidence and a rollback decision before cutover. Review each [release gate](READINESS.md) against the exact candidate, configuration and environment. An earlier approval cannot cover a changed revision.
