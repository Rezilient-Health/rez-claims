# Current work and conversation handoff

**January 1 · Phase 11** · [Pilot and recovery](PHASE_11.md) covers expandable enrollment, assisted and manual checks, rollback and support decisions. Eligibility mapping and pilot acceptance remain open.

Phase 10 [#505](https://github.com/Rezilient-Health/rez-claims/pull/505) and [#506](https://github.com/Rezilient-Health/rez-claims/pull/506) merged. [Main validation](https://github.com/Rezilient-Health/rez-claims/actions/runs/53240595920) passed after the mobile report selector fix.

**January 1 · Phase 10 · Local validation** · [Reporting, deadlines and audit](PHASE_10.md) covers group and period filters, daily CSV and PDF evidence, high-dollar inbox rules and payment timing. Finance and Operations still need to approve report definitions, recipients, calendars and deadlines. Verify the merge on main before the Phase 11 pilot exercises.

[Phase 9 #504](https://github.com/Rezilient-Health/rez-claims/pull/504) passed [main validation](https://github.com/Rezilient-Health/rez-claims/actions/runs/53215643412). [Reconciliation, corrections and appeals](PHASE_09.md) covers the original 837, prior payment, dispute decisions and separate HB and PB posting evidence. WakeMed import and Cash Management evidence, adjustment authority and workflow approvals remain open.

[Finance settings #503](https://github.com/Rezilient-Health/rez-claims/pull/503) passed [main validation](https://github.com/Rezilient-Health/rez-claims/actions/runs/53206771917). The existing [transfer hold](PAYMENT_REHEARSAL.md#rejected-stripe-sandbox-transfer) still requires the original rejection log.

**December 31 · RP-1804 · Phase 8 · internal validation**

[Phase 8 evidence, owner decisions and next steps](PHASE_08.md)

[Phase 7 PR #501](https://github.com/Rezilient-Health/rez-claims/pull/501) passed [main validation](https://github.com/Rezilient-Health/rez-claims/actions/runs/53054210275). The Phase 8 checkpoint covers internal validation. Partner acceptance remains open.

- **Managed workspace** · [Employer calls](workflows/employer-inquiry.md) can take priority outside the batch report. An exact resend or reused control can be investigated before task creation. Missing assignments and ambiguous references require Operations verification.
- **Local files** · The [intake report](CORRESPONDENCE.md#rejection-evidence-and-employer-callbacks) verifies test TA1 publication and pickup separately for reused controls. A new receipt with only a corrected control can be linked without accepting the claim. See the [workflow index](WORKFLOW_INDEX.md) for implementation and regression coverage.
- **Isolated test S3** · Verified mixed professional and institutional intake, 835 release decisions, publication, simulated pickup and test responses. These exercises use separate evidence from managed local files. FinThrive connectivity, companion rules, certification and Epic posting remain unconfirmed.
- **Remaining** · Integration needs separate written results for each direction. Operations owns review of changed workflow revisions. Confirm mailbox authority and the deadline for each response. Keep external messaging and unsupported processing disabled.

[Automatic funding requests](PAYMENT_REHEARSAL.md#automatic-funding-requests) · RP-1890 · Optional sandbox monitoring records payer requests independently of Finance sessions. Finance retains deposit confirmation. Production activation and employer notifications remain pending.

**December 31 · RP-1750 · Finance payment runs · in progress**

[Employer funding #496](https://github.com/Rezilient-Health/rez-claims/pull/496) passed [main validation](https://github.com/Rezilient-Health/rez-claims/actions/runs/52929359425) at `0edaedf6`. The [Finance run walkthrough](PAYMENT_REHEARSAL.md#selected-finance-runs) covers separate reservation and release, original destinations, individual recovery and the offline five-claim exercise. Stripe sandbox funding, transfer and connected payout still require scoped evidence and user action. Partner pickup and posting remain separate checks.

**December 30 · RP-1890 · Employer funding · in progress**

[Claim disposition #495](https://github.com/Rezilient-Health/rez-claims/pull/495) passed [main validation](https://github.com/Rezilient-Health/rez-claims/actions/runs/52880661685) at `17a0a61e`. The [Finance walkthrough](PAYMENT_REHEARSAL.md#wakemed-sandbox-funding) covers payer-specific balances, automatic request creation on balance checks and explicit sandbox funding confirmation. Funding cannot authorize a payment. Grouped payment release and external approvals remain open.

**December 30 · RP-1726, RP-1727 and RP-1746 · Claim disposition · awaiting_review**

[Contract comparison #494](https://github.com/Rezilient-Health/rez-claims/pull/494) passed [main validation](https://github.com/Rezilient-Health/rez-claims/actions/runs/52867541127) at `936a27b2`. Review checks show the next response owner and plan evidence. The [disposition guide](workflows/claim-disposition.md) separates intake rejection, held claims, zero payments and reviewed exclusions. [Synthetic drafts](REMITTANCE_REVIEW.md#review-an-x221a1-disposition-draft) cannot issue payments or publish files. Integration needs partner confirmation. Policy, legal and workflow approvals remain open. Employer funding follows.

**December 30 · RP-1736 · Contract pricing and benefits · awaiting_review**

[Component routing #493](https://github.com/Rezilient-Health/rez-claims/pull/493) passed [main validation](https://github.com/Rezilient-Health/rez-claims/actions/runs/52858695211) at `77323756`. The [contract comparison](SCHEDULE_PROCESSING.md#contract-comparison-in-the-test-worker) checks reviewed terms against archived services and preserves prior payments. Finance and Benefits need to confirm methods and plan inputs. Pricing diagram approval is pending. Claims investigation and response coding follow.

**December 30 · RP-1735 and RP-1733 · Employer and component routing · awaiting_review**

[WakeMed scenarios #492](https://github.com/Rezilient-Health/rez-claims/pull/492) passed [main validation](https://github.com/Rezilient-Health/rez-claims/actions/runs/52848892826) at `76997f60`. The [test worker comparison](COMPONENT_ROUTING.md) checks employer assignments, dated membership, engagement and individual service components. Data and Benefits still need to confirm history and engagement definitions. The updated enrollment diagram awaits approval. Contract pricing follows this comparison.

**December 30 · RP-1754 · WakeMed acceptance inventory · awaiting_review**

[Employee access #491](https://github.com/Rezilient-Health/rez-claims/pull/491) passed [main validation](https://github.com/Rezilient-Health/rez-claims/actions/runs/52838479797) at `89acf6c0`. The [acceptance checks](WAKEMED_ACCEPTANCE.md) cover nine worksheet scenarios and mixed wrong-payer files. Partner validation, approved amounts and response authority remain open. Employer and component routing follow this inventory.

**December 30 · RP-1744 · Employee access · awaiting_review**

[Previous delivery #490](https://github.com/Rezilient-Health/rez-claims/pull/490) passed [main validation](https://github.com/Rezilient-Health/rez-claims/actions/runs/52823390410) at `60347119`. The [employee connector](EMPLOYEE_ACCESS.md#january-48-employee-connector-checklist) on `work/rp-1744-employee-oidc` is disabled by default. Offline checks cover assigned access, denial, revocation and sign-out. Security and the tenant administrator need to confirm the registration and test assignments for January 4–8. The [review workflow](workflows/review.md) requires revision-specific sign-off. Next delivery covers WakeMed scenarios and independent expected results. Live activation remains blocked.

**December 30 · RP-1718 · Baseline reconciliation**

[Delivery order](BUILD_GOAL.md#delivery-order) · [Claim disposition](workflows/claim-disposition.md) · [Approval evidence](OPERATIONS_WORKSPACE.md)

The earlier baseline was `47c1466e` ([#489](https://github.com/Rezilient-Health/rez-claims/pull/489)). The Finance audit referral preserves the original hold and records a handoff to Operations. It cannot authorize a payout. Business and partner acceptance remain open.

### Earlier payment setup work · [#486](https://github.com/Rezilient-Health/rez-claims/pull/486)

After role guidance, the [funding workflow](workflows/funding.md) routes unmatched payment accounts to Integration. Claims stay approved. Test with an unrelated payer, then verify the correct connection and activate it for new reservations. Review the funding diagram revision before acceptance. Next, validate role grants and the evidence available for assisted decisions. Live activation remains blocked.


[Scenario inventory](SCENARIO_INVENTORY.md) · 1.2 local coverage includes synthetic comparisons and manual alternatives. Approval remains open.

[Detailed work items by lane](SCOPE_LANES.md)

[Build order and Jira coverage](BUILD_GOAL.md) · Plan comparison checks passed on main. Production publication stays disabled.

**Acceptance gap review · Partner decisions open** · [Current scope](SCOPE_REVIEW.md) · [Open risk register](RISK_REGISTER.md)

[Platform readiness and acceptance evidence](PLATFORM_READINESS.md) · [Access gates](EMPLOYEE_ACCESS.md) · [Schedule controls](SCHEDULE_PROCESSING.md) · [837 coverage](SUBMISSION_COVERAGE.md) · [Scenario instructions](GUIDED_ASSISTANCE.md) · [Review queue](http://127.0.0.1:4311/) · [Local claims](http://127.0.0.1:4311/runs) · [File intake](http://127.0.0.1:4311/operations/intake) · [Demo](http://127.0.0.1:4311/demo) · [Workflow and limits](REVIEW_PREVIEW.md)

Updated: December 28, 2026 (America/Denver). The dedicated rez-claims-demo prefix passed integrated four- and 14-case exercises. Partner locations remain unconfirmed. Local intake is ready for review. Work packages accepted: **0/24**; A1’s three implementation subtasks are complete.

Synthetic test exchange access is verified. FinThrive claim-folder access remains unconfirmed.

## December 28 · Platform readiness · RP-1718

Previous · Lane 9 merged in [#481](https://github.com/Rezilient-Health/rez-claims/pull/481). [Main validation](https://github.com/Rezilient-Health/rez-claims/actions/runs/52323058694) passed on `3ea49baa` with the reviewed tree.

[Payment integrations and Operations navigation](https://github.com/Rezilient-Health/rez-claims/pull/482) merged at [`a4ef1863`](https://github.com/Rezilient-Health/rez-claims/commit/a4ef18637967964042194b37fef3a351f6f2a79c). [PR checks](https://github.com/Rezilient-Health/rez-claims/actions/runs/52422919995) and [main checks](https://github.com/Rezilient-Health/rez-claims/actions/runs/52427137185) passed on the same tree.

Current · All nine lane deliveries have PR and main validation evidence. The [assessment](PLATFORM_READINESS.md) connects all 77 items to the 24 original packages. The guided suite covers all 17 hold reasons. Persistent four-path parity was checked on five holds.

Next · Recheck the candidate release packet. Confirm the [outstanding decisions](RISK_REGISTER.md) with the responsible teams. Keep live access, payments and partner exchange disabled pending authorization.

## December 28 · Payment integrations · local validation · RP-1750

Previous · The signed employee setup and independent Finance review passed browser tests. Original reservations retain their connection through a switch. The merchant exercise uses a separate direct-charge workflow.

Current · [Lane 5.3](BUILD_GOAL.md#payment-integrations) includes an opt-in [managed synthetic payment registry](PAYMENT_REHEARSAL.md#enable-the-managed-synthetic-registry). Two local banks share an employer-funded account. The isolated database exercise verified different banks on professional and institutional claims, recovery after a lost reply and restart, independent settlement confirmation and a duplicate return. This does not establish a production provider, real settlement or partner posting.

The disposable Compose drill passed with a managed worker, 14 synthetic submissions, reviewer exclusion, independent Finance verification and retained selection after API restart. The [QuickBooks review](PAYMENT_REHEARSAL.md#quickbooks-capability-review--december-28-2026) keeps accounting evaluation separate from bank submission. No authorized QuickBooks test company was verified.

The [setup guide](PAYMENT_REHEARSAL.md#setup-guidance-and-access-failures) now reflects role, missing capabilities and prior participation. A test assistant prioritized a manual check after an unexplained failure. Invalid or stale suggestions cannot change the connection. API and web builds, 113 contract tests, the browser drill and four bank drills passed. Standard Compose keeps model access off.

The [funded claim drill](SCOPE_LANES.md#lane-5-verification) passed at initiation and settlement. The test distinguishes a bank return from a later posting reversal and blocks a reversal referencing the wrong report.

The [S3 rehearsal](../scripts/payment-s3-rehearsal.mjs) passed with both forms and a lost upload reply using an in-memory client. Finance now opens **Settings → Payment integrations** from Payments. The sandbox separates transfer and payout checks from the optional seller exercise. Managed workspaces query their authorized bank registry only.

The [scheduled transfer exercise](PAYMENT_REHEARSAL.md#compare-a-scheduled-payment-locally) checks the synthetic approved payable against the transfer, payout and 835. Private rate preview remains isolated from adjudication. Hosted Stripe testing is pending.

Hosted testing remains deferred. Preserve separate gates for provider authorization, 835 delivery and Epic posting.

## December 28 · Direct merchant sandbox · RP-1750

Previous · The local transfer and payout recovery rehearsal passed with mocked Stripe responses.

Current · Finance can test hosted setup guidance, direct payments, refunds and disputes in the isolated [merchant exercise](PAYMENT_REHEARSAL.md#direct-merchant-test-in-operations). SDK fixture checks and local browser validation passed. No provider or workflow approval is implied.

Validation · Separate snapshot and thin listeners connected successfully. Locally signed fixtures passed both routes.

Hosted onboarding requires separate authorization, a confirmed test application fee and an approved HTTPS return origin.

## December 28 · Stripe Connect payout rehearsal · RP-1750

Previous · The isolated transfer test stopped at the connected account. Main validation passed for #481.

Current · [Operations payment rehearsal](PAYMENT_REHEARSAL.md) optionally continues to a separate Finance confirmation for a fixed test bank payout. Local mocked checks cover transfer and payout recovery, terminal status changes, receipt mismatch, permissions and mobile layout. No claim, ledger, bank settlement or 835 is authorized by this exercise.

Next · Verify both receipts in a dedicated Stripe sandbox after the account owner configures a test connected account, external test bank and scoped API access. Keep production payment authority and live integrations disabled.

## December 28 · Lane 9 employee access · RP-1744

Previous · Lane 8 merged in #480 and main validation passed.

Current · [Offline checks](SCOPE_LANES.md#lane-9-verification) passed for employee grants, registration comparison, callbacks, role boundaries and rollback. Live sign-in stays disabled.

Next · Verify combined checks on the PR and resulting main revision. Tenant registration and supervised cutover require [separate decisions](EMPLOYEE_ACCESS.md).

## December 27 · Lane 8 operational readiness · RP-1755

Previous · [Lane 7](https://github.com/Rezilient-Health/rez-claims/pull/479) merged at 0145aa3d and [main validation](https://github.com/Rezilient-Health/rez-claims/actions/runs/52206301085) passed.

Current · [Lane 8 verification](SCOPE_LANES.md#lane-8-verification) covers queue ownership, service clocks, worker contention, alerts, recovery, employee isolation, device layouts and Demo parity. The [release review](READINESS.md#check-controlled-record-references) lists follow-up for each decision. Deployment stays on hold.

QA · On a phone, check each service amount in Claim review. In Demo, review a returned settlement with assistance off and on. Compare the original 835 to net paid after the return. Verify the Finance resolution survives reload.

Next · Check the combined changes and resulting main commit before Lane 9.1 employee access under RP-1744. Security and the tenant team must approve registration and cutover separately. Live login stays disabled.

## December 27 · Lane 7 reporting and audit · RP-1756

Previous · [Lane 6](https://github.com/Rezilient-Health/rez-claims/pull/478) passed [main validation](https://github.com/Rezilient-Health/rez-claims/actions/runs/52192026636) on 1fd9bacb. Partner certification remains open.

Current · [Lane 7 verification](SCOPE_LANES.md#lane-7-verification) covers exception filtering, posting differences, registered employer totals, recipient detail, correction chronology and export receipts. The combined workspace suite passed 623 tests.

QA · In Operations → Reports → Queue aging, select an exception and change stage. Confirm the reason stays selected even if no work matches. In Audience preview, compare the recipient, fields and totals against the sample CSV. Changing the scope requires a new preview.

Next · Confirm combined checks and main validation before Lane 8.1 queue ownership under RP-1804. Reporting, Finance and Privacy still need to confirm each reporting agreement. External delivery remains disabled.

## December 27 · Lane 6 employer setup and exchange · RP-1805

Previous · [#477](https://github.com/Rezilient-Health/rez-claims/pull/477) merged at 898f4cc9. [Main validation](https://github.com/Rezilient-Health/rez-claims/actions/runs/52178038708) passed on retry after a patient navigation timeout. Two isolated Operations runs also passed.

Current · [Lane 6 verification](SCOPE_LANES.md#lane-6-verification) covers employer assignments, partner profiles, file recovery, acknowledgments, EDI inspection and separate certification records for inbound 837P, inbound 837I and outbound 835.

QA · In Settings, review a Test template. Set TA1 to On error with an issuer and a 15 minute window. Preview an interchange rejection at 15 and 16 minutes. Verify only TA1 appears. In Explore format, search the 837I example for SV202 and move between both lines with Enter and Shift+Enter. In Certification, verify a plan source ID cannot serve as the written reply.

Status · Offline evidence only. Integrations still needs the written partner agreement, routes, test dates, results and separate Epic posting evidence. Review [open decisions](RISK_REGISTER.md) before external testing.

Next · Validate the combined changes and the resulting main commit before Lane 7.1 Operations reporting under RP-1743.

## December 27 · Lane 5 funding, remittance and posting · RP-1750

Previous · [#476](https://github.com/Rezilient-Health/rez-claims/pull/476) merged at 9b90b8d0. [Main validation](https://github.com/Rezilient-Health/rez-claims/actions/runs/52166096897) passed on the same tree.

Current · [Lane 5 verification](SCOPE_LANES.md#lane-5-verification) covers all ten items. Finance can distinguish the employer funding account, administrator and enrolled provider. Ambiguous references, stale reviews and missing ledger evidence block financial actions. The paid 835 reader independently checks totals. Surviving delivery evidence prevents a second publication after a partial restore.

QA · In an isolated professional run, compare $300 billed, $175 adjusted and $125 settled. Verify the provider, bank trace and 835. Check that acknowledgment still needs separate posting evidence. Return the payment and verify zero net paid, $125 outstanding and one original 835. Repeat with assistance off. For a facility claim check $600 billed, $200 adjusted and $400 paid.

Status · Local ledger, reversal and transport recovery passed. [Finance and posting authority](DECISIONS.md#finance-and-posting-authority) and partner certification remain open. Each changed workflow requires review against its new revision.

Next · Verify the combined phase, review and validate the merge on main. Continue with Lane 6.1 employer setup under RP-1733.

## December 27 · Lane 4 identity, eligibility and pricing · RP-1732

Previous · [#475](https://github.com/Rezilient-Health/rez-claims/pull/475) merged at fa66583c and [main validation](https://github.com/Rezilient-Health/rez-claims/actions/runs/52150302866) passed.

Current · [Lane 4 verification](SCOPE_LANES.md#lane-4-verification) covers all eleven items. A partial restore could hide a dependent visit. Swapping two encounters under the same family could select the wrong schedule. Both conditions now block the affected record. Benefits can see the service date and nearest enrollment boundaries or overlap count. The revised [enrollment diagram](workflows/enrollment.md) requires separate approval.

QA · In Operations open a held mixed receipt as Benefits. Check a service between two coverage periods and a service with two matches. Compare the dates with the patient record at phone and desktop widths. Verify that no schedule is selected for an ambiguous identity and that an unrelated subscriber remains accessible. Review the same evidence with assistance off.

Status · 605 local checks and 13 database integration tests passed. The mixed batch produced two independent visit amounts and withheld both unresolved line amounts. No financial entries were created. [Identity and pilot boundaries](DECISIONS.md#identity-and-pilot-boundaries) remain open.

Next · Validate recovery and review the combined change. After main validation, verify independent funding and payee controls in Lane 5.1, RP-1750.

## December 27 · Lane 3 plan and fee schedule checks · RP-1788

Previous · [#474](https://github.com/Rezilient-Health/rez-claims/pull/474) merged and [main validation](https://github.com/Rezilient-Health/rez-claims/actions/runs/52050540143) passed.

Current · A restored fee schedule could disagree with the rates used by a held claim even when the recorded service totals balanced. The [plan comparison](PLAN_MANAGER.md) now checks the fee schedule and roster before preview, publication and active reassessment. A mismatch withholds the amounts and prevents a linked hold from being published. History retains the original decision.

Local evidence · [Lane 3 checks](SCOPE_LANES.md#lane-3-verification), 604 automated checks, restore drills and workflow rendering at 320, 768 and 1440 pixels passed. The catalog revision 75ed071b2c awaits review.

Next · Verify the merged build and obtain written authority for schedule publication and reimbursement rules. Continue with Lane 4 patient identity and enrollment checks under RP-1732 after validation. Production activation remains blocked.

## December 26 · Lane 2 original claim linkage · RP-1724

Previous · [#473](https://github.com/Rezilient-Health/rez-claims/pull/473) merged and [main validation](https://github.com/Rezilient-Health/rez-claims/actions/runs/52044324834) passed.

Current · A payment history could identify a different original under the same payer control. Finance saw a proposed adjustment on the first read and a hold on retry. The [routing check](workflows/submission.md) now compares the scoped claim identity with the assigned original before creating the link or showing payment evidence. A conflict stays with Claims Review until corrected evidence arrives.

- **2.1–2.3** · The [replay](SCOPE_LANES.md#lane-2-replay-check) holds conflicts on 837P and 837I replacements and voids. A failed first read leaves no payer control reservation. Corrected history restores the signed comparison across changed, added and removed lines.
- **2.4–2.5** · Conflicting settlement evidence hides the adjustment on the first read. Missing financial history retains Finance ownership. Managed tests cover unpaid voids, repeated offsets and staged remittance.
- **2.6–2.8** · The schedule inbox drill covers dispute closure, independent authorization, competing submissions and linked 835 evidence. The replay proposed a $4 supplement and a $5 recovery without a ledger posting.
- **2.9** · Confirm authority for dispute decisions, adjustments, recoveries and deadlines with Finance and the business owner. No production authorization or partner delivery is enabled.

Next · Review the 837 routing revision 368f48f8eb and verify the merged build. Continue with the Lane 3 plan and fee schedule audit after validation.

## December 26 · Lane 1 decision coverage · RP-1790 and RP-1789

Previous · [#472](https://github.com/Rezilient-Health/rez-claims/pull/472) merged. [Main validation](https://github.com/Rezilient-Health/rez-claims/actions/runs/52037210589) passed on the reviewed tree.

Current · The [scenario inventory](SCENARIO_INVENTORY.md) links all 320 decisions to their primary workflow, including 104 previously unlinked findings. The catalog checks application commands independently and requires exactly one mapping per decision. The [intake diagram](workflows/intake.md) covers acknowledgment discrepancies and replay provenance. The [835 diagram](workflows/remit.md) separates service corrections from rejection history.

- **1.1–1.2** · The managed drill compared matching, conflicting and unavailable amendments. The inventory regression checked 44 synthetic 837 cases, 18 intake checks and 40 remittance cases.
- **1.3–1.5** · Guided checks exercised stale evidence, permissions, missing sources and adapter fallback. Five holds produced equivalent records and business audits after manual review, acceptance, decline or interruption.
- **1.6–1.8** · Each mode recorded one referral, specialist note and confirmed return per hold. Managed checks covered source correction and internal pricing review. Workflow settings enforced role restrictions and rendered all 22 guides at 320, 768 and 1440 pixels.
- **1.9** · R08 remains open. Confirm edit ownership and reject, hold or referral policy with WakeMed and FinThrive. Automatic denial remains disabled.

Next · Review the changed revisions in Operations → Settings → Workflow diagrams. Verify the merged build before the Lane 2 correction audit. All 22 diagrams await explicit approval.

## December 26 · Lane 8 rehearsal · RP-1755

Previous · 8.4 worker audit checks passed locally. Current · 8.5–8.9 [isolated rehearsal and open gates](READINESS.md) verified locally. No release approval.

Next · Review the [restore workflow](workflows/recovery.md) revision 03bad37679 and [queue ownership](workflows/service-clock.md) revision 58a07ce89a. Recheck the merged build and collect dated recovery and partner evidence. Next queued · 9.1 internal employee access regression. Live Okta remains deferred.

## December 26 · 8.4 Monitoring recovery · RP-1755

Previous · #470 and #471 merged. Full checks passed on [main 1f385a68](https://github.com/Rezilient-Health/rez-claims/actions/runs/52001951795).

Current · Engineering needs consistent worker audit counts for both the exhausted pricing job and its linked replay. Closing the alert leaves the original hold intact.

Validation · A restored closure previously survived a missing retry. The restore drill now rejects a missing original retry or replay start and recognizes the same signed closure after repair. All 604 local tests and 22 workflow guides passed. Checked manual and assisted recovery, role restrictions and three display widths.

Next · Review [queue ownership](workflows/service-clock.md) revision 58a07ce89a. Continue with 8.5 restore and rollback. Production authority and recovery targets remain open.

## December 26 · 8.3 Worker reliability · RP-1721

Previous · #469 separates stale service decisions from unknown save results.

Current · `work/rp-1721-retry-lease` · The worker verifies the lease again after writing a retry audit or dead letter. An expiry rolls back the entire transaction so recovery can handle the attempt exactly once. A replacement lease cannot be settled by the earlier worker.

Validation · Reproduced an incorrect retry before the fix. Verified unchanged job, audit and dead-letter records on expiry during the first and final failures. All 604 local tests and 13 database tests passed. Restart delivered 52 documents once and recovered 104 existing files without replacement. Checked concurrent intake, 835 rollback, manual and assisted review, duplicate holds, restored Engineering closure and all 22 workflow guides.

Next · Review [intake](workflows/intake.md) revision e41fde02df. Confirm alerts and ownership after recovery under 8.4 RP-1755, then exercise 8.5 restore and rollback. Production retry policies and recovery targets remain open.

## December 26 · 8.1–8.2 Queue handoff recovery · RP-1804

Previous · #468 bound sample exports to the preview and reporting agreement. R14 terms and review remain open.

Current · `work/rp-1804-stale-handoff` · Operations can distinguish a rejected service decision from an interrupted save. Review latest evidence reloads the assignment, clears stale confirmation and returns focus to the next action when the receipt changes. Refresh history checks an uncertain result without resending it. Neither path changes the service clock or grants a backup authority to act.

Validation · 604 local tests passed. The isolated service board rejected a stale resume after a new receipt and retained the two prior events. Verified lost requests and replies, backup transfer, acknowledgment, revocation, signed closure and Demo isolation. All 22 workflow guides rendered on desktop, tablet and phone.

Next · Review [queue ownership](workflows/service-clock.md) revision b81335f902. Confirm primary and backup assignments, deadlines and wait rules before rollout. Continue with 8.3 worker recovery under RP-1721 and 8.4 operational monitoring under RP-1755.

## December 26 · 7.7 Reporting agreement · RP-1756

Previous · #465 covered remittance recovery. #466 passed stack validation. #467 independently restored signed employee checks on main at 070a9c14. Preserve the newer browser test when integrating #405 and #416.

Current · `work/rp-1756-preview-export` · Internal sample downloads require the current recipient agreement and exact preview version. The API rechecks access before comparing both references. A stale request returns no file. These checks establish consistency only. Written authorization and delivery remain open under R14.

Validation · 604 local tests passed. The isolated browser verified stale requests, changed responses, role changes and valid downloads. Review [reporting](workflows/reporting.md) revision 5ed1f94bc1 on mobile and desktop. Confirm a Finance carrier preview refreshes after a mismatch and requires a fresh download action.

Next · Reporting and Privacy must confirm written terms per audience. Continue independently with 8.1 queue ownership and backup roles under RP-1804, then 8.2 service clocks.

## December 25 · 7.5–7.6 Remittance audit · RP-1721

Previous · #464 corrected 837 service navigation. Rechecked direction-specific certification, review timing, employer balances, restricted downloads and employee audit access. R10 and R11 still require independent partner and posting results.

Current · A repeated 835 confirmation now requires exactly one publication by the worker for the correct route. Contradictory entity, route or employee evidence blocks confirmation and restart. The original file and history remain intact. Operations investigates the conflict before retry.

Next · Review [835 delivery](workflows/remit.md) revision 58b2311dca. Use the isolated bank reference drill to confirm recovery preserves the original publication. Continue with 7.7 reporting agreement evidence under RP-1756. External delivery stays off.

## December 25 · 6.6 EDI inspection · RP-1724

Previous · #463 verified intake acknowledgments. Current · The received 837 viewer identifies the active service by its exact segment within the verified claim. Leaving that line hides the stored comparison. Returning to the original LX restores it. This changes inspection only and preserves the intake decision and audit history.

Next · In a mixed receipt, switch from the second line to the first, then visit another claim with the same line number. Confirm the original heading clears. Return to LX01 and check the original comparison in claim review. Continue with certification preparation under RP-1805. External sign-off remains open.

## December 25 · 6.5 Intake acknowledgments · RP-1726

Previous · #462 verified control ownership. Current · Operations and worker confirmation check receipt history, the source digest when a parsed claim exists and the worker publication for TA1, 999 and 277CA. A claim duplicate in a separate envelope retains its own receipt. A disputed response stays visible for investigation.

Next · Review [intake](workflows/intake.md) revision 81bc3d87de and run the acknowledgment drill after applying the control lineage migration. Confirm FinThrive response ownership and deadlines before live exchange. Continue with 6.6 EDI inspection under RP-1724.

## December 25 · 6.4 Receipt recovery · RP-1725

Previous · #461 introduced correction evidence. Current · Archive lookup now verifies the original registration behind a reused control. A disputed owner blocks the changed receipt and its copies. Intake and recovery both withhold receipt events attributed to an employee instead of the system. Existing records are preserved.

Next · Apply the [control lineage migration](EDI_EXCHANGE_DRAFT.md#receipt-history-on-restart) before worker startup. Review the [intake workflow](workflows/intake.md) revision 0f6ccfade9 and confirm unrelated receipts remain readable. Then check acknowledgment handling under RP-1726.

## December 25 · 6.8 Correction evidence · RP-1805

Previous · #460 passed CI. Current · Admin records separate original, corrected and result IDs for passing corrections. Missing corrections can still be recorded as failures. Review both references in [certification history](EDI_EXCHANGE_DRAFT.md#certification-by-direction). Unpaired historical passes require a retest and fresh reply on the affected direction only. The earlier records remain visible. Verified all three formats and restored a legacy reply in the local database.

Next · Review [certification](workflows/certification.md) revision c5fc6ae840. Confirm partner correction and trace conventions separately under R10 and R11. Then check receipt recovery under RP-1725. No external verification or launch authorization is implied.

## December 25 · 8.9 PR validation evidence · RP-1755

Previous · #459 passed CI. Current · #217 and #222 share a commit and the same two jobs. The [release review](READINESS.md#prepare-a-release-review) keeps unassigned results separate from direct PR validation. Open PRs require a direct match. A newer run takes precedence over an earlier completed job.

Next · Verify the shared historical reviews and inspect outstanding PR targets. Recheck the main push after integration. Review evidence cannot authorize launch.

## December 25 · 5.7–5.8 HB and PB posting evidence · RP-1803

Previous · #458 passed CI. Current · Synthetic posting comparisons reject report, queue or event references borrowed from either Finance employee on a linked reversal. Local close routes swapped or unrecognized approval and reservation actors to a Finance dispute. Manual and assisted review share these checks.

Next · Verify a valid posting and reversal alongside conflicting staff IDs in the [posting workflow](workflows/posting.md) at revision b9fce7d576. Approval and Epic confirmation remain open. Then verify main after the signed employee fix lands under RP-1755. The failed run on bbbe6a30 predates the browser changes in #405 and #416.

## December 25 · F2 835 delivery confirmation · RP-1747

Previous · #457 passed CI. Current · A previously loaded 835 passed validation after the queued lines changed. Compare the current document before transport and lock it again when confirming the digest. Retain the failed exchange until an operator requests a retry. Local folder recovery reuses the same document ID. A copy may already exist if confirmation fails after writing. [Review delivery evidence](LOCAL_RUNS.md#verify-835-delivery) before retrying.

Next · Review the [835 workflow](workflows/remit.md) at revision 97cd48ffde and verify pickup separately from acknowledgment and Epic posting. Then recheck main validation under RP-1755. No partner transport or delivery authority is enabled.

## December 25 · G1 Payment approval evidence · RP-1750

Previous · #456 passed CI. Current · A missing approval amount after reservation allowed simulated initiation. Finance now checks the original approval amount and revision against the reservation. The [funding diagram](workflows/funding.md) shows the hold before payment authorization. Verified both 835 timings, queue recovery, grouped payout retries and ledger restore. Next · Review the funding hold in Operations. Funding revision f9648862c9 awaits review. Then check the integrated main result and outstanding release decisions under RP-1755.

## December 25 · Workflow alignment · RP-1789

Previous · #455 passed CI. Current · The [participant walkthrough](SOURCES.md) explains when reporting terms need a new decision and when to reconcile changed data. The existing browser drill now rejects stale HTML. Verified all 22 guide revisions at phone, tablet and desktop widths. Checked the nine original pages, 22 catalog pages and 31 combined pages, including the internal-use footer. Reporting revision ca30d3d234 awaits approval. Next · Compare Operations with the published guide. Verify the resulting main commit and unresolved release decisions under RP-1755.

## December 25 · H2 Stacked PR checkout evidence · RP-1755

Previous · #454 passed GitHub validation. Current · The [optional checkout review](READINESS.md#check-the-base-before-merging-a-stack) compares recorded merge parents with each open PR. For #403 the runner checked a different base commit with identical files. A green head alone cannot establish current merge coverage. Next · Review outstanding differences before merging and check each resulting main commit. Release decisions and written approval remain open.

## December 25 · H2 Reporting agreement revisions · RP-1756

Previous · #453 passed GitHub validation. Current · The [reporting workflow](workflows/reporting.md) checks the definition and disclosure scope separately from the sample data. The browser withholds the preview or download if its scope cannot be verified. All 598 tests passed. Checked all three audiences, mismatches and session changes in the browser. All 22 diagrams rendered on desktop, tablet and mobile. Reporting revision 7f5effb1dd awaits approval. Next · Verify the merged result and revisit outstanding release decisions under RP-1755. External delivery remains disabled.

## December 25 · D4 Manual and assisted review replay · RP-1739

The [review replay](CLAIMS_ORCHESTRATION.md#repeat-a-claim-review) starts from the same synthetic claims and compares each specialist handoff through a fresh database connection. Declining guidance or losing the session must still allow an authorized manual finding. The reviewer retains responsibility for the unresolved hold after return.

Previous · #452 passed GitHub validation. Current · Verify the five holds in all four modes. Next · Recheck the merged commit and remaining RP-1755 release decisions. Live model approval, partner examples and financial authority remain open.

## December 25 · G3 Replacement replay across settlement · RP-1752

The [Lane 2 regression](SCOPE_LANES.md#lane-2-replay-check) follows the same corrected receipt from unpaid comparison into Finance. A saved Pricing screen cannot confirm the old evidence after settlement. Missing history keeps the case with Finance until the bank and remittance records return. The test uses synthetic history and grants no recovery authority.

Previous · #451 passed branch checks. Current · Check both forms through settlement and recovery. Next · Verify the merged commit and remaining release decisions under RP-1755. The last main run failed in signed employee browser validation.

## December 25 · H2 Feed receipt conflicts · RP-1755

One verified receipt could satisfy two deliveries. The [monitor](OPERATIONS.md#monitor-recovery--rp-1755) now holds each conflicting delivery in the employer snapshot. Operations sees the reason and required check. Changed evidence blocks confirmation and disputes earlier closure without rewriting history. The [workflow](workflows/service-clock.md) and exports reflect the check. The revised workflow awaits approval.

The browser drill verified stale closure, later disputes, role restrictions and mobile layout. All 597 workspace and 13 database tests passed. In a 5,000-delivery exercise all historical digests matched before reuse and only the two conflicted slots were held afterward. A trusted source of complete employer receipt history and a signed delivery calendar are still needed. PR #450 passed. Main awaits the signed employee fixes.

## December 25 · B2 835 discrepancy review · RP-1724

The agreement of dollar totals previously hid changed payment instructions, reversals and changed adjustment reasons. The [test comparison](EDI_EXCHANGE_DRAFT.md#review-equal-totals-with-conflicting-fields) now identifies the exact field. A payment header discrepancy applies to the file. A status or reason discrepancy stays with its claim. The existing [remittance diagram](workflows/remit.md) covers the Finance and Benefits checks. No payment, delivery or adjustment authority changes.

All 597 tests passed. The isolated browser drill verified the 835 source fields across professional, institutional and mixed examples. Desktop and phone screenshots confirmed that the expected and reported reasons fit. PR #449 passed. All 47 open heads passed at the previous snapshot. Main still requires a passing merged run.

## December 25 · D4 Comparison deadlines · RP-1790

Late evidence stops before comparison. Late advice cannot become a recommendation. Closing the lab cancels outstanding work without creating a rating request. Manual schedule review keeps the same fictional sources even when the service is unavailable or citations are incomplete.

All 595 tests passed. The isolated lab browser drill covered desktop, tablet and mobile, including manual review without a request and unchanged claim and payment state. All 22 workflow diagrams still cover 216 actions, routes and cases. PR #448 passed. Main still needs the signed employee fixes and a successful merged run.

## December 25 · 8.9 Scope evidence · RP-1755

The [item review](READINESS.md#check-individual-scope-items) separates six readiness checks for each of 77 items across 24 packages. Missing, stale and declined records stay visible. No result grants release authority. Scope links now include PRs #441–447.

PR #447 passed both the prior comparison and signed session checks. Both release timings reconciled six synthetic claims with one 835 each, five holds and three rejections. Restore and handoff rejected altered records. All 20 manual packet checks remain open. Recheck main after merge.

## December 25 · E2 Prior comparison checks · RP-1743

A damaged audit actor and a missing comparison invalidate the signed history. A wrong acknowledgment and changed source claim instead block the proposed review update. The browser drill now verifies each exact error plus an unchanged claim revision and update count. CI runs it on relevant PRs and full validation. The review rules are unchanged.

D5 and E1 passed local readiness, approval, signed session and concurrent reservation checks. Denials, overrides, auto-finalization and live identity remain gated. A 6,144-case preflight matrix verified role, employer, version, holds and balance requirements.

## December 25 · 1.4 Advisor deadlines · RP-1790

An offline adapter could block the timer and return a late suggestion. The advisor now checks elapsed time before accepting the result and reads usage once for both the budget and decision log. Late replies consume the reservation. If no attempt remains, the hold stays with the reviewer. Live calls remain disabled.

## December 25 · 5.5 Paid 835 safeguards · RP-1746

Both 837P and 837I examples accepted a denied claim in a paid batch. The test writer now stops on unsupported fields in the draft, Finance allocation, profile or Benefits approval. Independent readback also rejects unsupported evidence. The [scenario inventory](SCENARIO_INVENTORY.md) routes a denied claim to Finance for disposition review with Claims Review and a conflicting copay to Benefits. A reviewer can compare the original evidence and rebuild from a corrected allocation. No new adjustment, denial or delivery policy is active.

D2 verification covered 3,456 line comparisons and 2,688 household examples against independent calculations. The D3 review confirmed that denial and override remain gated. Signed examples and policy approval remain open.

## December 25 · D1 Identity comparison · RP-1735

The [nine-case evaluation](READINESS.md#identity-comparison) exposed two ways to link a dependent to the wrong person. A unique subscriber can mask a missing dependent. A claim can also carry the wrong individual ID. Record conflicting evidence for manual review. No production matching or MPI behavior changed.

Lanes 8.5–8.8 passed local rollback, restore, contention, mobile and Demo checks. The main worker and candidate retained one simulated settlement and one 835. The load exercise processed 210 submissions with 180 stale commands rejected. All 24 Demo cases passed. Lane 9.1 local role checks passed with assistance disabled. Lane 8.9 awaits approval and merged validation. Live Okta remains last.

## December 25 · 8.4 Overdue document evidence · RP-1755

Service follow-up now shows which response files are awaiting publication. An overdue alert cannot stand in for a recorded publication failure or proof of recovery. The worker handles retries. Manual and assisted review use the same evidence. The [service workflow](workflows/service-clock.md) retains the same queue, owner and closure requirements.

582 workspace tests and the 44-alert browser exercise passed. Checked overdue delivery on desktop and phone, both remittance timings, recovery and diagram rendering at three widths.

Lane 8.3 local recovery checks covered eleven expired leases across three restarted workers. Six jobs recovered and five exhausted their retries. Duplicate completion was rejected. The backlog exercise delivered 52 documents once and recovered 104 existing files without replacement.

## December 25 · 8.2 Suspended service clocks · RP-1804

The service board accepted elapsed time that included an external wait even when policy paused the clock. The board now checks available time before and after the deadline against the event history. Transfer and acknowledgment preserve the wait. The server still computes business hours from the configured shifts.

582 workspace tests passed. An independent minute-by-minute comparison matched 768 split-shift projections. Two employer queues, competing actions, phone and desktop handoffs, restored 835 review and workflow coverage passed locally.

Lane 7 local checks covered scoped reports, canceled exports, specialist decisions and employee audit attribution. Written reporting permissions, primary and backup coverage, calendars and service targets remain open.

## December 25 · 6.7 Independent certification evidence · RP-1805

One inbound result could be reused as outbound evidence. The Test profile now requires independent IDs across all directions and revisions for results and written replies. A historical conflict requires a new plan for each affected direction. Prior records remain available. Partner acceptance remains open.

The employer history and route checks, local HTTP and SFTP exercises, archive recovery and mixed-file checks passed. The ten Finance decisions in 5.10 remain unverified. Require bank reference rules and separate HB and PB posting evidence before release.

## December 25 · 5.9 Bank reference checks · RP-1752

Local settlement preview and write checks now reject claim traces used as bank references. A restored reference collision holds the affected bank history. Finance needs an independent statement reference before retry. The live bank format and return conventions still require confirmation.

## December 25 · 5.8 Posting chronology · RP-1803

Finance review now compares UTC timestamps at their reported precision. A report observed after review cannot support sign-off. An earlier service posting can support investigation of a later reversal within the same millisecond. Equivalent timestamps with extra trailing zeros do not count as fresh evidence. The original strings remain in the audit record. Independent HB and PB examples and partner timing conventions remain open.

## December 25 · 5.7 Remittance reference checks · RP-1803

Matching blanks could link services and a blank trace could pass the generated payment comparison. The comparison now stops on empty or padded identifiers, duplicate modifiers and more than four modifiers. Valid differences remain available for manual investigation. Epic posting requires separate evidence.

## December 25 · 4.6 Service reference checks · RP-1736

A supplied 6R could be empty, repeated on a service or shared by two lines and still reach rate comparison. Both medical profiles now hold the affected claim for source review. Omission on an original remains distinct from an ambiguous value. Stable controls remain required for replacement comparison. Confirm the partner profile and correction process before exchange.

## December 25 · 8.9 Launch evidence · RP-1755

The release report separates open PR heads by result. Conflicting observations of the same job now withhold a pass regardless of order. Check the latest main push separately. The previous candidate at #435 had 33 passing open heads and a failed main push at bbbe6a30. The mobile employee session regression passed locally with #405 and #416. A new main check is required after merge.

Checks for 8.3 through 8.8 and 9.1 covered worker restart, 52 queued deliveries, alert recovery, isolated backup restoration, six mixed claim outcomes, mobile employee handoff, all 24 Demo claims, revocation and independent Finance review. Release remains on hold. Live employee registration, sign-in, tenant authorization tests and cutover remain last and require Security coordination.

## December 25 · 8.1 Ownership and 8.2 Service clocks · RP-1804

A closed case must match the evidence signed by the responsible team. The service board checks the exact feed, alert or posting against closure before showing the result. A mismatch withholds the board. The underlying claim and payment remain unchanged. Production assignments and calendars require approval.

For 7.7, 24 reporting checks passed locally. R14 remains open for recipient definitions, delivery, cadence, retention and approval of detailed access.

## December 25 · 7.5 Claim audit and 7.6 Audit export · RP-1721

A restored worker hold carrying an employee identity passed the claim history check. Export preparation and browser validation now reject that attribution. The employee who requests a report remains separate from the worker that processed the claim. Local checks for 7.3 and 7.4 covered employer benchmarks and access after a role change or sign-out. Detailed reporting and delivery still require approval.

## December 25 · 7.2 Financial reporting · RP-1752

An approval one cent above billed charges was hidden by another claim one cent below. Daily reporting now pauses payment totals and CSV export for the affected selection. Finance can filter Payment evidence by Above billed charges and inspect the claim. No rate is changed and no lesser-of policy is assumed.

## December 25 · 5.10 through 7.1 · Verification

At #432, the release review kept all ten Finance decisions and three FinThrive directions unverified. Local checks covered employer setup, role and network restrictions, partner profile revisions, offline routes, receipt recovery and archive inspection. The mixed file exercise preserved six distinct outcomes across three transactions. The queue aging check separated review deadlines from team wait and disputed timing. R01–R05 and R09–R12 remain open. Internal tests cannot establish partner connectivity, Epic acceptance or release authority.

## December 25 · 5.9 Financial close · RP-1752

A matching payment and remittance could reach Finance review with a local reservation trace as the Epic report ID. The comparison now excludes reservation traces and internal payment evidence across the entire run from report, workqueue, event and reversal identifiers. Obtain independent posting evidence before sign-off. Unexplained differences remain with Finance under RP-1802.

## December 25 · 5.7 Epic crosswalk and 5.8 Posting exceptions · RP-1803

Finance can retain a reversal while the original service remains disputed. A positive amount with an open workqueue cannot verify the original or support closure, even after a subsequent report balances. Request independent evidence for that service. HB and PB examples are synthetic. Epic reports and sign-off remain outstanding.

Local verification for 5.4–5.6 covered ledger restore, both remittance triggers, multi-line totals, delayed and conflicting responses, and HTTP and SFTP test recovery without duplicate payout or resend.

## December 25 · 5.2 Payment runs and 5.3 Bank connector · RP-1750

Two billing mappings for one recipient could split an employer account and batch into two payment runs. Finance must review that conflict before comparing balances. The local bank request retains its original claim, version and Finance identity while waiting for the balance. Session, approval and amount checks still apply. Grouping approval and live bank access remain open.

## December 25 · 5.1 Funding and payees · RP-1750

A partial restore lost the final revocation and left the prior approval visible. Finance now checks for unmatched audit events before reading or changing enrollment. A known mapping stays on hold in isolation. An unscoped legacy gap requires reconciliation before any enrollment can be used. R01–R05 and R12 remain open.

After #428, local checks covered correction amounts, plan reassessment, mixed employer routing, patient links, provider and duplicate review, zero-payment investigation, cost sharing and approval holds. R15 still requires a confirmed roster source and identity owner.

## December 25 · 2.6 Dispute case · RP-1802

A restored decline with no matching result left a prior proposal visible. Finance now sees a hold until Operations reconciles the records. The browser exercise verified a blocked authorization and no-change closure after repair. Local checks for 2.2–2.5 covered both claim forms, unpaid changes, prior financial exposure and void controls at #427. External sign-off remains open.

## December 24 · 2.1 Restored identifiers · RP-1724

Reproduced an attempted duplicate insert when both restored identifiers differed from the archived receipt. Recheck every linked revision for that claim position before using a lookup. Claims Review receives conflicting links. The local void exercise verified recovery and repeat processing with a single original association. Workflow review remains open.

Queue navigation, role checks, provider handoff and employee audit passed after #426 locally. #425 passed hosted checks. R08 and R13 still require written edit ownership and follow-up terms. Preserve the original 837 and keep automatic denial disabled.

## December 24 · 1.7 Archived coding evidence · RP-1801

A restored coding request with a different service code could still appear ready for schedule review. Opening the assigned task or recording a Pricing decision now compares prior coding requests with the archived 837. A conflict puts the claim in Waiting for Operations verification. Closing the panel preserves the warning until a successful recheck in the same workspace. No corrected claim is generated or transmitted. External edit ownership and workflow approval remain open.

## December 24 · 1.6 Verify specialist ownership · RP-1742

Reproduced a transfer after the saved referral no longer matched its audit event. Local claims now verify the review history and current team before saving manual or assisted work. Missing signed history stops the action for Operations verification. A valid transfer and confirmed return keep the provider hold in place. The updated diagram awaits approval.

After #424 passed hosted validation, manual review passed with assistance disabled, declined or interrupted. The signed employee browser check passed locally on 5e2f09f6. Main still needs verification after merge.

## December 24 · 1.4 AI instructions and adapters · RP-1790

The offline comparison requires explicit permission for assistance. A stalled reader returns the responsible team without unverified evidence. A stalled adapter keeps verified lines available for manual review. Closing the session or changing mode discards pending recommendations. No automatic decisions or live requests. Review diagram approval remains open.

The preceding local checks through 9.1 covered partner routing, reporting, recovery, concurrent actions, mobile Demo and workforce sign-out. All 21 open heads through #423 passed hosted checks. Main at bbbe6a30 failed the signed employee browser test. That test passed on #416. Recheck the merged commit before release.

## December 24 · 6.1 Employer setup · RP-1733

Lane 4 checks covered patient links, family enrollment, roster changes, duplicate and pricing holds, cost sharing and finalization. Lane 5 checks covered shortfalls, returns, ledger recovery, both remittance timings and independent posting. Partner acceptance, coverage authority and Finance sign-off remain open.

Employer coverage now compares patient UUIDs consistently across intake and restored history. A changed eligibility reference cannot create an overlapping enrollment for the same person. A restored conflict blocks setup and registered reporting while preserving claim review. No stored records were rewritten.

## December 24 · 3.8 Historical correction · RP-1788

3.4 verified at #421. The claim-only reference, corrected provision and shared submission paths retain separate confirmations. For 3.5 through 3.8, unverified correspondence no longer supplies an unlinked finding or projected amount. An altered section cannot be used for the original comparison, active queue or export. The scoped drill covered restored evidence, independent approval, amendment and rollback, unaffected findings and unchanged balances. Reviewed phone and desktop layouts. Comparison remains separate from payment authority.

## December 24 · 3.3 Written clarification · RP-1738

Reproduced a restored clarification passing history lookup after its review fingerprint changed. History, plan comparison, support updates and linked contributor checks now reconcile recorded correspondence and audit links. An invalid history blocks withdrawal. After restoration the same withdrawal preserved the original claim and payment hold. Passed 571 workspace checks, 13 database checks and both internal response paths. Reviewed phone and desktop clarification cards and 22 workflow diagrams. Approval remains open.

## December 24 · 3.2 Plan resolution · RP-1787

Reproduced an inconsistent publication selecting a rule despite a different proposal revision. Dated lookup and impact checks now hold affected services and withhold conflicting references while Benefits and Admin reconcile history. Verified both input orders, cutoff, employer isolation and unrelated services. Passed 570 workspace checks, 13 integration checks and a subsequent 134-test domain run including orphaned decisions. Reviewed the claim hold and workflow guide at phone and desktop widths. Approval remains open.

## December 24 · 3.1 Schedule intake · RP-1730

Reproduced a one-cent restored rate change passing signed lookup. Lookup, activation and managed Pricing and Finance now verify stored terms in their original signed order against the pinned key and import record. Legacy attested proposals need authenticated replay. Concurrent replay preserved the signer and single import. Verified workbook staging, 569 workspace tests, 13 database tests, the managed schedule drill and 22 workflow diagrams. Reviewed phone and desktop guides. Contract and workflow approvals remain open.

## December 24 · 2.7 Underpayment and overpayment · RP-1802

Reproduced a queue accepting a staged result rejected by audit export. The inbox, reprocessing and export now verify the same correction evidence. Missing posting proof with a surviving signature prevents another confirmation. The controlled Finance drill covered independent approval, residual differences, held cases and restoration. Passed 569 workspace tests, 13 database checks, 15 schedule tests, the managed and Finance browser drills and 22 responsive diagrams. Reviewed the hold at 320 and 1440 px. Approval remains open.

## December 24 · 2.8 Corrected remittance · RP-1746

Checked all six trace and interchange reservations. A mismatched control blocks processing and hides staged history until restored. Concurrent requests staged one chain. Repeated requests failed without changing the ledger.

## December 24 · 2.9 Authority · RP-1802

[R09](DECISIONS.md#financial-authority-and-deadlines--rp-1802--r09) remains open. Retain independent Finance approval and internal staging only. No recovery, supplement or partner delivery is enabled.

## December 24 · 2.6 Dispute case · RP-1802

Restored dispute approval now requires the saved comparison, opening amount and authorization for this employer, group and original. Reproduced a mismatched approval still appearing available. Verified a hold and blocked staging for a mismatched authorization, a changed opening amount and substituted posting evidence. Restored the records and confirmed one staging result across two simultaneous requests. Passed 569 workspace tests, 15 schedule checks, Finance and audit drills and 22 diagrams. R09 and revision approval remain open.

## December 24 · 2.5 Voids and reversals · RP-1751

Verified failed offset rollback, repeated requests, reversal history and staged 835 protections in the managed drill. During validation, the signed mobile employee check failed when Chromium discarded a canceled renewal response. RP-1744 now checks the fresh gateway response and actual browser workspace together. Ten consecutive local runs passed along with 19 selector tests. Relevant PRs now include the signed handoff check previously reserved for full runs. Main at bbbe6a30 still needs a validated merge. No live identity changes.

## December 24 · 2.4 Prior financial exposure · RP-1752

A zero original obligation or zero bank entry could yield a proposed supplement. Finance now verifies those records before any adjustment. Confirmed the hold at 320 and 1440 px, 569 workspace tests, 15 schedule checks, the Finance browser drill and 22 diagrams. Revision approval remains open.

## December 24 · 2.3 Corrected line disposition · RP-1736

Verified on #414. The managed drill compared changed, added and removed services, a $10.25 billed increase and $30.00 signed allowance. The confirmation retained both versions and the payment hold. No additional implementation needed for this case.

## December 24 · 2.2 Unpaid replacement comparison · RP-1736

Reproduced a non-outpatient original being compared to a corrected 13x claim. Pricing now needs original bill type verification if any original service falls outside 13x, including removed lines. Verified the hold, empty matches and rejected confirmation, reviewed desktop and mobile captures, and passed 569 workspace tests, 15 schedule checks and 22 diagrams. Revision sign-off remains open.

## December 24 · 2.1 Original claim linkage · RP-1724

Reproduced a second receipt reaching void confirmation after a partial restore lost the original lookup. [Recorded original references](SCHEDULE_PROCESSING.md#restoring-original-links) now protect the same claim and F8 across files before creating a link. The existing [original verification route](workflows/schedule-gates.md) stays in force.

## December 24 · 1.9 Coding ownership · RP-1801

Reviewed the [coding ownership proposal](DECISIONS.md#coding-ownership-proposal--rp-1801--december-21-2026). Claims Operations still needs written agreement for R08. No automatic denial or external assignment is authorized.

## December 24 · 1.8 Role-specific review · RP-1743

An archive check can move the selected task from Recorded to Waiting. The Pricing panel follows that task across filters and pages, retains failed Benefits and facility checks while mounted and directs the reviewer to Operations. Server checks and approval requirements are unchanged. See [the queue behavior](SCHEDULE_PROCESSING.md#schedule-review-filters).

## December 24 · 1.7 Revenue Integrity · RP-1801

The Pricing inbox and write path now recheck coding follow-up against employee audits, line evidence and response order. Operations reconciles broken history before any further decision. The [schedule workflow](workflows/schedule-gates.md) requires review for revision fc010ad9d668. External correction routing remains unapproved.

## December 24 · 1.6 Specialist handoff · RP-1742

Reverified the existing signed investigation, roster response, specialist return and mixed receipt drills. The employee handoff preserved evidence, ownership and the original hold through interruption and competing responses. No new workflow was needed.

## December 24 · 1.5 Manual parity · RP-1739

The [schedule replay](../scripts/schedule-parity.mjs) compares the same archived service, rate evidence and signed decision with guidance enabled, disabled, unavailable, declined or interrupted after inspection. Only the employee can confirm the evidence request and the later schedule comparison. See [D4 verification](READINESS.md).

## December 24 · 1.4 AI instructions and adapters · RP-1790

Follow-up verification identified a gap in the synthetic advisor. A listed entry ID could be accepted without checking the submitted service. The offline evaluator now checks setting, modifiers and range specificity before asking for guidance. Ties stay unresolved. See the [orchestration audit](ORCHESTRATION_AUDIT.md). The managed workflow remains unchanged and registration still requires tenant approval.

## December 24 · 8.9 Baseline evidence · RP-1755

Reviewed 54 earlier PRs missing from the [scope map](SCOPE_LANES.md#reading-the-implementation-history). Linked 48 to implementation or regression coverage and kept six setup, validation and reference changes separate. Historical links do not change the baseline state, approval status or acceptance criteria. Recheck the PR head, first integration and exact main result in the release report.

## December 24 · 8.9 Release history · RP-1755

The GitHub collector verified 406 PRs and 982 available validation runs. The review lists a single main result per integration and separates linked work from unlinked changes. The #406 head passed. Main at bbbe6a30 still failed the signed employee drill fixed in #405. Regenerate after those changes land.

## December 24 · 8.9 Merge validation · RP-1755

Of 76 main checks for merges #327–402, 52 passed and 24 failed. Nine failures involved signed employee teardown (#405), five involved the standalone EDI migration (#402), and three involved bank restore ordering (#375). Three alert teardowns used a disposed request context. Two Chromium installations timed out. A carrier export timed out and one managed connection dropped. Managed processing passed independently. Keep historical failures visible and verify the replacement merge separately.

## December 24 · 9.1 Internal access foundation · RP-1744

A signed mobile handoff now checks the workspace attached to the Operations read. The prior workspace must receive a rejection and the replacement must load without carrying over search or dialog state. The isolated gateway handles canceled reads during navigation. See [Readiness](READINESS.md) for the employee drills and remaining tenant decisions.

## December 24 · 8.9 Launch evidence · RP-1755

The offline launch packet separates three FinThrive directions, support coverage, service targets, reporting permissions, recovery objectives and rollback authority. Each requires evidence tied to the candidate and current workflow. Rehearsed both 835 timing policies and independent grouped responses. The release recommendation remains HOLD. [Readiness evidence](READINESS.md#operational-release-evidence--rp-1755).

## December 24 · 8.8 Demo and regression · RP-1757

Demo distinguishes an unrecorded return decision from a lost response after a saved return. A failed refresh pauses actions. The recorded outcome requires the current run, exact action revision and a verified zero-net payment audit. Manual and assisted paths preserve the original payment, prior runs and 835 history. [Settlement guide](workflows/settlement.md).

## December 24 · 8.7 UI and accessibility · RP-1743

The field explorer uses a single Tab stop per group, arrow navigation and larger touch targets. Checked 320, 768 and 1440 pixel dialogs, mobile touch, earlier revision retention and interrupted access. The EDI upgrade drill now verifies append-only history at the partner revision and applies later audit migrations before saving with the current client. No change to workflow decisions. [Field explorer](EDI_EXCHANGE_DRAFT.md).

## December 24 · 8.6 Performance and isolation · RP-1720

Reproduced a delayed service action committing after the employee changed employers. Service actions and posting history exports now recheck the full grant and session inside the transaction. Verified rollback of both records, twelve concurrent board reads, mixed receipt role separation and 210 synthetic claims with 180 stale attempts rejected. These local checks establish no production throughput target. [Service guide](workflows/service-clock.md).

## December 24 · 8.5 Disaster recovery · RP-1755

Restored signed Operations and Finance closures on an isolated copy using the original policy and fresh grants. Changed calendars, duplicate closure and missing evidence stopped the affected review. Restart preserved both closures and the file inventory. Prior worker 685b483 and the candidate produced one audited 835 across both builds. Deployment rollback and real recovery objectives require separate authorization. [Runbook](OPERATIONS.md#closed-835-alerts-after-recovery).

## December 24 · 8.4 Monitoring · RP-1755

Operations can verify a late 835 response against the original document and archived receipt. A rejection remains open until Operations records its review. Finance verifies the settlement, ledger and match independently. A reviewer must confirm current evidence to close each alert. This does not confirm Epic posting. The internal host supplies the incident scope. Production schedules, alert delivery and roles remain pending. [Service guide](workflows/service-clock.md).

## December 24 · 8.3 Worker reliability · RP-1721

The local worker selects the oldest runnable batch when fully received runs are waiting for retries or active leases. Two workers recovered delayed and expired jobs after restart without repeating a completion. Partner exchange selection is unchanged. [Intake guide](workflows/intake.md).

## December 24 · 8.1 Ownership and 8.2 Service clocks · RP-1804

Service follow-up checks source routing, original queue assignments, elapsed time, reminder, deadline and calendar consistency. **Service clock** shows the timing policy across handoffs. Production owners and deadlines still require approval. [Service guide](workflows/service-clock.md).

## December 24 · 7.7 Reporting agreement · RP-1756

Operations shows the exact sample CSV fields, preview revision, liability and net calculation for each permitted audience. The [decision worksheet](DECISIONS.md#recipient-decision-worksheet) records outstanding requirements. Written approval remains open and delivery disabled. [Reporting guide](workflows/reporting.md).

## December 24 · 7.6 Audit export · RP-1721

An authorized administrator or observer confirms each review or claim history export. Preparation preserves scope, revision, data row count and the exact CSV digest. The browser verifies the file and session before starting the download. [Review guide](workflows/review.md).

## December 24 · 7.5 Claim audit · RP-1721

Operations claim history shows the original archive or duplicate receipt event with its UTC timestamp and file digest. The archive and control checks guard the timeline export. The full CSV must match the receipt event shown. [Review guide](workflows/review.md).

## December 24 · 7.4 Carrier and stop-loss · RP-1756

The internal Audience preview checks each carrier claim and stop-loss participant against selected source records. A changed or missing report version blocks the preview and download. Employer views retain grouped totals. Yuzu has no report grant. [Reporting guide](workflows/reporting.md).

## December 24 · 7.3 Employer reporting · RP-1756

Select one employer and a comparison run in Registered group payments. Review utilization and funding together. Savings changes require complete benchmarks with matching source and revision for the same service period. Sample comparisons remain internal. [Reporting guide](workflows/reporting.md).

## December 24 · 7.2 Financial reporting · RP-1752

Finance can inspect approved balances by stage under Operations → Reports → Payment follow-up. Separate unsettled and returned dollars, trace each payment, and keep unverified posting distinct. Invalid approved amounts block the daily financial export. [Reporting guide](workflows/reporting.md).

## December 24 · 7.1 Operations · RP-1743

Operations → Reports → Queue aging shows UTC evidence for each review clock. Filter incomplete timing to verify receipts and handoffs. A review event before receipt preserves the assigned alert but cannot supply a verified duration, threshold or confirmed overdue count. [Reporting workflow](workflows/reporting.md).

## December 24 · 6.8 Certification execution · RP-1805

The local test covered seven scenarios each for inbound 837P, inbound 837I and outbound 835. A failed pickup retest removed the current written acceptance in each direction, retained earlier evidence and required a fresh reply after the passing retest. R10 and R11 remain open. Integrations needs partner test access and written results by direction. WakeMed posting evidence is separate. Continue independent reporting work.

## December 24 · 6.7 Certification preparation · RP-1805

Compare current test plans in [EDI templates](EDI_EXCHANGE_DRAFT.md#certification-by-direction). Scheduled tests wait for the agreed date. A stale plan supplies no current references. Partner enrollment, contacts, guide, dates, test pairs, criteria and written responses remain external decisions.

## December 24 · 6.6 EDI inspection · RP-1724

Claim services in the shared inspector links the selected claim to its original SV101, SV202 or SVC01 field. Companion-only receipts retain LX links. An invalid envelope allows raw inspection without inferred jumps. The picker changes no claim, payment or partner settings.

## December 24 · 6.5 Intake and acknowledgments · RP-1726

The Operations queue and confirmation retries check every publication for the document ID. An extra event against another entity blocks confirmation even when the expected worker record exists. The [intake guide](workflows/intake.md) covers the hold. FinThrive must still confirm production issuers, deadlines, controls and rejection handling.

## December 24 · 6.4 File lifecycle · RP-1725

[Receipt history](EDI_EXCHANGE_DRAFT.md#receipt-history-on-restart) now checks archive, duplicate and control events on retry and recovery. Missing originals, disputed owners and conflicting or out-of-order events withhold results. Operations verifies the source history before restarting. No automatic repair, partner traffic or replay authorization.

## December 24 · 6.3 Connector administration · RP-1728

In Settings → Integration routes, Admin can test the selected Bank API path in isolation. [Bank route checks](CONNECTOR_MAP.md#offline-bank-route-checks) enforce separate read permissions for balance and settlement. Only the payout test submits a fictional instruction. A lost reply and repeat request must return the same reference after a single submission. Live authentication, partner permissions and financial authority remain unverified.

## December 24 · 6.2 Partner profiles · RP-1723

[Partner revision history](EDI_EXCHANGE_DRAFT.md#partner-revision-history) now protects the profile behind a test result. Admin can review the original version after a correction. The migration preserves earlier timestamps. New profile saves use one timestamp for the revision and its audit event. No partner connection or live direction is enabled.

## December 24 · 6.1 Employer setup · RP-1733

Operations → Employers → Check a recorded claim now checks the selected site across the entire service period for one plan. An intervening route gap, overlap or change of funding, contract or schedule suppresses the proposed assignment. Check the effective date with Finance for changed terms. Benefits retains review of plan transitions. This read-only comparison grants no processing permission. Claim processing separately requires verified network and form evidence.

## December 24 · 5.10 Finance decisions · RP-1750

The offline [release review](READINESS.md#check-controlled-record-references) tracks ten separate Finance decisions. The eight deployment gates and all underlying decisions remain unverified. A complete packet cannot authorize payment, reporting, partner transmission or deployment. Proposed coordinators and the impact of missing records are in [Finance and posting authority](DECISIONS.md#finance-and-posting-authority). Continue with employer setup while written decisions are outstanding.

## December 24 · 5.9 Financial close · RP-1752

A local report could reach sign-off with the 999 event removed from its claim history. Finance now requires separate approval and reservation, a unique settlement and document, publication at the configured milestone, acceptance and reconciliation before review. Conflicts route to RP-1802. A selection can show the verified 835 amount while posting is still unknown. A return requires independent review. No financial authority or external posting is implied.

## December 24 · 5.8 Posting exceptions · RP-1803

Finance sees reported amounts on reversed or disputed workqueue entries without counting them as new shortfalls. A confirmed zero without an exception remains measurable. A corrected report must reconcile all lines and every reversal needs a verified original event before follow-up can close. Bank activity and original audit evidence stay unchanged. Actual Epic reports, workqueue ownership and sign-off remain open.

## December 24 · 5.7 Epic crosswalk · RP-1803

Local Finance comparisons identify the exact archived 835 segments for the trace, claim, service, date, adjustments and line reference. Compare CLP01 and CLP07 with REF 6R before inspecting the service fields. Missing or changed services keep their observed amounts unallocated. A workqueue cannot reuse a payment or claim reference. These are synthetic HB and PB checks. Epic posting samples and partner sign-off remain open.

## December 24 · 5.6 Release and delivery · RP-1747

In a local rehearsal the trusted host calls trackTest835 with the release clock while the file is present, then submits pickup and reply separately. Operations can read the history after a restart. A missing file proves nothing about pickup. A conflicting receipt or response requires investigation and cannot overwrite earlier evidence. A rejected response stays rejected on that delivery. Finance must authorize any corrected release separately. An acknowledgment does not establish Epic posting. Partner timing, connectivity and sign-off remain open.

## December 24 · 5.5 Remittance generation · RP-1746

The synthetic 835 generator reads the emitted transaction back against the approved payment allocation. It checks trace, control, payee, claim and service identifiers, quantity, date, revenue code, ordered modifiers, contractual adjustments and approved copays. Delivery and posting use that same snapshot. A changed adjustment reason holds the file even if the cents balance. Finance compares the original allocation and asks Benefits to verify responsibility. This check grants no release authority or partner certification.

## December 24 · 5.4 Ledger and settlement · RP-1751

Apply the ledger continuity migration before use. It retains the original postings and checks each full payment against the preceding amount and claim revision. A missing predecessor, swapped amounts, missing settlement or return reference, or shared bank reference withholds affected balances. Finance must investigate both sides of a reference conflict. Partial payments and partial returns remain unsupported. No release or reissue is authorized.

## December 24 · 5.3 Bank connector · RP-1750

Capture the instruction amount, reference and pending status together before looking up a transfer. If the instruction is pending, query only the original reference. An absent result after authorization leaves the payment pending. A new instruction requires confirmed absence, sufficient funds and a committed Finance authorization. The sandbox uses the same validated reference in the request and its idempotency key. An older snapshot missing both authorization and a timeline entry routes to Finance for bank verification first. Both restore timings produced one test instruction, one 835 and one reconciliation. Live bank access remains disabled.

## December 24 · 5.2 Payment runs · RP-1750

Single groups now recheck the independent Finance approver before returning either a balance or a shortfall result, consistent with batch checks. Reject padded grouping identifiers and malformed enrollment references even when supplied by both sides of a comparison. Refresh authority and evidence before retrying. A comparison does not reserve funds or authorize payment.

## December 24 · 5.1 Funding and payees · RP-1750

Finance confirms the enrollment history displayed for the selected claim. The directory and revision number alone could allow an older view to approve or revoke a changed enrollment. Compare the recorded decisions and their linked evidence again under the enrollment lock. On a mismatch, reload and verify the current evidence before confirming. Payment stays disabled.

## December 24 · 4.11 Scope decisions and Lane 4 exit · RP-1731

At 2785fd2, the mixed receipt browser, dependent and roster drills verified two employers, three schedules, separate subscriber and child identities, $125 and $110 allowances, ambiguous and missing rate holds, and no postings. Changed roster evidence blocked publication. The [identity and pilot decisions](DECISIONS.md#identity-and-pilot-boundaries) remain open under R06 and R15. Maintain existing holds until written confirmation of authoritative rosters, identity ownership, populations, covered services and liability.

## December 24 · 4.10 Specialist review closure · RP-1740

Approval, reservation, payout preparation and 835 publication check the recorded handoff, review confirmation and continuous revision history. A cleared escalation flag cannot replace a signed return. If records disagree, restore and verify the original evidence before retrying. A line proposal leaves the original price intact. Unverified legacy handoffs remain blocked. Production payment and denial authority remain open.

## December 23 · 4.9 Same-day benefit comparison · RP-1737

Benefits can compare service order and year-end credits for the subscriber, dependent and family. The example shows when the family total stays fixed even as credit shifts. Reversed services and replays do not create ties. Both orders use the same plan and opening balances. No ordering policy is selected and no claim or accumulator is updated.

## December 23 · 4.8 Zero-payment plan evidence · RP-1738

A zero total alone could hide a changed service adjustment. Rebuild the original price and check the archived submission, intake responses, bank record, schedule and roster before accepting a plan or supporting evidence update. Failed checks preserve the previous finding and hold. Recover the original evidence before retrying. Shared rule approval and payment remain separate.

## December 23 · 4.7 Separate encounter confirmation · RP-1727

Manual confirmation previously cleared a duplicate hold after the compared claim changed. Recheck every saved comparison before recording a separate visit. A changed status requires reassessment and unverified history requires Operations review. Retain the earlier finding and record the reassessment separately. Confirming a separate encounter returns the claim to review and leaves payment untouched.

## December 23 · 4.6 Outpatient amendments · RP-1736

Pricing compares the outpatient revenue code on the archived 837I with the dated amendment. Missing or conflicting codes require clarification in manual and assisted review. Earlier comparisons without revenue evidence require a fresh comparison. A match alone cannot set a rate or release payment.

## December 23 · 4.5 Finance enrollment history · RP-1735

Finance can inspect preparation, independent approval and revocation for the current enrollment revision. Each entry shows the UTC time and evidence reference. A malformed saved decision or invalid sequence holds the affected mapping for investigation. Other mappings remain reviewable. Employee identifiers stay in the audit store. Payment remains disabled.

## December 23 · 4.4 Benefits sign-off · RP-1731

Managed Pricing checks for one recorded Benefits decision on the original claim and roster revision. Opening the comparison rechecks the findings against the archived service lines. If verification fails, Operations must reconcile the original record before manual or assisted review can resume. Rechecking does not approve or release payment. Other claims remain available.

## December 23 · 4.2–4.3 Mixed-file assignments · RP-1733 and RP-1735

Operations → Claims and the review queue use the same role-specific mixed-file holds. Benefits receives missing enrollment and failed checks. Claims Review verifies sites. Operations sees unavailable roster versions. A current specialist request follows its assigned team. Repeated receipts do not add assignments. Manual review uses original evidence, with no automated approval. Pilot eligibility criteria and external roster authority remain open.

## December 23 · 4.1 Patient registry · RP-1732

For the three known mixed examples, compare every indexed visit with its original segment and receipt size before returning patient history. Withhold inconsistent visits even on later pages. Keep unaffected subscriber records accessible. The comparison uses the synthetic source definition. It does not establish partner identity or MPI authority.

## December 23 · Enrollment and plan history · RP-1788

Reproduced a patient reassignment retaining the previous finding when both people shared the same plan and period. A registry mismatch now withholds the lookup and the affected line in the impact preview. Each new held comparison records a claim-specific enrollment check. A changed patient, group or coverage removes the stale comparison from active work without changing the underlying hold or historical finding. Older decisions without that check are historical only.

Lane 3.9 · RP-1730 · R06, R07 and R09 remain open. The [contract evidence matrix](DECISIONS.md#contract-evidence) separates rate review from payment authority. Signed terms and approved examples are still required. Continue with the patient registry while awaiting external evidence.

## December 23 · Impact and independent review · RP-1788

The impact preview checks the authorized reviewer against proposal, link, recording and verification history. Contributors and mismatched sessions get a read-only comparison. Missing attribution requires Operations review. The decision transaction repeats the check independently. Session access stays out of historical evidence.

## December 23 · Shared rule confirmation · RP-1787

A verified claim-only provision requires separate confirmation to create or join a shared request. Both entry paths verify employer, claim revision, plan base and target. Impact evidence and the decision export retain the confirmed base for new links. Existing history remains unchanged. Publication and claim disposition still require separate review.

## December 23 · Written clarification · RP-1738

Claims Review and Benefits can read the confirmed request in plan history, the pending claim and audit CSV. The service and date come from the verified submission. Older records retain their reason only. The reviewer confirms external contact. No delivery, response, plan change or payment is inferred.

## December 23 · Competing plan provisions · RP-1787

The [plan lookup](PLAN_MANAGER.md#service-date-routing--rp-1787) compares competing document sections and dates without choosing a provision. Benefits obtains written clarification. Conflict evidence is limited to the confirmed employer, enrollment and service.

## December 23 · Reference reuse · RP-1730

An intact import proves which rates were saved. Before starting a new local run, the store also checks that the current pricing engine supports the ranges. Older unsupported versions remain [available for comparison](LOCAL_RUNS.md#tune-a-synthetic-run). Reference data shows an affected code and competing rate IDs when the most specific match is ambiguous. Managed pricing rules remain unchanged.

## December 23 · Operations team views · RP-1743

[Operations team views](OPERATIONS_WORKSPACE.md#team-views) group assigned claim work and route alerts. Claims and Recent activity share the review screen. Team selection preserves existing permissions. Production role approval remains open.

## December 23 · Reference import validation · RP-1730

New synthetic reference drafts use the same range rules as local pricing. The API and store reject unusable ranges. Previous snapshots remain readable. Each failed CSV blocks preview and save until the administrator corrects the file or keeps its prior data. See [draft review](LOCAL_RUNS.md#tune-a-synthetic-run). The pricing workflow needs fresh revision approval. Managed range pricing stays on hold.

## December 23 · Launch evidence intake · RP-1755

The [offline evidence check](READINESS.md#check-controlled-record-references) compares gate references with the current checkout, target environment, configuration and time. Reviewers must still verify sources and authority. Deployment stays on hold.

## December 23 · Release scope coverage · RP-1755

The [release packet](READINESS.md#prepare-a-release-review) separates linked PRs from unlinked candidate history and reports whether the GitHub history limits were reached. The scope map links 296 distinct PRs through #353 across the original 77 outcomes and 24 packages. Review additional history separately. A branch can contain the source of a change without its main integration or acceptance. All eight launch gates remain open.

## December 23 · Signed review recovery · RP-1739 and RP-1721

After a lost response, [claim review](workflows/review.md) checks the current claim and signed evidence before displaying a saved confirmation or decline. A changed source or contradictory sign-off requires audit review. There is no automatic retry. The isolated browser exercise checked lost, declined, refused and conflicting results. A saved finding still requires a separate confirmed handoff.

## December 23 · Comparison fallback · RP-1739 and RP-1790

The [comparison session](CLAIMS_ORCHESTRATION.md) preserves verified line evidence for manual review after an unavailable or inconclusive analysis. Test adapters checked two dated matches, two gaps, partial coverage, a timeout, an omitted citation and a mode switch. The same cases for corrected schedules, dated enrollment and ledger lines verify every citation and send mixed results to manual review. No live adapter or claim write was used. Local single-line roster records retain their existing instruction version.

## December 23 · Provider roster entry · RP-1739

Benefits can enter the same one to three effective periods as a CSV for a local single-line [provider correction](workflows/provider.md). Keep overlapping entries for a confirmed conflict, reject repeated sets across input methods and restore manual dates after removing a CSV. A conflict stays with Benefits until a corrected response arrives. The original claim and payment hold remain intact. The revised diagram awaits approval.

## December 23 · Investigation audit · RP-1721 and RP-1790

The [history gate](workflows/review.md) withholds review history, lifecycle history and review confirmation CSVs when an investigation event lacks its step or a decline lacks a matching confirmation. Check the reviewer, team, evidence, claim revision and order before recording a successful export. The isolated investigation drill reproduced the incomplete download and now expects rejection with no export event. An incomplete claim blocks the whole run report. Individual reports for other verified claims remain available. Live registration remains deferred to Lane 9.

## December 23 · Candidate CI evidence · RP-1755 and RP-1720

The [release packet](READINESS.md#prepare-a-release-review) can now trace linked reviews through GitHub and local history. On candidate `481808c` against main `ddc3a4b`, 205 of 290 distinct linked reviews had confirmed PR and main results with the integration commit in the candidate. Of the rest, 21 were open, 15 had main integrations outside the candidate, ten had source history on main through a different merge and 39 had a historical failed main result followed by a passing descendant. A later pass leaves the original failure visible. These counts describe evidence, not feature completion.

## December 23 · Launch review and employee access · RP-1755 and RP-1744

The [review packet](READINESS.md) tracks all 77 outcomes, 24 packages, 15 risks and eight launch gates. Scope links include PRs through #347. Recheck each head and resulting main commit before crediting a change. No package or workflow has been accepted by this review.

Signed employee, offline expiry, mobile sign-out and audit drills passed. Revocation stopped approval, grouped reservation and initiation. A second session could not bypass Finance separation. Verify the actual identity provider only after registration and approval. Partners remain file-only.

## December 23 · Queue recovery and regression · RP-1720, RP-1743 and RP-1757

An empty filtered list could imply that a specialist had no work while mixed-file holds were unavailable. Show the hold lookup separately and limit the empty result to the filtered list. A Pricing reviewer retried a failed read with Enter at 390 and 1440 pixels. The hold returned without a filter reset or claim write.

The local contention run processed 210 claims, 240 competing attempts and 180 stale attempts with no dead jobs. Mixed-file checks covered delayed revocation, transfer, duplicate and roster holds. Verified keyboard and touch, the original receipt and return controls at five widths, 525 local tests, all 24 Demo scenarios, manual and assisted returns in both settlement orders, grouped pilot reconciliation and interrupted synthetic payment recovery. These timings and outcomes do not establish production service levels.

## December 23 · Disaster recovery · RP-1755

Rollback previously passed with an extra outbound file despite one recorded 835. The drill now compares every exchange path, byte length and SHA-256 after each poll and shutdown. Both builds must retain one publication audit for the original pending remittance. Restore and rollback use the same inventory logic.

The injected extra file stopped the rehearsal. The clean prior build 685b483 and candidate preserved one local remittance and one settlement. Verified isolated restore, handoff, workflow exports and the recovery diagram at phone and desktop widths. Production rollback authority and recovery objectives remain open.

## December 23 · Monitoring · RP-1755

A prior delivery could clear a missing feed. The host must supply employer, source, exact manifest due time in UTC, receipt UUID, file SHA-256 and verification result. Arrival time cannot identify the delivery. The board shows a short evidence ID. Replacing a receipt or changing the file invalidates confirmation even when counts match. Duplicate receipts block closure.

Before enabling a host, verify its manifest and preserve old closure records. A historical closure without matching receipt proof raises RECOVERY_DISPUTED. Reconcile it against archived evidence in isolation before connecting that source. Do not rewrite earlier approvals. Live schedules and routing remain open.

Reproduced the prior delivery failure before the fix. Verified stale closure rejection, changed evidence after closure, wait and resume, tenant isolation and role checks. Reviewed desktop and mobile layouts. All 525 tests, Operations drill and five workflow export modes passed.

## December 23 · Worker reliability · RP-1721

An expired callback could previously complete before another worker recovered the job. The database now checks lease age after acquiring the job lock and again after transactional pricing. Expiry rolls back the result and completion audit. Only recovery schedules the next attempt or records exhaustion. A stale failure cannot replace the expiry reason.

The disposable database reproduced the stale completion before the change. Verified expiry before and during persistence, restart, retained duplicate holds, a single notification, assisted and manual replay, and concurrent 835 recovery. Reviewed phone and desktop history. All 525 local tests and five workflow export modes passed.

## December 23 · Queue ownership and service clocks · RP-1804

The service board checks the original assignment against each confirmed handoff. It rejects conflicting queues, stale acknowledgment, incorrect wait and notification states, duplicate cases and mixed employer, role or policy scopes. A transfer preserves elapsed time and any active wait. A missed deadline remains overdue during a later suspension. No customer calendar or service commitment has been approved.

Local verification covered concurrent assignments, two employer queues, twelve competing actions, revocation, stale evidence, backup access, Finance posting and restricted closure. Reviewed the handoff and workflow on phone and desktop.

## December 23 · Claim history and export · RP-1721

Review and lifecycle downloads check recorded results, reasons, required review digests and posting types before saving. A changed outcome or missing required digest blocks the download. Legacy notes without evidence stay unverified. No additional note text, patient fields or bank references are exported.

Lane 7 internal checks covered all 14 scenarios, assisted and manual review, decline and reopening, ledger restore, bank returns and restricted audit access. Finance reconstructed original, reversal and subsequent amounts from a scoped correction export. An unrelated workspace and an unauthorized role could not obtain it. Verified 524 tests, phone, tablet and desktop export and all five guide modes. Lane 7.7 · RP-1756 remains open for the written agreement under R14 and R15. See [reporting decisions](DECISIONS.md#reporting-agreement--lane-77--r14-and-r15).

## December 23 · Carrier and stop-loss · RP-1756

The server selects a fictional recipient and purpose from the employer and audience grant. Internal previews display both. A mismatch withholds detail and CSV even when amounts balance. Carrier review shows scoped claims, stop-loss review limits individual rows to member totals, and employers receive aggregates. No external or Yuzu access. R14 requires written recipient and purpose approvals.

## December 23 · Employer reporting · RP-1756

The registered report combines plan references within a single employer and first-service period. Every assigned line must match the same source and revision. Missing evidence, mixed revisions or unsafe sums withhold the employer comparison. Negative differences remain visible. Unresolved assignments stay outside employer totals and returns affect funding only. Benchmark values stay out of CSV. Production benchmarks and recipient approvals remain open.

## December 23 · Financial reporting · RP-1752

Finance follow-up now checks reported totals against each service and the settled 835 before showing results. Missing or unlinked entries withhold the posting total. A matching payment total cannot hide an adjustment discrepancy or offsetting payment differences. The ledger drill verifies changed summaries, role restrictions, recovery, closure and audit history. WakeMed posting evidence and mappings remain open under R11.

## December 23 · Operations reporting · RP-1743

A second escalation could start before the preceding return and still produce a team wait. The queue now requires a dated return to Claims Review with an earlier revision and a timestamp no later than the new referral. An invalid handoff leaves the original overdue review with its assigned team and marks timing incomplete. Equal timestamps are valid in revision order. Previous closed transfers do not affect the new wait.

## December 23 · Certification preparation and isolated exchange · RP-1805

The latest result, date and reference now appear together for each case on the current plan. The written response stays beside any open configuration sections. Prior plans remain in history. Earlier template versions show historical evidence only.

Lane 6 internal exit verification covers both synthetic claim forms over loopback HTTP and SFTP. Tests exercise rejected and accepted replies, restart, corrupt evidence recovery, reconciliation and returns. No partner exchange occurred. Integrations still needs FinThrive enrollment, guides, contacts, test pairs and agreed criteria and dates. Obtain written results separately for 837P, 837I and 835. Keep live routes disabled and require separate WakeMed HB and PB posting evidence under R10 and R11. Continue Operations reporting while these decisions remain open.

## December 23 · EDI inspection · RP-1724

Settings clears the prior example while a local file loads. An unsupported file leaves only the file selection and recovery controls. Selecting an example cancels the pending result. Readable test files with envelope discrepancies retain their segment details and warning.

## December 23 · Intake and acknowledgments · RP-1726

A repeated local confirmation previously returned success with a changed delivery digest. Retries for TA1, 999 and 277CA now verify the receipt, response, original digest and unique worker attribution. A valid retry creates no additional publication. A paired response may still be queued, but a damaged sent response blocks the retry. Partner response responsibility, deadlines and acceptance remain open.

## December 23 · File lifecycle · RP-1725

Reproduced control registration against a replacement archive between managed intake reads for both professional and outpatient receipts. The worker now quarantines the original reference before registration if the receipt identity, archive, size or duplicate link changes or the record disappears. Temporary read errors retain the retry path. The ten regression cases require zero registrations and zero evaluations on changed evidence.

## December 23 · Connector administration · RP-1728

Admin route checks now exercise signed callbacks for inbound receipts, 835 acknowledgments and settlement notices. Each test uses a fresh key. Changed content, invalid routes and stale or future events fail. An identical retry retains one receipt. A conflicting retry cannot replace it. No partner endpoint, bank instruction or credential lookup is involved. Production signing, retry storage, partner approval and workflow sign-off remain open.

## December 23 · Partner profiles · RP-1723

Compare the draft grouping separately from the 835 balance across all test transactions. Archived inspection rejects missing or repeated payment evidence and mismatches with a selected rule. Confirm leaves grouping open. Verified 511 tests, test profiles, mobile and desktop checks, workflow and original walkthrough exports. Partner grouping boundaries and approval remain open.

## December 23 · Employer setup · RP-1733

The archived claim and funding comparisons now check the whole service interval at the assigned site. Continuous matching renewals pass. An intervening gap, excluded form or different assignment requires setup review. Verified Admin parity for professional and hospital outpatient claims and a two-line 837 with reversed date order. This comparison cannot activate processing or release funds.

## December 23 · Financial close and Finance decisions · RP-1752 and RP-1750

Local comparison requires one observation time per shared report. A workqueue ID cannot stand in for a posting, reversal or source across claims or linked corrections. Finance must recover independent evidence before closure. Reviewed the [decision table](DECISIONS.md) for payees, grouping, bank and release controls, timing, zero payments and Epic sign-off. Written approvals and live recovery remain open.

## December 23 · Epic crosswalk and posting exceptions · RP-1803

The test worker now shows observed CO 45 and PR 3 amounts, signed differences and separate excesses and shortfalls. Unlinked events retain workqueue references. Incomplete or reversed evidence suppresses aggregate variances. Original archive bytes and Finance review requirements stay unchanged. Verified 509 tests, eight posting decisions with assistance on and off, both forms, the workflow guide at three widths and five PDF modes. Actual Epic mapping and acceptance remain open.

## December 23 · Release and delivery · RP-1747

Reconcile each remaining outbound test 835 with private release evidence before another publication. Require the recorded Finance role, explicit confirmation, test identity and compatible release milestone. Conflicting receipts leave the acknowledgment clock running. A pickup alone does not establish acknowledgment or Epic posting. FinThrive certification remains open.

## December 23 · Remittance generation · RP-1746

Both test forms previously allowed a corrected service date to retain an earlier copay approval. Generation now requires matching service evidence from Benefits as well as the payment allocation. Added a manual Benefits check to both scenario inventories and revised the 835 diagram. No external delivery or live liability enabled.

## December 23 · Ledger and settlement · RP-1751

Settlement and return references remain reserved when restored event history differs from the original ledger. Finance sees the discrepancy in lookup. Preview and submission block conflicting reuse across runs. Verified 507 tests, restore and reconciliation drills, mobile and desktop lookup, and the original nine walkthrough pages plus 22 workflow diagrams. External bank evidence remains pending.

## December 23 · Bank connector · RP-1750

Recheck the fixed test amount, client reference and original receipt before displaying acceptance. Reject ambiguous absence, duplicate recipient or transfer fields and fractional cent tokens. Keep an uncertain attempt on lookup only. Three interrupted or concurrent claim payouts produced three submissions and three simulated remittances. The separate mobile rehearsal used a local bank and mocked Stripe responses only. No live connector enabled.

## December 23 · Payment runs · RP-1750

Check every funding hold against its claim approval, Finance audit and any shared batch confirmation. A discrepancy pauses the account before replenishment and after a deposit. Preserve the original hold trace. Verified rollback, separate approval, a disputed second member, duplicate decisions and restored ledger balances. The updated funding diagram awaits review. No bank connection or payment authorization changed.

## December 23 · Funding and payees · RP-1750

Finance checks one audit record per enrollment, Pricing comparison and required Benefits finding. Duplicate records withhold recipient and funding details for the affected claim. The enrollment audit is append-only. No payment authority changes. Verified the enrollment drill and both responsive Finance hold views. Workflow approval remains open.

## December 23 · Lane 4 local exit

PRs #320–322 passed head CI. At bac64f1, copay, family deductible, reversal and rollover drills passed. Both 14-claim worker runs rejected shifted service amounts. RP-1731 remains open under R06 and R15 for covered services, liability, roster sources and identity authority.

## December 23 · Zero-payment schedule evidence · RP-1738

A matching rate could be selected without a unique import record. Check each named reference against its content, version and import history before offering it, starting a comparison or loading it for processing. Admin investigates discrepancies while the original claim stays on hold. Verified alternatives remain available.

## December 23 · Prior comparison evidence · RP-1727

A damaged 277CA could leave a prior claim available for comparison. Verify responses for both submissions during selection, confirmation and history review. A disputed pair goes to Operations and is withheld from assisted decisions. Preserve the original comparison and restore visibility when the evidence is verified.

## December 23 · Professional and facility pricing · RP-1736

A service date or control before the corresponding SV1 or SV2 could be assigned to the next service. The synthetic medical parser now routes misplaced evidence and line-level statement periods to Operations for correction. Original and replacement comparisons withhold all rates. No assisted path can infer the intended line.

## December 23 · Provider and payee checks · RP-1731 and RP-1735

4.4 · Verified the existing provider workflow for professional and facility submissions. Corrected dated participation, separate role sign-off and audit checks passed for individual dates and spans. Pricing remains held on ranges.

4.5 · Archive inspection now identifies a payee mapping gap or conflict within a service range. The first affected date and count are available for review without candidate identifiers. No range authorizes a payee, enrollment or funding.

## December 23 · Stale roster review · RP-1735

Mixed receipts with an expired verification cutoff now reach Benefits. If the same outdated roster lacks a provider match, the affected line requests manual confirmation. The stale roster cannot establish participation, a site or an allowance. The assisted path continues to defer combined findings to a person.

## December 23 · Mixed receipt routing · RP-1733

A duplicate route event for one employer hid other employers’ coverage. Mixed receipt review now directs affected patients to Admin. A missing group link or invalid directory still prevents comparison across the receipt. Setup and reporting retain strict history verification. Lane 3 publication still requires written terms under R06, R07 and R09.

## December 23 · Patient registry · RP-1732

A changed service or claim status could leave a previously opened visit history current even when its evidence had changed. The directory and selected patient now check visit evidence on refresh. Verified stale history rejection, unaffected patients, separate family identities and mixed receipts. MPI and payer ownership remain open.

## December 23 · Lane 3 impact, approval and reassessment · RP-1788

A matching service could supply a zero amount even when claim totals disagreed. Compare every line and the billed and payable totals. Bind the full pricing evidence to new previews and recheck it before publication and queue display. Prior signed decisions retain their original evidence. Verified missing and mismatched sibling lines, linked and unlinked holds, independent review, stale decisions, two scoped findings, paid cases, rejection, amendments and rollback with unchanged claim balances. Six impact checks and the manager and approval drills passed.

RP-1730 · 3.9 still requires the [contract evidence](DECISIONS.md#contract-evidence) under R06, R07 and R09. Rehearsal does not authorize production publication. Next independent item is RP-1732.

## December 23 · Enrollment and plan history · RP-1788

Reproduced a patient reassignment retaining the previous finding when both people shared the same plan and period. A registry mismatch now withholds the lookup and the affected line in the impact preview. Each new held comparison records a claim-specific enrollment check. A changed patient, group or coverage removes the stale comparison from active work without changing the underlying hold or historical finding. Older decisions without that check are historical only.

Lane 3.9 · RP-1730 · R06, R07 and R09 remain open. The [contract evidence matrix](DECISIONS.md#contract-evidence) separates rate review from payment authority. Signed terms and approved examples are still required. Continue with the patient registry while awaiting external evidence.

## December 23 · Impact and independent review · RP-1788

The impact preview checks the authorized reviewer against proposal, link, recording and verification history. Contributors and mismatched sessions get a read-only comparison. Missing attribution requires Operations review. The decision transaction repeats the check independently. Session access stays out of historical evidence.

## December 23 · Shared rule confirmation · RP-1787

A verified claim-only provision requires separate confirmation to create or join a shared request. Both entry paths verify employer, claim revision, plan base and target. Impact evidence and the decision export retain the confirmed base for new links. Existing history remains unchanged. Publication and claim disposition still require separate review.

## December 23 · Written clarification and rule authoring · RP-1738 and RP-1787

A direct correction could repeat the rejected provision. Compare against the latest claim evidence by revision in the panel and service. A draft or correction matching the dated publication now requires a verified link. Keep written response fields when switching to the existing rule and require fresh confirmation. Preserve the hold and prior history. See [plan evidence](PLAN_RULES.md). Workflow approval pending.

## December 23 · Service-date plan resolution · RP-1787

The claim lookup previously displayed the dated comparison but opened the older linked request after a correction. Keep the original in history and open the matching comparison, including a rollback issued under a new revision. Withhold the old link on an enrollment conflict. Approval, rechecks and payment state remain separate. See [plan manager](PLAN_MANAGER.md). Revised workflow pending approval.

## December 23 · Schedule intake · RP-1730

A repeated private staging label can no longer replace a prior review. Replaying identical content leaves the original untouched. A conflicting import needs a different label. Header-only sections, misplaced facility services and oversized reviews stop before publication. The private workbook pair reproduced the previous review exactly. Local checks covered concurrent imports, signed source verification, overlaps, invalid terms, inactive proposals and integrity on replay. All 22 diagrams rendered at three widths. The revised schedule diagram awaits approval. R06, R07 and R09 remain open.

## December 23 · Workflow catalog · RP-1718

The [WakeMed walkthrough](references/wakemed-claims-workflow.html) retains all nine original sections and adds related workflows in place. The interactive guide and [print guide](references/claims-workflow-catalog.pdf) use the same 22 process summaries as Settings. Follow the underlying branches in the interactive reader or expand the technical diagram in Settings. Each revision now includes the summary. No approval was inferred. Lane 2.9 still needs written authority and 3.1 is the next independent review.

## December 23 · 2.8 Corrected remittance and 2.9 authority

RP-1746 · Reviewed a two-line replacement before and after settlement. The signed comparison retains both lines and the original reference. A $1 settlement against a $30 corrected total requires independent review of $29. Concurrent staging and retries produced one linked 835 chain. Voids reserve both traces and the correction interchange control in the same register as replacements. Verified collision rollback, prior reversal migration and a damaged control record in a disposable database. No funds moved or files left quarantine. Diagram approval remains open.

RP-1802 · [R09](DECISIONS.md#financial-authority-and-deadlines--rp-1802--r09) remains open. A local posting confirmation cannot authorize a second transaction, collect a balance or establish a response deadline. Continue independent review with Lane 3.1.

## December 23 · 2.7 Underpayment and overpayment

RP-1802 · Finance can confirm a new verified posting after independent authorization in a controlled test profile. The $8 posting correction leaves a $21 schedule difference on hold. Checked stale and changed evidence, independent roles, concurrent submissions, before and after audit amounts and desktop and mobile review. All 502 local tests, managed processing and workflow checks passed. The workflow revision awaits approval. R09 remains open and live processing stays disabled.

## December 23 · 2.6 Dispute case

RP-1802 · Reproduced a closure surviving a changed signer on restored history. The claim now stays held until the opening record, decision order, owning team, archived claim and independent signatures agree. Checked a mismatched task, wrong role, escalator self-closure and recovery with a separate claim still available. Reviewed mobile and desktop controls. The revised diagram awaits approval. R09 remains open.

## December 23 · 2.5 Voids and reversals

RP-1751 · Verified that a failed offset rolls back its audit event and blocks the corrected 835. Damaged reversal amounts, wrong signer roles and mismatched audit tasks now hold the claim on both read and submit. A valid restored record allows a fresh review. Unpaid voids remain separate from offsets. Checked phone and desktop layouts, repeat actions and one quarantined correction. Approval and external delivery remain disabled.

## December 23 · 2.4 Prior financial exposure

RP-1752 · Reproduced an unpaid void after a prior settlement and a replacement comparison after the bank record disappeared. The same archived claim now retains Finance review across intervening revisions, including pending, returned and 835-only records. An open dispute stays with the original team until closure. Verified stable retries, audit revisions and restored financial evidence in the local browser and database. The updated schedule diagram awaits approval.

## December 23 · 2.2 and 2.3 Replacement evidence

RP-1736 · Checked unpaid professional and facility comparisons, changed charges, added and removed services, signed rates and explicit confirmation. The review now identifies which version needs evidence. Duplicate references on either version, missing original lines, mismatched charges, incompatible revenue codes and fractional replacement units held without a confirmation option or payable matches. Zero units went to source review. Checked the original and replacement views at phone width and the original at desktop width. The revised diagram awaits approval.

## December 23 · 2.1 Original claim linkage

RP-1724 · Reproduced a second receipt reaching void confirmation with the same original and payer control. A different receipt or claim now goes to Claims Review. Prior offsets and authorizations retain Finance review. Concurrent submissions produced one confirmation path and one hold. All 502 local checks, managed processing and the responsive workflow catalog passed. The routing diagram awaits approval.

## December 23 · Lane 1 exit checks

[PR #303](https://github.com/Rezilient-Health/rez-claims/pull/303) · The same missing-rate example ran through separate manual and assisted databases. Compared the initial request and the final comparison, including one confirmed Pricing decision with the correct employee on each path. Accepting guidance is a distinct assisted audit event. Neither route authorizes a payout.

- 1.6 · RP-1742 · Verified dated professional and facility provider checks, concurrent sign-off, handoff to Pricing, evidence follow-up and recovery after restart. The original receipt and holds remain in place.
- 1.7 · RP-1801 · Revalidated separate Revenue Integrity and internal mapping requests, including partial replies, stale entries and response history. External communication remains disabled.
- 1.8 · RP-1743 · Verified role controls, queue cancellation, recovery of filters and aging alerts. Reviewed the interrupted-save message at phone and desktop sizes.
- 1.9 · RP-1801 · R08 and R13 remain open. Claims Operations needs partner agreement on edit ownership, correction channel, escalation deadlines and denial authority. Retain holds and require human review until approved.

Local evidence is ready for review. The release and workflow approval gates remain open.

## December 23 · 1.5 Interrupted review confirmation

RP-1739 · Reproduced a saved escalation with a lost response. The refreshed claim now confirms an assisted referral or note only when the exact review, decision, evidence, revision and role agree. The browser sends no second command. An ambiguous result still requires manual verification. The audit export also checks the review ID, source, roster and schedule for each action.

All 502 local checks passed. Exercised competing submissions, changed evidence and interrupted writes against the disposable database. The review diagram requires approval. No production data or external action was involved.

## December 22 · 1.4 Provider validation review

RP-1790 · Reproduced a conflicting provider response that hid uncertainty behind a repeated field. The common adapter rejects repeated fields, including escaped names, and imprecise numeric citations. The signed-rate fixture now checks the same response through the in-memory provider and CLI test double.

A separate compatibility test reproduced a pending roster inspection blocked by the lab version change. The single-line Operations review retains its stored instruction version and rejects unknown versions. No live model or claim data was used.

## December 22 · 1.3 Dated evidence review

RP-1790 · Reproduced an incorrect claim-wide roster request when only one service lacked a match. The shared comparison now returns a separate citation and next step for each line when results differ. No model runs for the mixed case. Benefits retains the hold. The isolated exercise uses fictional dates and cannot update a claim.

The contract checks cover reordered lines, preserved scope on repeat reads, access loss and invalid source identifiers. Partner evidence and production approval remain open.

## December 22 · 1.2 Intake coverage review

RP-1790 and RP-1727 · Added 18 parsed 837P and 837I examples across the seven mixed intake findings, including combined edits. The receipt and inventory now share role routing. Operations checks the affected fields. Claims Review compares duplicates. A possible match remains on hold. These checks do not authorize payment or send acknowledgments.

496 local checks passed. Verified mobile and desktop receipt findings, exact and possible duplicate outcomes, invalid billing identifiers, mixed-file isolation and all diagrams. The revised intake diagram still requires approval. Partner-specific edits and coding ownership remain open under R08 and R10.

## December 22 · 8.9 and 9.1 Release evidence and employee grants

RP-1755 and RP-1744 · Verified eight phase tasks, forty subtasks and the ticket assignments of all 77 items. The candidate packet retains each row’s implementation and prerequisite links. Verified 242 distinct PRs through #299 on GitHub. Check each merge and CI result separately before crediting a candidate.

495 local checks passed. Managed processing and employee drills covered conflicting assignments, employer scope, employee sign-out, audit attribution and revocation during payment actions. Release remains on hold. No business approval, live access or partner acceptance follows from synthetic results.

9.2–9.5 require authorized registration, approved employee and negative test identities, deployment configuration and cutover authority. Keep live Okta last and continue the independent scope exit checks.

## December 22 · 8.7–8.8 Evidence navigation and Demo regression

RP-1743 and RP-1757 · At 320 by 440, keyboard focus moved below the visible claim. Reordering now keeps the header in view and announces its position. An arrow at the end preserves expansion. Demo and Operations still use separate preferences.

494 local checks and all 24 Demo scenarios passed. Compared manual and assisted returns and rejections in both settlement orders, retained prior audits and verified interrupted Operations requests. Inspected phone and desktop layouts. Chromium touch emulation verified reordering across reload. Physical device and assistive technology acceptance remain open.

## December 22 · 8.5–8.6 Recovery evidence and isolation

RP-1755 and RP-1720 · Reproduced an export reporting a cached version two success after a newer failure. Scenario downloads now refresh the result, describe only the verified version and stop on lost access. Unreadable records show unavailable. Verified failure, invalid record, archive-only, version fifteen and revoked access in Chromium.

494 checks passed locally. Restore and handoff challenged altered evidence, replay and incomplete archives. Rolling back to worker 4bc391b and redeploying preserved one simulated settlement and one 835. The load drill processed 210 claims with 240 competing attempts, 180 stale actions and no dead jobs. Employee revocation, mixed-file review and workflow rendering passed. Production recovery targets, release acceptance and diagram approval remain open.

## December 22 · 8.1–8.4 Service follow-up and worker recovery

RP-1804, RP-1721 and RP-1755 · Local verification. Primary and backup roles can distinguish absent, unverified and duplicate receipts. Changes to the counts invalidate earlier confirmations. Historical closures retain their original evidence. Production monitoring, service targets and diagram approval remain open.

494 checks passed. Verified service isolation, waiting and resumption, funding shortfall, posting variance, delayed delivery, concurrent intake, pricing restart and recovery of 52 delayed responses. Reviewed narrow and desktop layouts and rendered all workflow diagrams.

## December 22 · 7.5–7.7 Claim history and reporting agreement

RP-1721 · Both audit scopes verify the receipt against the expected synthetic 837 and archive. Downloads check actions, roles, amounts, evidence references and linked decisions against the selected history. Legacy entries remain unverified.

494 local checks passed. Verified 14 scenarios, specialist review on phone and desktop, declines, invalid evidence, ledger restore and post-settlement return. Diagram approval remains open. RP-1756 · The Lane 7.7 reporting agreement in DECISIONS remains open for R14 and R15. No recipients, external distribution or production retention periods are approved.

## December 22 · 7.3–7.4 Report source checks

RP-1756 · Selected group records now require valid service and posting dates, consistent posting IDs and one person per encounter before filtering by site and period. Repeated identical journal entries count once. A failed carrier comparison clears the preview and download.

494 checks passed. Verified report scopes, role and location changes, invalid evidence and registered employer totals on isolated data. Inspected 320px and 1440px previews. Diagram approval, partner encounter identifiers and R14 recipient decisions remain open.

## December 22 · 7.1–7.2 Review timing and financial reporting

RP-1743 and RP-1752 · Incomplete or reversed handoffs no longer create a team wait. The review deadline stays with the assigned team. Approval timing requires a valid receipt and approval for every approved claim in the selection. Affected CSV days omit the mean. Payment totals remain independent.

492 checks passed. Queue and Operations drills verified assignment, transfer, return, alert routing and 14 synthetic cases. The ledger rehearsal preserved two payouts and one return through restore and rejected stale posting closure. Checked desktop and phone reports. The revised diagram awaits approval. Production clocks and independent Epic evidence remain open.

## December 22 · 6.6–6.8 EDI inspection and certification

RP-1724 and RP-1805 · Reviewers can find omitted required fields without altering the received segment. Demo retains claim and service navigation within abbreviated examples. Admin sees checks for the selected direction and case. Switching scenarios clears the result, reference, date and confirmation.

488 local checks, all 24 Demo scenarios, phone recovery, mixed intake and certification browser checks passed. The certification diagram awaits approval. Enrollment, guides, test dates and written partner results remain open. Epic posting and release remain separate.

## December 22 · 6.4–6.5 Intake across schedule changes

RP-1725 and RP-1726 · If Admin activates a new schedule after quarantine verification, intake now records a retry for the earlier revision. The worker checks quarantine for the new revision before processing. The regression reproduced an unchecked schedule change and verified no task was created on retry when the new revision had a hold.

488 local checks passed. The PostgreSQL rehearsal rejected 63 acknowledgment faults and recovered 26 confirmations once. Mixed-file checks preserved six claim IDs and two patient IDs, isolated conflicting receipts and verified mobile evidence. The intake diagram awaits approval. Partner acknowledgment rules remain open.

## December 22 · 6.2–6.3 Partner profile and route preparation

RP-1723 and RP-1728 · Archived file inspection returns the same preparation gaps as the saved certification view. A matching 835 still flagged a settlement requirement against an initiation route. After a new matching revision, the gap cleared, the configuration fingerprint changed and the file digest stayed the same. Both versions kept delivery disabled.

488 local checks passed. The disposable profile and route drill covered professional and institutional 837s, 835s, stale settings, mismatched draft evidence, role denial and mobile behavior. Isolated 837P and 837I round trips passed over HTTP and SFTP, including delayed and rejected replies, restart, bank timeout and return. Exchange workflow approval and partner certification remain open.

## December 22 · 6.1 Employer setup across renewals

RP-1733 · A member can stay enrolled across route renewals. One claim comparison still requires a consistent fee schedule, network, contract and funding account. Admin now sees the affected dates and the reason to check separate periods. Group and site checks remain independent of the claim comparison.

488 local checks passed. Professional and hospital outpatient tests cover each change, unchanged renewals and checking the later period separately. Verified the version change at 390 and 1440 pixels and route confirmation at three widths. Processing remains off. Enrollment diagram approval remains open.

## December 22 · 5.7–5.8 Independent HB and PB posting evidence

RP-1803 · A payment trace previously passed as its own posting report ID. Check the report and all service events against the original remittance references. Finance follow-up also rejects report IDs used as events or reversal targets across any linked revision, including prior and intermediate reports. Preserve unchanged observations with their original event.

487 local checks passed. Verified HB and PB service comparisons, partial and zero payments, unmatched lines, reversals, stale closure and audit history. The PostgreSQL and browser rehearsal used synthetic records. The revised diagram, real Epic crosswalk, workqueue evidence and sign-off remain open.

## December 22 · 5.9–5.10 Financial close and Finance decisions

RP-1752 and RP-1750 · Rechecked two payouts, offsetting posting variances, Finance dispute routing to RP-1802, a return and database restore. Unexplained differences block closure. The Finance and posting authority table in DECISIONS retains the open payee, grouping, bank, release, remittance, zero-payment and Epic decisions. No live acceptance or financial action.

## December 22 · 5.5–5.6 Remittance generation and delivery

RP-1746 and RP-1747 · Verify surviving trace and approval records against the archived 835 before local release. Block a different trace from reusing the original control after pickup even when the approval file is lost. Benefits checks any copay shifted to another service even if payment totals balance.

Synthetic 837P and 837I coverage includes lost approval, damaged archive and shifted responsibility. Four remittance cases passed at five widths. The revised delivery diagram awaits approval. Partner delivery remains disabled.

## December 22 · 5.3–5.4 Bank authorization and ledger recovery

RP-1750 and RP-1751 · A Finance session may end during the bank lookup. Recheck employee, role and workspace before committing authorization or local ledger changes. Retain responses to already authorized submissions even after session loss. Finance must sign in again and review the original reference before continuing.

487 checks and loopback bank tests passed. Revocation during balance retrieval produced no instruction. After acceptance and a lost response, recovery recorded one payout and one remittance per claim. Verified group and return rollback, ledger restore, signed employee audit, mobile bank review and workflow rendering. Revised funding and settlement diagrams await approval. No live bank or partner activation.

## December 22 · 5.1–5.2 Funding, payees and payment runs

RP-1750 · Finance sees the employer group, administrator, mapped recipient and verified funding account separately. Compare the server UTC check date with enrollment dates before preparing a change. Future and expired periods retain the funding hold. A malformed preparer ID cannot establish independence. Changing employee ID capitalization cannot authorize a reservation or initiation.

487 local checks passed. Reviewed desktop and phone layouts, all diagrams, enrollment revocation, signed employee audit and batch shortfall recovery. The managed directory remains read-only for funding. Reservation exercises use the isolated local bank. R01–R05 and R12 remain open for external confirmation. The revised funding workflow awaits approval.

## December 22 · 4.9–4.11 Benefit design and finalization

RP-1737 and RP-1740 · Verified late family service reversal with copay and coinsurance under both deductible designs. No next-year change. Moving a cent between services preserves the total but blocks approval under either remittance timing. Unsupported denial stays unavailable.

486 checks, copay browser, mixed employer and dependent receipt drill and both local worker runs passed. Mixed cases isolated missing and competing rates with no posting. RP-1731 remains open under [R06 and R15](RISK_REGISTER.md). Obtain written scope and liability from the initiative and contract leads and roster, identity and MPI authority from Benefits and Privacy. Keep unapproved benefits, patient liability and MPI off.

## December 22 · 4.8 Zero-pay resolution

RP-1738 · A zero-priced service can sit beside a payable service. Manual and assisted reviews identify the affected services, retain the whole hold and reserve the single-service policy path for one eligible matched zero. Pricing documents the findings and any corrected schedule requires repricing. Multi-service policy adjudication remains disabled pending authority.

All 485 local checks passed. Verified a mixed claim at 320 and 1440 pixels, the single-service specialist return and the 22 workflow diagrams. The revised zero-payment map awaits approval. No payment release.

## December 22 · 4.7 Duplicate prevention

RP-1727 · Reproduced a changed service date escaping review under a repeated member, billing provider and claim reference. Single and mixed intake now hold that case. Exact terms still take precedence and preserve the corresponding earlier segment. Date-only changes cannot prove a separate encounter. File controls and correction authority remain separate.

All 484 local tests, mixed receipt and diagram browser checks passed. Checked a partial date edit, exact replay of each version and isolation of unrelated submissions. The duplicate workflow revision awaits approval. No partner files or live processing.

## December 22 · 4.6 Professional and facility pricing

RP-1736 · Pricing sees submitted service codes, modifiers, professional place of service or outpatient facility type and revenue code on a selected original comparison. Read the verified archive for that assigned task and match the stored lines before displaying the fields. No new pricing method or automatic approval. Manual and assisted review share the evidence.

All 483 local checks, managed processing, provider review and workflow rendering passed. Verified desktop and phone evidence. The pricing diagram awaits approval. Contract methods outside the verified per-unit subset stay disabled.

## December 22 · 4.5 Payee matching

RP-1735 · Finance sees the first blocked service line, date, directory revision and effective entry count. Correct the billing pair, coverage dates, overlapping records or approval with the directory owner. Different mappings across services remain held even when they identify the same recipient. Recheck pricing before showing directory findings if the signed schedule changes.

All 483 local checks passed, including multi-line mapping, conflicting dates, alternate pay-to and stale pricing coverage. Verified managed Finance review on phone and desktop, independent enrollment and workflow rendering. The funding diagram awaits approval. Production payee and bank authority remain open.

## December 22 · 4.4 Provider participation

RP-1731 · Standard 837P and outpatient 837I spans with a configured roster require dated participation for each provider role. Adjacent active periods may cover the service. A missing day, overlap, inactive period or stale roster stays with Benefits. A confirmed roster goes to Finance (Pricing) for a separate held review. No span rate or payment is authorized.

Verified corrected roster history, explicit sign-off, blocked rate comparison, managed processing and workflow rendering. Reviewed desktop and phone layouts. Run node scripts/provider-review-browser.mjs --periods for the two-day handoff. The provider workflow revision awaits approval.

## December 22 · 4.3 Eligibility

RP-1735 · A stale roster with a missing provider now shows the affected service dates, roster cutoff and provider lines in both review paths. Benefits needs a dated roster before rechecking coverage and participation. Neither a denial nor a payment can be inferred from stale evidence.

All 481 local tests, roster browser checks and workflow checks passed. Reviewed the combined hold at 320 and 1440 pixels. The enrollment diagram awaits approval. Production eligibility criteria remain open.

## December 22 · 4.2 Mixed receipt site confirmations

RP-1733 · Reproduced a stale second-line confirmation after the first line changed funding. A site edit now checks all recorded site revisions and dated schedule references within that claim. A stale confirmation requires a refresh and renewed verification. Existing specialist request history keeps its original comparison. Unrelated claims remain independent.

All 480 local tests, mixed receipt browser, dependent routing and workflow checks passed. Tested conflicting funds, a damaged schedule, unchanged siblings, rejection without a site or audit write, and correction history. The revised intake diagram awaits approval. Comparisons remain synthetic with no payment or posting.

## December 22 · 4.1 Enrollment changes during patient review

RP-1732 · Reproduced a stale patient history page after enrollment changed without a new 837. Registry revisions now include the enrollment terms of matching patients. A refresh clears stale details and returns to the original claim. Unrelated patient searches and route-only changes retain their revisions.

All 480 local tests passed. The browser drill verified paging, family identities, receipt and coverage changes, individual claim links, and independent histories. Dependent routing and all 22 workflow diagrams passed locally. Reviewed the refresh action at 320 and 1440 pixels. Enrollment diagram approval, identity ownership and live MPI remain open.

## December 22 · 3.6–3.9 Plan decisions and reassessment

RP-1788 · A publication contested by rejection and correction produced one audited decision, two linked findings and no balance changes. Held comparisons now carry the original review instruction through amendments and rollback. Benefits can see which recorded terms require reconciliation. Claim history shows what the reviewer was asked to check at publication. Both assisted and manual reviews use the same records.

All 480 checks, the approval drill, plan manager, specialist return and workflow browser checks passed locally. Reviewed desktop and phone layouts. The updated diagram awaits approval. [PR #274](https://github.com/Rezilient-Health/rez-claims/pull/274) supplies the claim comparison. Hosted checks are tracked separately.

RP-1730 · 3.9 stays open for signed terms, publication authority and reference cases under [contract evidence](DECISIONS.md#contract-evidence). Keep unsupported methods disabled. Continue with Lane 4 independently.

## December 22 · 3.4–3.5 Pending rule and claim comparison

RP-1787 and RP-1788 · Assigned Claims Review and Benefits staff see the fields that differ between the written provision and an open change for the same group, plan and service. Only an exact match can be linked. A claim-only finding can still be verified independently. Preview and decision CSV identify a differing verified provision on an unlinked, held single-line claim and direct Benefits to reconcile it. The held amount and payment history remain intact.

Local checks passed for conflicting and matching provisions, denial of a forged link, ownership, stale impact review, claim-only verification, attributed approval, financial invariants and decision export. Reviewed 320, 768 and 1440 pixel claim layouts, narrow and desktop impact rows, and all 22 workflow diagrams. Approval for the revised diagram remains open. [Written response PR](https://github.com/Rezilient-Health/rez-claims/pull/273) and [participant reference PR](https://github.com/Rezilient-Health/rez-claims/pull/272) are distinct reviews. Track head and main checks separately.

## December 22 · 3.3 Linked plan evidence

RP-1738 · Claims Review and Benefits can compare a saved plan provision with its current revision. Verification requires the exact dated link. A missing lookup offers a retry. A changed rule requires clarification. Confirmation follows the evidence and decision, and the history preserves the original rule ID and written reply after a rejection. Equivalent reference fields may arrive in a different order. Payment and remittance stay on hold.

The local browser exercise covers both teams, clarification and withdrawal, the stale verification guard, a replacement provision, the retained correspondence and a previously verified claim. Checked the changed-rule view at 320, 768 and 1440 pixels. The zero-payment workflow revision still needs approval. [PR #271](https://github.com/Rezilient-Health/rez-claims/pull/271) passed on 1da36ac. The [main failure](https://github.com/Rezilient-Health/rez-claims/actions/runs/51175066145) on 4f6538a awaits the [validated funding assertion fix](https://github.com/Rezilient-Health/rez-claims/actions/runs/51182217286) in PR #246. No business acceptance inferred.

## December 22 · 3.2 Dated plan routes

RP-1787 · For a held single-line plan lookup, show every matching site, schedule reference and route interval when the service date has competing routes. Select none. Keep other employers, funding details and contract terms out of that comparison. For a unique route show available schedule dates alongside the service date. This comparison makes no pricing or payment decision.

Verified 480 local tests, plan management and restricted workflow rendering. Checked route comparison and both diagrams at phone, tablet and desktop widths. Service location confirmation and acceptance of the revised workflows remain open.

## December 22 · 3.1 Fee schedule intake

RP-1730 · Reproduced a missing header that bypassed review and a numeric field that lost precision during staging. Check all three required headers and the worksheet bounds, preserve the original decimal token, and flag repeated facility service names within each setting. Older previews also show the conflicting rows and withhold the example amount.

Passed 480 local tests, synthetic workbook cases, signed proposal intake in disposable PostgreSQL, schedule preview and workflow rendering. Reviewed phone, tablet and desktop layouts. No private workbook was imported or activated. R06, R07 and R09, workflow sign-off and production provisioning remain open.

## December 22 · 2.8 Corrected remittance and 2.9 financial authority

RP-1746 · A test 835 using an alternate element separator could combine two fields and still pass a comparison. Voids and all three replacement documents now preserve the parsed fields, including empty positions. Verified the valid alternative and malformed versions. Passed 480 tests, managed processing, Finance inbox with concurrent staging and audit download, and workflow rendering at phone, tablet and desktop widths. Replaying the two-line correction preserved the original and produced one staged chain. No external delivery or ledger movement.

RP-1802 · [R09](DECISIONS.md#financial-authority-and-deadlines--rp-1802--r09) remains open for Finance and the contract owner. Written permissions, limits, deadlines and posting evidence are still required. Carry this decision forward while reviewing schedule intake. Workflow approval and partner validation remain open.

## December 22 · 2.7 Finance evidence after decline

RP-1802 · Finance can inspect the signed entries, bank, 835 and posting used for a declined adjustment. The proposal remains read only after escalation. Changes to the evidence fingerprint reset the decision form. Verified 480 local tests and the Finance inbox with separate prior and current declines. Inspected 320, 768 and 1440 pixel layouts. Human approval, R09 authority and workflow acceptance remain open. No funds moved.

## December 22 · 2.6 Dispute ownership

RP-1802 · A new bank record previously removed an active Pricing dispute from the queue. The opening team now retains the dispute and sees the next team without its evidence. Closing without adjustment records the decision and sends the held claim to the next team atomically. A changed proposal cannot be authorized at handoff. No payment instruction is issued.

Local verification covered 480 tests, managed processing, Finance review, the dispute handoff and a simulated loss of access during save. Checked the task and workflow at 320, 768 and 1440 pixels. R09 ownership, contractual deadlines, approval of this workflow revision and partner validation remain open.

## December 22 · 2.4 and 2.5 Finance review

RP-1752 · The Finance queue distinguishes waiting for a bank outcome, confirming returned funds and obtaining missing bank evidence. The expanded task shows the reason for the hold. Local verification covered 480 tests, the Finance inbox and adjustment drill, and diagram rendering. Checked three scenarios and the diagram at 320, 768 and 1440 pixels.

RP-1751 · The managed drill also verified the unpaid void, failed offset rollback, repeated requests across revisions and a single staged test 835. No live reversal or delivery. External authority and workflow approval remain open.

## December 22 · 2.2 and 2.3 Unpaid replacements

RP-1736 · Verified the disabled and enabled frequency 7 comparison, stable line references, signed pricing, line additions and removals and separate confirmation. A malformed original code or modifier previously allowed a comparison on the strength of the replacement alone. Pricing now sees affected original controls and the check that failed, including removed lines. Both manual and assisted paths retain the hold and block comparison sign-off.

Local verification covered 480 tests, professional and institutional corrections, managed browser review and the revised schedule diagram. Verified phone, tablet and desktop layouts. Workflow approval remains open.

## December 22 · 2.1 Payer control conflicts across files

RP-1724 · Two separately configured archives could point the same control at different originals and offer an unpaid void. Managed processing now checks the original ID and form-specific payer control in both directions under the employer and group lock. Conflicts stay with Claims Review. Existing replacement pairs are retained. Historical controls absent from stored evidence still need archive verification.

The local suite passed 480 tests. Disposable database drills covered both mismatch directions, concurrent files, replay, immutable history, migration backfill, adjustment review and Finance controls. Checked the schedule diagram at 320, 768 and 1440 pixels. Migration is pending outside disposable databases. Diagram approval and partner sample validation remain open.

## December 22 · 1.8 Provider handoff and 1.9 coding ownership

RP-1743 · Operations shows Benefits the current roster task in the queue and on the claim. Claims receives the recheck after a verified match. A new referral requires fresh dates. Prior responses remain in history and duplicate checks. Payment remains held.

Local verification covered 480 tests, the manual role drill, the dated roster and audit drill, and the provider diagram. Reviewed the queue, new referral and diagram at 320, 768 and 1440 pixels. Diagram approval is outstanding.

RP-1801 · The [edit ownership proposal](DECISIONS.md#coding-ownership-proposal--rp-1801--december-21-2026) covers source corrections, internal rate mapping and post-payment disputes. Claims Operations still needs written HB and PB edit responsibilities, response codes, examples and escalation contacts under R08. Automatic denials and outbound correction requests remain disabled. Continue independent linkage checks while awaiting agreement.

## December 22 · 1.7 Revenue Integrity

RP-1801 · Pricing queue labels distinguish source correction from mapping follow-up and show elapsed time by line. A partial reply preserves the outstanding corrected 837 request. A later confirmation of original coding requires explicit review. Even after an updated schedule matches, opening a task rechecks the original archive. Verified changed and missing files, ordered reply history, separate closure, audited decisions and preserved holds. All 479 tests passed. Rebuilt the final label change and repeated managed and inbox browser tests. Reviewed three widths. Revised diagram awaits approval. R08 and R13 remain open for partner responsibilities, correction channel and deadlines.

## December 22 · 1.6 Specialist handoff

RP-1742 · Prevented duplicate investigation confirmations on unchanged findings after manual notes or team transfers. A separate Pricing return confirmation identifies the current eligible zero-payment finding in the UI and review CSV. The final return still requires explicit verification and preserves the hold. Verified 479 local tests, assisted and manual role drills, review export, specialist return and diagram rendering. Inspected the checkbox and diagram at phone, tablet and desktop widths. Revised review diagram awaits approval.

## December 22 · 1.4–1.5 Pricing guidance and manual parity

RP-1790 and RP-1739 · The selected task no longer returns advice after acceptance or decline by any employee. Only the inspecting employee who accepted sees the prepared request on return. No final confirmation carries over. The request survived an adapter interruption with one audited finding. Decline retained manual choices. Verified 479 local tests including adapter contracts, managed processing, independent manual replay, inbox and workflow rendering. Checked desktop, tablet and phone. The revised schedule gates diagram awaits approval. No live model or payment enabled.

## December 22 · 1.3 Pricing archive verification

RP-1790 · Opening a managed Pricing task verifies the original 837 against the current assignment and task. Missing or changed files block both review paths until retry. No automatic disposition. Checked access loss around the read, manual parity, recovery, inbox and workflow diagram at 1440, 768 and 320 pixels. All 479 local tests passed. Updated schedule gates diagram awaits revision approval. Partner acceptance remains open.

## December 22 · 9.1 Employee recovery

RP-1744 · E1. Managed processing and the three employee drills passed. Manifest 15 checks signed-out sessions independently of the dump and repeats the revocation lookup across worker restarts. Missing and extra sign-out records blocked recovery despite an updated dump checksum. Tested previous manifest versions 3–6 and 8–14 without granting the new status. Rollback to 4bc391b and redeployment preserved revocation, queue state and a single 835. All 479 checks passed. Inspected the recovery panel and diagram at 320, 768 and 1440 pixels. Diagram revision 1c3427ef awaits review.

9.2–9.5 remain deferred for authorized tenant registration, approved test identities and cutover authority. A backup cannot attest to subsequent revocations. Reconcile later sign-outs or invalidate old sessions before restoring access. No live Okta configuration changed. Continue the scope exit review with claim-specific evidence and manual parity. Confluence child version 338 includes a4232d4. Daily Jira updates await approval.

## December 22 · 8.9 Release evidence

RP-1755 · H2. The release review now retains the baseline and expected outcome for each scope item, checks each named gate and its assigned register risks, and rejects inconsistent workflow decisions. Tests challenged a substituted gate, reversed risk range, missing and unknown risks and a mismatched diagram approval. All 479 tests passed. The report always holds deployment. Partner certification, recovery targets, access approval and resulting main validation remain open.

## December 22 · 8.8 Demo regression

RP-1757 · H1. The parity check captured a pre-pricing snapshot while the Price claim request was still pending. The test now waits for the specific investigation, checks the stage and available action, and asserts zero submissions before confirmation and exactly one afterward. Two full comparisons passed for returns and TA1 and 999 rejections in both settlement orders. All 24 scenarios, phone widths 320, 390 and 430, and two-reviewer recovery passed. Operations pilot evidence passed both release modes with 14 baselines and 11 fault challenges each. Confluence version 337 includes 6cbf348.

## December 22 · 8.7 Interrupted decisions

RP-1743 · E2. Reproduced lost keyboard focus after a failed request and after retrying history. Refreshing unchanged history now returns to the draft evidence reference and requires confirmation again. Recorded actions advance without another POST. Retrying history returns to the case heading. All 477 tests, the service browser drill and the 22-diagram library passed. Inspected the draft and service diagram on desktop, tablet and phone. Service clock revision 2ea68e66 awaits approval. Confluence child version 336 includes ce8bf31. Daily Jira updates await approval.

## December 22 · 8.6 Employee isolation

RP-1720 · A1. Switching employees while evidence loaded returned 401 but saved an acknowledgment. The API now rechecks the browser session inside the transaction for actions and posting export preparation. Revocation rolls back staged writes. Operations, mixed files, 42 claims with 48 competing attempts and zero dead jobs, service monitoring and posting browser drills passed. All 477 tests passed. Updated the workflow reader test to assert the employee check. All 22 diagrams rendered at three widths. Service clock 50ad7196 and posting 02644f1c await approval. Confluence version 335 includes a51aef4. Daily Jira notes await approval.

## December 22 · 8.5 Incident recovery

RP-1755 · H2. A changed replay schedule survived restore with the original service signature. Both incident paths now verify pricing against the saved references. Restore drills rejected changed totals, altered schedules, missing reservation events and duplicate closure. Rollback to worker 4bc391b and redeployment preserved the queue and one 835. Restore, handoff, 477 tests and 15 CI selection tests passed locally. Production recovery targets and sign-off remain open. Confluence child version 334 includes fea97c5. Daily Jira notes await approval.

## December 22 · 8.4 Monitoring

RP-1755 · H2. Finance verifies the original reservation before closing a shortfall. Engineering checks a linked replay against the held original and its archive. The trusted pilot adapter requires an explicit employee and source binding. A different employee with the same role cannot read or change the incident. Live alerts remain off.

477 checks and 22 workflow diagrams passed locally. Browser drills covered funding, dead letters, monitor access and posting. Desktop and phone layouts inspected. Service clock revision 4dc4d15e awaits approval.

## December 22 · 8.3 Worker reliability

RP-1721 · A2. Reproduced a completion without the required lease. Job callbacks now pin both identifiers before writing. Pricing checks receipt, transaction, claim reference and queued version. A notification confirmation records one audit event without lifting the hold. No external alert was sent.

Verified 477 tests, 22 diagrams and 11 integration tests on a fresh temporary PostgreSQL cluster. The pricing drill covered missing identifiers, wrong job keys, lease replacement, preserved duplicate holds and competing confirmations. Inspected desktop and phone audit history. Concurrent workers recovered once, 52 queued documents published once each, 104 files survived restart without replacement and receipt restart passed. Intake diagram b9f3490e awaits approval. #246 passed on retry including the previously failed browser assertion. #251 passed. Main 4f6538a still needs the fix merged. #252 and #253 pending.

## December 22 · 8.1–8.2 Queue ownership and deadlines

RP-1804 · E2. Reproduced an immediate transfer back before acknowledgment. New handoffs require the receiving team to sign before transferring again. Earlier transfers remain replayable. Waiting, deadlines and overdue escalation survive reassignment. Posting review remains restricted to Finance. The Operations service panel identifies the incoming handoff and whether waiting pauses the clock.

Verified 477 tests, 22 diagrams, concurrent acknowledgment, role revocation, lost response, signed transfer, closure and Demo isolation. Reviewed 320, 768 and 1440 px layouts. Service clock diagram 25c079a2 pending approval. Role assignments, targets and calendars remain pilot inputs under R13. Worker baseline verified concurrent intake and 835 rollback, 52 deliveries once and recovery of 104 existing files without replacement.

PR #250 passed. Main 4f6538a failed run 51175066145 waiting for the old funding label. PR #246 contains the corrected assertion and is retrying after a package lock. PRs #251 and #252 are pending.

## December 22 · 7.5–7.7 Audit and reporting agreement

RP-1721 · A2. Finance can reconstruct the recorded comparison, independent authorization and three staged 835 documents. Historical employer policy checks and current permissions gate export. Tested both supplement and remittance-only paths, revocation, employer isolation and blocked retries. Review drill verified employee decisions, decline, reopening, stale evidence and competing confirmations. Verified 476 tests and 22 diagrams. Schedule gates cd05b13f pending approval.

RP-1756 · H2. Reporting agreement remains open under R14. No external delivery, financial action or release approval. #251 (30b3c2e) awaits hosted checks. #246 hit an Ubuntu package lock on setup and a failed-job retry is running. #244 contains the installation fix and awaits merge.

## December 22 · 7.3–7.4 Reporting

RP-1756 · H2. Employer summaries separate plan liability without payment from returns. Site exports count missing benchmarks and withhold incomplete savings. Invalid service line counts and malformed duplicate benchmarks block reports. Direct CSV requests cannot add a recipient, purpose, person or second group.

Verified 476 tests, 22 diagrams and isolated report downloads including revoked access. Reviewed 320 and 1440 px layouts. Reporting diagram 74550be3 awaits approval. Synthetic previews only. Recipient agreements, savings definitions, live data and external delivery remain open. PR #249 passed CI. PRs #246 and #250 pending at last check.

## December 22 · 7.1 Queue ownership and 7.2 Financial reporting

RP-1743 · E2 and RP-1752 · G3. Reproduced an overdue Benefits claim disappearing from the assigned team during an acknowledgment conflict. Retained the review clock and owner separately from the Operations task. Missing first events now label the run start estimate. Finance can inspect payments and adjustments above and below expected amounts separately even when they cancel in the net. Unlinked services withhold these differences. Bank outstanding stays separate.

Verified 476 tests, 22 diagrams, queue drill, ledger restore and posting follow-up, including equal opposite HB and PB differences and missing evidence. Inspected desktop and mobile layouts. Reporting diagram e332f33a awaits approval. Independent Epic evidence, recipients, production timing and financial authority remain open.

## December 22 · 6.6 EDI field checks and 6.7–6.8 certification rehearsal

RP-1724 · B2 and RP-1805 · H1, F3. The explorer identifies locally required and optional positions, missing values and draft identifier differences. Unclassified usage stays open for guide review. Certification shows the saved file and reply transports separately and flags mixed transports for confirmation. The updated diagram awaits approval.

Local checks passed 476 tests and 22 diagrams. Reviewed desktop and mobile explorer and certification layouts. Verified mixed receipts, archived fields and draft comparison. Both 837P and 837I completed synthetic loopback HTTP and SFTP exercises with 14 scenarios, restored acknowledgments, one 835 per successful exchange, mock bank timeout, reconciliation and return.

External 6.7 and 6.8 remain open under R10 and R11. Obtain partner contacts, enrollment, guides, paired examples, test dates and criteria. Record written results for each format independently. No partner exchange, live payment, Epic posting or acceptance was inferred.

## December 22 · 6.4 File lifecycle and 6.5 Intake and acknowledgments

RP-1725 · B3 and RP-1726 · B4. A managed worker restart now checks private quarantine records for the receipt, ordinal, digest and active revision before reprocessing. Professional and outpatient tests reproduce changed metadata after a hold and block damaged journal entries. Temporary failures retry independently. The intake diagram awaits revision approval.

Local validation passed 475 tests and 22 diagrams. The acknowledgment drill rejected 63 faults including swapped receipt references across TA1, 999 and 277CA. The mixed receipt browser drill verified original and duplicate files, mobile detail, separate holds and no postings. Synthetic responses only. FinThrive ownership, deadlines, control conventions and external certification remain open.

## December 22 · 6.2 Partner profiles and 6.3 Connector administration

RP-1723 · B1 and RP-1728 · B3. Verified archived test transactions against the exact profile, format, environment and settings revision. A reply or archive path change during inspection now blocks the result. Repeated settings values at a new revision require a fresh inspection. The browser checks the draft checksum as well as request, flow and revision before presenting offline results. No credential lookup or partner traffic.

474 tests, mobile template and connector checks, isolated 837P, 837I and 835 comparisons and workflow rendering passed. The enrollment and replay drills also passed. Reviewed PRs #237–240 on main. Hosted merge runs remain open. PR #246 handles delayed conflict guidance independently. External configuration, partner acceptance and diagram approvals are pending.

## December 22 · 6.1 Employer setup

RP-1733 · C2. Added optional professional and hospital outpatient comparison checks for the required site across date windows. A network change, disabled comparison or excluded form surfaces on the affected dates. Rejected invalid calendar dates and fixed the enrollment preview for routes with comparison settings. The preview grants no authorization.

474 workspace tests passed. Verified the setup card at 1280 and 375 pixels, phone layout checks at 320, 390 and 430 pixels, Operations, reporting, workflow rendering and prior claim integrity. The prior claim test now checks the mismatch reason and assigned Operations task. PRs #239, #241 and #242 passed. PR #244 addresses a Chromium installer retry on main. Certification, production activation and diagram approval remain pending.

## December 22 · 5.9 Financial close and 5.10 Finance decisions

RP-1752 · G3 and RP-1750 · G1. Two reconciled claims may share an independent report. Reject a source used as a line event in either order, and reject other claims, remittances or bank references in this batch as posting identifiers. The funded test traced two payouts, posting differences, one return and restore. No automatic recovery. Finance authority, payee mapping, HB and PB grouping, bank method, zero-pay handling, 835 timing and Epic acceptance remain open in DECISIONS.

472 local tests passed. Verified posting and prior revisions in the browser and rendered the workflow catalog at phone, tablet and desktop widths. PRs #238 and #240 passed. The mobile regression on #239 is being rechecked. PR #241 waits for dialog transitions. PR #242 covers remittance proof. Diagram approval pending.

## December 22 · 5.7 Epic crosswalk and 5.8 Posting exceptions

RP-1803 · F3 and H1. Compare the independently reported service, date, units, modifiers and applicable revenue against the archived test remittance. Keep observed cents separate when service evidence is missing or conflicts. Verify identity on both sides of a linked reversal. The HB and PB tests covered matching, partial, zero, overpaid, unmatched, missing and reversed observations. Epic confirmation and diagram approvals remain open.

## December 22 · 5.6 Release and delivery

RP-1747 · F2. After pickup and loss of the trace index, a conflicting legacy approval allowed the same payment to be published under another control. Reject duplicate fields, compare indexed proof and verify legacy trace and control against the archived 835. Both source forms passed retry, late response, rejection, pickup and conflict tests. Live delivery and partner acceptance remain disabled.

## December 22 · 5.5 Remittance generation

RP-1746 · F1. Both synthetic claim forms dropped service modifiers from the generated 835. Preserve the ordered components and compare them to the authorized allocation before creating bytes. Reject changed or ambiguous services and route them to Pricing. No unapproved liability or payment instruction enabled.

472 tests passed. Verified both forms through local delivery, the workflow catalog at three widths and the multi-line browser drill. Remittance diagram approval pending.

## December 22 · 5.4 Ledger and settlement

RP-1751 · G2. A disputed replenishment audit still exposed the full balance. The funding view now checks the source, batch flag, prior shortfall and Finance audit before displaying or using any balances. A disagreement holds the account, including sibling claims. Existing journal rows remain unchanged. Apply migration 20261222000100_funding_evidence with the tested branch before exercising local balances.

470 local tests, 15 CI selection tests, 11 database tests and three local PostgreSQL tests passed. Verified initial and replenished runs, disputed source rollback, restored payment and return history, legacy reconstruction, posting exceptions and workflow diagrams. Tested on isolated databases. Persistent sandbox has earlier pending migrations. PR #237 passed. Revision approval pending.

## December 22 · 5.3 Bank connector

RP-1750 · G1. A conflicting status with a repeated key could reach authorization. Mixed 837 fixtures and loopback replies now share the original token check. Reject repeated keys and non-integer cent tokens before lookup, authorization or acceptance. Finance retains the original reference. No live access or release enabled.

470 tests passed. The dispatch drill recovered three claims with three submissions and three remittances across interruption and concurrent attempts. Settlement and return conflicts, mixed 837 intake and responsive workflow checks passed. Funding diagram approval pending. PR #236 passed on its head.

## December 22 · 5.2 Payment runs

RP-1750 · G1. Finance can record a batch shortfall, replenish the empty synthetic account and separately confirm reservation in Payments. A disputed member rolls the whole request back. Each hold shares an audit reference. Neither guidance nor a delayed shortfall confirmation can reserve the funds. The single local account stays isolated from multi-account comparisons. Production enrollment and financial authority remain open.

468 tests and 14 CI selection checks passed. Verified the $525 two-claim hold, $5,000 test replenishment and $4,475 remaining after reservation. Reviewed desktop and phone layouts. Employee separation, registered reports and the workflow catalog passed. Funding diagram approval pending. PRs #234 and #235 passed.

## December 22 · 5.1 Funding and payees

RP-1750 · G1. The local run separates WakeMed funding, Rezilient administration and the fictional recipient. Two different payees could pass comparison with incompatible directory revisions for one site. Require one revision per scoped directory across mappings and accounts, preserving independent sites. Finance refreshes the source before either manual or assisted comparison. No payment enabled.

468 tests passed. The isolated enrollment drill covered independent approval, concurrent updates, stale evidence, revocation and immutable history. Funding diagram rendered at three widths with restricted roles denied. Revision approval and live enrollment remain open.

## December 22 · 4.10 Finalization and 4.11 decision review

RP-1740 · D5. A positive sibling previously masked a zero service in schedule comparisons. Hold the claim for zero-payment review in both assisted and manual paths. Preserve line amounts, exclude held comparisons from savings and reject a positive 835 with a zero line even if the approval agrees. No change to authorized zero dispositions. Pricing diagram updated, revision approval pending.

RP-1731 · C2. Rechecked the existing [decision table](DECISIONS.md) and risks R06 and R15. Ownership, MPI authority, roster source, covered populations and services, and member liability remain open. No live authority inferred.

468 local tests passed. Mixed dependent proof verified independent amounts and isolation. The multi-line 835 browser drill and workflow catalog passed. PRs #232 and #233 passed on their heads. Acceptance and merges remain pending.

## December 22 · 4.9 Benefit design

RP-1737 · D2. Compare individual and family closing credits after corrections, late events or reversals even when the family total or amounts due stay unchanged. Verified 467 tests, the Operations benefits browser sequence, responsive diagrams and 390px and 1440px captures. These isolated examples cannot set real plan terms or member liability. PR #234 at 656a391 awaits CI.

## December 22 · 4.8 Zero-pay resolution

RP-1738 · D3. A changed original schedule could start a linked comparison. Revalidate the original zero price, schedule, eligibility, intake responses, bank evidence and disputed entry before comparing corrected terms. A stale attempt created no run. Verified 465 tests, 11 database checks, supporting evidence and diagrams. The first plan browser timed out on queue navigation during a concurrent web build. Two isolated runs passed without timeout changes. PR #230 passed CI. PR #233 at ca2dc4b awaits CI.

## December 22 · 4.7 Duplicate prevention

RP-1727 · B5. A conflicting patient, subscriber or relationship could be rejected as an exact duplicate. Changed evidence now requires review. Subsequent exact replays preserve the matching encounter. No party values are added to decision output. Verified all 465 tests, three local worker exercises, mixed receipts, 42 acknowledgment faults and responsive diagrams. PR #229 passed CI. PR #232 at 72c53c8 awaits CI.

## December 22 · 4.6 Professional and facility pricing

RP-1736 · D2. Exact prices previously bypassed covering ranges. Hold the entire comparison for Pricing until the method and precedence are supported. No inferred rate, release or change in policy. Verified both forms, both range boundaries, unrelated codes, original and replacement processing. All 464 local tests, schedule scope, inbox and responsive diagrams passed. Main retry 51147016381 passed. PR #231 at 28b79d8 awaits CI.

## December 22 · 4.5 Payee matching

RP-1735 · D1. An 837 pay-to address previously left a matching billing pair available for enrollment. Finance now sees a hold with no mapping or enrollment actions. Verified both forms, sibling isolation, rejected writes, signed enrollment and the unchanged missing-mapping route. Local suite, 55 submission checks, workflow diagrams and both provider browser variants passed. Reviewed the 390px and 1440px Finance captures. R01–R05 remain open. PR #227 passed CI. PR #230 at 030339a awaits CI.

## December 22 · 4.4 Provider participation

RP-1731 · C2. A misplaced rendering override could be accepted before the service. These 837P and 837I examples now stop for source verification. All 462 tests, managed processing, provider browser review and responsive diagrams passed. Verified dated role corrections, concurrent sign-off, audit and separate Pricing tasks. PR #219 passed on retry. PR #229 at 018c506 awaits CI.

## December 22 · 4.3 Eligibility

RP-1735 · D1. Reproduced an unrelated stale roster check redirecting a referral. Require one check per submitted service line before either a reviewer proposal or specialist finding. Inconsistent evidence stays manual. Verified coverage gaps, overlap and cutoff boundaries in the local suite. All 461 tests, investigation drill and responsive diagrams passed. PR #226 passed hosted validation. PR #228 at f3b6708 awaits CI.

## December 22 · 4.2 Mixed batches

RP-1733 · B2. Reproduced a missing encounter aborting a mixed preview. Invalid identity assignments now stay with Benefits and incomplete sites with Pricing. The other claims retain identical routes. Directory and archive failures still stop the preview. All 460 local tests, dependent comparisons, mixed receipt drill and responsive workflow diagrams passed. PR #227 at 7925008 awaits CI.

## December 22 · 4.1 Patient registry

RP-1732 · C2. Compared the complete synthetic batch against the known archive before indexing. A changed visit for the same dependent now fails without partial identity or audit writes. Any age includes flagged claims even when the event clock runs ahead. The local suite, database integration, patient links, mixed receipt browser, dependent routing and responsive diagram checks passed. PR #225 at a07ca57 passed CI. Acceptance and MPI ownership remain open.

## December 22 · 3.8 Historical correction and 3.9 contract decisions

RP-1788 · D3. Verified references retain the specific published plan revision when an amendment supersedes it. Claim history labels claim and plan revisions separately. Reviewed 390px and 1440px captures. The full local suite, database checks, rule and manager drills, rollback history and 22 responsive diagrams passed. Previous PR #224 at 6ab31e4 awaits CI.

RP-1730 · C1. Rechecked the [contract evidence matrix](DECISIONS.md#contract-evidence). R06, R07 and R09 remain open for signed rates, methods, date precedence, rounding, bundling, overrides and publication authority. Keep those gates disabled. Lane 3 remains pending human and external acceptance. Continue independent registry checks.

## December 22 · 3.7 Activation and reassessment

RP-1788 · D5. Reproduced a stale queue item after a modifier changed. New comparison findings bind the recorded service, line pricing, roster, eligibility and schedule. A modifier or schedule change withholds the affected finding and retains the original decision. Verified restoration and unrelated holds. The full local suite, 11 database tests, independent approval and plan manager drills and responsive diagrams passed. PR #223 at 9c78afd awaits CI. The failed database step on #221 passed on 9057392. Production approval remains open.

## December 22 · 3.6 Independent approval

RP-1788 · E1. A separate employee who recorded evidence could previously decide the shared proposal. The same independence check now covers recording, verification, linking and proposal authorship for publishing, rejection, requests for edits and audit retrieval. The regression reproduced before the fix. All 460 tests, 11 database checks, independent approval and plan manager drills and 22 responsive diagrams passed. Approval authority remains open. PR #221 at 9057392 restored dated line guidance after an integration failure. Main e87a0c8 passed. PR #222 carries six earlier branch merges toward main.

## December 22 · 3.5 Impact preview

RP-1788 · D2. Preview withholds unbalanced service amounts and identifies missing pricing before a recheck. The linked and unlinked drills verified unknown before and after amounts, stale decisions and unchanged financial history. Plan manager, independent approval and 22 responsive diagrams passed. Sign-off remains open. Previous PR #220 at c4f180e awaits CI. The full #207 merge retry passed on attempt two, completing merge validation for #205–208. The preventive fix in #213 passed and awaits merge.

## December 22 · 3.4 Rule authoring

RP-1787 · C1. PR #220 at 032ba23. Reproduced an old claim link becoming eligible to propose a shared rule after an amendment. Existing links now remain claim evidence. Confirmed the newer lookup, original audit reference, rejected direct submission and unchanged hold. All 460 tests and 22 responsive diagrams passed. One local navigation timeout during a concurrent asset build. The sequential rule, manager and independent approval drills passed without changing timeouts. Sign-off remains open. Previous PR #219 at 7e80131 awaits CI. PRs through #217 passed.

## December 22 · 3.3 Written clarification

RP-1738 · D3. Claims Review and Benefits must record the responding authority for a written finding of no governing rule. Existing history remains readable. A direct store test exposed missing validation and passed after the fix. The plan drill covered both owners, confirmation, audit CSV, withdrawal, clarification and continued hold. Reviewed phone and desktop captures. The contract suite passed with 69 tests including legacy records. All 22 diagrams rendered. Sign-off remains open. Previous PR #218 at eb81e52 awaits CI. Merge runs for #205, #206 and #208 passed.

## December 22 · 3.2 Plan resolution

RP-1787 · C2. The shared resolver withholds competing top revisions in either order and excludes proposals after the cutoff. A later unique correction can be selected for the same interval. All 459 tests, plan manager browser checks, independent approval and scoped recheck drills passed. All 22 diagrams rendered on phone, tablet and desktop. Revision approval remains open. Previous PR #217 at 21d75bb awaits CI. The #208 merge passed and the #207 retry passed the provider step.

## December 22 · 3.1 Schedule intake

Reproduced an invalid numeric procedure code being truncated into a valid-looking identifier. Rejected fractional, negative and oversized numeric identifiers. Verified leading zeros, both sides of duplicate keys, negative rates and invalid modifiers on generated workbooks. Staging stays private and inactive. The separate signed proposal and PostgreSQL replay drill passed. All 13 CI selection tests and 22 workflow diagrams passed locally. The workbook check runs separately for workbook-only changes. A workflow change still runs broad checks.

[PR #216](https://github.com/Rezilient-Health/rez-claims/pull/216) at c1d1e7a is recorded in integration log v295. [Main be6b33d](https://github.com/Rezilient-Health/rez-claims/actions/runs/51138810844) passed. PRs #209 through #213 passed. Daily Jira review and external sign-off remain open.

## December 22 · 2.8 Corrected remittance and 2.9 authority

Reproduced an audit rejection when a remittance-only correction reported the settled bank amount and the replacement schedule priced a different amount. The verifier and exporter now share the same rule. Tested incorrect and correct subsequent amounts, actual reversal linkage, concurrent staging and the exported three amounts in disposable PostgreSQL. Passed 457 tests, schedule inbox, all 22 diagrams and restricted-role checks.

[Financial authority and deadlines](DECISIONS.md#financial-authority-and-deadlines--rp-1802--r09) remain open. Require written decisions and reconciled posting before any release. The test correction does not resolve any separate pricing difference. Continue independent schedule work. [PR #215](https://github.com/Rezilient-Health/rez-claims/pull/215) at 38b5189 is logged in Confluence v294. Daily Jira review pending.

## December 22 · 2.7 Underpayment and overpayment

A later submission referencing an original with an independent adjustment authorization goes to Finance verification. The new task offers no second settlement, offset or staged 835. Replayed the void and verified the original authorized replacement and its single decision. Database build, 457 tests, managed processing, schedule inbox and workflow rendering passed. Actual authority remains open under R09.

[PR #214](https://github.com/Rezilient-Health/rez-claims/pull/214) at 52a0ef6 records dispute routing. PRs #209, #210, #211 and #213 passed hosted verification. Integration log v293 covers these changes. Daily Jira review pending.

## December 22 · 2.6 Dispute case

Finance can escalate once after declining an adjustment when there was no previous escalation. Verified closure by another Finance reviewer, blocked repeat escalation and self-closure, recorded all five events and retained the payment hold. Build, 457 tests, schedule inbox, workflow rendering and visual checks from 320 to 1440 pixels passed. Authority remains subject to R09.

[PR #212](https://github.com/Rezilient-Health/rez-claims/pull/212) at c8b2fc1 covers void history. [PR #213](https://github.com/Rezilient-Health/rez-claims/pull/213) at 3530cb4 independently checks layout and evidence confirmation after resizing. Three local provider drills and [hosted CI](https://github.com/Rezilient-Health/rez-claims/actions/runs/51140914988) passed. The #207 main retry is separate. Integration log v292 includes both PRs. Daily Jira review pending.

## December 22 · 2.5 Voids and reversals

The worker locks the scoped original before checking prior voids and offsets. A different receipt or assignment after one of these actions requires Finance verification. Tested reclassifying the same original in both directions, replay after restart and restoring evidence. Original actions remain recorded. No second offset, void or staged response. Database build, 457 tests, managed processing and workflow rendering passed. Revision approval remains pending.

[PR #211](https://github.com/Rezilient-Health/rez-claims/pull/211) at b9dc2f7 recorded on the integration page v290. The [#207 merge check](https://github.com/Rezilient-Health/rez-claims/actions/runs/51138749439) timed out waiting for the provider request button after resize. Verify the current main run and provider interaction separately.

## December 22 · 2.4 Prior financial exposure

Checked pending and returned originals across both forms and both correction frequencies. Missing source evidence, unclear 835s, unexpected payments and conflicting bank details remain on hold with Finance. Matched pending and returned payments keep separate review paths. Build, 457 tests, managed processing and diagram rendering passed. No live action or approval.

PRs #205–208 merged after the preceding checkpoint. Merge checks pending at this checkpoint. PR #209 passed and [#210](https://github.com/Rezilient-Health/rez-claims/pull/210) at c645452 now targets main. Integration log v289 includes both PRs. Daily Jira review pending.

## December 22 · 2.2–2.3 Unpaid replacements

Verified CI for open PRs [205](https://github.com/Rezilient-Health/rez-claims/actions/runs/51132137694), [206](https://github.com/Rezilient-Health/rez-claims/actions/runs/51132945914), [207](https://github.com/Rezilient-Health/rez-claims/actions/runs/51134041401) and [208](https://github.com/Rezilient-Health/rez-claims/actions/runs/51135155250). Main f11cd1a passed separately.

Pricing can see changed fields and check unit rates against corrected quantities. Removed lines carry no new allowance. Confirming a comparison requires an explicit finding on this revision and leaves payment held. Changing the finding clears confirmation. Managed PostgreSQL and browser checks passed, including five widths from 320 to 1440 pixels. All 22 diagrams rendered. Revision approval remains open. An intermittent payment export test failed during the first run. The build, coverage and 457 tests passed on rerun. [PR #209](https://github.com/Rezilient-Health/rez-claims/pull/209) isolates the test timing fix at b410819. Daily Jira review pending.

## December 22 · 2.1 Original linkage across revisions

A worker restart previously accepted a different original for the same receipt and ordinal after rejecting stale actions. The managed worker now compares recorded original IDs across revisions and routes conflicts to Claims Review. Verified the unpaid replacement, unpaid void and settled void on disposable PostgreSQL, including repeated reprocessing, restoration and denial of stale commands. Scope is one receipt and ordinal. Earlier evidence that never recorded an original ID cannot establish an original retroactively. Keep cross-archive identity and partner confirmation open.

## December 22 · 2.1 Original linkage and 1.9 decision

The parser previously discarded extra CLM05 values after the frequency. A conflicting value now routes the claim to source verification without schedule comparison or a correction link. Tested original, replacement and void headers on both forms. Replayed 40 generated interchanges and verified role, concurrency, audit and restart behavior. The updated diagram awaits approval.

[Queue review](https://github.com/Rezilient-Health/rez-claims/pull/205) and [conflict guidance](https://github.com/Rezilient-Health/rez-claims/pull/206) are separate reviews. [Queue CI](https://github.com/Rezilient-Health/rez-claims/actions/runs/51132137694) passed at d3688ef. R08 remains open. Confirm the existing coding matrix with WakeMed and FinThrive before enabling external correction channels or denial rules.

### Current handoff

| Field | Current value |
| --- | --- |
| Previous item | B2 835 discrepancy review · PR #450 |
| Current item | H2 Feed receipt conflicts · RP-1755 |
| Current status | Local tests and browser checks passed · awaiting review |
| Owner / contributor | Claims engineering |
| Branch / base | work/rp-1755-feed-receipt-reuse / 7de87fab |
| Scope / paths | H2 · Verify receipt assignment and preserve closure history |
| Next concrete step | Verify receipt ownership across expected deliveries before closure. |
| Next item in phase | 8.9 Main validation and release decisions · RP-1755 |
| Next queued package | 9.2 Registration · RP-1744 · deferred |
| Blockers | See [external inputs](#external-inputs). Q1 and Q3 resolved locally. Q2 and Q4 remain open. |
| Verification | 582 workspace tests passed. All 22 workflow revisions await approval. See [CI scope and timings](CI.md) for validation selection. Track hosted results separately. |
| Risks / limits | Generated fixtures only. No partner X12, authenticated production users or real funds. |

## December 22 · 1.8 Conflict guidance · RP-1743

Following [team queue verification](https://github.com/Rezilient-Health/rez-claims/pull/205), work/rp-1743-conflict-guidance independently targets f11cd1a. A rejected write mounted two competing alerts. Confirmed one focused warning for roster, acknowledgment and pricing conflicts after the fix. The reason persists after closing the drawer. Verified 455 tests on this branch, the registered-report browser drill and the warning at 320, 390, 430 and 1440 pixels. Check hosted results before attributing the earlier timeouts to this defect. No permission or decision changed.

Next is 1.9 coding ownership. The existing [proposal](DECISIONS.md#coding-ownership-proposal--rp-1801--december-21-2026) requires external sign-off. Continue independent verification of 2.1 payer control matching while ownership remains open.

## December 22 · 1.7 Revenue Integrity

Schedule decisions recheck employee access inside the transaction. The interrupted activation drill previously returned unauthorized while saving a revision and audit entry. Activation, inspection, coding requests, replies, closures and the Benefits handoff now roll back under lost access in disposable PostgreSQL. Both correction routes passed, including revised mapping revalidation. All 455 tests and diagram checks passed. The updated schedule diagram awaits approval. Partner coding ownership remains open.

## December 22 · 1.6 Specialist handoff

Benefits can return to an unsaved note or explicitly discard it before checking the plan. Neither choice submits a request or records a return. Review confirmation resets before switching tasks. All 455 tests, the two internal plan request paths, specialist return, role testing with assistance disabled and diagram rendering passed locally. The review workflow revision awaits approval.

## December 22 · 1.5 Manual parity

Continue manual review opens the form for the current claim revision without changing the saved assistance preference. A missing confirmation response triggers one read of the current audit record and never resubmits the decision. The phone and desktop walkthroughs covered referral to Benefits and Pricing, an unsaved review, a saved decline with a lost response, and a zero-pay hold. All 455 tests and the workflow library checks passed. The revised review diagram awaits approval.

## December 22 · 1.4 AI instructions and adapters

The comparison session binds each affected line to its service date, employee and role. It rechecks access after evidence retrieval and when returning results. The adapter receives controlled instructions without the session key. All 455 checks and the browser roster drill passed, including dated responses, concurrent submission and return on hold. Live analysis remains disabled.

## December 22 · 1.3 Evidence retrieval

RP-1790 · Reproduced a signed review committing after revocation and two plan findings persisting after an unauthorized response. Local claim decisions now revalidate the employee session before commit. Plan Manager rechecks both the session and independent decision grant. Verified interrupted approvals, review sign-off, declines, referrals, specialist notes, manual returns, plan publication and rejection. All 452 checks, signed employee sessions, plan review and investigation drills passed. Reviewed both workflow diagrams at mobile and desktop widths. Revisions await approval. Hosted checks through #196 passed.

## December 22 · 9.1 Internal access foundation

RP-1744 · Reproduced an admin reference import completing after persistent sign-out. Revalidate employee access before commit. Sign-out and employer grant changes rolled back both writes. An authorized retry retained one draft with the correct admin attribution. Verified all five sign-outs, mixed receipts, isolated employee browser checks and the pricing diagram at three widths. All 452 checks passed. Live Okta stays last and disabled. Hosted checks passed through #195. The next pass follows the remaining claim evidence gaps.

## December 22 · 8.9 Launch evidence

RP-1755 · The offline release review identifies the exact commit, all eight unresolved gates, 15 risk records, 24 packages, 77 scope mappings and current diagram revisions. Tests reject incomplete records and keep deployment on hold even with matching diagram decisions. Recovery notes include manifest 14. External approvals, targets and partner certification remain open.

## December 22 · 8.8 Demo and regression

RP-1757 · Matched manual and assisted walkthroughs for TA1 and 999 rejection with settlement before and after Operations review. Changing settlement state or reloading invalidated an unchecked or unsaved attestation. Each of eight rejection runs retained one simulated $1,060 payment, one 835, one review and a pending correction. The prior unpaid return and all earlier audits remained unchanged. No Operations API calls. Local browser checks passed. Correction instructions still require FinThrive.

## December 22 · 8.7 UI and accessibility

Reproduced lost focus after jumping from a service line to its claim and a hidden return button after resizing. The segment list now takes one Tab stop. Arrow keys, Home and End move between matches, Enter focuses the matching field and closing the analysis restores the original control. Verified original and duplicate 837 receipts at 320, 390, 430, 768 and 1440 pixels. Inspected phone, tablet and desktop layouts. The template and all 24 Demo scenarios passed, including 835 evidence and trace navigation. No decision or approval changes.

## December 22 · 8.6 Performance and isolation

Reproduced a delayed site confirmation committing despite a signed-out response. Site changes, specialist requests and replies now check authorization inside the transaction. Database lock tests verify rollback of both the record and audit event on sign-out or a new workspace. All 450 tests, mixed-file browser checks and the 42-claim contention drill passed with no dead jobs. Inspected the updated intake diagram on mobile and desktop. Approval remains open.

## December 22 · 8.5 Disaster recovery

Manifest 14 verifies dead letters and control counters across migration and two worker starts. Altered counters, missing failures and premature acknowledgments were rejected even with a matching dump checksum. Rollback from the candidate to worker 685b483 and redeployment passed on synthetic data. All 450 tests, handoff, phone and desktop recovery status and diagram checks passed. Hosted checks passed through #193. Recovery objectives and workflow approval remain open.

## December 22 · 8.3–8.4 Worker recovery and monitoring

Reproduced a lost duplicate hold after pricing exhaustion and a stopped batch after a lease replacement. Earlier holds survive retries and stale workers leave replacement leases intact. Service follow-up shows job status, attempts and failure evidence. Local verification passed for 450 tests, lease replacement, technical and duplicate hold audit, stale commands, concurrent 835 recovery, queue precision and mobile and desktop diagrams. Hosted checks passed through #190. Revised diagrams await approval.

## December 22 · 8.1–8.2 Queue ownership and service clocks

Operations now separates primary, backup and closed cases. Transfers name the receiving team and require fresh acknowledgment without resetting the clock. A regression reproduced stale writes after recovery and now verifies rejection. All 450 tests passed. Two-employer isolation, service handoff, 52 delayed deliveries, 104 existing files, posting recovery and responsive workflow checks passed locally. The revised diagram, staffing and calendars await approval. Hosted checks passed on #188 after retry and on #189. Main verification awaits merge.

## December 22 · 7.5–7.6 Claim audit and export

Review and claim history exports now distinguish plan, roster and supporting evidence outcomes, retaining confirmed returns. The browser verifies claim, receipt, row count and linked confirmations before download. All 450 local tests passed. Roster, dispute, investigation and specialist drills passed, including rejection of wrong-claim and truncated files. Reviewed desktop and mobile export and workflow views. Diagram approval and the 7.7 reporting agreement remain open.

## December 22 · 7.3–7.4 Employer, carrier and stop-loss reporting

Registered group and site downloads compare CSV content to the verified plan selection. The audience preview hides cached details during revalidation. Aggregate counts must be possible across sites. Sample savings stay outside registered downloads and no external delivery is enabled. R14 and the reporting diagram revision remain open.

## December 22 · 7.2 Financial reporting

Daily payment follow-up separates funding shortfalls, ledger holds and failed 835 delivery or response from ordinary waits. One approved claim can have concurrent exception reasons. The total counts it once. Independent posting evidence remains necessary. Reporting diagram c85a45c7e4 awaits review.

## December 22 · 7.1 Operations reporting

Queue aging shows time since the handoff back to Claims Review separately from total review time. Notes preserve both clocks. Missing handoff timing shows as unknown. The browser drill checked the transfer, return and note at phone and desktop widths. Reporting diagram bd48c8ac55 awaits approval.

## December 22 · 6.7 Certification preparation

Certification now shows separate progress by direction and settings revision. Failed scenarios come first. A written reply requires explicit scenario selection for a retest. The 6.8 partner sign-off remains open under RP-1805, R10 and R11. No external test or exchange was authorized.

## December 22 · 6.6 EDI inspection

The test explorer shows envelope comparison results. Navigation ties each selected segment to its enclosing transaction, claim and service by position. Structural errors withhold inferred links while keeping readable segments available.

The template and mixed receipt browser drills passed. At 320 pixels the selected context now stays above the translated fields. The browser check verifies this placement at 320, 768 and 1440 pixels.

## December 22 · Intake retry verification

The exchange drill exposed a lost revision after a transport failure. The regression test failed before the fix and passed afterward. The two local exchange orders passed over HTTPS and SFTP, including reply rejection and restore. Partial reads still require a new observation.

## December 22 · 6.5 Acknowledgment ownership and windows

Admin can draft separate TA1, 999 and 277CA issuers and timing, review missing details by direction and download the effective windows. External assignments require written confirmation. No replies are activated.

## December 22 · 6.4 Stable file intake

Unversioned files are rechecked by content, including same-size replacements with unchanged timestamps. Short reads flag transport failure while unrelated receipts can proceed. Duplicate or malformed listings fail before archive writes.

## December 22 · 6.3 Offline route verification

Offline checks compare the current settings revision before and after the test. The editor accepts evidence only for the selected flow, revision and request. Live partner access remains unverified.

## December 22 · 6.2 Subscriber and remittance payer evidence

The isolated profile drill reproduced a second subscriber borrowing the first payer ID. Both 837 formats now require payer evidence per subscriber. An 835 payee reference cannot replace the payer header. The tests use generated files only and grant no delivery rights.

## December 22 · 6.1 Employer route confirmation

The route form preserved a prior confirmation when another administrator changed the group. Refresh now requires fresh confirmation while preserving the proposed network and claim types. Comparison stays off by default.

## December 21 · 5.9 Independent posting references

The PostgreSQL rehearsal reproduced a matching payment accepted with the batch ID as its posting source. Finance now rejects self-referential reports, service events and reversal targets. Item 5.10 remains open for Finance and partner sign-off. No live posting, payment or release authority is enabled.

## December 21 · 5.7–5.8 Linked HB and PB posting events

Both forms previously accepted changed amounts under an existing posting event during a linked reversal. The comparison now requires an unchanged observation or a fresh event. Tests cover moved references, workqueue changes and adjustments. Independent Epic samples remain pending.

## December 21 · 5.5–5.6 Approved service allocations and delivery timing

RP-1746 and RP-1747 · A one-cent transfer with offsetting adjustments passed all totals before the fix. Both test forms now require the approved service allocation before generation. Unverified replies leave the delivery deadline running. All 438 tests passed including publication, inventory and posting checks. The diagram check timed out during the web rebuild and passed after it completed. Reviewed phone and desktop diagrams. Finance approval, production guides and actual partner delivery remain open.

## December 21 · 5.3–5.4 Bank response and settlement recovery

RP-1750 and RP-1751 · Reproduced contradictory test bank evidence accepted as settled. Enforced exact sandbox responses and checked immutable lookup results through settlement and return. 436 tests passed. Interrupted dispatch, ambiguous status, reference conflicts, both 835 timings and ledger restore passed with one submission, one remittance and one reconciliation per recovery case. The ledger drill also verified two payouts and one return, posting review and migration. No live bank enabled.

## December 21 · 5.1–5.2 Payee scope and batch consistency

RP-1750 · The read-only funding comparison checks approval scope, one comparison date and a consistent enrollment revision per payee mapping across accounts. Tested stale and conflicting snapshots, two employer groups, shortfall, enrollment updates and revocation. 435 checks, 53 submission tests, Operations and desktop and phone diagram rendering passed. Human diagram approval and production funding authority remain open. No posting enabled.

## December 21 · 4.10 Finalization and 4.11 ownership review

RP-1740 · Reproduced a false candidate and verified stale roster evidence, duplicate service numbers, invalid comparisons and audit conflicts in the pilot report. An approval audit conflict fails the decision independently of rate checks. Both 835 timings, grouped payments, Operations, desktop and mobile filters, 435 tests and the mixed dependent proof passed. RP-1731 · R06 and R15 remain open under [identity and pilot boundaries](DECISIONS.md#identity-and-pilot-boundaries). No automatic finalization or release.

## December 21 · 4.9 Aggregate and embedded family comparisons

RP-1737 · Verified isolated deductible designs, late service recalculation, reversal and a read-only claim comparison. All 435 tests passed. Operations and Demo passed at three phone widths. Reviewed desktop and phone layouts and the revised diagram. Plan authority and workflow approval remain open.

## December 21 · 4.8 Zero-payment evidence continuity

Reproduced an open request disappearing after a reviewer note. The queue, assisted and manual review now retain the same request and response through consecutive notes and prior comparisons. Confirmation rechecks the original zero amount and pinned references. Verified two held claims, stale schedule rejection, duplicate request rejection, corrected response and Pricing referral. All 434 tests passed. Inspected the desktop and phone flow and diagram. Policy disposition and workflow approval remain open.

## December 21 · 4.7 Duplicate resolution audit verification

A conflicting reviewer audit left a distinct encounter eligible for reservation. Worklists, lifecycle exports, reports and commands now verify one matching resolution audit in event order. Verified missing, extra, mistimed and misattributed events, database rejection of incomplete employee fields, unaffected runs, rollback and recovery. All 433 tests and the duplicate and diagram drills passed. Reviewed phone and desktop diagrams. Workflow approval remains open.

## December 21 · 4.6 Signed PB and HB pricing recheck

Reproduced a one-cent schedule change after Pricing confirmation that still allowed Finance to proceed. Managed Finance now locks and rechecks the signed version and every service comparison. Changed terms block new enrollment, approval and funding review. Existing verified enrollment remains revocable. The 433 tests, provider browser, schedule task, integrity and funding workflow checks passed. Reviewed desktop and mobile layouts. Signed partner terms and workflow approval remain open.

## December 21 · 4.5 Payee verification against dated Benefits evidence

A disposable mismatched rendering line reproduced a Finance lookup with an inconsistent Benefits review. Finance now reconstructs provider evidence from the archived 837 and scoped roster before lookup or action. The affected claim alone withheld its mapping and enrollment. Attempts to prepare another revision left the three existing entries intact. All 433 checks passed. Reviewed phone and desktop payee screens and funding diagram. Diagram approval and production payee rules remain open.

## December 21 · 4.4 Historical provider participation

Benefits can compare previous audited provider requests with current masked findings on the same assigned claim. The current revision requires fresh confirmation. All 433 tests passed. Browser checks verified request, correction, role separation and concurrent sign-off. Reviewed narrow and wide layouts and the updated workflow. External authority and diagram approval remain open.

## December 21 · 4.3 Dated eligibility review

Manual and assisted review show the expired roster date and affected services. Benefits receives a dated roster request draft with separate evidence, approval and save steps. Enrollment alone cannot clear stale roster evidence. Reproduced the missed route, then verified both browser paths, signed referral and note, retained hold, phone and desktop UI, diagram rendering and 433 local checks. Enrollment diagram approval remains pending.

## December 21 · 4.2 Mixed follow-up audit isolation

An unmatched request or reply now holds only its own claim for Admin. Reviewer comparisons hide amounts and targeted corrections roll back. Verified both orphan cases, unaffected sibling results, duplicate receipt, 432 local checks and the mixed-file and diagram drills. Reviewed phone and desktop layouts. Intake diagram approval remains pending.

## December 21 · 4.1 Patient history integrity

Registry reads and search reject missing or misassigned encounters even from another claim on the same patient. Individual links remain unchanged. Disposable tests verified unrelated access, restored links, missing mixed encounters, pagination and subscriber separation. Patient and mixed browser drills and 432 checks passed.

## December 21 · 3.9 Contract evidence review

R06, R07 and R09 remain open. The contract evidence matrix matches the pricing and dispute release gates. Await signed service scope, precedence, reimbursement examples and authority. No changes to production flags.

## December 21 · 3.8 Historical comparison sources

Claim history displays the prior version and dated proposal source saved for each comparison. The amendment and rollback drill verified versions four, three and one against separate claim correspondence at 320 and 1440 pixels. All 432 checks and the approval drill passed. No financial change or production approval.

## December 21 · 3.7 Held line reassessment integrity

A partial recheck write now rolls back the entire approval. Decision reads and CSV reject missing, duplicate, unrelated or changed findings. Verified rollback and a successful retry in disposable PostgreSQL, 432 local checks, seven focused tests and the browser and diagram drills. Diagram approval pending.

## December 21 · 3.6 Independent plan approval

The author and linkers cannot sign their own decisions under another role or different UUID capitalization. Immutable plan audit entries bind actor, role, action and timestamp on new writes. Earlier timestamps are preserved. Passed 430 checks, both plan browser drills and the attributed two-person review drill with stale, duplicate, conflicting and changed evidence. Diagram inspected and pending approval.

## December 21 · 3.5 Payment returns in plan impact

Payment returns invalidate stale previews. Financial counts and CSV separate the original payment, bank return and 835. The disposable browser drill verified settlement, acknowledgment, reconciliation and return, no financial writes from preview or publication and only eligible holds reassessed. Passed 430 checks and five impact tests. Phone and desktop inspected. Diagram pending approval.

## December 21 · 3.4 Group conflicts in shared rule linking

Conflicting submitted groups block plan matching, linking and reassessment. Benefits verifies enrollment. Passed 430 checks and five focused impact tests. Browser verification confirmed an altered companion stops at intake. The phone and desktop conflict views used a captured finding after restoring the original. A group-bearing single-line archive fixture remains outstanding. Diagram approval pending.

## December 21 · 3.3 Plan request history

Claim plan history now includes recorded requests, clarification and withdrawal reasons, team, timestamp and written responses. Passed 429 checks and both plan browser drills. Reviewed 320 and 1440 pixel history. Payments remained held.

## December 21 · 3.2 Dated claim type routing

Dated routes with explicit claim types withhold the schedule on a mismatch. Legacy routes retain reference-only lookup. Passed 429 local checks, plan approval and browser drills with matching and conflicting routes. Inspected phone and desktop layouts and diagram. Revision approval remains open.

## December 21 · 3.1 Verified schedule replay

Concurrent verified proposal retries after approval and supersession retained one import event, original signer and activation state. Changed versions remained blocked. Passed 429 checks and the PostgreSQL schedule task drill.

## December 21 · 2.6–2.8 Independent dispute review and corrected remittance

The queue now follows the existing server restrictions after escalation, proposal and decline. Verified three Finance employees, a two-line correction before and after settlement, failed self-approval, one staged chain under concurrent submissions, unchanged payment holds and separate audit export. Passed 429 checks and responsive workflow review. R09 remains open for 2.9. No financial authority inferred.

## December 21 · 2.5 Voids and reversals

Unified void and replacement test header verification. Checked seven altered void envelopes and wrong receiver qualifiers on all three linked documents with fresh digests. Passed 429 checks and both managed and Finance database browser drills, including failed offset rollback and concurrent staging. Separate CI fix in PR #156 reproduced early POST release and passed the full registered report drill locally on main. Hosted result pending.

## December 21 · 2.4 Prior financial exposure

Finance verifies bank evidence when the settled amount differs from both the original expectation and 835. A disagreement alone cannot support an 835 correction. Passed 429 checks, managed Finance, audit and concurrent staging drills and diagram rendering across three widths. Desktop and phone views inspected. Updated diagram awaits approval. Main run 50962756464 timed out awaiting the Pricing warning.

## December 21 · 2.2–2.3 Unpaid replacement comparison and corrected lines

Pricing sees the billed change and total signed allowance. The controlled replacement compared a changed service, a new two-unit service and a removed service. The billed increase was $10.25 and the signed allowance was $30.00. Disabling the feature removed the comparison and rejected stale confirmation. Passed 429 checks and a managed database and browser drill with desktop and phone visual review. Original payment holds remain in place.

## December 21 · 2.1 Original payer control scope

Corrections referencing another payer or competing for the same group, form and original within an archive require source verification. Unrelated originals remain independent. Verified 429 local checks and replayed 40 synthetic files. Existing source review and payment holds remain in place. No partner approval inferred.

## December 21 · 1.8 Pricing history across rechecks

Pricing now sees confirmed comparisons and evidence requests from matching earlier revisions, including their service and allowed amounts. Prior decisions cannot preselect the current finding. Passed 428 checks, the managed seven-revision drill, schedule inbox isolation, responsive diagram checks and phone and desktop visual review. Lane 1.9 remains open under R08 for written HB and PB ownership decisions. Automated denials remain disabled.

## December 21 · 1.7 Recheck rejected mappings

Pricing must wait for a new signed version or changed entry after requesting a correction. The original line, decision and partial replies remain linked across policy refreshes. The queue and write path share the correction check. Passed 428 checks, signed managed processing through seven revisions, phone and desktop review and diagram navigation. Main through PR #148 awaits hosted results.

## December 21 · 1.6 Verified specialist returns

A signed return rechecks the original 837, intake responses, bank state, roster, schedule, review, duplicate evidence and holds under the batch lock. A changed review previously allowed a return. The new regression rejects it and preserves the escalation. Passed 426 checks, both payment timings, specialist and roster browsers, line proposals, signed investigation and responsive diagram review. Workflow revision awaits approval.

## December 21 · 1.5 Pricing handoff across employees

Scoped inspection and guidance decisions to the signing employee. A second employee can independently inspect the same evidence without inheriting a decision or reopening assistance. Tested both employees and their audit records, 426 checks, managed processing and the schedule diagram at three widths. The managed browser timed out during a simultaneous web rebuild and passed in isolation. Refreshed scope evidence through PR #148.

## December 21 · 1.3–1.5 Pricing citations and interrupted guidance

Pricing displays the inspected service and dated amendment alongside validated guidance. Manual review preserves drafts when guidance disappears. Checked managed processing, 12 guidance cases, 426 checks and phone through desktop diagrams with synchronous keyboard focus.

## December 21 · 9.1 Internal grants during session refresh

During the persistent sign-out lookup an employee directory change could leave a stale grant usable for that request. The synthetic managed verifier now compares the entire session binding after lookup and rechecks expiry. Nine denial cases and all 426 checks passed. Disposable managed processing and three employee browser drills verified revocation, sign-out, Demo isolation, mobile expiry, concurrent decisions and independent Finance approval. No live issuer or partner login was enabled. Tenant administrator prerequisites and 9.2–9.5 remain deferred until all independent work is complete.

## December 21 · 8.9 Pilot record reconciliation

Manifest 13 separately fingerprints 14 submissions, 12 mixed-file claims and the supporting receipt, workflow, payment and audit rows. The isolated handoff verified twice with no drift after one resumed 835. It rejected a reassigned unpaid hold even with a matching dump checksum. Earlier manifests retained their own evidence limits. Both release modes passed 14 baselines and 11 challenges each. All 425 checks passed and Operations recovery results were reviewed at three widths. All eight launch gates remain open.

## December 21 · 8.8 Interrupted phone return

Ran the existing full assisted and manual walkthrough at desktop width and continued at 320 pixels through interruption, service reload, return resolution and restart. No decision on dismissal or reload. Both versions recovered one initiation, one remittance, one return resolution, identical history and balances and the original guidance preference without Operations traffic. Reviewed both mobile layouts. The prior 425 checks passed on the unchanged application.

## December 21 · 8.7 Accessible workflow steps

Admin workflow diagrams now include text navigation derived from the same Mermaid graph. The reader opens by default on phones, preserves the selected step across resizing and supports return through decision branches. All 21 diagrams rendered at three widths and restricted roles were denied. Checked Enter, touch, Back, resize and screenshot layouts. All 425 automated checks passed. No workflow approval changed.

## December 21 · 8.6 Source access during concurrent reviews

A revoked session previously triggered a service source read before denial. The service monitor and Finance posting export now check current employee authority before retrieval and after success or failure. Wrong employer and revision commands stop before lookup. Twelve concurrent delayed reads withheld source results and errors after revocation. Operations, posting export, recovery and service monitor drills passed with all 425 checks. Inspected phone and desktop diagram views. The service clock revision requires approval.

## December 21 · 8.5 Restored delivery cases

Restored the pending and closed publication cases from separate PostgreSQL dumps and matching file snapshots. Both retained signed history, alert evidence, backup owner, deadline and original receipt. Published bytes matched the closed case only. Removing the first worker failure in either disposable target blocked reconstruction despite matching service history. All 425 checks and the 52 and 104 document recovery drills passed. Production recovery targets remain open.

## December 21 · 8.3–8.4 Retained delivery recovery

A trusted pilot host can retain an outbound failure across retry. Operations keeps the same owner and deadline until worker publication and the underlying evidence agree. The 835 path also verifies the ledger. No external delivery is enabled. All 425 checks passed. Disposable restart tests delivered 52 queued documents once and recovered 104 published copies. Both remittance timings, inconsistent ledger, signed closure and desktop and phone views passed.

## December 21 · 8.1–8.2 Alert ownership and queue clocks

Reconciled Lane 7 reporting definitions and approval needs in Decisions. All 31 validated alert kinds can feed a managed service board with scoped ownership, source-bound decisions, a single read snapshot and optional queue calendars. 425 checks, the 34-case browser exercise, service isolation, competing confirmations, reload, two 835 timings, posting recovery and phone and desktop diagrams passed. No operational policy or report recipient approved. See R13 and R14. Refreshed supporting links across all nine lanes through PR #139.

## December 21 · 7.6 Claim history export

Admin and Observer can confirm one claim history from the original receipt through review, payment, 835 and return. Review-only output remains available. Verified all 14 local scenarios, conflicting action and ledger evidence, restricted access, restored postings and desktop, tablet and phone downloads. All 424 checks passed. The review diagram awaits approval. No partner posting or external release is implied.

## December 21 · 7.5 Signed assisted action history

Assisted referrals and specialist notes require the same employee’s current signed review. The timeline links both events. Apply migration 20261221001900_assisted_signoff and refresh clients together. Historical actions remain unlinked. Manual review stays available. The 424 checks, concurrent save and rejection cases, Pricing and Benefits browser paths, desktop and phone review, and two fresh restore verifications passed locally. Diagram approval remains pending.

## December 21 · 7.4 Carrier and stop-loss

The browser checks every downloaded sample CSV against its selected preview. Carrier service and payment dates, detail, site summaries and ledger must reconcile. All 424 tests passed. An isolated phone browser rejected a correctly named file for the wrong group, role and location changes cancelled pending exports, and signed-out links were denied. Desktop and phone inspected. R14 and workflow approval remain open. No Yuzu or partner delivery.

## December 21 · 7.3 Employer reporting

Registered plan savings require a host-supplied synthetic benchmark with one dated match per service. Missing sites, stale sources, incomplete coverage and conflicting entries withhold savings. No savings in CSV or default configuration. R14 remains open. All 423 tests passed. Verified PostgreSQL group and period isolation, mobile and desktop layouts, downloads and both browser harness versions including the merged proxy fix. Diagram revision awaits approval.

## December 21 · 7.2 Financial reporting

The Finance pilot separates ledger balances from 835 and posting differences per service, including missing entries and adjustment-only discrepancies. Daily reports cannot infer posting from remittance. All 422 tests passed. PostgreSQL and browser checks covered correction, reversal, independent confirmation, export, retries and restore. Desktop and phone reviewed. Posting diagram revision awaits approval. No external access or funds enabled.

## December 21 · 7.1 Operations reporting

Queue aging counts distinct claims per team within the selected stage and overdue filter. Review age persists across transfers. Team wait follows the current assignment. The clock advances each minute and on focus using the loaded records. All 422 checks passed. A disposable overdue claim moved to Pricing, Benefits and back to Review with matching alerts. Phone and desktop layouts inspected. Reporting diagram revision awaits approval.

## December 21 · 6.7–6.8 Direction-specific certification rehearsal

RP-1805 · Admin can compare saved identifiers, response rules, paths and release timing separately from a written test response. Verified cancellation, decline, stale settings and draft history. The browser selector initially matched both owner entries. Reran with the exact plan date. Reviewed phone and desktop screens and diagram. All 422 local checks passed. Separate HTTP and SFTP runs verified the $125 professional and $400 facility examples through rejection recovery, restore, one remittance and bank return. Generated JSON only. R10 and R11 await external certification and Epic proof. Live access remains disabled.

## December 21 · 6.5–6.6 Mixed intake and EDI inspection

RP-1726 and RP-1724 · The local comparison verified three transaction controls, six claim results and a single original index. Held claims await review. Duplicate files and damaged references cannot create a second response. Checked repeated CLM01 navigation at 320 and 1440 pixels, including return from ST02 to the exact claim without resizing. Passed 420 checks, mixed intake and settings rehearsals and diagram rendering. The revised intake diagram awaits approval. Partner response duties, deadlines and certification remain open.

## December 21 · 6.4 File lifecycle

RP-1725 · A fresh S3 adapter can reopen a private original by digest without an inbound drop. A disposable mixed 837P and 837I receipt survived a lost commit response. Missing and corrupt copies blocked control registration. Restoration and retry recorded one control event with no jobs. Passed 420 checks and the archive browser and restore drill, including seven damaged restores. No live client or production permission was added.

## December 21 · 6.3 Connector administration

RP-1728 · Separate test pickup and response paths check the generated 835 document, trace and digest. A stale file revision fails before readback. Edits clear prior results. All 419 checks and the disposable settings drill passed, with visual review at 320 and 1440 pixels. Live partner connectivity remains unverified.

## December 21 · 6.2 Partner profile and certification scope

RP-1723 and RP-1805 · Changing the shared settings revision requires a fresh test plan per direction. Prior responses remain in history. The first browser run returned 409 instead of 400 for an 835 result without a plan. Restricted the stale revision check to existing plans. The original assertion, stale save tests, all 419 checks and the responsive diagram passed. Reviewed Admin screens at desktop and phone widths. Partner sign-off remains open.

## December 21 · 6.1 Dated employer funding route

RP-1733 · Finance sees the funding group only after independent enrollment and a dated match across every service. Missing or changed assignments refer Finance to Admin while preserving revocation and the payment hold. Verified 419 tests, the managed provider and payee drill, role checks and the funding diagram. Reviewed phone and desktop layouts. Scope remains synthetic and workflow approval is pending.

## December 21 · 5.9–5.10 Finance close and open decisions

Verified the Finance reversal trail, stale report rejection, signed CSV preparation and recovery on disposable PostgreSQL. All 419 checks passed. Inspected desktop and phone evidence and workflow views. Partner decisions and diagram approval remain open.

## December 21 · 5.7–5.8 Posting reversal evidence

RP-1803 · A trusted test host can link PB and HB reversals to the archived original event and amount. Unknown, newer, mismatched or reused references cannot establish an original. Unverified reversals remain open. Verified both forms, immutable retries, 419 tests and 21 diagrams at three widths. Reviewed the posting diagram at phone and desktop widths. Epic authority and multi-report rules remain open.

## December 21 · 5.4 Settlement retries and 5.6 Remittance trace protection

RP-1751 and RP-1747 · Settlement and return retries verify the original, group and ledger. Archived test 835 approvals and an exclusive trace record block conflicting controls and duplicate release after pickup. Verified concurrent controls, missing receipts, legacy approvals, three conflicting batches and interrupted posting recovery. All 419 tests passed. Inspected both revised diagrams at desktop and phone widths. Partner trace and reissue rules remain open.

## December 21 · 5.2 Batch capacity and 5.3 Bank lookup evidence

RP-1750 · The read-only batch comparison totals independently authorized groups per account and blocks reused claims. The loopback bank requires explicit absence by original reference before submission. Verified 419 tests, enrollment revocation, interrupted dispatch, three claims with exactly three submissions and three remittances, mobile recovery and 21 diagrams at three widths. Inspected the updated funding diagram. No production authorization or payment.

## December 21 · 4.5 Managed payee verification and 5.1 Enrollment

RP-1735 and RP-1750 · Operations → Payments now exposes confirmed original comparisons to scoped Finance employees on configured test hosts. Dated mapping, independent confirmation and revocation preserve the hold. Tested both claim types, missing mappings, stale and competing writes, session loss, enrollment history, restore and 417 tests. Inspected desktop and mobile views. All 21 diagrams rendered at three widths. Business approval and live payment remain open.

## December 21 · 4.4 Dated provider evidence and Benefits handoff

RP-1731 · Original test 837P and outpatient 837I provider roles now route to Benefits when a scoped roster is provisioned. A revised roster requires a new check. Explicit confirmation creates a separate Pricing task without releasing funds. All 24 Demo walks, two concurrent confirmations, managed schedule regression and phone, tablet and desktop checks passed. Partner role policy and diagram approvals remain open.

## December 21 · 8.6 Workspace and exchange isolation

RP-1720 · Nine selector tests and both workspace browser drills passed. Concurrent exchange checks covered both bank return orders and both transports. Each process failure separately and both together blocked the job. Main retains the full suite for runtime changes.

## December 21 · 7.5–7.6 Claim review history and 8.5 recovery

RP-1721 and RP-1755 · Separate claim review export and version 12 recovery passed. Legacy actions retain explicit uncertainty. Verified two transfers, a decline, confirmation, return and re-escalation, wrong note, revocation and damaged restore. Review workflow approval remains pending.

## December 21 · 7.5–7.6 Closed posting evidence and audit download

RP-1721 · In an assigned test Finance workspace, open Operations → Overview → Service follow-up after closing a posting discrepancy. Review Activity, confirm the export and download the posting audit. The file records the signed actions, employee IDs and posting versions with the stored 837 and 835 fingerprints. It omits patient details, bank references and raw documents. Each download preparation links to the closing event. Withhold the file on changed scope, stale evidence or session loss. The current fingerprints identify stored sources. Raw partner files and live Epic posting remain outside this test.

QA · Run `CLAIMS_RESTORE_LOCAL_PORT=54329 node scripts/ledger-drill.mjs --posting-browser` with local disposable PostgreSQL after npm run check. Verified four actions, matching desktop, tablet and phone data apart from the request ID, role restrictions, an altered receipt fingerprint and session revocation during download. An initial missing guidance entry failed inventory comparison and was added. A diagram browser run timed out on Reporting. Subsequent complete diagram runs passed without changing the assertion or timeout.

## December 21 · 5.9 Posting discrepancy follow-up and 7.5–7.6 Finance audit

RP-1752 and RP-1721 · A trusted test host can present a posting discrepancy under Operations → Overview → Service follow-up. Finance verifies the difference, acknowledges it, records a wait, resumes and closes the alert only with a newer matching report. Changed postings require new event references. A changed source after closure blocks reuse. Explicit internal audit preparation after closure records the requester and returns the four signed actions with evidence digests. No browser export, external report delivery, posting correction or payment release. The posting diagram awaits approval.

QA with disposable PostgreSQL and Chromium after npm run check. Run `CLAIMS_RESTORE_LOCAL_PORT=54329 node scripts/ledger-drill.mjs --posting-browser`. Verify a one-cent difference, required confirmation, stale closure denial, corrected report, protected audit and unchanged claim. The service monitor and workflow browser drills also passed. Desktop and phone reviewed.

## December 21 · CI scope and browser efficiency

RP-1720 · [CI audit](CI.md) and selection tests cover editorial, inventory, diagram, drill, mixed and broad changes. The local phone comparison passed at all three widths in 39.88s concurrent versus 111.12s sequential. Reused the workspace build before local smoke. Verify hosted timings separately.

## December 21 · 5.1–5.2 Enrollment history and funding recheck

RP-1750 · Synthetic Finance changes require fresh independent confirmation. Competing approvals, altered directory, stale funding, revocation, restart and history checks passed. Version 11 verifies enrollment and audit records separately from the dump. Both fresh processes and legacy manifest checks passed. Reviewed phone and desktop restore status and funding diagram 00e25f47, pending approval. Added the keyboard focus fix from #108 to this branch. Live authority remains open.

## December 21 · 77-item evidence review

RP-1718 · [Scope map](SCOPE_LANES.md) links all 77 unchanged outcomes to implementation or prerequisite evidence. Decision rows remain open. Lane 5 still needs durable local payee history across changes and revocations.

## December 21 · 1.2 HB and PB generation coverage

RP-1790 and RP-1746 · [835 inventory](SCENARIO_INVENTORY.md) exercises two balanced batches and 24 blocked cases across both service forms, with evidence checks and manual roles for all eleven failure codes. All 417 checks passed. No new release authority.

## December 21 · 9.1 Internal access foundation

RP-1744 · Sign-out now uses the original verified session even if its directory entry rotates. All four logout records matched the employee, role and digest. Managed processing, mobile expiry, employer boundaries, revoked grants, independent approval and audit passed with 417 local checks. See [access gates](READINESS.md). Live registration and tenant testing remain deferred.

## December 21 · 8.9 Launch evidence

RP-1755 · [Release checklist](READINESS.md) maps the open risks, required sign-offs and rollback triggers. Both pilot timings, interrupted intake, restore, independent reconciliation and both reply orders on loopback HTTP and SFTP passed. The return-first path retained the outstanding balance. All launch gates remain open.

## December 21 · 8.8 Demo regression

RP-1757 · Isolated WM-10481 manual and assisted walkthroughs matched on priced lines, 21 actions and restored balances. One payout and one remittance per run. Return review survived preview restart and the next run retained history. No Operations API requests. Touch checks passed at 320, 390 and 430 pixels, plus concurrent handoff and all 24 Demo scenarios. Synthetic evidence only.

## December 21 · 8.6–8.7 Concurrent review and interrupted actions

RP-1720 and RP-1743 · 210 synthetic claims, 165 priced jobs, 15 remittances, 240 competing actions, 180 stale attempts and no dead letters in 17.2 seconds locally. Two employers shared a feed reference but retained distinct acknowledgments. Revocation and changed evidence stopped delayed saves. 417 checks, mixed receipts, keyboard, touch, interrupted response recovery, desktop, tablet, phone and the opt-in offline analysis adapter passed. No production capacity claim.

## December 21 · 8.5 Recovery and worker rollback

RP-1755 · Version 10 isolated handoff verified twice and retained earlier version checks. Full restore suite, service audit fault injection, 417 checks, Operations drill, phone, tablet and desktop status checks passed. Worker 495a300 and candidate 8c00cee preserved one 835 and $125 net. Live deployment strategy, recovery objectives and support contacts remain open.

## December 21 · 8.3–8.4 Worker restart and alert follow-up

RP-1721 and RP-1755 · Verified abandoned leases, dead letters, 52 queued deliveries and 104 existing files after restart. Authorized Operations monitoring binds seven alert types to a signed recovery workflow. 417 tests, restricted diagrams, desktop, tablet, phone, keyboard, touch and 44 mixed alerts passed. The controlled host supplies observations and service grants. Production calendars, feeds and notifications remain open.

## December 21 · 8.1–8.2 Service ownership and clocks

RP-1804 · Local service pilot recorded six confirmed events and rejected duplicate acknowledgment, changed clocks, stale ownership, expired access and cross-employer reads. All 417 tests and diagram inspections passed. Production targets, an alert-facing interface and actual notification delivery remain open.

## December 21 · 7.5–7.7 Correction audit and reporting decisions

RP-1721 and RP-1756 · Finance reconstructed the staged correction and three remittances from a scoped CSV. Recipient permissions and reporting agreements remain open.

## December 21 · 7.3–7.4 Employer and recipient reporting

RP-1756 · Verified aggregate utilization, group and date scope, benchmark exclusions, ledger net and plan liability less net paid. Added a separate synthetic stop-loss purpose limited to SYN-A with person totals only. Employer CSV excludes claim identifiers. Role changes and logout block unauthorized preview and export. Yuzu access and external delivery remain disabled. The reporting workflow awaits approval.

## December 21 · 7.2 Financial reporting

RP-1752 · Finance follow-up separates settlement, 835, reconciliation and exceptions. A separate authorized test comparison checks independent service postings and withholds incomplete totals. Desktop and phone review passed. Ledger and recovery tests confirmed independent balances, returns, a one-cent discrepancy, adjustment mismatch, missing evidence and zero posting. Daily data lacks Epic proof. No partner approval or production posting feed.

## December 21 · 7.1 Queue aging

RP-1743 · Operations → Reports now shows role, stage, exception reason, receipt age, review clock and current escalation team wait. Review overdue follows the configured local alert threshold from the first event across transfers. The other stage deadlines remain in Alerts. Checked against database alerts, including scope and source filters. Desktop and phone review passed. Approved business calendars and service levels remain open under RP-1804.

## December 21 · 6.7–6.8 Certification tracking

RP-1805 · Saved Test templates now track each transaction direction independently. The PostgreSQL and browser drill verified concurrent submissions, mandatory confirmation, failed replay and retest, written response, stale version rejection, append-only history and role denial. Inspected desktop and phone. The isolated transport and acknowledgment drills support local preparation only. R10 and R11 remain open for FinThrive certification and Epic posting. The certification diagram awaits approval.

## December 21 · 6.4–6.6 Intake recovery and inspection

RP-1725 and RP-1726 · Verified private work, quarantine and error records across worker restart. The database drill caught 42 acknowledgment faults and restored interrupted 999 and 277CA publication. Mixed file restart, family records and 837 inspection passed. Optional analysis passed with a separate test build and mock adapter. No agreed partner deadlines, transaction responsibility or certification. Intake diagram pending approval.

## December 21 · 6.2–6.3 Partner profiles and connector checks

RP-1723 and RP-1728 · Checked stored revision history against audit events and compared archived 837P, 837I and 835 fixtures to the selected test route. Verified the separate remittance directory, restricted role checks and duplicate behavior. Both HTTP and SFTP local exercises passed 14 scenarios, acknowledgment recovery, timeout and return. S3 probe uses memory only. No partner testing or authorization. Integration routes revision pending approval.

## December 21 · 6.1 Employer setup

RP-1733 · Admin can record a network version and comparison scope per dated employer route. Existing routes stay off. The isolated worker requires a trusted claim-specific site assignment, matching roster, network, schedule, contract and funding for every service date. No processing or payment authority. Browser checks at 320, 768 and 1440 pixels verified explicit confirmation, reset and persistence. Enrollment diagram pending approval.

## December 21 · 5.9–5.10 Financial close and decisions

RP-1752 · Local ledger drill matched the funded claim to a bank reference, balanced synthetic 835 and separate posting. A stale grant failed after return. Restored balances and append-only records agreed. Finance receives a proposed lane 2 route for differences. No automatic case creation, financial closure, live transactions or Epic access. See [Finance decisions](DECISIONS.md#finance-and-posting-authority).

## December 21 · 5.7–5.8 Epic posting

RP-1803 · Finance can compare dated synthetic HB and PB reports with the exact archived test 835. Full, partial, zero, reversed, unmatched, missing and conflicting lines have explicit manual paths. No acknowledgment proves posting. The workflow diagram awaits approval. R11 stays open for paired Epic results, mapping and workqueue sign-off.

## December 21 · 5.6 Release and delivery

RP-1747 · The isolated local publisher pins Finance confirmation and document bytes before publication. A missing outbound file after an attempt requires verification. Pickup, late receipt, rejection and acknowledgment have separate checks. No partner exchange or production routes are active. All 407 checks and responsive workflow tests passed.

## December 21 · 5.5 Remittance generation

RP-1746 · The test-only 835 builder checks each service, claim and payment total. Institutional and professional batches include multiple claims. Independent trace and revision-specific copay evidence are required. All 405 checks and responsive diagrams passed. Partner certification and production mappings remain open.

## December 21 · 5.4 Ledger and settlement

RP-1751 · Finance return review checks ledger integrity under lock. A disputed opening entry and reuse of a settlement reference blocked review without an audit completion. Ledger restore, concurrent reviews, 401 checks and responsive workflow checks passed. Mobile displays the entire selected title. Production reversal policy remains open.

## December 21 · 5.3 Bank connector

RP-1750 · The connector rejects malformed or contradictory status and mismatched payment references across initial lookup, submission and timeout recovery. Both restore drills verified one bank submission, one 835 and one reconciliation. All 401 checks and responsive diagram tests passed. Only loopback and stubbed providers were used.

## December 21 · 5.2 Payment runs

RP-1750 · A pending approval without a recorded amount blocks the group. Read-only enrollment preflight checks each member against independently supplied evidence, including held and consumed flags and directory revisions. It cannot authorize payout. The local bank retains its isolated test payee. All 400 local checks, employee separation and ledger restoration passed.

## December 21 · 5.1 Funding and payees

RP-1750 · Run tools identifies WakeMed funding, Rezilient administration and the fictional provider separately. The read-only worker checks independent Finance evidence for current enrollment. This relies on trusted test records. Authoritative enrollment, persistent change controls and production release remain open. Desktop, phone, bank recovery, diagram and 399 local checks passed.

## December 21 · 4.11 Ownership and scope

RP-1731 · The mixed receipt proof passed with two employers, separate dependent and subscriber identities, independent cent checks, ambiguous and unsupported rates and no postings. A conflicting employer assignment holds only that claim. The mixed browser suite and 398 checks passed. [Identity and pilot boundaries](DECISIONS.md#identity-and-pilot-boundaries) await written confirmation.

## December 21 · 4.10 Finalization

RP-1740 · Approval and payment require complete dated pricing and eligibility evidence. A new hold blocks funds and outbound verification. Older incomplete reviews require reprocessing. All 398 local checks and both 14-claim PostgreSQL runs passed.

## December 21 · 4.9 Benefit design

RP-1737 · Optional fictional service copays are capped after deductible and before coinsurance. Reversals recalculate credits. The Benefits comparison remains isolated from claim payments. Browser checks passed on desktop and phone. The diagram awaits approval.

## December 21 · 4.8 Zero-pay resolution

RP-1738 · Active rate disputes require the current evidence event and a corrected dated per-unit amount equal to the written allowance. An unrelated positive comparison cannot start a replay. Verified mismatched, matching, stale and missing events. The original remains held. All 397 checks, specialist return, responsive diagrams and plan-rule browser drill passed. Inspected phone and desktop layouts. Final disposition and diagram approval remain open.

## December 21 · 4.7 Duplicate prevention

RP-1727 · Reused references with changed coding, charges or units hold for review. Exact replays preserve their own prior segment even after a different version intervenes. The PostgreSQL duplicate review drill verified source mismatch, audit recovery, register and reconciliation. All 397 checks and responsive rendering passed. Diagram revision pending.

## December 21 · 4.6 Professional and facility pricing

RP-1736 · The restricted comparison profile holds malformed service codes, modifier positions, repeated service segments, invalid professional locations, missing facility revenue and invalid cents or units. Matching still requires exact signed terms. All 396 checks and responsive rendering passed. R06–R07 and diagram approval remain open.

## December 21 · 4.5 Payee matching

RP-1735 · Synthetic HB and PB comparisons require a scoped, effective, revision-approved billing pair. Unapproved, expired, conflicting and cross-form cases returned no candidate. The worker rejects directory bank data and cannot authorize payment. All 395 checks and responsive diagram rendering passed. R01–R05 and diagram approval remain open.

## December 21 · 4.4 Provider participation

RP-1731 · Verified 837P line overrides and 837I attending roles from archived synthetic bytes against separate dated entries. Rechecking a corrected version returned findings for human review and preserved payment holds. Read-only comparison only. See submission coverage for the existing single-line billing sign-off boundary. All 394 checks and responsive workflow rendering passed. Approval and R15 remain open.

## December 21 · 4.3 Eligibility

RP-1735 · A roster can carry a source verification cutoff independently of schedule dates. Later services need Benefits review. Overlapping entries cannot pass. Existing synthetic versions without a cutoff retain their dated checks. R15 still requires an authoritative source, refresh policy and approved pilot criteria. All 392 checks, responsive workflow rendering and a saved-version browser and worker drill passed. Desktop and phone layouts inspected. Diagram approval pending.

## December 21 · 4.2 Mixed batches

RP-1733 · A mismatch between site evidence and the audit trail hides all comparisons for that claim and routes it to Admin. Siblings remain readable. Writes against the affected claim fail. Receipt and identity checks stay strict. All 390 tests, mixed PostgreSQL and browser drills, and workflow rendering passed. Desktop and phone layouts inspected. Diagram revision awaits approval.

## December 21 · 4.1 Patient registry

RP-1732 · The registry displays verified relationships per encounter without exposing shared subscriber IDs. A disconnected identity reader contract accepts a dated candidate for manual review only. The family drill and mobile and desktop registry passed. No live MPI lookup or ownership decision.

## December 21 · 3.9 Contract decisions

RP-1730 · R06, R07 and R09 remain open. The attributed local drill confirmed independent approval, exactly two held rechecks, unchanged financial records and replay protection. See the contract decision matrix for the remaining authority and reference calculations.

## December 21 · 3.8 Historical correction

RP-1788 · Claim plan history separates human verification from captured rechecks. Tested original, amendment and rollback decisions after route changes. Paid claims remain outside automatic rechecks. Repricing and publication authority remain open.

## December 21 · 3.7 Activation and reassessment

RP-1788 · Held claims surfaces the current matching comparison by team. Unrelated holds stay visible. The queue excludes superseded, stale and paid cases while preserving every decision. Desktop and mobile review links open the existing claim.

## December 21 · 3.6 Independent approval

RP-1788 · Independent review supports a bounded correction request. Benefits sees returned proposals, submits corrected evidence and retains the prior decision. Tested confirmation reset, stale and duplicate requests, unchanged resubmission, independent decision, concurrent publication and unchanged payment history. Business authority remains open.

## December 21 · 3.5 Impact preview

RP-1788 · The read-only preview and CSV distinguish unknown amounts from zero, show the recorded result before and after comparison, and explain the next evidence check. A schedule change invalidates confirmation. Verified five impact tests and desktop and phone workflows without financial changes.

## December 21 · 3.4 Rule authoring

RP-1787 · Shared plan proposals retain dated written evidence from verified claim findings or an explicitly confirmed Benefits draft. Missing sources block publication. Synthetic checks covered linked and standalone forms, stale previews, independent review and unchanged financial records. Workflow approval remains open.

## December 21 · 3.3 Written clarification

RP-1738 · Plan drafts, corrections and existing-rule links require written source evidence. Missing or future dates block confirmation. The review and export retain the evidence through verification. Both role paths, Plan Manager, supporting evidence, diagrams and 388 checks passed. Zero-payment revision ff0f8903 awaits approval.

## December 21 · 3.3 Mixed-file response review

RP-1738 · Reconciled the saved mixed-response draft without removing the original stash. Verified dated responses, clarification, confirmed withdrawal, source correction routing and continued holds. Browser and PostgreSQL drills covered mobile and desktop, competing writes, duplicate receipts and stale evidence. All 388 checks passed. Intake revision 99d32c09 awaits approval.

## December 21 · 3.2 Plan resolution

RP-1787 · Plan lookup compares service-date enrollment with the dated employer route and the referenced schedule. Tested missing, unsigned, expired, signed and competing results. Read-only comparisons keep financial records unchanged. The 388 checks, plan manager, both internal role paths and workflow diagrams passed. Revision 7c82e4f2 awaits approval. Multiple sites still require verified selection.

## December 21 · 3.1 Schedule intake

RP-1730 · Verified source-bound proposal intake with generated keys in disposable PostgreSQL. Altered source, mismatched signature, duplicate and overlapping ranges, invalid terms and active imports were rejected. Concurrent replay wrote one record. The 387 checks, schedule inbox, managed processing and 16 workflow diagrams passed. Revision 3893456d awaits review. Source authority, approved mappings and real partner formats remain open.

## December 21 · RP-1746 · Correction history

Replayed the same two-line professional replacement before and after settlement. Pricing received the unpaid comparison and Finance received the settled exception. The original remained intact. Concurrent requests staged one immutable chain and six distinct identifiers with no ledger postings. Verified the reversal inspector and reviewed 320 and 1440 pixel layouts. All 387 checks passed. Workflow revision 8051b390 awaits approval. [Authority and deadlines](DECISIONS.md#financial-authority-and-deadlines--rp-1802--r09) remain open for 2.9.

## December 21 · RP-1802 · Financial adjustments

Signed replacement lines, the original settlement, 835 and verified posting drive a default-off comparison. A two-line drill verified recovery decline and supplemental authorization by separate employees. Missing posting, stale evidence, self-approval and repeated authorization were blocked. No financial posting occurred. Inspected desktop and phone layouts. All 387 checks passed. Revision 663b39d6 awaits approval. R09 remains open.

## December 21 · RP-1802 · Disputed findings

The opening task retains the owner, contract version, disputed cents, reason, deadline and evidence. Tested a remittance dispute across acknowledgment changes, stale decisions, duplicated references, same-employee rejection after escalation and independent no-change closure. The first browser drill found missing group scope on unassigned fixtures. Rechecked both archive paths, desktop and mobile layouts, PostgreSQL restart, all 386 tests and 16 diagrams. Revision 9b5acbc2 awaits approval. R09 remains open for deadlines and financial authority.

## December 21 · RP-1751 · Void review

Claims Review can confirm a verified unpaid void. Failed offsets rolled back the audit entry and prevented staging. Rechecking the same assignment under a new schedule retained completed voids, reversals and staged corrections. The guidance coverage test caught a missing instruction. Added the decision and regenerated the inventory. All 386 checks passed. Inspected phone and desktop and rendered 16 diagrams. Revision e081c3dc awaits approval. External void handling remains open.

## December 21 · RP-1752 · Prior financial exposure

Finance sees separate bank and 835 evidence for matched prior activity. Conflicting records require verification. Paid replacements remain held for independent adjustment review. Only verified voids can enter settlement confirmation. Local verification passed with 386 checks, both Finance drills, desktop and mobile review and 16 diagram renders. Revision 47dfadf2 awaits approval. R09 remains open.

## December 21 · RP-1736 · Unpaid replacement and corrected line disposition

Items 2.2 and 2.3 passed local comparison with signed test rates for both forms. Pricing can inspect added, removed, changed and unchanged lines. Missing original lines blocked confirmation through the managed service. Recording a finding preserved the hold. Inspected desktop and phone layouts. All 385 tests and 16 diagrams passed. Revision eb31983c awaits approval. R08 remains open.

## December 21 · RP-1724 · Original claim linkage

Both claim forms require one claim-level F8 and one verified original in the same employer, group and form. A conflicting or reused assignment fails configuration validation before processing. A misplaced line reference requires source review. Settlement checks independently reject a different form, extra controls or source issues. The managed drill and all 384 checks passed. All diagrams rendered at three widths. Revision f79627fc awaits approval. Partner reference conventions remain open.

## December 21 · RP-1743 and RP-1790 · Role review and Lane 1 verification

The authorized schedule inbox separates review, waiting and recorded tasks. Pricing sees outstanding evidence and when it can verify a reply. Finance sees the next settlement or correction action. Schedule review and managed browser drills passed. Inspected 320 and 1440 pixel layouts. All 383 local tests and 16 diagram renders passed. Schedule controls revision 91c9a417 awaits approval.

The [paired drill](../scripts/schedule-parity.mjs) runs from managed processing. Separate disposable databases used the same archived professional claim, missing rate, amendment and employee. Inspection and evidence request audit actions matched. The assisted case additionally recorded guidance acceptance. Both produced identical corrected lines, entries, amounts and confirmed comparison. Duplicate referral, stale context and interrupted guidance checks remain in the related drills. This verifies the missing-rate example only. Independent HB fixtures, human acceptance, external coding confirmation and the [edit ownership decision](DECISIONS.md#coding-ownership-proposal--rp-1801--december-21-2026) remain open. The original 24 packages retain their acceptance gates.

## December 21 · RP-1801 · Dated responses

Pricing records dated references, checks the latest service evidence and signs request closure separately. Incomplete and correction-required findings stay open. A new mapping requires verification on the current revision. No claim disposition or release follows closure. R06–R08 and R13 remain open. The authority and channel for Revenue Integrity, external document authenticity and corrected 837 linkage still need validation. Continue corrected claim matching in Lane 2.

All 383 tests and 16 diagram renders passed. Inspected 320 and 1440 pixel layouts. PR #56 passed hosted validation. The managed drill verified audit identity and rejected stale and cross-request writes, unauthorized roles and invalid dates and references. Concurrent submission, reload and closure passed on both routes. The schedule diagram d22787a5 awaits approval. PRs #52–57 remain separate from merge and acceptance.

## December 21 · RP-1801 · Coding and mapping follow-up

Pricing can record a source coding question or request internal mapping review on a missing or competing rate. Rechecks show the prior line, revision, request time and current match. Original submissions remain intact. External delivery, reply linkage and closure are pending. No fee schedule or coding policy approval is implied.

All 383 local tests passed after adding the two decisions to the instruction table and generated inventory. The managed PostgreSQL and browser drill verified both routes, missing responses, denial before inspection, role checks, confirmation reset, audit identity, replay and a fifth policy revision. Inspected 320 and 1440 pixel layouts before and after recheck. All diagrams rendered. Schedule controls revision a6702b9e awaits approval. PRs #52–55 passed head checks. PR #56 is pending.

## December 21 · RP-1742 · Returned findings

A signed specialist return leaves the original hold intact. Claims Review sees the finding, required reference and manual follow-up. The original claim cannot repeat an assisted referral to the returning team. An explicit manual question remains available. Revised evidence still needs a linked recheck. Managed schedule inspection and local reviewer actions remain separate. Cross-team production routing and external responses remain open.

All 383 local tests passed. The investigation drill rejected a repeat without mutation and permitted a manual referral. The Benefits roster and zero-payment Pricing browser checks passed. Inspected the returned panel at 320 and 1440 pixels. All 16 diagrams rendered. Review revision e474fe6c awaits approval.

## December 21 · RP-1790 · Pricing guidance and manual fallback

383 tests passed locally. The managed drill retained signed evidence when the adapter became unavailable. Verified missing citations, changes to local scope, stale suggestions, decline, manual completion and replay. Both adapter tests used fictional responses with no live invocation. All 16 diagrams rendered at phone, tablet and desktop widths. Exact workflow approval and parity for other specialist routes remain open.

## December 21 · RP-1790 · Competing schedule evidence

[Inventory PR #53](https://github.com/Rezilient-Health/rez-claims/pull/53) opened against #52 at 0e3a913. Daily log v129 covers that checkpoint. Local verification passed 381 tests, the managed browser and database drill and workflow rendering. Professional and outpatient terms are filtered by authorized site and revenue mapping. The Pricing screen displayed the two expected amounts at phone, tablet and desktop widths. The unrelated entry stayed hidden. Only a recorded request or dispute is available after inspection. Cross-employer evidence, broader manual parity and approval remain open beyond this slice.

## December 21 · RP-1790 · Scenario inventory

[PR #52](https://github.com/Rezilient-Health/rez-claims/pull/52) opened at b47b606. [Hosted validation](https://github.com/Rezilient-Health/rez-claims/actions/runs/50873478989) and merge tracked separately. Confluence scope v5 and daily log v128 verified through b47b606. Jira drafts await review. The inventory covers 278 instruction keys, 15 schedule hold reasons and 42 synthetic submissions. A competing-rate instruction exists but the managed workspace still needs the underlying entries and an explicit inspection.

## December 21 · RP-1790 · Scope reconciliation

Nine delivery lanes map to 24 original packages. The [item map](SCOPE_LANES.md) originally used the 44-issue RP-1718 hierarchy. PR #51 passed [PR validation](https://github.com/Rezilient-Health/rez-claims/actions/runs/50853861928) and [main validation](https://github.com/Rezilient-Health/rez-claims/actions/runs/50856076468) at 0de1bfb. The managed drill passed again at b4cbfdd. Keep the RP-1738 dated-response draft separate. R01–R15 remain open.

## December 21 · RP-1790 · Missing-rate investigation

Local verification covered manual inspection without terms, guided acceptance for matching terms and decline for mismatched terms. Separate inspection and finding events were verified against the assigned employee. A corrected schedule rechecked both lines without carrying forward approval. The 379-test suite, guided tests, managed PostgreSQL, inbox, workflow diagrams and browser drills passed. The synthetic first line has two units at 1,000 cents each. The second has one unit at 1,000 cents. The updated diagram awaits approval. Hosted verification remains pending.

## December 20 · RP-1790 · Fee schedule processing controls

[Schedule controls](SCHEDULE_PROCESSING.md) default off. Only explicit test profiles permit comparison. The replay now includes a drug-detail hold among 42 claims in 40 files. A task records the receipt, ordinal, schedule and policy fingerprint. The database drill verified role enforcement, stale evidence rejection, concurrent confirmation and restart. Live policy administration, signed employee UI and partner verification remain open.

## December 20 · RP-1724 and RP-1790 · 837 intake planning

[Replay](SUBMISSION_COVERAGE.md) generated 39 test files with 41 claims. The worker can plan read-only tasks from a verified test archive. The 26 new checks cover intake, claim type and line issues. Duplicate receipts produce no additional work. Archive replacement, restore, mobile control review and role-restricted workflow diagrams passed. The worker entry point is separate from live polling. Persisting the tasks and linking signed decisions remain open.

## December 20 · RP-1790 · Shared decision tasks

The 239 catalog keys map to instructions that keep manual work available. All 17 comparison questions have offline test data. Operations shares affected-line selection for eligible holds and plan lookup guidance across modes. A written finding of no governing rule requires a source, date and explicit confirmation. Claims Review retains the policy hold after a Benefits return. No automatic rule, payment or remittance is created.

## December 20 · RP-1790 · Guided assistance

The [audit](ORCHESTRATION_AUDIT.md) identified incomplete evidence selection for engagement, region, employer and invalid amounts. The selector now includes those lines and routes unsupported line findings to manual review. The [decision table](GUIDED_ASSISTANCE.md) maps the Operations catalog, Demo actions and related findings. Only fictional comparisons run in the offline adapter. No model access, policy approval or payment authority was enabled. The next gate is binding assisted actions to signed evidence. The mixed-file response work remains queued.

## December 20 · RP-1738 · Mixed receipt requests

The Review queue lists current mixed-file holds for the signed-in team. Review hold opens the affected claim on its original receipt. Finance requests route verification from Admin or a site check from Benefits. Pricing requests a schedule check from Admin or a written zero-payment policy from Benefits. Each handoff requires an explicit confirmation and creates one immutable request and audit event per evidence version. It never creates a payment or external message.

An evidence change triggers a new comparison on read. Earlier requests remain visible to their participating teams. Mixed-file requests currently support internal handoff and site correction. Dated replies, configuration amendments and reporting are pending. The [intake diagram](workflows/intake.md) awaits approval. The extra routes used for these checks are isolated fixtures.

## December 20 · RP-1720 · Report validation

[PR #44](https://github.com/Rezilient-Health/rez-claims/pull/44) passed both report checks and merged to main as `52af2b2`. [Post-merge validation](https://github.com/Rezilient-Health/rez-claims/actions/runs/50661058283) started after the pre-fix run on `329745e`, which was cancelled as superseded. Main validation on `3546487` failed when the cross-tab test searched for employee access on public Demo. Both report tests now change sessions in Operations and the registered report test verifies Demo isolation after sign-out. Both tests passed locally, including cancellation of a pending export on role change. The workflow selects them for affected PRs. [PR #42](https://github.com/Rezilient-Health/rez-claims/pull/42) and [PR #43](https://github.com/Rezilient-Health/rez-claims/pull/43) passed GitHub validation. The #43 merge landed on the intermediate branch after #42 merged into main. The queue change includes the missing rate checks.

## December 20 · RP-1736 · Mixed funding and rate exceptions

File intake withholds proposed amounts until every line has a verified site, a single funding account across the claim and a positive rate match. Finance sees the conflicting sites and service dates. Pricing sees only the flagged lines and schedule reasons in the specialist panel. Neither view includes enrollment, source notes, account IDs or site editing. A site change requires evidence and confirmation from Claims Review or Benefits. Admin must verify route configuration if the documented sites are correct.

The isolated drill exercised a two-line receipt and duplicate through seven site history entries. Once the documented sites matched valid rates on one account, the comparison showed $125 and $25. No jobs, claim postings, payment dispatches or documents were created. The [intake workflow](workflows/intake.md) awaits approval. Queue discovery and specialist follow-up are next. The additional test routes exist only in the isolated drill.

## December 20 · RP-1733 / RP-1736 · Service site verification

In File intake, Claims Review or Benefits can confirm a service line on the original mixed receipt after enrollment and roster checks pass. Select the documented health system and location, enter a synthetic encounter reference and explicitly attest to the date and site. Corrections append to history. Duplicate receipts show the same history without edit controls.

The isolated drill compared $125 and $135 on two dated routes. Invalid roster evidence suppressed the comparison and blocked edits while retaining both records. Imported schedules are drafts. The source ID records a human assertion and does not independently authenticate an external record. No jobs, payments or remittances are created. The [intake diagram](workflows/intake.md) awaits review.

## December 20 · RP-1735 · Mixed receipts

Open Operations → File intake and expand a claim on a mixed receipt. Each accepted claim compares its verified patient with current registration history for every service date. Under Employers, the group code must match the roster employer and the roster version must identify a saved Reference data import. Neither a default roster nor the schedule from an unrelated run is used. Submitted group conflicts need Benefits review. Closing and reopening the file refreshes the comparison.

These are read-only findings. The team shown is the next contact. No assignment, new review job or payment is created. Pricing still needs verified system and location evidence. A single configured route cannot establish the encounter site. The local sample loader now rechecks stability after a concurrent staging link changes metadata and still rejects conflicting bytes.

## December 20 · RP-1787 · c0350ef

Dated claim rule drafts support claim-only handling or independent review through Plan Manager. Plan Manager browser checks covered linked drafts, mismatched scopes, stale versions, approval and unchanged claim finances.

## December 20 · RP-1724 · 6b5e8e5

Receipt and analyzer frames stayed fixed across segment selections. Close stayed visible and focus returned to the selected line at 320, 768 and 1210 pixels. Demo passed at 320, 390 and 430 pixels. Isolated reruns passed after a sample import error and a payment search timeout.

## Jira tracking

[RP-1718 · Rezilient Claims Platform](https://rezilient.atlassian.net/browse/RP-1718) covers the eight phase tasks and 40 subtasks. Phase links · [A](https://rezilient.atlassian.net/browse/RP-1719) · [B](https://rezilient.atlassian.net/browse/RP-1722) · [C](https://rezilient.atlassian.net/browse/RP-1729) · [D](https://rezilient.atlassian.net/browse/RP-1734) · [E](https://rezilient.atlassian.net/browse/RP-1741) · [F](https://rezilient.atlassian.net/browse/RP-1745) · [G](https://rezilient.atlassian.net/browse/RP-1749) · [H](https://rezilient.atlassian.net/browse/RP-1753). The build checklist and release approvals remain separate from Jira assignment.

### Publication checkpoints

- December 22 · RP-1743. [PR #204](https://github.com/Rezilient-Health/rez-claims/pull/204) passed at 1e13ad3 and [main f11cd1a](https://github.com/Rezilient-Health/rez-claims/actions/runs/51118451654). Earlier main runs [#201](https://github.com/Rezilient-Health/rez-claims/actions/runs/51118372241) and [#203](https://github.com/Rezilient-Health/rez-claims/actions/runs/51118423419) timed out waiting for acknowledgment and schedule conflict guidance. The full registered report drill passed locally on the merged baseline. Intermittent failure remains under investigation. Queue changes await hosted checks and review. Include in the daily work log and consolidated Jira review.

- December 21 · RP-1801 through RP-1805 created under phases E, G, F, H and H respectively. The [item map](SCOPE_LANES.md) references these subtasks. Verified parents, descriptions, assignment, creator and integrations label. The 24 original acceptance packages remain unchanged. Daily engineering log v131 includes [PR #55](https://github.com/Rezilient-Health/rez-claims/pull/55) at 2c48e9d. [PR #52 validation](https://github.com/Rezilient-Health/rez-claims/actions/runs/50873478989) passed. Merges and main checks remain separate.

- December 21 · [PR #54](https://github.com/Rezilient-Health/rez-claims/pull/54) opened at 2b09f27 after #52 and #53. The integration log v130 includes all commits through 2b09f27. Jira updates after b89e51b await approval.

- December 21 · [PR #51](https://github.com/Rezilient-Health/rez-claims/pull/51) merged. [PR head 9a8d036](https://github.com/Rezilient-Health/rez-claims/actions/runs/50853861928), [main 0de1bfb](https://github.com/Rezilient-Health/rez-claims/actions/runs/50856076468) and [main 8fc7ab6](https://github.com/Rezilient-Health/rez-claims/actions/runs/50852714837) passed. Timeline v127 still ends at #48. Daily review pending for #49–51 and RP-1790.

- December 21 · [PR #50](https://github.com/Rezilient-Health/rez-claims/pull/50) merged at `8fc7ab6`. PR validation passed. Employee access changes pending daily review.

- December 21 · [PR #49](https://github.com/Rezilient-Health/rez-claims/pull/49) merged at `934ad76`. Both PR and main checks passed. Managed processing and the #49 merge remain in the daily draft pending publication verification.

- December 21 · Integration timeline version 127 includes the #48 merge at `97e94bf`. The managed workspace changes await a timeline entry and daily RP-1790 review. Last confirmed Jira cutoff remains `b89e51b`.

- December 20 · Integration timeline version 126 includes `8c4a5ca`. PR #45 merged into main at `41d5c8f`. [PR #46](https://github.com/Rezilient-Health/rez-claims/pull/46) contains `444f8d6`. PR #46 merged at `ffc0a2c`. [PR #47](https://github.com/Rezilient-Health/rez-claims/pull/47) contains `0e52270`. Both passed hosted validation. The schedule and orchestration updates are pending daily publication review.

- [Integration timeline](https://rezilient.atlassian.net/wiki/spaces/Integratio/pages/251363329) · version 124 verified under [Rezilient Claims](https://rezilient.atlassian.net/wiki/spaces/Integratio/pages/251428865) on December 20, 2026. Daily history spans 516 commits through `c61f798` across the CI and feature branches. Check the latest published child before appending new commits. Local commits and synthetic checks only.
- December 19 · PR #21 merged as `be38a9b`. [PR #22](https://github.com/Rezilient-Health/rez-claims/pull/22) merged as `c3a80ed`. PRs #23–26 merged to main. PRs #27–32 merged to intermediate branches. [PR #33](https://github.com/Rezilient-Health/rez-claims/pull/33) passed validation at `b89e51b` and merged to main as `08fcca4`. December 19 · [11 comments](https://rezilient.atlassian.net/wiki/spaces/Integratio/pages/251363329) through `b89e51b` verified against approved text and author. [Phase map](https://rezilient.atlassian.net/wiki/spaces/Integratio/pages/251428865) includes RP-1787 through RP-1790. Updates to RP-1788, RP-1789, RP-1790 and RP-1738 after this cutoff await daily review.
- Jira · December 18 notes through `c275d02` published after approval. Verified the exact text, Richard Fong as author, and unchanged ticket metadata on RP-1718 through RP-1757. [Claims home and links to all 40 comments](https://rezilient.atlassian.net/wiki/spaces/Integratio/pages/251428865). The RP-1733 revision for `a49d216` and the G1.27 updates for RP-1733 and RP-1750 await approval. H2.55 and H2.56 add pending reporting updates for RP-1756 (38850). H2.56 through H2.61 update RP-1744 (38838) after approval. F3.12 through F3.18 add pending RP-1748 comparison, return, reply and manual review updates (38842). G2.8 through G2.14 add pending RP-1751 ledger evidence (38845). B2.17 adds a pending RP-1724 update (38818). Start from the dated Confluence summary, preserve the approved baseline and edit the existing daily notes.

Before the next build, run `git merge-base --is-ancestor c275d02 HEAD` and review `git log --reverse --format='%h %cs %s' c275d02..HEAD` against each live publication checkpoint. Preserve outstanding notes when the two checkpoints differ.

## External inputs

| Needed from | What unlocks the next step |
| --- | --- |
| Richard and infrastructure | Confirm test account, region, exact inbound, outbound and archive locations, retention and access. Follow [S3 readiness](S3_READINESS.md) for B3 and F2. |
| WakeMed and FinThrive | Supply licensed guides and code lists, companion identifiers, approved synthetic 837P, 837I and 835 examples, facility expectations and rejection rules for B1–B5 and F1–F3. |
| Contract, roster and QA owners | Verify source snapshots, approved schedule, independent expected amounts, fractional units, inpatient and lesser-of rules, adjustments, overrides, denial reasons and zero-pay treatment for C–F. |
| Alex, Sam and finance | Confirm grouping, release timing, bank confirmation format, posting and return rules, and review balanced examples for F–G. |
| Engineering, security and compliance | Review migrations and role provisioning, issuer, token and access policy, retention, BAA and model controls for A2, D4, E1 and H2. AI remains off. |
| QA and launch owners | Name operators, define alert thresholds, approve pilot access and record independent QA and partner sign-off for H1–H2. |

## Resume procedure

Read [the claims reference](../agent-ref.md), this file, PHASES.md and DECISIONS.md. Inspect Git status and recent commits. Resume the recorded item. Business decisions and missing guides still block their affected packages.

## Handoff history (append; do not replace)

### December 16, 2026 — PREP-01 — awaiting_review

- Previous: source review. Current: documentation framework ready for Richard’s verification.
- Created full handoff sections 0–18, preserved source deck/stack/standards, decomposed 24 packages into 72 tracked subtasks, and documented prerequisites and decisions.
- Created GitHub-rendered Mermaid architecture and shared Claude/agent tracking instructions. Directory READMEs reserve intended boundaries without implementing them.
- Next action: user verification; next implementation item A1.1, not started.
- Evidence: source comparison and local documentation checks; publication is recorded in Git history and the final repository link.

## Entry template for future work

Copy this template into a new dated history entry and update the current-value table, phase checklist and README together:

```text
Date / contributor / contribution mode:
Phase / package / exact item:
Previous item and evidence:
Current item / status:
Branch / base / relevant commits or PR:
Scope / assumptions / paths changed:
Verification commands, results and artifacts:
Decisions / blockers / owner needed:
Next concrete action:
Next item in this phase (or next phase with dependencies):
Required human approvals / outstanding risks:
```

### December 16, 2026 — A1.1/A1.2 complete; A1.3 verification in progress

- Authorization: Richard requested starting the app/framework; no further implementation-start confirmation is needed.
- Contributor: Codex, AI. Base `a08bd82`; branch `feat/a1-foundations`. Paths: apps/packages, workspace configuration, scripts, Docker/Compose, CI and tracking docs.
- Previous: A1.2; current: A1.3; next action: publish draft PR and verify hosted CI. Next Phase A item: A2.1, subject to Q1/Q3 resolution.
- Evidence: strict build and 8 tests passed; synthetic transport smoke passed; PostgreSQL healthy with SELECT 1; API/worker UID 1000; API direct/proxy status confirmed synthetic and processing disabled.
- S3: test SSO expired, exact claims prefix unknown; no real claim objects accessed.
- Remaining review: A1 implementation and state-design questions for A2. See A1_FOUNDATIONS_EVIDENCE.md for limits.

### December 16, 2026 — A1 implementation complete — awaiting_review

- Previous: A1.3. Current: A1 review. Next concrete action: review [PR #1](https://github.com/Rezilient-Health/rez-claims/pull/1). Next Phase A item: A2.1 after Q1/Q3 resolution, still not started.
- Implementation commit: `fbebb6e`. All three A1 subtasks are checked off; package acceptance remains pending human review.
- Verification: local build and 8 tests, synthetic transport, healthy PostgreSQL, non-root containers and headless Chromium page/API connection all passed. [Hosted implementation CI passed](https://github.com/Rezilient-Health/rez-claims/actions/runs/49923879631); final action-version updates are checked on the PR.
- Local preview: http://127.0.0.1:4311 with Compose API/worker/PostgreSQL running. See LOCAL_DEVELOPMENT.md for stop commands and persistence boundaries.
- Cloud limitation unchanged: test SSO expired; confirmed claims bucket/prefix needed. No real claim data accessed.
- Remaining risks and non-scope are recorded in A1_FOUNDATIONS_EVIDENCE.md.

### December 16, 2026 — A1.3 preview restored

Codex (AI) on feat/a1-foundations from 51e88d7. Both ports refused connections with Docker stopped and the host web process gone. Added a detached Compose web service, API restart policy, preview proxy, CI probes and local instructions. Compose startup passed and Chromium rendered the connected synthetic status through port 4311. Docker Desktop must stay running. A1 remains under review in PR #1. Next step is review and Q1/Q3 resolution before A2.1.

### December 16, 2026 — E2 synthetic preview awaiting review

Codex (AI) built a local review workflow over A1.3 on feat/e2-review-preview. Web, API, contracts and Compose volume support synthetic reviews. The build and nine tests passed. Chromium verified the queue and a review persisted through an API restart. The next step is feedback on the sample workflow. E2.1 production integration depends on E1, with A2 queue and state questions still open. No production package was accepted.

### December 16, 2026 — E2 preview header

Codex updated the web header on feat/e2-review-preview from e86b2fe. The SVG matches rez-code/rez-platform/apps/web/public/logoWhite.svg byte for byte. The Compose web build passed and Chromium showed the queue and logo at 320, 390, 710 and 1200 pixels. Next review the preview, then integrate E2.1 with E1.

### December 16, 2026 — E2 preview colors

Codex updated the web stylesheet from 9c495ef on feat/e2-review-preview. Compose rebuilt successfully. Chromium confirmed Platform navy, action blue and pale blue in the queue and drawer at 390 and 1200 pixels. Next review the preview, then integrate E2.1 with E1.

### December 16, 2026 — A2.1 receipts, local B3 intake and Demo separation

Richard requested parallel implementation while preserving the presentation workflow. Codex and parallel agents worked from 51711b2 on feat/a2-intake-workspace across web, contracts, API, domain, worker, db, containers, CI and documentation. Previous item was the synthetic E2 preview. This slice is ready for review. Next review the migration and address Q1/Q3 before implementing affected claim state and queue logic. A2.2 remains queued.

The local application build and 15 tests passed. The isolated PostgreSQL test verified concurrent receipt and audit behavior. Compose applied the local migration. Two synthetic transport files produced one original and one linked duplicate. Chromium verified the receipt link, Demo queue, existing Activity, direct reload and legacy route on desktop and mobile. The home page made no demo request. Demo history stays in its existing volume.

Only synthetic local transport is active. S3 access, X12 parsing, claim acceptance, remittance and payment workflows remain outside this slice. See [local instructions](LOCAL_DEVELOPMENT.md).

### December 16, 2026 — DEMO-01 — awaiting_review

- Following the A2.1 receipt and B3 archive slice, Codex implemented the [synthetic walkthrough](REVIEW_PREVIEW.md) for Richard’s review on `feat/demo-claim-lifecycle` from `9e055f3`. Scope covers the preview contract, API and tests, Demo web routes and tracking docs. Source scope includes the handoff's intake, E2, F and G workflows.
- `npm run check` passed 19 tests. Compose rebuilt API and web. Chromium verified the 837 drawer, escalation and resolution, $50 funding gap, $192.50 reservation and payout, 835 trace and 999 match, settlement, reconciliation, refresh and 390px widths. The intake API response stayed unchanged. The local volume retains reconciled WM-10468 and escalated WM-10470.
- One local user simulates all roles. No live claims, financial approvals or external transfers. Q2 remains open for 835 timing. Review DEMO-01 before returning to A2.1 remaining schema and A2.2 queue after Q1/Q3 resolution.

### December 16, 2026 — DEMO-02 — awaiting_review

Codex restored the original Review queue and Activity routes and moved local receipts to Demo → File intake at Richard’s request. This web-only navigation change follows DEMO-01. The preview history, intake API and role boundaries are unchanged. All 19 tests passed with `npm run check`. Compose rebuilt the web service. Chromium verified navigation and direct intake reload at 1280px and 390px, including separate requests for preview and intake. Next, review the demo before resuming A2.1 after Q1/Q3 resolution.

### December 16, 2026 — DEMO-03 — awaiting_review

After DEMO-02, Codex added read-only 837 and 835 review actions and links for individual runs in Pipeline, ClaimFlow and demoModel. This extends the synthetic intake and remittance walkthrough without changing APIs, roles or storage. Original X12 files remain unavailable. All 19 tests passed with `npm run check`. Compose rebuilt web. Chromium at 1280px and 390px verified 837P, 837I, the same 835 trace and amount from Payments and Outbound, direct links after refresh and unchanged preview records. Review these views with Richard before resuming A2.1 after Q1/Q3 resolution.

### December 16, 2026 — A2.1–A2.3 independent database operations — awaiting_review

Richard authorized continuing across phases with local synthetic data pending S3 folder access. After DEMO-03, Codex added the queue migration, JobStore and PostgreSQL tests on feat/a2-queue-foundation from 40f6ebe (handoff §§6, 8, 13–14). No worker routing, financial effects or permissions changed.

Applied migration 20261216000200 to claims_integration_test. Both database tests passed via npm run test:integration -w @rez-claims/db after generating and building. Verified duplicate enqueue, locked-row skipping, concurrent claims, backoff, stale lease fencing, recovery, atomic completion, rollback, concurrent control allocation, exhaustion, dead letters, pending alerts and audit rows. The store exposes recovery and pending alert operations. Scheduling, delivery and claim linkage remain pending. Q1/Q3 still block orchestration and claim states. Next independent work is C1.1. Human review remains open.

### December 16, 2026 — C1.3 schedule verification — awaiting_review

Codex implemented C1.1–C1.2 in contracts and db on feat/c1-schedule-model from 749d9f6, handoff §§6 and 9. Three isolated PostgreSQL tests passed after migration 20261216000300 via npm run test:integration -w @rez-claims/db. Replay, version conflicts, date boundaries, invalid ranges, integer amounts and proposed schedule exclusion verified. Signed fixture exists only during the test. No approval route, approved rates or pricing logic. C1.3 still requires human rate sign-off. Next C2.1.

### December 16, 2026 — C2.3 snapshot verification — awaiting_review

Codex implemented C2.1–C2.3 against synthetic member, employer and provider CSV files on feat/c2-snapshot-loader from fd91d7f (handoff §§2, 6 and 16). Migration 20261216000400 and four isolated PostgreSQL tests passed. Fixed headers, SYN- IDs, Y/N flags and non-overlapping inclusive ISO periods are a provisional test profile. Names and birth dates excluded. Validated records share an immutable-by-API JSONB snapshot with a source digest and one audit row per bundle. Concurrent replay, changed snapshots and atomic rejection tested. No production import or NPI check-digit validation. Next D1.1.

### December 16, 2026 — D1.3 eligibility holds — awaiting_review

Codex added date-specific coverage, engagement, Raleigh, employer and provider checks to packages/domain on feat/d1-eligibility from 077bf67. Two domain tests passed via npm test -w @rez-claims/domain. Tested inclusive boundary dates, multiple dates, missing member, expired provider, inactive or mismatched employer, invalid dates and missing coverage. Returns evidence pinned to a snapshot and review holds, without denial or payment effects. B5 integration and real source mapping await guides and source owners. D2 blocked by Q4. Continue B3 local storage coverage.

### December 16, 2026 — B3.3 offline exchange checks — blocked

Codex added the injected S3 adapter and revision detection in packages/integrations and packages/domain on feat/b3-object-exchange from 82e69f8. Eight integration-package tests passed via npm test -w @rez-claims/integrations. Verified read-only inbound, separate archive rehash, conditional writes, write-only outbound and opaque failures per §§8 and 13. No AWS calls or runtime changes. Live B3 verification awaits Richard and infrastructure per S3_READINESS.md. Continue independent F2 local delivery storage.

### December 16, 2026 — F2.3 local replay tests — awaiting_review

Codex added a synthetic-only journal and transport probe in packages/db and packages/domain on feat/f2-delivery-journal from 11b7a2a. Five PostgreSQL tests passed after migration 20261216000500. Verified a local file survives an interrupted confirmation, concurrent retries produce one file and normalized 999/TA1 results are correlated, replay-safe and conflict-checked. No actual X12 or external delivery. F2 integration waits on F1, Q2 and partner permissions. Continue independent F1.2 checks.

### December 16, 2026 — F1.2 arithmetic verification — awaiting_review

Codex added assertBalanced and Demo API approval/remittance checks in packages/domain and apps/api on feat/f1-balance-invariants from e6d3691 per §7. npm test -w @rez-claims/domain -w @rez-claims/api passed 11 tests including 1,000 seeded multi-line multi-claim runs and one-cent perturbations. No provider-level adjustments, release authorization or guide-backed 835 generation. Human sign-off pending. Continue B1 structural work.

### December 16, 2026 — B1.3 structural verification — awaiting_review

Codex implemented pure tokenization and envelope checks in packages/x12 on feat/b1-envelope-checks from e8fe585 per §7. Three tests passed via npm test -w @rez-claims/x12 including alternate separators, control and count failures, ordering and replay classification. See package README for the separator reference. Abstract fixture profile only. No live acceptance, licensed mappings or partner transactions. B1.2 requires guides. Continue B2.1.

### December 16, 2026 — B2.1 canonical contracts — awaiting_review

Codex added canonical contracts to packages/contracts on feat/b2-canonical-claim from 1553609 per §§6–8. Five contract tests passed via npm test -w @rez-claims/contracts. The boundary preserves opaque receipt, digest, envelope and segment provenance, exact unit strings, cents and service dates. Test structures are synthetic. Mapping actual partner loops and golden outputs requires approved samples and guides. No intake routing. Continue B5.1.

### December 16, 2026 — B5.2 duplicate signals — awaiting_review

Codex added domain preflight checks on feat/b5-intake-preflight from 58f772d per §§7–8. Six domain tests passed via npm test -w @rez-claims/domain. Checks required fields, date and claim shape, CI, configured payer, exact line totals, NPI checksum, exact duplicates and possible duplicates against supplied history. Duplicate comparison uses distinct service dates and sorted service tuples with multiplicity. It does not imply provider registration. No 277CA codes, acceptance or database routing. Continue D4 validation.

### December 16, 2026 — D4.3 synthetic advisory checks — awaiting_review

Codex added strict synthetic DTOs, candidate validation, timeout, retry, token cap and metadata-only audit callback under contracts/domain on feat/d4-advisory-controls from 1670600 per §10. Nine domain tests passed. Off and live modes never call the injected adapter. No model client, external AI, identifiers, autonomous actions or monetary output fields. Persistent audit, sampling and approval remain gated. Continue D5.2.

### December 16, 2026 — D5.2 review-all safeguards — awaiting_review

Codex combined canonical intake, eligibility, supplied pricing holds and balancing in the domain reviewGate on feat/d5-review-gate from 6051dca per §§6, 10 and 12. Ten domain tests passed including clean review, invalid amounts and multiple simultaneous holds. This pure local policy has no release or denial path. No database transitions pending Q3. Continue E1.1 backend policy.

### December 16, 2026 — E1.1 scoped role preflight — awaiting_review

Codex added review request, filter and role contracts and preflight in packages/contracts and domain on feat/e1-review-policy from 9ea721c per §11. Twelve domain tests passed. Requires an injected bearer verifier plus independently scoped actor, role and employer data. No admin bypass. Unapproved denial and override remain blocked. No mutation endpoint or token verifier configured and the synthetic Demo still uses a local reviewer. Continue G1.2 isolated safeguards.

### December 16, 2026 — G1.2 funding preflight — awaiting_review

Codex added read-only funding checks in packages/domain on feat/g1-funding-preflight from dad617f per §12. Fourteen domain tests passed. Tested separation of duties, employer scope, full funding, mixed batches, duplicate claims and shortfalls. No approval, account mutation or transfer. G1.1 and G2 rules remain with finance, followed by G3 bank operations. Continue H1.2.

### December 16, 2026 — H1.2 local recovery — awaiting_review

Codex added a real subprocess exit during job completion and the local evidence matrix on feat/h1-local-recovery from 994a3de per §14. npm run check passed 41 tests. Five PostgreSQL tests passed including process exit and one-file send recovery. npm run local:smoke and full Compose rebuild passed. Chromium verified landing page, Demo navigation and both 837/835 summaries at 1280px and 390px without mutating preview history. See LOCAL_EVIDENCE.md. Continue H2.1 runbook.

### December 16, 2026 — H2.1 local readiness review — awaiting_review

Codex added local poll health and read-only service and journal checks plus OPERATIONS.md on feat/h2-local-operations from 008efaa per §§13–14. npm run check passed 41 tests and all five isolated PostgreSQL tests passed. Docker rebuilt all services and npm run local:health verified healthy synthetic mode with two receipts, one duplicate and no unresolved journal rows. No AWS, partner, payment, model or pilot access. H2.1 still requires named operational owners. H2.2 is pending approvals. Resume B3.3 once Richard and infrastructure confirm test resources. Other independent inputs are in LOCAL_EVIDENCE.md and DECISIONS.md.

### December 16, 2026 — H2.1 local readiness review — awaiting_review

Codex extended npm run local:smoke on feat/h2-local-operations to exercise the receipt poller, verify archived bytes before synthetic envelope inspection, prove no automatic send and separately publish an explicit transport probe in a disposable directory. Passed locally. See PR #5, LOCAL_EVIDENCE.md, OPERATIONS.md and S3_READINESS.md for the remaining gates. No worker parsing or external publication enabled.

### December 16, 2026 — H1.1 integrated synthetic run — awaiting_review

Richard agreed to Q1 accepted-only queueing, Q3 independent statuses, configurable synthetic 835 timing at initiation, fixture rates and AI off. Codex implemented the local integration on feat/local-claims-integration from b3e532f across A2, B5, D1/D5, E, F, G and H1. See LOCAL_RUNS.md. Migration 20261216000600 applied. npm run check passed 41 tests, the isolated database suite passed five, and both trigger-mode runs passed all 14 synthetic scenarios including replay and concurrent approvals. Compose and local:health passed. Chromium exercised the $125 professional case through reconciliation, verified persisted history, mobile width and unchanged Demo history. Live S3, licensed mappings, production identities, policy and financial approvals remain gated. Next H1.3 after fixture and pricing acceptance.

### December 16, 2026 — D2.3 fixture holds — awaiting_review

Codex added local synthetic range precedence, integer basis points, explicit inpatient and unsupported-setting holds, rate and coverage evidence per §9. All 16 domain tests passed on feat/d2-local-candidates. No fractional units, FLAT policy or signed rates. Next H1.2.

### December 16, 2026 — H1.2 recovery verification — awaiting_review

Codex added blocked-run retry, isolated per-document publication, durable failed delivery visibility and exhausted pricing holds per §§8 and 13. Migration 007 applied. Five DB tests passed on rerun and both timing suites passed input collision, replay, output conflict and stale final lease checks. No live routing or deletion. Next F2.2.

### December 16, 2026 — F2.3 local response tests — awaiting_review

Codex added local 835 document IDs and SHA-256 checks, immutable response decisions, explicit 999 and TA1 rejection and operational counts. Five database tests and both trigger suites passed, including conflict, mismatched targets and retry checks. No X12 acceptance or real release. Next G1.2.

### December 16, 2026 — G1.3 shortfall tests — awaiting_review

Codex added a zero balance preset, durable funding wait and one top-up under batch lock. Worker build, web typecheck, five database tests and both journeys passed. No bank integration.

### December 16, 2026 — G3.3 local confirmation tests — awaiting_review

Codex added unique synthetic bank references, immutable confirmations and correction flow. Five database tests and both 14-case journeys passed. Finance sign-off remains open.

### December 16, 2026 — E1.3 review validation — awaiting_review

Codex rechecks eligibility, priced lines and totals against pinned synthetic source data. A balanced one-cent substitution failed with unchanged revision. Five database tests and both journeys passed. Local actors remain simulated.

### December 16, 2026 — D5.1 manual result outbox — awaiting_review

Codex reused unique approval events for pending results consumed atomically with reservations. Both timing journeys and five database tests passed, including concurrent approvals and pending results through shortfall. No automatic approval.

### December 16, 2026 — E2.1 local review queue — awaiting_review

Codex added search, age, employer and status filters with sanitized 837 and 835 views, eligibility, line rates, synthetic role labels and AI-off state. Both PostgreSQL journeys, five adapter tests and web typing passed. No real identities or overrides.

### December 16, 2026 — D4.3 offline sampling — awaiting_review

Codex added opt-in stub audit persistence and reproducible sampling from an externally selected closed cohort. No model calls. Output digest only pending retention policy. Workspace build and 45 tests, six database tests and both timing journeys passed.

### December 16, 2026 — H2.1 recovery access — awaiting_review

Codex added opaque cursor navigation for earlier runs and tested tie-breaking across ten concurrent timestamps. Workspace check passed with 46 tests. Six adapter tests and both journeys passed. Initial Chromium workflow passed including funding, mismatch correction, refresh and unchanged Demo. One Demo close timed out at five seconds and passed on a longer retry at both widths.

### December 16, 2026 — E1.3 local grant tests — awaiting_review

Codex added scoped stored synthetic grants and recorded reviewer identity, distinct encounter disposition and evidence receipt. Revoking either role prevented its action and retrying start did not restore it. Workspace build and 46 tests, six isolated PostgreSQL tests and both local workflows passed. Synthetic identities only.

### December 16, 2026 — H2.1 local operations — awaiting_review

Codex verified npm run check (46 tests), six isolated PostgreSQL tests and both 14-case journeys. Docker rebuild, npm run local:smoke and local:health passed. Chromium exercised filtering, zero opening balance, correction, acknowledgment, reconciliation and reload. Demo data stayed unchanged. Navigation and document checks passed at 1280 and 390 pixels. No live exchange, AI or payment. See external inputs above before resuming.

### December 16, 2026 — H2.1 worklist — awaiting_review

Codex added cross-run issue filters and exact run selection. Workspace check, six isolated database tests and both timing journeys passed. Chromium verified mobile navigation through the second page of holds. No alert delivery or production SLA configured.

### December 16, 2026 — B3.1 isolated S3 test — awaiting_review

Codex created new rez-claims-demo directories under the private test bucket and verified a generated test envelope, processing copy, archive, receipt manifest and pickup. No existing files used. npm run check passed including offline collision, changed-source and archive-corruption checks. See docs/S3_READINESS.md. The local worker remains disconnected from AWS and partner X12 remains gated.

### December 16, 2026 — B3.2 version-bound worker — awaiting_review

Codex separated S3 and local batches. Generated structural 837 inputs go through archive verification, receipt, review and pickup. Worker build and web typecheck, six DB tests, two local journeys and injected exchange/restart tests passed. Same-bucket demo only. No partner approval.

### December 16, 2026 — F2.2 S3 reply verification — awaiting_review

Codex verified new batch 3fd8fb63-895b-4d92-b70e-84000237adcf. Chromium processed synthetic professional and facility claims for $125 and $400, with a funding wait and corrected bank mismatch. Both reconciled after verified responses. 34 verified objects. A browser locator initially timed out before any action, then the confirmed batch passed including mobile and unchanged Demo. Workspace check, six DB tests and three flows passed. No real remittance or transfer.

### December 16, 2026 — F2.3 safe recovery — awaiting_review

Codex added explicit audited retries on failed pickup or response. The injected PostgreSQL exchange test verified interrupted pickup reused the recorded version, rejected stale retry requests, and kept both negative 999 and TA1 responses unreconciled. Worker build and web typecheck passed.

### December 16, 2026 — H1.2 exchange regression — awaiting_review

Codex exercised a second new S3 run 67b27ec9-d67a-41ab-bda1-c6fdce9d1089 using all 14 cases at initiation. 97 objects verified and three simulated claims reconciled for $550. Both host workers stopped after testing. Reports for both runs passed. npm run check (50), six isolated adapter tests, two local and two injected exchange journeys passed. Compose, health, smoke, Chromium navigation, document views, mobile and report download passed. See docs/LOCAL_EVIDENCE.md and docs/S3_READINESS.md. No external partner data, live model or real funds.

### December 16, 2026 — B3.1 independent receiver — awaiting_review

Codex · Separate sender and receiver with paginated discovery, generated-version allowlist and partial deliveries. Worker build, web typecheck and both injected PostgreSQL exchange journeys passed. Explicit AWS test follows final stack build.

### December 16, 2026 — H1.2 load and contention — awaiting_review

Codex · npm run test:load -- 15 verified 210 submissions, 165 pricing jobs and 15 settlements. Four simultaneous attempts per transition, 180 stale rejections and zero dead letters. Disposable DB only. No throughput guarantee.

### December 16, 2026 — H2.2 isolated restore — awaiting_review

Codex · 1,008 generated claims, 792 priced and 72 simulated settlements, 864 stale attempts rejected. npm run test:restore restored 14 receipts and 11 jobs with file hashes intact and resumed one 835. No live backup or approved recovery target.

### December 16, 2026 — E1.2 reviewer workflow — awaiting_review

Codex · Local team assignments, versioned notes and escalation history are scoped to simulated reviewer grants. Six isolated DB tests plus both local and exchange journeys passed including concurrent assignment and hold preservation. No override, denial or external note transmission.

### December 16, 2026 — C1.3 synthetic reference management — awaiting_review

Codex · Reference JSON template, diff, import and run pinning added. npm run typecheck and node scripts/reference-drill.mjs passed. Changed rate priced at $99, prior run stayed at $125, changed roster held facility. No activation on S3 or production.

### December 16, 2026 — G3.2 register — awaiting_review

Codex · Added simulated run register with approved, outstanding, reserved, paid and unmatched amounts, filters, exception checks and CSV. All six DB tests and four journeys passed including funding waits, mismatches and negative responses. Accounting rules remain external.

### December 16, 2026 — H2.1 adjustable alerts — awaiting_review

Codex · Added adjustable age, delivery, reply and worker thresholds to alert API, UI and health CLI. Local test defaults only. Typecheck, six DB tests and both local and exchange journeys passed including aging and immediate alerts. No external delivery.

### December 16, 2026 — E2.3 browser automation — awaiting_review

Codex added Chromium CI coverage. Local checks, browser, health and restore passed. See [local evidence](LOCAL_EVIDENCE.md) for load and split S3 testing. Partner acceptance remains open.

### December 16, 2026 — E2.4 received file viewer — awaiting_review

Codex verified row selection, keyboard reopen, parsed fields and digest-matched file text in Chromium at 1280 and 390 pixels. All four synthetic S3 claims resolved through the local API without AWS calls. API tests passed. File text is regenerated from a known fixture and verified against the receipt. No arbitrary archive access. Browser CI uses Ubuntu 24.04 and permits empty activity history.

The clean CI install exposed two test assumptions. Browser assertions now create a separate completed synthetic remittance without changing Demo. The invalid employer test now targets the exact CSV field even when the generated member ID begins with SYN-E. All six local database integration tests passed.

### December 16, 2026 — E2.5 operations workspace — awaiting_review

Codex implemented eight [Operations tools](OPERATIONS_WORKSPACE.md) under sections 8–14. Migration 19 adds settings, replay links and return uniqueness. Local verification passed npm run check, DB integration, both local and injected exchange journeys, operations drill, restore, Chromium at desktop and phone widths, and local health. A concurrent build caused transaction timeouts on the first integration run. The rerun passed. A separate Demo claim advanced during a browser run, so the local presentation test now checks all 18 intercepted writes and CI also compares the complete shared snapshot. Controls are simulated, production authority and policy remain open. No live exchange or payments.

### December 17, 2026 — E2.6 reviewer labels and integration profiles — awaiting_review

Codex added clickable reviewer notes, searchable labels and ten offline integration routes under sections 8 and 11–14. See [integration plan](INTEGRATIONS.md) for A2, B3, E1, F2, G1–G3 and H1/H2 dependencies. npm run check, operations drill, browser checks including the complete Demo, and in-process save/reload validation passed. The later expanded database round trip awaits CI after two automatic approval timeouts. No connections, secrets or transfers activated.

### December 17, 2026 — E2.7 guided claim review — awaiting_review

Codex connected Review queue and Activity to the Operations read model and added guided local review for sections 8, 11 and 12. No role or release policy changes. npm run check, operations drill, both browser suites and local health passed. Chromium confirmed the selected receipt opens from the main queue without loading Demo on desktop and mobile. The presentation flow passed separately. Registry access timed out so the local preview uses read-only compiled web, contracts and database mounts over existing images. A standard rebuild can replace the mounts when connectivity returns.

### December 17, 2026 — E2.8 escalation resolution and Demo queue — awaiting_review

Codex implemented Richard’s queue and escalation request in the web client. Operations shows the request, assigned team, follow-up notes and resolution using existing review commands. A return leaves any original hold and approval controls intact. Demo starts in Review queue and opens the selected walkthrough. No changes to permissions, payment release or partner access. Web build, npm run test:browser and node scripts/operations-browser.mjs passed with desktop and mobile coverage. The additional WM-10479 reopen case passed in an isolated preview store. The workspace build passed. Four API tests could not bind localhost in the sandbox. Automatic approval timed out for rerunning npm run check and the expanded browser script with the additional reopen case. Rerun both with localhost access. GitHub fetch and PR status requests timed out. Review locally and publish the branch when GitHub connectivity returns. No acceptance granted.

### December 17, 2026 — B3.4 synthetic API exchange — awaiting_review

Codex added a loopback adapter and disposable worker test for B3 and F2. All ten integration package tests, npm run test:exchange and the Operations drill passed. Verified 14 generated submissions, archived responses, restart, lost confirmation and reconciliation. The earlier E2.8 npm run check, extended Operations browser suite and local health rerun passed. No live settings, partner validation or release permissions changed.

### December 17, 2026 — G1.4 simulated bank connector — awaiting_review

Codex implemented a synthetic bank port, loopback adapter and mock bank under G1–G3. All 12 integration package tests and npm run test:exchange passed. The register showed zero net paid and 12500 cents outstanding after replaying a return. No live ACH, releases, bank credentials or changes to Demo. Provider mapping and finance approval remain open.

### December 17, 2026 — B3.5 isolated SFTP exchange — awaiting_review

Codex added SSH key authentication and host pinning to the isolated SFTP test for B3/F2. npm run check passed 56 tests. npm run test:exchange, npm run test:browser and node scripts/operations-browser.mjs passed. Wrong key and pin, replay, conflict, archive, delivery and return checks passed. SSH is a test dependency only. No network destinations from Settings are active.

### December 17, 2026 — E1.4 synthetic authenticated sessions — awaiting_review

Codex added optional per-request authentication to the API for E1 and a disposable JWT issuer to the test harness. npm run check passed 56 tests. Both npm run test:exchange transports passed with denied cross-role actions and blocked approval during escalation. The Operations drill passed with a pg concurrent query deprecation warning. No production authentication, persistent identity or actor attribution is claimed. The default local service and Demo retain existing roles. Review the rehearsal before connecting external systems.

### December 17, 2026 — E1.5 employee roles and partner boundaries — awaiting_review

Codex implemented Richard’s employee and SFTP direction under E1/E2 and B3/F2. See [connector map](CONNECTOR_MAP.md). Role checks use the stored owner under the batch lock. The mock partner uses a separate key and can drop new claims, collect remittances and upload responses. npm run check passed 56 tests. npm run test:exchange and both browser suites passed, including role restrictions, specialist returns and independent Demo. Local API preview uses a read-only compiled mount. Okta is provisional. No live account, partner route or rate activated. Await the fee schedule and scenario transcript before pricing changes.

### December 17, 2026 — E1.6 simulated employee sign-in — awaiting_review

Codex implemented E1.6 simulated employee sign-in for the local synthetic workspace. API tests and mobile employee browser test passed with sign-out, revoked cookies, restricted role, Demo access and sandbox reset. No Okta credentials or persistent identity. No live access or approvals granted.

### December 17, 2026 — E2.9 connector checks — awaiting_review

Codex implemented E2.9 connector checks for the local synthetic workspace. All 11 API tests passed, including every supported flow and transport combination. Operations browser and both isolated exchange rehearsals passed. S3 and HTTP receivers are in memory. SFTP and bank servers bind only loopback. No live access or approvals granted.

### December 17, 2026 — H2.4 processing controls — awaiting_review

Codex implemented H2.4 processing controls for the local synthetic workspace. Disposable PostgreSQL schedule drill passed for concurrent workers, backlog, limit and cancellation. Additive migration deployed only on local Postgres. API and worker healthy with scheduling off. The worker uses a read-only preview mount. No live access or approvals granted.

### December 17, 2026 — E2.10 escalation operations — awaiting_review

Codex implemented E2.10 escalation operations for the local synthetic workspace. Browser and dual transport tests passed. Pricing transferred a case to Benefits, the original request time remained intact, and unauthorized returns and premature approval were denied. No live access or approvals granted.

### December 17, 2026 — C1.4 reference administration — awaiting_review

Codex implemented C1.4 reference administration for the local synthetic workspace. Eight contract tests, reference database rehearsal and desktop/mobile browser checks passed. Historical prices remained pinned. Fee schedule, transcript and independent expected payments remain pending. No live access or approvals granted.

### December 17, 2026 — G3.4 payment and exception operations — awaiting_review

Codex implemented G3.4 payment and exception operations for the local synthetic workspace. Nine contract tests and Operations browser suite passed. Verified repeated, mismatched and unknown rows, confirmed a synthetic settlement and saw the prior posting after refresh. No real bank input supported. No live access or approvals granted.

### December 17, 2026 — H1.4 reporting and audit — awaiting_review

Codex implemented H1.4 reporting and audit for the local synthetic workspace. All 61 workspace tests, browser flows, HTTP/SFTP exchange, operations drill, smoke and local health passed. Verified returned and outstanding totals, audit pagination and role restrictions. After reproducing a generated-key parsing issue, 150 SFTP probes passed with fixture validation. See LOCAL_EVIDENCE.md for the pg deprecation warning and test limits. Next inputs include the schedule and scenario transcript, employee identity policy, partner guides, SFTP provisioning and bank sandbox. No live access or approvals granted.

### December 17, 2026 — C1.5 private workbook staging — awaiting_review

Codex implemented local staging and browser review only. Python synthetic test and web typecheck passed. Two private workbooks staged with 4,317 professional, 886 ASP, 73 facility and 46 note rows. No activation. See DECISIONS.md for human review.

### December 17, 2026 — C2.4 provisional claims identity — awaiting_review

Codex updated synthetic intake, local PostgreSQL migration, contracts, Operations detail and tests. No new role permissions, MPI calls or external data. Backfill linked 490 decoded submissions to 12 synthetic people, leaving 36 undecoded submissions unlinked. npm run check (61 tests), operations drill, repeated 210-claim load, exchange, schedule, desktop/mobile browser and offline workbook review passed. A load run during Docker build stopped at 2/14 in one batch. Two subsequent full runs passed. Cause unconfirmed. Local health shows reconciliation overdue on a simulated run. Follow up on the load interruption under resource contention. Richard deferred ownership and onboarding. See DECISIONS.md.

### December 17, 2026 — D5.4 claims automation map — awaiting_review

Codex mapped handoff §§9–12 to localPricing, reviewGate and LocalClaims in docs/CLAIMS_AUTOMATION.md. Verified document paths and git diff --check. Documentation only. No changes to pricing, role permissions, AI mode or live integrations. Contract, ownership and automation sign-off remain open.

### December 17, 2026 — D4.4 synthetic investigation assistant — awaiting_review

Codex integrated nine synthetic Claude CLI guides under D4, handoff §10. Fixed fictional topics only. Browser switch defaults on. No live model, permissions, pricing or workflow change. Web build, npm test (62), git diff --check and operations-browser.mjs passed including off-switch reload, review, payment and reconciliation. Verified WM-10479 and WM-10470 on mobile. CLI generation is offline from the app and repeated scenarios share guidance. Live inference and automatic finalization remain off.

### December 17, 2026 — D4.5 Codex CLI investigation guides — awaiting_review

Codex CLI regenerated all nine fictional D4 guides. Reviewed generated text, ran web build, npm test (63 passed), git diff --check and desktop/mobile operations-browser.mjs including attribution, switch and complete synthetic claim flow. No live inference, claim uploads, permission or financial changes.

### December 17, 2026 — H1.5 employer group and reporting test plan — awaiting_review

Codex mapped the internal meeting to 13 synthetic acceptance cases in docs/EMPLOYER_SCENARIOS.md. Reviewed local pricing, synthetic identity and current reporting scope. Verified unique scenario IDs, phase entries and git diff --check. Documentation only. These cases are planned, not executed. No changes to privacy, ownership, benefits or payment policy.

### December 17, 2026 — C2.6 eligibility matching and mixed-group synthetic fixtures — awaiting_review

Codex added synthetic contracts, an isolated routing function and six domain tests for ID-01–04 and GR-01–03. npm run check passed all 69 tests. git diff --check passed. No app routing, permissions, MPI, persistent onboarding, financial or demo changes. See EMPLOYER_SCENARIOS.md for evidence and remaining checks.

### December 17, 2026 — C2.7 review routing evidence and roster requirements before intake integration — awaiting_review

Codex added a read-only Operations comparison for the selected synthetic baseline run. The dry run models groups, plans, identities, contracts and funding. No access, active routing, financial or identity ownership changes. npm run check passed 71 tests. operations-browser.mjs passed including mobile layout, Benefits and Pricing filters, unchanged selected run and end-to-end Demo. Web preview uses a read-only dist mount. Confirm external identifiers separately under C2.9.

### December 17, 2026 — C2.8 synthetic group onboarding and enrollment history — awaiting_review

Codex added synthetic employer setup and dated coverage in Operations, contracts, API and PostgreSQL. Admin and sandbox only. Append-only history with transactional audit and unique revisions. npm run check (71), disposable operations-drill.mjs, operations-browser.mjs and employee-browser.mjs passed. Verified overlapping and concurrent edits, permissions, renewals and baseline isolation. The local preview uses /private/tmp/rez-employers-preview.yaml to mount matching builds. No MPI, ownership decision, active pricing or bank assignment. Synthetic reference codes and role-level simulated audit only.

### December 17, 2026 — C2.10 compare registered group routes against selected synthetic claims — awaiting_review

Codex linked dated synthetic enrollment history to a read-only comparison in Operations → Employers. Verified plan changes across service dates, funding conflicts, rejected claims and group isolation. npm run check passed 72 tests. operations-browser.mjs confirmed matched and missing coverage, unchanged run and full Demo. No changes to permissions, payment, pricing, identity or escalation state. System and location remain explicit simulated inputs.

### December 17, 2026 — C1.6 private proposed schedule simulation and exceptions — awaiting_review

Codex added private proposal simulation (handoff §9, Q4). npm run check passed 76 tests. operations-browser.mjs passed after waiting for asynchronous 835 publication before comparing unchanged claims. Full workbook offline mobile test passed. Independent Python decimal check of 8,634 professional cells at three test units matched both half-up calculations including 20 nonnumeric holds. No committed source rates, pricing approval, role or payment changes.

### December 17, 2026 — C1.7 compare private schedule versions using independent synthetic expectations — awaiting_review

Codex added browser-only proposal comparison, staging labels and independent allowance checks. npm run check passed 78 tests. Operations browser, standalone Python staging regression and label traversal checks passed. Offline mobile same-file comparison showed zero differences and zero ambiguous keys. Only one private workbook pair is available. Changed-version behavior tested on fictional data. No real terms, new roles, approvals or financial writes.

### December 17, 2026 — D2.5 synthetic benefit scenarios — awaiting_review

Codex implemented fictional PL-01 and PL-02 comparisons in Operations → Benefits. npm run check passed 83 tests and operations-browser.mjs passed on desktop and mobile including the demo. No changes to financial processing, access or active coverage. In-memory deterministic ordering only. D2.4 retains external accumulator concurrency and approved business examples.

### December 17, 2026 — H1.6 scoped employer and carrier reporting simulations — awaiting_review

Codex added isolated RP-01–03 and YZ-01 sample report projections, employee role checks and CSV previews. npm run check passed all 88 tests including direct requests. operations-browser.mjs verified audience and group isolation, sample exports, desktop/mobile and the presentation workflow. Employee test grants apply only to fictional outputs. External recipients, Yuzu integration, contract baselines and policy fields remain open.

### December 17, 2026 — H1.7 report attribution for registered groups and recorded synthetic payments — awaiting_review

Codex added a synthetic admin-only registered group report using a consistent PostgreSQL snapshot and separate payment event totals. npm run check (91), disposable operations-drill.mjs and desktop/mobile operations-browser.mjs passed. Tested settlement, return replay, ambiguity, denied access, unmatched and held-out totals. Current enrollment attribution is provisional. No bank, reporting delivery or identity changes.

### December 17, 2026 — D5.5 measure automation eligibility against actual synthetic review outcomes — awaiting_review

Codex added a read-only preflight comparison in Operations → Tests. npm run check passed 91 tests. operations-browser.mjs and disposable operations-drill.mjs verified five candidates among eleven accepted fixtures, invalid evidence, mismatched approval and persisted duplicate resolution history. No write paths, access changes, independent model checks, pricing approvals or automatic finalization.

### December 17, 2026 — E1.7 employee identity readiness and mapped-role validation — awaiting_review

Codex added a fictional employee group check to the signed issuer drill and Operations Access preview (§11). npm run check passed 93 tests. npm run test:exchange passed HTTP and SFTP with disposable databases and synthetic bank, 835 and return. node scripts/employee-browser.mjs passed mobile mapping, unchanged permissions, sign-out and Demo isolation. The exchange emitted a pg concurrency deprecation warning. Okta, production groups and human acceptance remain open.

### December 17, 2026 — E1.8 verify role changes and revocation on pending review actions — awaiting_review

Codex tested pending approval, reserve and return after session changes, revocation and batch disablement (§11). API now reports denied grants as 403. The user sees an access explanation. npm run check passed 93 tests. HTTP and SFTP exchange drills passed including unchanged claim snapshots after denial. Web build and operations-browser.mjs passed with an actual mid-review revocation, restored approval, desktop and mobile Operations and full independent payment Demo. Synthetic only. Live identity, release and deployment remain unapproved.

### December 17, 2026 — H2.6 investigate exchange database concurrency warnings and test recovery — awaiting_review

Codex separated related overview reads inside one repeatable-read transaction. Exchange assertions now verify revoked roles, approval, bank reference, return and sent document status. npm run check passed 93 tests. Both exchange transports and operations-drill passed with --throw-deprecation. Restore passed with matching bytes, 14 receipts, 11 jobs, one settlement and one resumed 835. Load passed with 210 synthetic claims, 240 contention attempts and zero dead letters. Operations and employee browser checks passed including full independent Demo after the API restart. Local synthetic evidence only. Production volume, recovery objectives and human approval remain open.

### December 17, 2026 — H2.7 verify local readiness and document remaining acceptance dependencies — awaiting_review

Codex reviewed the 24 packages and mapped implementation evidence and remaining decisions in [READINESS.md](READINESS.md). Compared headings and checked links. The review identified missing durable result dispatch, manual test evidence and line overrides. No gate accepted.

### December 17, 2026 — D5.6 durable synthetic review result outbox and replay checks — awaiting_review

Codex corrected the H2.7 assessment after inspecting migration 20261216001100_local_result. The existing unique APPROVE event is the outbox. Payments now displays its state and backend validation blocks mismatched approvals or reservations through payout. No migration or autonomous consumption. npm run check passed 95 tests. Operations drill proved one-cent corruption rolls back a batch and prevents initiation. Restore consumed a pending facility approval once after recovery. Exchange passed both transports. Operations and browser scripts passed including the independent Demo, shortfall, settlement correction and CSV. One 3-run load attempt stopped with ARCHIVE_FAILED. Fresh rerun passed 42 claims and 48 contention attempts. One browser run stopped with WORKER_FAILED after four receipts. Retry restored all 14 with the same first four IDs and the full browser rerun passed. Underlying causes remain unconfirmed. Track safe diagnostics in H2.8. Finance and human release gates remain open.

### December 17, 2026 — F3.4 synthetic manual remittance review packet for professional and facility claims — awaiting_review

Codex added npm run test:remittance and [review instructions](REMITTANCE_REVIEW.md) covering 837P and 837I under both triggers. Each run balanced 90000 billed, 37500 adjusted and 52500 paid cents. Tampering blocked before publication and reconciliation. Local synthetic JSON only. npm run check passed 95 tests, HTTP/SFTP, restore and Operations desktop/mobile with full independent Demo passed. Concurrent mock exchange hit a 5-second transaction expiry and a separate pinned browser run stopped after two receipts. Matched local claim transactions to the 15-second group limit, recovered all 14 preserving those receipts, then both mock exchange cases and npm run test:browser passed sequentially. Intake root cause unconfirmed. Actual X12 and partner acceptance remain gated.

### December 17, 2026 — H2.8 safe archive and worker failure diagnostics and recovery — awaiting_review

Codex added fixed intake stage names to the failure audit and run detail with retry guidance. No raw errors or identifiers in stage labels. npm run check passed 96 tests. npm run test:restore covered the database restore and a forced stop after two claims, preserving receipt IDs, 14 total receipts, 11 jobs and one stop stage after administrator retry. Both local trigger tests and both mock exchange tests passed together on rerun. One earlier worklist assertion intermittently missed a stopped batch. Original intake interruptions remain unexplained. Operations browser passed including a mocked stopped-run view on mobile and the full independent Demo. No live partner connections.

### December 17, 2026 — E1.9 reasoned synthetic line override and balance checks — awaiting_review

Codex added a nullable proposal to synthetic escalation history and applied migration 20261217000400 to local preview. Only a reviewer can request a change, with a reason, balanced preview and pinned repricing. Automatic overrides remain disabled under Q4. npm run check passed 99 tests. Signed line-proposal and operations drills passed including revocation, concurrency and the original 15000-cent 835. Operations browser passed mobile preview, specialist return and full Demo. Separate npm run test:browser timed out during intake. The new run subsequently completed all 14 claims. The fixture folder has 854 files and each local poll scans all entries. H2.9 will target that cost and repeat verification.

### December 17, 2026 — H2.9 scope local fixture polling to the current batch — awaiting_review

Codex scoped local generated intake to exact expected keys with directory, traversal, symlink and existence checks. Ordinary inbound, S3 and partner test listings remain unchanged. On fresh generated data the same 14 keys took 1 ms versus 41 ms across 854 entries in one local comparison. npm run check passed 100 tests. Both browser suites passed including mobile, independent Demo, Pricing return and remittance. Earlier timeout root cause remains unconfirmed.

### December 17, 2026 — E2.11 filter the review queue using verified employer coverage and surface ambiguous matches — awaiting_review

Codex reused registered report coverage matching on the landing queue and claim view. Group selection is a read-only simulation for admin, reviewer, benefits and sandbox. No plan, coverage IDs or enrollment rows added to queue results. Other roles receive no label. Confirm live permissions and ownership separately. npm run check passed 101 tests. Operations drill verified the two API views, missing identity, registered groups, role exclusions and unchanged baseline. Operations browser passed filtered mobile queue reload, claim navigation, independent Demo and desktop checks.

### December 17, 2026 — H1.8 check reporting exports against employer and carrier scope boundaries — awaiting_review

Codex moved the synthetic audience CSV to the API and rechecks report role and scope for each download. npm run check passed 103 tests, including direct access after logout, duplicate filters, role changes, inclusive dates, group, site and reversal checks. scripts/report-browser.mjs verified real mobile downloads and signed-out denial. Operations initially timed out reloading employer setup. Separate rerun passed desktop, mobile and full Demo. Synthetic grants only. No partner release.

### December 17, 2026 — H1.9 registered employer performance and savings report readiness — awaiting_review

Codex implemented internal synthetic employer CSV filtering, approval reconciliation and mobile downloads under H1. No external delivery or savings baseline. npm run check passed 104 tests. Isolated operations-drill, registered-report-browser and report-browser passed, including overlapping coverage, reversal, mismatched approvals and role denial. operations-browser passed Demo and desktop/mobile Operations on rerun after an 18-second Specialist note timeout. Human review remains open.

### December 17, 2026 — H1.10 reconcile multi-group and unresolved reporting across synthetic runs — awaiting_review

Codex added an internal comparison across separate synthetic runs under Operations → Reports. npm run build -w @rez-claims/web and node scripts/registered-report-browser.mjs passed after synchronizing the browser drill with the baseline refresh. Mobile checks cover both delta directions, unresolved claims, missing group rows and reset on run change. The two reads are independent snapshots. The CSV remains single-run and excludes unresolved claims.

### December 17, 2026 — H1.11 verify reconciliation against inconsistent report totals — awaiting_review

Codex added shared contract validation for H1. Report reads and CSV generation reject duplicate group/plan rows, inconsistent counts, excluded claims, unbalanced cents and journal discrepancies. People can appear under multiple plans. npm run check passed all 105 tests with local loopback enabled after sandbox EPERM. Both registered-report-browser and report-browser passed against the refreshed local preview, including isolated PostgreSQL. No changes to authorization, active funding or external delivery. Finance review and production reporting approval remain open.

### December 17, 2026 — G1.5 review funding boundaries for mixed employer batches — awaiting_review

Codex implemented a read-only funding comparison in Operations → Payments under handoff §12. A single local run supplies pending approvals, synthetic mappings supply group, account and payee. npm run check passed 107 tests and node scripts/registered-report-browser.mjs verified mobile mixed groups, missing routes and payees, and unchanged PostgreSQL run data. No new payment authority. Production grouping and TRNs await Finance.

### December 17, 2026 — G1.6 simulate independent balances and shortfalls by funding source — awaiting_review

Codex implemented account-level funding simulation under §12 with dollar inputs, cents validation and no cross-employer transfers. npm run check passed 108 tests. node scripts/registered-report-browser.mjs verified the one-cent gap, surplus isolation, invalid precision, exact coverage, exception handling, clearing and no database writes to claims. These values are hypothetical only.

### December 17, 2026 — G1.7 verify separation of preparer and payment approver for simulated reservations — awaiting_review

Codex implemented §12 checks on synthetic reviewer and finance IDs in approval, reservation, payment, report, return and 835 paths. npm run check passed 109 tests. operations-drill and test:remittance rejected altered actors with rollback and verified both triggers for 837P and 837I. registered-report-browser passed. operations-browser timed out waiting for Already posted once, then passed Demo and Operations with an added HTTP settlement assertion. No live identity verification. Older runs without actor evidence require review.

### December 17, 2026 — G1.8 verify mixed-claim reservations against their shared batch trace — awaiting_review

Codex implemented an append-only approval snapshot for local grouped reservations under §12. Every claim and amount is compared before payout, remittance, return and registered reports. Applied the additive migration to the local preview after 109 workspace and six PostgreSQL tests passed. operations-drill verified sibling amount changes, detached and foreign traces, missing approvals and concurrent reservations. test:remittance passed both triggers. test:restore restored a grouped reservation, verified ledger net and published one 835. Legacy grouped runs without a snapshot require review. This is internal evidence only.

### December 17, 2026 — G1.9 expose batch reconciliation and receipt links in Operations Payments — awaiting_review

Codex implemented Operations payment evidence and 837 access with a repeatable snapshot. The server checks all claims in the group. A one-cent sibling discrepancy disabled initiation during the mobile registered-report-browser drill. Serial reads cleared a driver warning. operations-drill, recovery and registered-report-browser passed under --throw-deprecation. npm run check passed 109 tests. operations-browser initially saw a settlement conflict while the worker published the 835. It passed Demo and desktop/mobile Operations after waiting for the publication revision. Stale updates remain blocked. No live payment approval.

### December 17, 2026 — G1.10 surface group trace exceptions in the operational worklist — awaiting_review

Codex reused the G1.8 reservation check in local alerts and worklist filtering. The queue shows each affected claim once and suppresses payment prompts. npm run check passed 109 tests. An initial disposable run remained pending after four rapid polls. Updated the harness to poll the actual pending queue with a per-run deadline. Strict operations-drill, registered-report-browser and contention tests passed. The mobile test navigated to batch evidence through the filtered worklist. The 15-run test processed 210 submissions, 165 pricing jobs and 15 remittances. It rejected 180 of 240 competing commands as stale with zero dead letters. No historical records were repaired.

### December 17, 2026 — G1.11 rehearse payment exception recovery across restored synthetic batches — awaiting_review

Codex added a second 835 evidence check at commit under §12 and a restore drill for two held claims plus a separate delivery. npm run check passed 109 tests. Strict recovery and remittance-packet drills, plus test:exchange over loopback HTTP and SFTP passed. Verified no premature send, duplicate settlement or repeated failure audit. The injected trace was restored only inside the drill. External file delivery and a database commit cannot be atomic. A real partner receipt still needs verification.

### December 17, 2026 — H2.10 verify delivery backlog fairness and retry after repeated failures — awaiting_review

Codex added separate local pages of 100 new documents and eight retries per poll with durable rotation. Migration applied locally after six integration and two fake S3 tests passed. npm run check passed 109 tests. The new strict delivery-backlog drill verified 52 unique deliveries after outage and 104 existing files recovered without replacement. Recovery, loopback HTTP and SFTP exchange and desktop/mobile Operations with independent Demo passed. These limits are local choices. Real partner throughput and retry policy remain open.

### December 17, 2026 — D4.6 enforce bounded synthetic Codex investigation and safe failure logging — awaiting_review

Codex tightened offline synthetic guide authoring under §10. One attempt, timeout, bounded file acceptance, strict wording and hash-only content metadata. node --test scripts/demo-investigation.test.mjs passed all five tests, including an isolated failing CLI shim and unchanged existing notes. No live model invoked. These controls do not cap provider token billing or enable runtime auto-finalization.

### December 17, 2026 — D3.4 cross-check reviewer holds against the documented exception inventory — awaiting_review

Codex mapped the 13 §8 holds to explanations and actions in Operations → Tests and reviewer detail. The 14-case baseline currently exhibits five documented reasons plus separate local holds. npm run check passed 112 tests. The strict mobile registered-report-browser drill verified observed and absent reasons, zero payment, receipt linkage and unavailable approval on a held claim. operations-browser passed independent Demo and desktop/mobile Operations. No pricing, sign-off, disposition or release rule changed.

### December 17, 2026 — D3.5 test exception routing suggestions against reviewer roles and escalation ownership — awaiting_review

Codex added advisory Benefits and Pricing suggestions, stored the simulated acting role on new review actions and separated it from the destination in history. The optional column remains empty on legacy rows. Six integration tests, 112 workspace tests, API and SFTP exchange and strict mobile handoff checks passed. The broad reviewer flow initially could not find a new funding alert among historical traces. Added a selected-run filter before alert pagination, verified isolation across batches in operations-drill and passed employee-browser and test:browser at 1280 and 390 pixels. Migration applied to local preview. Suggestions do not assign cases and specialist returns do not clear holds. Actual employee identity authorization is still external.

### December 17, 2026 — D3.6 verify all documented hold paths with independent synthetic scenarios — awaiting_review

Codex implemented the §8 synthetic hold checks in contracts, domain, local API and Operations Tests. npm run check passed 113 tests. scripts/registered-report-browser.mjs passed on mobile with isolated PostgreSQL and scripts/operations-browser.mjs passed desktop, mobile and independent Demo through reconciliation. All 13 reasons individually blocked preflight and the clean control passed. Simulated grants and advisory responses only. No external calls, decision writes or human approvals in this check. C1.3 sign-off remains open.

### December 17, 2026 — C1.8 check effective signed schedules against claim dates without activating rates — awaiting_review

Codex added date-only schedule review under Operations Reference data. Admin and sandbox only. Contracts, domain, db, API, web, operations guide and browser scripts updated. npm run check passed 115 tests. scripts/registered-report-browser.mjs verified 11 accepted and 3 rejected, proposal, one signed fixture, overlapping fixtures, role denial and unchanged claim snapshots in disposable PostgreSQL. Shared operations-browser initially timed out at settlement and later the synthetic SFTP display. Subsequent initiation and settlement passed and direct shared SFTP and bank checks returned 200. Cause unconfirmed. scripts/isolated-operations.mjs passed the full Demo and desktop/mobile Operations. No contract scope inferred. Human approval C1.3 remains open.

### December 17, 2026 — C1.9 compare proposed schedule dates with selected claim batches before sign-off — awaiting_review

Codex added date impact to the admin and sandbox reference editor, domain period comparison, operations guide and tests. npm run check passed 116 tests. scripts/registered-report-browser.mjs showed 11 claims and 12 lines leaving the period, recovery at the inclusive boundary and invalid date suppression. scripts/isolated-operations.mjs passed desktop, mobile and Demo. Fixed an in-flight request teardown race, removed the verified abandoned disposable run database and verified a clean rerun. Comparison uses source and draft dates only. No pricing changes, writes or approvals from the comparison.

### December 17, 2026 — C1.10 simulate pricing changes from a synthetic schedule draft on selected service lines — awaiting_review

Codex added admin and sandbox line comparison using the worker calculator, restricted local service projection, hold filters and comparable cents totals. Updated contracts, domain, db, API, web, guide and browser checks. npm run check passed 119 tests. scripts/registered-report-browser.mjs verified 8 comparable claims, +$35 change, out-of-period exclusion, role denial and unchanged stored claims in disposable PostgreSQL. scripts/isolated-operations.mjs passed Demo and all Operations tabs on desktop and mobile. No schedule sign-off, payment authorization or eligibility change.

### December 17, 2026 — C1.11 reconcile synthetic draft pricing predictions with a saved-version worker run — awaiting_review

Codex added scripts/draft-reconciliation.mjs, the npm command, CI step and guide. npm run test:draft-pricing passed on disposable PostgreSQL for changed rates, a tie and future dates. Each run verified 11 accepted claims, 12 service lines, three rejections, unchanged original claims and no payment activity. The revised version changed comparable allowances by $26.67 including the synthetic percentage example. Hosted CI and human contract approval remain open.

### December 17, 2026 — C1.12 show reviewers whether saved-version results match the schedule used for a run — awaiting_review

Codex added recorded pricing evidence to the local reference comparison and linked RP-1718 in this handoff. Missing reviews, wrong schedules, line changes and total mismatches pause comparisons. Contracts, domain, db, web, scripts and guide updated. npm run check passed 119 tests and npm run test:draft-pricing passed three versions with injected faults in disposable PostgreSQL. scripts/registered-report-browser.mjs verified mismatch suppression and restoration. scripts/isolated-operations.mjs passed Demo and desktop/mobile checks. Contract authority remains open.

### December 17, 2026 — C1.13 verify stored schedule content against import provenance before approval and release — awaiting_review

Codex implemented full synthetic schedule comparison across the worker, database, draft comparison and outbound checks. npm run check passed 119 tests. npm run test:schedule-integrity verified edited metadata, unrelated and jointly altered rates, failed intake pricing, approval and payment stops, 835 rollback and recovery. npm run test:draft-pricing, scripts/registered-report-browser.mjs and scripts/isolated-operations.mjs passed including Demo and mobile. CI step added. Local integrity evidence only. Contract approval and partner acceptance remain open. RP-1730 and RP-1736 are the relevant Jira items. No external updates posted.

### December 17, 2026 — C2.11 verify eligibility snapshot provenance before pricing and review decisions — awaiting_review

Codex added roster source verification for local processing, decisions, simulated funds and 835 publication. npm run check passed 119 tests. npm run test:roster-integrity, test:schedule-integrity, test:draft-pricing, test:exchange, test:restore, scripts/reference-drill.mjs, scripts/registered-report-browser.mjs and scripts/isolated-operations.mjs passed. Verified substituted snapshot, changed hash, unrelated member edit, false eligibility, no publication and recovery in disposable data. CI step added. RP-1731 and RP-1735. No real eligibility or identity decisions.

### December 17, 2026 — E2.12 show reviewers why a pinned schedule or eligibility snapshot blocks a decision — awaiting_review

Codex added fixed API conflict reasons and focused reviewer guidance to Local claims and Operations. npm run check passed 120 tests including both API paths, role denial and unknown error masking. scripts/registered-report-browser.mjs exercised altered schedule and roster warnings, focus and unchanged claims after a stopped reservation. scripts/isolated-operations.mjs passed desktop, mobile and Demo. The controls do not assign a specialist or alter the original claim. RP-1742 and RP-1743.

### December 17, 2026 — E2.13 identify and filter verification exceptions in the local reviewer worklist — awaiting_review

Codex updated the local worklist query, contract, filters, guide and fault drills. npm run check passed 120 tests. npm run test:roster-integrity, test:schedule-integrity, test:draft-pricing and scripts/reference-drill.mjs verified isolated version failures, 11 affected claims across two pages and suppressed payment prompts. scripts/registered-report-browser.mjs verified 22 affected claims across two runs on mobile. scripts/isolated-operations.mjs passed desktop, mobile and full Demo. The query checks pinned inputs and links, not complete line recalculation. RP-1743. Human gates remain open.

### December 17, 2026 — E2.14 surface reference exceptions on the landing queue and claim detail before attempted actions — awaiting_review

Codex added live reference warnings to Review queue, claim history and payment controls for RP-1743. Original reasons remain intact. Stabilized synthetic claim order after a baseline comparison exposed database ordering drift. npm run check passed 120 tests. test:roster-integrity, test:schedule-integrity, test:draft-pricing and reference-drill passed. registered-report-browser verified warnings, review team access, disabled reservation, stale submissions and recovery on mobile. isolated-operations passed desktop, mobile and the separate Demo. Synthetic evidence only. Human gates remain open. Jira note pending approval.

### December 17, 2026 — H2.11 include reference integrity exceptions in operational alerts and recovery guidance — awaiting_review

Codex added reference alerts and recovery instructions to the local alert panel. RP-1755. npm run check passed 120 tests. test:roster-integrity, test:schedule-integrity, reference-drill, test:draft-pricing and operations-drill passed. registered-report-browser confirmed 22 alerts across two runs, 11 for one run, pagination and clearance. isolated-operations passed desktop, mobile and full Demo. Alert time reflects receipt, not fault onset. Synthetic tests only. Jira draft pending.

### December 17, 2026 — H2.12 verify reference integrity after synthetic backup restoration — awaiting_review

Codex extended scripts/recovery.mjs and docs/OPERATIONS.md for RP-1755. npm run test:restore verified that rate and roster damage each alerted 11 claims and blocked reservation and 835 publication before and at commit. The original values restored an identical claim snapshot, 14 receipts and 11 jobs. Retrying produced one settlement and one resumed 835. Interrupted intake and broken reservation recovery passed. npm run test:exchange passed on loopback. No production backup, partner acceptance or human approval implied. Jira work notes remain unpublished pending review.

### December 17, 2026 — H2.13 check backup archive hashes before restarting local processing — awaiting_review

Codex added startup checks for linked local rehearsal receipts, canonical sources, byte counts and archive hashes. RP-1755. npm run check passed 120 tests. npm run test:restore stopped before publication on missing, altered and size-mismatched archives for approved and rejected claims. Recovery verified 14 receipts, 11 jobs and one resumed 835. npm run test:exchange passed HTTP and SFTP. operations-drill and isolated-operations passed including independent Demo and desktop/mobile Operations. No S3 reads. API remains separate. Local evidence only, Jira note pending.

### December 17, 2026 — H2.14 recheck original local 837 evidence before outbound publication — awaiting_review

Codex added claim-scoped archive verification before every local publication. RP-1755. npm run check passed 120 tests. delivery-backlog held two responses without contacting transport, recovered all 52 once and verified 104 prior files across two pages. test:restore withheld a pending 835 after runtime archive loss then sent once. test:exchange verified HTTP and SFTP. operations-drill and isolated-operations passed including the independent Demo. No live activity. API remains separate. Jira note pending.

### December 17, 2026 — H2.15 reconcile local outbound artifacts against the publication journal on restore — awaiting_review

Codex added retained local outbound file verification at worker startup. RP-1755. npm run check passed 121 tests including unsafe paths. delivery-backlog caught missing, swapped and mismatched outputs, then the restarted worker recovered 104 matching files over two pages without replacing them. test:restore, test:remittance, test:exchange, operations-drill and isolated-operations passed with the independent Demo and desktop/mobile views. Local retained files only. No remote retention assumption. Jira note pending.

### December 17, 2026 — H2.16 verify restored publication audit entries against local document state — awaiting_review

Codex added publication audit checks on local restart, verification and commit. RP-1755. npm run check passed 121 tests. A temporary PostgreSQL instance passed six integration tests, two local-runs cases and two exchange cases. delivery-backlog exercised missing, repeated, wrong actor and pending audit conflicts then confirmed 104 distinct successes on 104 documents. test:restore, test:exchange, operations-drill and isolated-operations passed including desktop/mobile and independent Demo. Only disposable fixtures modified for fault injection. Live acceptance and Jira publication pending.

### December 17, 2026 — F2.4 validate local acknowledgment payloads and receipt correlation before release — awaiting_review

Codex added synthetic TA1, 999 and 277CA validation for RP-1726 and RP-1727 at verification and confirmation. npm run check passed 121 tests, plus 10 isolated PostgreSQL integration cases. acknowledgment-drill rejected 42 faults, held a conflicting pair while 24 other documents continued, and verified 26 confirmations after recovery. delivery-backlog, test:restore, test:exchange, operations-drill and isolated-operations passed, including the independent Demo. JSON rehearsal only, no partner validation. Jira note pending.

### December 17, 2026 — F2.5 verify published local acknowledgment evidence before claim approval and payment — awaiting_review

Codex verified acknowledgment hashes, complete pairs and worker success history before review, simulated finance actions and 835 publication. RP-1726, RP-1727 and RP-1742. npm run check passed 121 tests. Ten PostgreSQL integration cases passed. acknowledgment-drill rejected altered receipts, actors and digests through settlement, a missing pair member and a grouped reservation. Recovery sent one 835. delivery-backlog, test:restore, test:exchange, test:remittance, operations-drill, registered-report-browser and isolated-operations passed, including the mobile message and full independent Demo. Local preview preflight passed and all four services healthy after API and worker restart. Synthetic JSON only. No approvals or live effects. Jira drafts pending review.

### December 17, 2026 — F2.6 surface inconsistent acknowledgment records in the reviewer worklist and recovery guidance — awaiting_review

Codex added acknowledgment warnings on Review queue, claim detail, worklist, alerts and payment controls for RP-1743. Ordinary pending responses and original intake reasons remain separate. Malformed summaries are withheld so a mislabeled file cannot prevent the run from loading. npm run check passed 121 tests and temporary PostgreSQL passed 10 integration cases. acknowledgment-drill, operations-drill, registered-report-browser, isolated-operations, test:restore, test:exchange, delivery-backlog and test:load -- 3 passed. Mobile checks exercised the worklist, landing queue, blocked group reservation and recovery. Independent Demo passed. Synthetic JSON only. No live effect, Jira note pending.

### December 17, 2026 — F2.7 show acknowledgment delivery evidence and recovery steps per document in claim history — awaiting_review

Codex added reviewer-facing TA1, 999 and 277CA rows and document-level discrepancy guidance in Local claims and Operations for RP-1743. No raw response content is shown on mismatch. npm run check passed 121 tests and temporary PostgreSQL passed 10 integration cases. acknowledgment-drill, operations-drill, registered-report-browser, isolated-operations, test:restore, test:exchange, delivery-backlog and test:load -- 3 passed. Browser tests verified duplicate and envelope outcomes, warning recovery and expanded evidence on mobile plus desktop Operations and independent Demo. Technical fields are available on expansion. No production acceptance. Jira draft pending.

### December 17, 2026 — F2.8 verify response correlation and expose follow-up for pending or disputed 835 replies — awaiting_review

Codex added 835 receipt, publication, gateway actor, event order, timing and simulated object checks for RP-1747. Reply and remittance status now appear together in both claim views. Separate queries removed an overlapping PostgreSQL connection warning. npm run check passed 121 tests and temporary PostgreSQL passed 10 integration cases including lost exchange evidence. remittance-packet, operations-drill and acknowledgment-drill passed with deprecations treated as errors. registered-report-browser, isolated-operations, test:restore, test:exchange, delivery-backlog and test:load -- 3 passed. Synthetic professional and facility cases covered both triggers. The independent Demo passed. Live acceptance and Jira note pending.

### December 17, 2026 — F2.9 include inconsistent remittance responses in operational alerts and the reviewer worklist — awaiting_review

Codex added remittance warnings and queue filters for RP-1747. Worklist and alerts suppress ordinary reconciliation prompts for conflicting replies. npm run check passed 121 tests. First temporary PostgreSQL run missed an immediate job lease. A second clean run passed 10 integration cases and five repeated queue runs. The next item addresses a verified 0.5 ms rounding exposure. remittance-packet, operations-drill, acknowledgment-drill, registered-report-browser, isolated-operations, test:restore, test:exchange, delivery-backlog and test:load -- 3 passed with synthetic data. Independent Demo passed. Jira note pending.

### December 17, 2026 — A2.4 ensure newly queued claims are immediately eligible at database timestamp precision — awaiting_review

Codex floored initial due times to milliseconds in JobStore for RP-1721. Retry scheduling and existing rows remain unchanged. npm run check passed 121 tests with loopback access. scripts/queue-precision.mjs verified 1,000 offsets and 20 immediate enqueues. Temporary PostgreSQL passed 10 integration tests and five repeated queue runs including delays, fencing and contention. npm run test:load -- 3 passed 42 synthetic claims with no dead letters. The earlier missed lease could not be reproduced. Jira draft pending.

### December 17, 2026 — G3.5 distinguish disputed remittance evidence from confirmed reconciliation in the payment register and export — awaiting_review

Codex separated register verification from payment history for RP-1752. npm run check passed 121 tests. Temporary PostgreSQL passed 10 integration tests and five additional queue runs. scripts/remittance-packet.mjs verified a disputed post-reconciliation reply, unchanged paid amounts, unmatched cents and full recovery for both timings and claim types. scripts/registered-report-browser.mjs verified mobile filtering and CSV. scripts/isolated-operations.mjs passed Operations and independent Demo. Simulated money only. Jira notes remain drafts pending approval.

### December 17, 2026 — G3.6 verify duplicate bank reference handling across payments and statement imports — awaiting_review

Codex serialized synthetic bank references across runs for RP-1752. Settlement and return references remain distinct in the API and share search and statement matching. npm run check passed 121 tests. scripts/bank-reference-drill.mjs verified concurrent returns and competing settlement and return commands across three runs. The initial exchange check caught a combined reference list, corrected with a separate returnReference field. Both loopback exchange protocols, isolated Operations browser including duplicate CSV and Demo, operations-drill, delivery-backlog, restore and 42-claim load passed. Temporary PostgreSQL passed ten integration cases and five extra queue runs. Live bank reference policy remains open. Jira draft pending.

### December 17, 2026 — G3.7 verify settlement, return and reconciliation history after recovery — awaiting_review

Codex extended scripts/recovery.mjs for RP-1752. npm run test:restore passed including a real isolated PostgreSQL dump and restore, $124.99 discrepancy corrected to $125, two reconciliations, one $400 return and unchanged $125 net after replay. Existing file, reservation and job recovery cases passed. No production recovery or partner acceptance. Jira draft pending.

### December 17, 2026 — G3.8 flag incomplete bank evidence in payment review and financial reporting — awaiting_review

Codex added local bank event checks for RP-1752. npm run check passed 121 tests and temporary PostgreSQL passed ten integration tests plus five queue repetitions. npm run test:restore verified six injected faults and recovery. Mobile browser verified blocked reconciliation and employer CSV on missing settlement reference. Bank reference, operations, remittance packet, synthetic HTTP and SFTP, 42-claim load, isolated desktop and mobile Operations and independent Demo passed. Recorded payments stay visible and human review remains required. Jira draft pending.

### December 17, 2026 — G3.9 surface bank history conflicts in alerts and the reviewer worklist — awaiting_review

Codex routed local bank history conflicts to Finance for RP-1752 and RP-1743. npm run check passed 121 tests. Disposable PostgreSQL passed ten integration tests and five repeat queue tests. npm run test:restore checked alerts and worklist filters for six faults. scripts/registered-report-browser.mjs passed mobile navigation from queue to claim and worklist. Isolated Operations, independent Demo, remittance, Operations and three-run bank drills passed. No live writes. Jira draft pending.

### December 17, 2026 — G3.10 reconcile scoped funding reports and bank evidence for employer groups — awaiting_review

Codex added employer totals across plans for RP-1756. npm run check passed 121 tests, including distinct people across plans and rejection of inconsistent summaries. scripts/registered-report-browser.mjs confirmed mobile group filtering and CSV, a $125 decrease in outstanding for SYN-A, a $400 increase for SYN-B and a $425 increase across the full run including $150 unresolved. Operations, independent Demo, recovery, bank drill and both loopback exchange protocols passed. Local archive preflight, services, read-only report contract and Chromium preview passed. Internal synthetic report only. Jira drafts for RP-1743, RP-1752 and RP-1756 pending approval.

### December 17, 2026 — G3.11 verify employer report exceptions and recovery across historical plan changes — awaiting_review

Codex changed both report reads to a single repeatable-read snapshot for RP-1756. npm run check passed 121 tests. scripts/registered-report-browser.mjs verified overlap, return, denied access, baseline failure and recovery on mobile. Isolated Operations, desktop and mobile Demo, operations-drill and test:restore passed. Richard requires mobile-friendly design across the platform. Next verify narrow phone layouts before download version checks. Jira draft pending.

### December 17, 2026 — G3.12 make employer reports and payment review usable on narrow phones — awaiting_review

Codex updated the mobile reviewer and Demo layouts for RP-1743 and RP-1756. AGENTS.md now requires narrow screen checks. npm run check passed 121 tests. scripts/phone-demo.mjs passed the full 18-action touch path, stage list and both document drawers at 320, 390 and 430 CSS pixels. scripts/registered-report-browser.mjs passed rate, payment, CSV and enrollment checks. During testing the shared local PostgreSQL server restarted twice with backend exit code 2 and recovered. Cause unconfirmed. The Operations suite passed on dedicated temporary PostgreSQL with all 13 sections at desktop and three phone widths. Browser tests emulate phones in Chromium. Physical device validation is open. Jira notes pending.

### December 17, 2026 — G3.13 prevent stale CSV downloads when payment or enrollment totals change — awaiting_review

Codex added version checks for RP-1756. npm run check passed before the additional API regression and npm test passed 122 tests including baseline-only changes and denied employee access. The first dedicated fixture setup stopped with ARCHIVE_FAILED before browser checks. scripts/registered-report-browser.mjs passed on fresh temporary memory-backed PostgreSQL, including payment and enrollment changes during a phone download. Both stale requests returned 412 without saving files and refreshed totals exported successfully. Local services and 320px phone preview checks passed. Jira draft pending. External permissions and real device tests remain open.

### December 17, 2026 — G3.14 verify registered payment report scope across employee role changes — awaiting_review

RP-1756. npm run check passed 122 tests with loopback access. scripts/phone-demo.mjs passed 18 actions and both documents at 320, 390 and 430px. scripts/registered-report-browser.mjs passed using disposable PostgreSQL and a shared Chromium context after explicitly selecting the populated batch on recovery. Changing role removed the report and canceled an authorized CSV still in transit. Sign-out left Demo available. Restored access started with a clean filter. Synthetic roles only. Jira draft pending.

### December 17, 2026 — G3.15 verify employee session expiry and recovery on mobile — awaiting_review

RP-1744. npm run check passed 122 tests including the exact synthetic 30-minute API cutoff. scripts/employee-browser.mjs passed twice, including 320px offline expiry, a delayed expired response, sign-out, and clean sandbox recovery. Initial attempts timed out loading Operations. Health checks showed four healthy services and a subsequent Operations read took 0.37s. Cause of intermittent delays remains open. scripts/phone-demo.mjs passed 18 actions and both documents at all three widths. Emulated Chromium only. Okta integration remains external. Jira draft pending.

### December 17, 2026 — G3.16 test employer and carrier report permissions across mobile session changes — awaiting_review

RP-1756. Shared CSV download control validates filename and media type and cancels pending responses on scope changes. npm run check passed 122 tests. scripts/report-browser.mjs passed at 320px including wrong filename, interrupted carrier and employer responses, role restrictions and signed-out denial. scripts/registered-report-browser.mjs passed with a disposable database. scripts/phone-demo.mjs passed all three widths. Synthetic reports only. Jira draft pending.

### December 17, 2026 — G3.17 verify narrow phone layouts for detailed carrier and employer reports — awaiting_review

RP-1756. Pre-build phone measurements found a 17px download control and 38px dropdowns. Raised audience report controls to 44px minimum and stacked the fields. npm run check passed 122 tests. scripts/report-browser.mjs verified the rebuilt employer and carrier panels at 320, 390 and 430px, including visible fields, touch height and overflow. scripts/phone-demo.mjs passed all 18 actions and both documents at those widths. Physical phone testing remains open. Jira draft pending.

### December 17, 2026 — G1.12 rehearse payment authorization and Stripe Connect test transfers — awaiting_review

RP-1750. Codex built a single-use two-minute payment confirmation with a default local fake bank and optional Finance-only Stripe Connect sandbox. npm run check passed 126 tests. scripts/payment-rehearsal-browser.mjs passed local and mocked Stripe modes including lost responses, shortfall, cancellation, role restrictions and secret redaction. scripts/phone-demo.mjs passed 18 actions and both documents at 320/390/430px. Compose configuration validated and preview verified local. No real provider access, external mail, transfers, 835 or claim changes. See docs/PAYMENT_REHEARSAL.md. Actual sandbox credentials, test account and human verification remain external. G3.18 resumes next. Jira draft pending.

### December 17, 2026 — G3.18 verify employer report attribution for multiple plan and system combinations — awaiting_review

RP-1756. Added a synthetic system and site breakdown to registered plan totals. npm run check passed 127 tests. scripts/registered-report-browser.mjs passed against isolated PostgreSQL with $400 and $150 outstanding across two systems and plans, plus invalidation on route-only changes. The initial container restart failed because the image lacked a package subpath export. Used the public domain entry point, verified 320px report preview and four healthy services, then reran checks including scripts/payment-rehearsal-browser.mjs and scripts/phone-demo.mjs. No real location authority or payment changes. Jira draft pending.

### December 17, 2026 — G3.19 add scoped site CSVs and side-by-side site comparisons to registered payments — awaiting_review

RP-1756. Implemented versioned employer-scoped site CSVs and mobile run comparisons. npm run check passed 127 tests. Disposable PostgreSQL scripts/registered-report-browser.mjs verified unmatched site rows, the $550 two-plan total, empty baseline sites, lost role, and stale version handling after tightening an exact text selector. Updated local API and passed scripts/report-browser.mjs and scripts/phone-demo.mjs at all three phone widths for the Demo. Fixture locations only. Jira draft pending.

### December 17, 2026 — G3.20 verify service-period filters and ledger reconciliation for registered employer payments — awaiting_review

RP-1756. First-service-date filter covers complete claims and subsequent returns across both runs. A separate journal sum verifies selected settlements and returns after the complete run passes. npm run check passed 128 tests. scripts/registered-report-browser.mjs with isolated PostgreSQL verified one-day scope, exclusions, empty and incomplete dates, invalidation, later returns and blocked mismatches outside the scope. Updated API, verified preview response and passed scripts/report-browser.mjs and scripts/phone-demo.mjs. This local period convention remains subject to business review. Jira draft pending.

### December 17, 2026 — H1.12 verify the cross-phase synthetic pilot acceptance matrix and remaining evidence gaps — awaiting_review

RP-1754. Added baseline and lifecycle evidence to Operations Tests. npm run check passed 128 tests. scripts/pilot-evidence.mjs verified 14 baselines, a distinct encounter resolution, human roles, payment through reconciliation and 11 injected faults. Admin records the synthetic gateway reply. Browser drills verified pending publication before the worker tick, disputed responses, returns and a 320px card width fix. Replaced the isolated Operations request interception after a navigation race with an isolated local Vite proxy. scripts/isolated-operations.mjs passed the full independent presentation and all Operations sections on desktop and mobile. External acceptance, physical phone checks, approved expected prices and partner guides remain open. Jira draft pending.

### December 17, 2026 — H1.13 run synthetic regression checks against the pilot evidence and record release dependencies — awaiting_review

RP-1754. scripts/pilot-evidence.mjs passed against independent disposable databases at initiation and settlement, including 14 baselines per run, 11 altered evidence checks, duplicate resolution, reply idempotency, denied early reconciliation, a full return and rejected facility remittance. Documented outstanding release decisions in LOCAL_EVIDENCE.md. npm run check passed 128 tests. scripts/phone-demo.mjs passed 18 actions and two documents at three widths. scripts/payment-rehearsal-browser.mjs passed local and mocked Stripe tests. Four services healthy. No real payments, signed pricing or partner acceptance. Jira draft pending.

### December 17, 2026 — H2.17 verify pilot evidence after restoration of a reconciled or returned payment — awaiting_review

RP-1755. Codex extended the local restore drill and database checks. Payment timing now exposes missing 835 evidence in the worklist and alerts. A disputed reconciliation blocks the registered report before period filtering, including after a bank return. All 128 workspace tests, both 14-case pilot exercises and the PostgreSQL restore drill passed, including missing 835, two altered gateway actors and six bank history faults. No permission changes, real funds, partner data or production restore. Jira draft pending review.

### December 17, 2026 — H2.18 verify restoration of pending and rejected remittance evidence under both timing settings — awaiting_review

RP-1755. Codex tested one PostgreSQL dump containing both release settings, one pending and one rejected reply in each. The new recovery case passed with unchanged files and register, blocked cross-run and conflicting responses and single accepted events. The mobile registered report browser suite passed against isolated PostgreSQL. Synthetic data only. Gateway acceptance remains external. No role changes. Jira draft pending review.

### December 17, 2026 — H2.19 protect uncertain sandbox transfer attempts across API restarts — awaiting_review

RP-1750. Codex added an exclusive per-reference attempt marker on the API review volume before the optional test bank submits. Two simulated Finance sessions sharing the directory submitted once. A restarted rehearsal held an uncertain outcome until a delayed receipt matched. All 129 workspace tests passed. The generated professional and facility remittance packet also passed both triggers. Preserve the volume. No Stripe account, real funds or live data used. Jira draft pending review.

### December 17, 2026 — H2.20 verify payment authorization recovery on mobile after a lost response — awaiting_review

RP-1750. Codex exercised local cancel, confirm and reset, a Finance-only simulated provider, insufficient funds, lost transfer reply, API restart, delayed receipt and redaction in Chromium. Payment panel checks passed at 320, 390 and 430 CSS pixels. One simulated transfer only. No physical device or connected account validation. Jira draft pending review.

### December 17, 2026 — H2.21 verify sandbox volume and recipient failure handling before confirmation — awaiting_review

RP-1750. Codex added storage identity and access checks for the local Stripe rehearsal and verified replacement during confirmation sends nothing. Adapter checks rejected inactive transfers, wrong account, missing or mismatched email, live balance and shortfall. All 130 workspace tests and mobile payment browser tests passed. The independent Demo passed 18 actions and both files at 320, 390 and 430 CSS pixels. The optional provider exercise requires an authorized test connected account, test credentials and a funded sandbox. No real transfer, partner call or role change. Jira draft pending review.

### December 17, 2026 — D2.6 show the impact of late services and reversals on synthetic benefit splits — awaiting_review

PL-01 and PL-02. Codex added before and after allocations in Operations → Benefits for newly entered, reversed and recalculated services, including a replay explanation. No change to access, pricing, billing or claim records. All 131 workspace tests passed. The first concurrent browser checks timed out loading Operations and staging claims. Separate reruns passed mobile touch actions at 320, 390 and 430 pixels and the full isolated Operations and Demo workflow. Approved plan examples, accumulator responsibility and G1.13 provider access remain open.

### December 17, 2026 — D2.7 compare simultaneous service ordering in the synthetic benefit lab — awaiting_review

PL-02. Codex added a same-day sample and opposite-order comparison to Operations → Benefits. Input validation, reversal handling and the main split retain original entry order. All 132 workspace tests and the isolated Operations and Demo workflow passed. Chromium touch checks verified the same-day split, replay, missing evidence and reversal at 320, 390 and 430 CSS pixels. No production ordering policy, pricing changes, new access or actual billing. Approval and G1.13 provider credentials remain external.

### December 17, 2026 — D2.8 rehearse missing opening balances for a single benefit year — awaiting_review

PL-02. Codex added a two-year rollover example, selectable missing evidence and a per-year list of active services. Combined totals stay hidden until the opening evidence is restored or all affected services are reversed. All 133 workspace tests passed. The isolated Operations and Demo browser workflow passed, plus rollover touch tests at 320, 390 and 430 CSS pixels. Synthetic lab only. No new access, billing or production accumulator policy. G1.13 and D2.4 remain external.

### December 17, 2026 — D2.9 show how correcting a synthetic opening balance changes deductible allocation — awaiting_review

PL-01 and PL-02. Codex added editable opening credits per person and year with a comparison based on identical service histories. Each fictional plan checks its own limits. All 134 workspace tests and the isolated Operations and Demo workflows passed. Touch checks covered corrections, invalid credits, rollover and reset at 320, 390 and 430 CSS pixels. No real accumulator, billing, access or pricing changes. D2.4 and G1.13 still require external inputs.

### December 17, 2026 — C2.12 verify enrollment changes across group transfers without asserting identity ownership — awaiting_review

GR-02 and ID-02. Codex added an admin and sandbox enrollment timeline across registered groups using existing reporting attribution. All 135 workspace tests passed. Docker timed out during synthetic intake. Disposable local PostgreSQL 16 reproduced a 38px mobile selector, fixed in mobile.css. Rebuilt web and passed the full isolated Operations and Demo flow. Separate synthetic phone checks at 320, 390 and 430 pixels verified group transfers, gaps, overlaps and three 44px controls. No ownership decision, MPI link or change in access or funding. D2.4 and G1.13 remain open.

### December 17, 2026 — C2.13 flag discrepancies between an explicitly selected route and whole-claim coverage — awaiting_review

GR-02 and ID-02. Codex extended the read-only route comparison to check registered coverage across all groups, retain selected-group location choices and hide funding for conflicts. All 135 workspace tests passed. The isolated PostgreSQL and Chromium drill passed both employer selections, overlap and different-employer warnings at 320, 390 and 430 pixels, the full Demo and all Operations tabs. A second enrollment updates only the derived coverage label for that person. Claims, payment evidence and documents remained unchanged. C2.5, D2.4 and G1.13 are open.

### December 17, 2026 — C2.14 check employer onboarding prerequisites for missing route and coverage dates — awaiting_review

GR-03. Codex added dated employer setup checks for route references, roster, enrollment, overlap and reporting group. Proposed scope is temporary and never grants access. All 136 workspace tests and the isolated PostgreSQL 16 Operations and Demo browser tests passed, including mobile panel checks at 320, 390 and 430 pixels, scope reset and conflicts. Administration and sandbox roles only. Production reporting scope, funding and schedule approval remain external. C2.5, D2.4 and G1.13 remain open.

### December 17, 2026 — C2.15 identify enrollment and route gaps across a selected onboarding period — awaiting_review

GR-02 and GR-03. Codex added inclusive service-period checks, dated change points and an optional required plan and site. Tests verified a one-day site gap alongside a valid route, a short cross-group overlap and absent coverage. All 138 workspace tests and the isolated PostgreSQL 16 Operations and Demo workflow passed including the setup panel at 320, 390 and 430 CSS pixels. No permission, production or active pricing changes. C2.5, D2.4 and G1.13 remain open.

### December 17, 2026 — C2.16 allow continuous member coverage across adjacent compatible plan routes — awaiting_review

GR-02. Codex enabled enrollment across contiguous synthetic routes for one employer, plan, system and site. A gap shows the first unsupported date. All 139 workspace tests and the disposable PostgreSQL Operations and Demo regression passed. Both browser and direct API rejected an uncovered July 1 before one term was accepted after the gap was filled. Local API refreshed with healthy services and verified preview report. No production policy change. C2.5, D2.4 and G1.13 remain open.

### December 17, 2026 — C2.17 verify concurrent group onboarding and rejected enrollment changes leave audited history intact — awaiting_review

GR-03. Codex added a disposable PostgreSQL API race drill to validate.yml. It passed two competing writes, independent group progress, stale, duplicate and invalid submissions, a current revision retry, seven exact audit links and unchanged recorded claims. The hosted workflow was not run. No role or production change. C2.5, D2.4 and G1.13 remain external.

### December 17, 2026 — C2.18 verify stored employer history and audit evidence before using registered enrollment — awaiting_review

GR-03. Codex added revision, dated membership, key and audit verification before emitting employer data. Five isolated database faults blocked registered reports, CSVs and setup while claim review retained a warning. All 139 workspace tests and isolated Operations and Demo checks passed. The local preview verified 78 rows, refreshed the API and loaded reports. A simulated directory fault and recovery passed mobile checks. This structural check cannot establish original content after coordinated changes or paired record loss. No production approvals. C2.5, D2.4 and G1.13 remain open.

### December 17, 2026 — C2.19 verify employer evidence after backup and restore including dates and transfer links — awaiting_review

GR-02 and GR-03. Codex added a source membership digest, paired record loss, shifted date, detached identity and altered audit time checks in the synthetic restore drill. A Denver-default database exposed new timestamps seven hours ahead of database time, hiding work. The shared Prisma adapter now uses UTC sessions. No historical data was rewritten. PostgreSQL 16 restore passed including $125 attribution and remittance alerts. All 139 workspace tests, six database cases, two 14-claim runs, Operations and Demo passed. The preview refreshed successfully and all 18 actions and both documents passed at 320, 390 and 430 pixels. Digest retained in memory for this drill only. C2.5, D2.4 and G1.13 remain open.

### December 17, 2026 — H2.22 verify locally archived member and employer evidence during handoff recovery — awaiting_review

RP-1755. Codex added recovery:prepare, recovery:verify and test:handoff. A retained fingerprint checks the manifest, dump, complete archive and membership evidence across processes. Temporary PostgreSQL 16 passed test:handoff including two clean restores and eight blocked inputs, and the full test:restore drill. CI configuration updated but hosted CI not run. No live records, authorization changes or production recovery. C2.5, D2.4 and G1.13 remain open.

### December 17, 2026 — H2.23 verify payment and 835 continuity across a persisted recovery handoff — awaiting_review

RP-1755. Codex extended the retained synthetic handoff with one simulated $125 settlement, its register and a pending 835. npm run test:handoff passed two fresh restores and eleven negative cases including altered payment and document evidence. A separate synthetic example was prepared and verified in disposable local PostgreSQL 16, preserving one publication across worker restart. No actual payment, email, claim, partner or production access. C2.5, D2.4 and G1.13 remain open.

### December 17, 2026 — H2.24 surface recovery drill status for reviewers in Operations — awaiting_review

RP-1755. Codex added a read-only recovery result in the local sandbox Tests tab. Only the state, timestamp and drill version reach the API. All 140 workspace tests passed with the handoff test, a fresh verification of the retained synthetic example, and local Chromium checks at 320, 390 and 430 pixels including touch refresh. Local API recreated with a read-only status mount. All four preview services healthy. This unsigned result applies to the separate synthetic drill only. C2.5, D2.4 and G1.13 remain open.

### December 17, 2026 — H2.25 verify recovery status refresh, failed checks and access boundaries on mobile — awaiting_review

RP-1755. Codex ran node scripts/recovery-status-browser.mjs successfully in Chromium with isolated status reads, touch refresh, failed and invalid results, archive-only and settlement evidence, logout and re-entry. CI step added. Hosted CI and physical phones untested. C2.5, D2.4 and G1.13 remain open.

### December 17, 2026 — H1.14 include recovery checks in the pilot evidence handoff — awaiting_review

RP-1754. Codex added a local JSON snapshot in Operations Tests with all 14 baseline cases, follow-up and the independent recovery result. npm run check passed 140 tests. Isolated PostgreSQL and Chromium verified a filtered download, mobile layouts, full Demo and Operations. The first mobile check caught a small control. Rerun passed with a 44px minimum. Unsigned simulation only. C2.5, D2.4 and G1.13 remain open.

### December 17, 2026 — H1.15 verify payment exceptions in the exported handoff — awaiting_review

RP-1754. Codex ran scripts/isolated-operations.mjs with disposable PostgreSQL and Chromium. The download showed $125 settled and the 835 awaiting response. Browser-only bank and response errors preserved the passing intake result and both issues. Reload restored the original evidence. Full Demo and Operations passed. Mobile payment and recovery scripts passed on a separate rerun after an initial preview timeout. Stripe responses were mocked. No external transfer or acceptance. C2.5, D2.4, G1.13 and partner validation remain open.

### December 17, 2026 — H2.26 route operational alerts by review team — awaiting_review

RP-1755. Codex added team filtering before pagination for 21 alert types and next actions in Operations and Local claims. npm run check passed 140 tests. Disposable PostgreSQL verified 22 aged claims, per-run paging, no Finance matches and invalid team rejection. Full Demo and Operations passed in isolated Chromium. Proposed team routing only. G1.13 and approved operating ownership remain open.

### December 17, 2026 — H2.27 verify filtered alerts across runs and mobile claim navigation — awaiting_review

RP-1755. Codex verified scripts/alert-browser.mjs against disposable PostgreSQL with 44 alerts split between Benefits and Reviewer. Fixed mobile controls and the incorrect search-parameter navigation revealed by the drill. Verified invalid and duplicate team rejection, the final page, empty Finance selection, 320/390/430 layouts and the exact claim and batch. Hosted CI and physical devices untested. G1.13 remains open.

### December 17, 2026 — H2.28 preserve the alert queue when returning from claim review — awaiting_review

RP-1755. Codex verified returning to Reviewer page 2 and reloading the filtered overview with 44 mixed synthetic alerts. npm run check passed 140 tests. Full Demo and isolated Operations passed. Reopened the local API with updated contracts and confirmed all six team queries and four healthy services. Preview contains 42 reservations without original group approval snapshots. No records changed. G1.13 and pilot approvals remain open.

### December 17, 2026 — G1.14 explain missing approval evidence on reservation alerts — awaiting_review

RP-1750. Codex verified npm run check (140 tests), scripts/operations-drill.mjs, scripts/alert-browser.mjs and scripts/isolated-operations.mjs with temporary databases. Missing batch approvals and conflicting evidence both blocked initiation. Mobile navigation reached the affected run. Full Demo, desktop and mobile Operations passed. All four local services healthy. Preview showed 42 missing batch approval records, with no synthetic approvals reconstructed. No external calls or payments. G1.13, C2.5 and partner sign-off remain open.

### December 17, 2026 — E1.10 bind signed employee sessions to a distinct workspace and expiry — awaiting_review

RP-1742. Codex moved the synthetic signed employee verifier into the API and scoped browser caches to an independent workspace key. npm run check passed 141 tests, including managed expiry and malformed session rejection. Line proposal, loopback HTTP and SFTP drills passed with temporary keys and databases. No live issuer or partner access. G1.13 and employee policy remain open.

### December 17, 2026 — E1.11 exercise employee replacement and revocation on mobile with signed sessions — awaiting_review

RP-1742. Codex verified signed session replacement with the same role and expiry on a simulated phone. scripts/signed-employee-browser.mjs and scripts/employee-browser.mjs passed, including role restriction, cache removal, revocation, offline expiry and retry. Added a CI step. Hosted CI and Okta untested. G1.13 open.

### December 17, 2026 — E1.12 attribute synthetic employee review and payment actions to individual operators — awaiting_review

RP-1742. Codex added server-derived employee attribution to the existing transactional audit events. Applied the additive migration to the synthetic preview and confirmed 8,778 historical events remained unattributed. npm run check passed 141 tests. Employee audit and signed mobile drills, proposal, HTTP and SFTP exchange, test:handoff and the retained pre-migration backup passed. Verified mobile search and expanded identifiers at 320, 390 and 430px after correcting pagination touch height. No Okta connection or historical attribution inferred. G1.13 remains open.

### December 17, 2026 — E1.13 prevent one signed employee from both preparing and reserving the same payment — awaiting_review

RP-1742 / RP-1750. Codex checked the original employee identity inside reservation and initiation transactions. scripts/employee-audit.mjs proved same-person denial across sessions, mixed batch rollback, independent reservation, mobile guidance and audit search. npm run check passed 141 tests. Line proposals, HTTP and SFTP exchange, signed mobile sessions, isolated Operations and all 18 Demo actions plus both documents at 320/390/430px passed. Preview services healthy and five API reads passed. Synthetic employee identities only. G1.13, directory policy, production Finance approvals and partner testing remain open.

### December 17, 2026 — G1.15 authorize signed claim payouts before contacting the test bank — awaiting_review

RP-1750. Codex moved mock bank dispatch inside the signed initiation workflow with a durable pre-submission authorization and reference check. Applied the additive migration to the synthetic preview and confirmed zero initial dispatch records. npm run check passed 141 tests. Line proposal and both HTTP and SFTP exchanges passed with revoked Finance attempts producing zero submissions, one accepted payout despite a lost reply, one 835, reconciliation and return. No live connector. G1.13 open.

### December 17, 2026 — G1.16 verify uncertain bank outcomes across process restarts and concurrent attempts — awaiting_review

RP-1750. Codex ran scripts/bank-dispatch-drill.mjs with fresh PostgreSQL and a loopback bank. An unsigned retry stopped at employee verification. A signed request without the connector stopped at the pending dispatch. Recovered from process loss, unavailable and mismatched replies, concurrent calls and low funds. Three payouts had three submissions and three 835s. CI step added. No hosted run or live bank. G1.13 remains open.

### December 17, 2026 — G3.21 verify settlement and returns against the test bank before changing the register — awaiting_review

RP-1752. Codex verified connected settlement, reconciliation and returns against the original bank instruction. npm run check passed 141 tests. Signed proposal and both exchange drills passed with early and incorrect confirmations rejected, exact repeats idempotent and the original bank return preserved. The dispatch interruption drill passed. Loopback only. G1.13 and production sign-off remain open.

### December 17, 2026 — G3.22 expose unresolved test-bank dispatches in Finance review and the register — awaiting_review

RP-1752. Codex projected pending and rejected dispatches into Finance alerts, claim review, pilot checks and the register. Added an explicit lookup-only command and retained original settlement references. npm run check passed 141 tests. Exchange drills, interruption and lookup-only assertions and isolated Operations with the full Demo passed. Bank error heading adjusted for uncertain results. Signed mobile checks follow in G3.23. G1.13 remains open.

### December 17, 2026 — G3.23 rehearse signed bank status recovery and manual settlement on mobile — awaiting_review

RP-1752. Signed mobile Finance review passed for rejection, pending lookup, blocked early settlement, confirmed settlement and return. Standalone authorization and mock Stripe recovery passed. Independent Demo passed all 18 actions at 320, 390 and 430px. Restore verified one simulated settlement and one resumed 835. Hosted CI and physical phones untested. Stripe sandbox, production Finance approvals and partner validation remain open.

### December 17, 2026 — G3.24 verify dispatch authority and settlement evidence together — awaiting_review

RP-1752. Codex implemented G3 payment reconciliation checks in bankEvidence.ts and LocalClaims.ts. One matching Finance authorization, reservation amount, posting revision and settlement reference are required for dispatched payments. An extra authorization in the disposable bank-dispatch drill flagged the affected register entry and left the adjacent claim clear. npm run check passed 141 tests. Line proposal, both 14-case test:exchange transports and mobile bank review passed. Local API and worker refreshed, all four services healthy. No external payments, partner certification or human sign-off.

### December 17, 2026 — B2.4 verify every synthetic 837 claim and service line against its archive — awaiting_review

RP-1724 · §§6–8. Codex added inspectFixture837, worker validation and archive comparison in scripts/exchange-worker.mjs. Generated single-claim FIXTURE only. The worker verifies CLM cents against companion totals and every LX position before pricing. Extra transactions, changed lines and mismatched archived bytes fail closed. No role changes. npm run check passed 143 tests. Both 14-case local HTTP and SFTP simulations, four and 14-case fake S3 PostgreSQL exchange tests, line proposal and isolated Operations desktop/mobile presentation passed. Local preview worker refreshed with read-only X12 build. All services healthy. No cloud or partner access. Party, code and date mappings still depend on companion data. B2.2 and B2.3 require approved examples and licensed guides.

### December 17, 2026 — B2.5 decode multiple synthetic claims from one archived 837 in shadow mode — awaiting_review

RP-1724 · §§6–8 and I8. Codex added a pure FIXTURE batch parser and a read-only worker decoder. Four claims in three transactions and two groups preserve absolute segment positions, one receipt hash and four distinct job keys. Verified reordered companions, replay, alternate separators, collision rejection, malformed trailing evidence and refusal by the single-claim posting path. npm run check passed 145 tests. Local HTTP and SFTP exchange drills, line proposals and isolated desktop/mobile Operations including the full presentation passed. No entitlement or posting changes. Licensed examples and partner mapping remain open.

### December 17, 2026 — B2.6 exercise mixed receipt routing and hold isolation against verified archive bytes — awaiting_review

RP-1724 · §§6–8. Codex added previewMixedReceipt and archive metadata lookup. Isolated PostgreSQL drill verified stable pickup, duplicate suppression, archived digest, three independent routes, two employers, shared family eligibility, Benefits and Pricing holds and no claim, job, document or dispatch writes. Same owner function as the existing routing panel. npm run check passed 145 tests. Desktop and mobile Operations including the independent Demo passed. CI step added, hosted run unverified. No new permission, live source or identity ownership decision.

### December 17, 2026 — B2.7 present a read-only multi-claim receipt and routing evidence in Operations — awaiting_review

RP-1724 · §§6–8. Codex added the Operations Files rehearsal and a generated, sanitized projection checked against the PostgreSQL mixed-receipt drill. Both missing evidence cases can be resolved independently and restored. Browser checks passed for three phone widths, unchanged recorded run, desktop Operations and the full Demo. A separate 320px touch check passed in the local preview, four services healthy. No external files, identity ownership or production approval changes. Vite still reports a large bundle. Physical devices and hosted CI unverified. Single-claim posting remains guarded. X1 and G1.13 still require external inputs.

### December 17, 2026 — B2.8 persist a synthetic multi-claim receipt index with idempotent replay — awaiting_review

RP-1724 · §§6–8 and I8. Codex added a local shadow index with unique receipt segment and job key, immutable canonical JSON and one receipt audit. Isolated PostgreSQL verified audit-write rollback, concurrent imports, fresh process replay with identical claim IDs, archive corruption, duplicate suppression and rejection of changed canonical evidence. All six database tests and both mock S3 pickup drills passed. No posting jobs, documents, payment or access changes. Migration tested only in disposable databases. Partner use requires X1.

### December 17, 2026 — B2.9 link indexed synthetic claims to stable claims identities without MPI or organization ownership — awaiting_review

RP-1724 · §§6–8. Codex added immutable person links to mixed claims. Only generated individual tokens in synthetic-v1 qualify. Disposable PostgreSQL verified backfill with two prior records, reuse of a pre-existing identity, six claims across two original receipts with three identities, transaction rollback on link failure, concurrent replay and no employer registration. Worker build passed. No organization ownership, production identity or MPI mapping. Migration not yet applied to local preview.

### December 17, 2026 — B2.10 verify mixed receipt index integrity during worker recovery — awaiting_review

RP-1724 · §§6–8. Codex added startup verification of archived bytes, index rows, audit and individual links. No implicit repair. The isolated drill rejected missing archives, conflicting registry records and an orphaned audit. npm run check passed 145 tests. Both local HTTP and SFTP drills, line proposal and desktop/mobile Operations with the independent presentation passed. test:handoff and retained backup restore passed with 14 submissions and six employer revisions. Applied the two additive migrations to the synthetic preview, preserving counts of 1,128 local claims and 1,130 receipts. No mixed rows added to the preview. Refreshed worker, all four services healthy. No live traffic, decisions or permission changes.

### December 17, 2026 — B2.11 expose stored mixed claim summaries from receipt detail — awaiting_review

RP-1724 and RP-1725. Codex added a verified projection of both generated mixed examples. The detail response excludes raw files, identifiers for people and providers, hashes and job keys. Original and duplicate dialogs, individual lines, the full $1,250 billed total and phone layout passed in the isolated browser. Corrected a 17px Close target and verified 44px controls. npm run check passed 145 tests. Browser CI added, hosted execution unverified. Arbitrary partner inputs remain unsupported. No new permissions.

### December 17, 2026 — B2.12 prepare an isolated mixed-claim import rehearsal connected to the local preview — awaiting_review

RP-1724 and RP-1725 · §§6–8. Codex added a fixed local worker sample loader and direct receipt links. Verified two imports return the same IDs and conflicting input stays untouched. Isolated desktop/mobile Operations and full Demo passed. Preview now has 1,132 receipts, 1,128 unchanged single claims and three shadow claims. API and worker refreshed, four services healthy. Both links opened with touch and passed 320, 390 and 430px layout checks. Only fixed generated fixture variants are supported. No live access or job release. See LOCAL_EVIDENCE.md for commands.

### December 17, 2026 — B2.13 review per-claim intake checks before mixed shadow routing — awaiting_review

RP-1724 · S2. Codex applied the same intake edits to each decoded mixed claim before routing. Earlier accepted claims within the receipt supply duplicate evidence. Held or rejected claims cannot receive a route. File detail shows plain-language intake results. npm run check passed 146 tests. Isolated mixed archive and mobile browser tests passed for original and duplicate receipts. No cross-file policy or payment release. Licensed guides and partner examples remain open.

### December 17, 2026 — B2.14 rehearse mixed intake exceptions with a generated file and mobile review — awaiting_review

RP-1724 · S2. Codex built an opt-in synthetic subscriber and dependent receipt with names, birth dates, addresses, sex, subscriber ID, relationship, plan and group. These fields come from generated companion data. All six submissions have unique IDs, two patient identities share one subscriber ID and a repeated file returns the same IDs. Three pass, one holds and two reject. npm run check passed 146 tests. Isolated database, routing, browser and phone tests passed. Local preview refreshed, 1,134 receipts, nine shadow claims, 1,128 single claims. No real enrollment, partner loop mapping, live MPI or funds.

### December 17, 2026 — C2.20 add a searchable claims patient registry with separate claim IDs and enrollment history — awaiting_review

RP-1731 · C2. Codex added read-only Operations Patients for the existing sandbox/admin directory roles. Search by name, individual token, patient ID or claim ID. Verified enrollment history and distinct receipt links. Synthetic names appear only for the known generated family file. npm run check passed 147 tests. Isolated browser verified registry search, enrolled claim navigation, mixed receipts, desktop and phone Operations and independent Demo. Local preview confirmed two patients, six claim IDs and one subscriber with identical replay IDs. 320/390/430px passed after a row width fix. No physical phone or hosted CI check. Client-side directory loading is for the local lab only. No external MPI, real processing or ownership inference.

### December 17, 2026 — B2.15 compare synthetic claim and remittance identity fields for the same encounter — awaiting_review

RP-1724. Codex added registry member and receipt checks at payment and 835 boundaries, original 837 navigation and a field comparison. Both remittance triggers and both claim types passed npm run test:remittance including a swapped patient link. The driver emitted a concurrent-query deprecation warning. Browser verification pending in E2.15. No new payload or external MPI mapping.

### December 17, 2026 — E2.15 fix responsive form sizing across Operations and receipt views — awaiting_review

RP-1743. Shared label sizing, patient fields, receipt selector, header and narrower table layouts in apps/web/src. Mixed-receipt and isolated Operations Chromium tests passed, including the complete simulated Demo and original 837 navigation from 835. At 659px the profile clears the controls by 20px. Manual Chromium measurements on Demo queue, pipeline and intake found no table or header overflow at 320, 659, 741, 850, 1024, 1081 and 1280px after adjustment. Recheck the final CSS and scripts/phone-layout.mjs assertions with C2.21. Physical device review pending.

### December 17, 2026 — C2.21 distinguish future MPI person and payer links from submitted coverage evidence — awaiting_review

RP-1743. Synthetic implementation following the patient registry, Demo parity and scaling requests. Updated contracts, DB patient read model, preview samples, web screens, browser suites, AGENTS.md and walkthrough. The 24 Demo claims now share 12 fictional identities across paired visits. Member numbers on the second visits follow the first visits. Existing claim IDs and saved actions are retained. File intake uses the Operations registry. Payer evidence stays on each encounter. MPI, payer verification and identity ownership remain open in DECISIONS.md. No role, payment or external integration changes. npm run check passed 147 tests with loopback enabled. Isolated mixed-receipt-drill --browser and isolated-operations passed, including resize checks from 320 to 1280px, shared patient search, simulated hold to reconciliation, 837 and 835, and receipt navigation. Local preview healthy after idle restart. Physical device review remains open. Existing pg concurrent-query deprecation warning observed.

### December 17, 2026 — C2.22 open the correct patient history from a claim and compare repeat visits in Demo — awaiting_review

RP-1743. Updated local claim, remittance, receipt, registry and Demo components, walkthrough and browser checks. Web build and isolated mixed receipt and Operations drills passed at phone, intermediate and desktop widths. Verified pinned exact claim, rejected partial link, family separation (five dependent and one subscriber encounter), restricted reviewer UI, 837 dialog dismissal, 835 link and complete simulated payment flow. Existing admin/sandbox directory authorization unchanged. Focused views currently load the directory, addressed next. Existing Prisma/pg deprecation warning remains.

### December 17, 2026 — C2.23 scope patient history reads to a single verified claim identity — awaiting_review

RP-1743. Updated patient contract, repeatable-read DB lookup, API, web registry, LOCAL_EVIDENCE and browser and API tests. npm run check passed all 148 tests. Isolated mixed receipt and Operations Chromium drills passed with the complete Demo, review, payment, 835 and phone coverage. Verified admin and sandbox permissions, no-store, invalid query and ambiguous response rejection, isolated corrupted patient link and unrelated subscriber access. The local preview returned one profile per request with five and one encounters respectively. Existing pg adapter deprecation warning remains. No live links or new roles. C2.9 still awaits approved mappings.

### December 17, 2026 — C2.24 limit registry browsing and history pages to the requested results — awaiting_review

RP-1743. Added a typed paged search to contracts, DB, API and Operations, with separate directory and visit controls, scoped claim navigation, and role and response validation. See LOCAL_EVIDENCE and OPERATIONS_WORKSPACE. npm run check passed 149 tests. Mixed receipt and Operations Chromium suites passed, including 19 patients, 11 visits, an off-page receipt mismatch in an isolated DB, shared subscriber coverage, 837 to 835 and payment reconciliation. The phone Demo passed all 18 actions and both documents at 320, 390 and 430px. Refreshed local preview returned ten summaries for 14 people and only ten visits on page two of 81. Legacy privileged GET remains available for synthetic compatibility. Pages use separate repeatable reads. Concurrent arrivals may shift offsets. Existing pg adapter warning and physical device review remain open. C2.9 still requires approved partner input.

### December 17, 2026 — C2.25 guard patient history pagination against concurrent claims — awaiting_review

RP-1743. Added ordered membership checks across pages in the registry contract, DB, API and UI. Documented refresh behavior in OPERATIONS_WORKSPACE and LOCAL_EVIDENCE. npm run check passed 149 tests. Isolated PostgreSQL and Chromium mixed receipt and Operations drills passed. A twelfth visit arrived after the first page, stale history and directory requests were rejected, an unrelated filtered query stayed valid, and a 320px refresh kept the linked claim selected. The independent Demo completed through reconciliation. Refreshed local preview returned ten claims on page two of 81. Membership validation requires aggregating matching IDs per request, with production volume testing still open. Existing pg deprecation warning remains. No identity authority, access or financial policy changes.

### December 17, 2026 — H2.29 recover family identities and paged claim histories alongside the pending remittance — awaiting_review

H2.29. Added synthetic family staging and verification in scripts/registry-backup.mjs and recovery handoff, status contract and Operations panel plus API, mobile and negative tests. See OPERATIONS and LOCAL_EVIDENCE. npm run check passed 149 tests. npm run test:handoff verified two fresh restores, rejected a changed family digest, inconsistent version and financial or file evidence. Retained v2 and new v3 handoffs both verified on disposable PostgreSQL. The v3 result verified 12 claims, two separate family identities, three additional files, a duplicate delivery, two history pages and zero mixed adjudication jobs before and after worker restarts alongside one simulated settlement and 835. Recovery panel and live local summary checked in Chromium at 320, 390 and 430px. The independent Demo workflow is unchanged. Synthetic only, no partner or live payment approval. Existing pg deprecation warning remains.

### December 17, 2026 — H2.30 flag broken synthetic patient links before claim approval — awaiting_review

Added a synthetic patient link warning across local review, Operations, alerts and payment evidence. The registry checks the generated patient and submitted payer. Affected approved claims block registered employer snapshots and comparisons. File details withhold the suspect registry ID. The independent Demo explains verification in the identity panel. Operations is a suggested contact only. No identity ownership, correction rights or MPI link are implied.

`npm run check` passed 149 tests. `npm run test:remittance` verified missing and swapped links, wrong payer, approval and reservation blocks, report protection and recovery for 837P and 837I at both 835 triggers. `scripts/mixed-receipt-drill.mjs --browser`, `scripts/isolated-operations.mjs` and `scripts/phone-demo.mjs` passed with disposable synthetic data. Browser responses simulated the warning separately from database fault injection. All 18 touch actions and both documents passed at 320, 390 and 430 CSS pixels. Local preview returned 1,128 rows with zero patient alerts after restart. The pg client concurrency deprecation remains. Physical device and employee review are pending.

### December 17, 2026 — C2.26 rehearse a patient link escalation in Demo — awaiting_review

Added three recorded Demo actions in the preview contract and API, a queue warning, comparison and return to review in ClaimFlow, and updated the walkthrough in REVIEW_PREVIEW. Only an approval-ready sample with a unique matching second visit can enter the exercise. The hold survives replay, prevents generic resolution and payment, and leaves both generated patient records unchanged. The second encounter illustrates a scripted match only. No real identity, eligibility or payer decision is made.

`npm run check` passed 151 tests including replay, bypass and ambiguous visit checks. `node scripts/phone-demo.mjs` passed the original 18 actions plus the optional hold, queue return, comparison with WM-10469, separate approval and both documents at 320, 390 and 430 CSS pixels. `node scripts/isolated-operations.mjs` passed the original presentation and desktop and mobile Operations checks using a disposable database. The local API was refreshed and WM-10481 was at review with the exercise available. Existing history was preserved. The prior pg warning remains. Physical device testing and human review are pending.

### December 17, 2026 — D2.10 compare synthetic cost sharing on priced claim lines — awaiting_review

Codex added a shared read-only comparison to Local Claims and Demo using the Benefits lab fixtures and the selected claim’s priced lines. See EMPLOYER_SCENARIOS and REVIEW_PREVIEW for assumptions and expected amounts. Member role and opening credit are illustrative, independent of registry and enrollment data. No permissions, payment amounts or 835 rules changed. D2.4 remains open.

`npm run check` passed 153 tests, including rollover, same-day rounding, missing inputs and totals. `node scripts/isolated-operations.mjs` passed with disposable PostgreSQL and Chromium, checking both comparison panels, saved state, the presentation through reconciliation and resizing from 320 to 1280 CSS pixels including 659. `node scripts/phone-demo.mjs` verified touch interaction, suppression during the patient hold and the complete Demo including 837 and 835 at 320, 390 and 430 pixels. Physical devices and approved case review remain pending. The existing pg deprecation warning persists.

### December 17, 2026 — E2.16 compare original and duplicate submissions before resolution — awaiting_review

Codex added submission comparison for generated exact and possible duplicates in Local Claims and Demo. See LOCAL_RUNS and REVIEW_PREVIEW. Under the existing run lock the database verifies the generated source pair and prior acceptance, patient linkage and acknowledgments. The existing role checks and resolution event remain in place. Approval, payment, reconciliation and the worker’s 835 preflight and publication checks verify the distinct encounter decision. The checkbox is a reviewer prompt. The server independently checks the records. Demo uses an illustrative prior submission only. No production matching scope, human sign-off or partner acceptance is assumed.

`npm run check` passed 153 tests. Four isolated PostgreSQL cases passed via `node --test --test-concurrency=1 scripts/local-runs.postgres.mjs scripts/exchange.postgres.mjs` including altered reference and resolution evidence, both release triggers and four- and fourteen-case fake exchanges. The final web build, `node scripts/isolated-operations.mjs` and `node scripts/phone-demo.mjs` passed. The touch test now waits for escalation before confirming the visit. Verified original presentation, exact rejection, separate approval, missing evidence, receipt links and layouts from 320 through 1280 CSS pixels. The refreshed preview retained 1,128 submissions. All ten comparisons sampled from five recent runs pointed to the earlier professional submission. Physical device verification and employee review remain pending. The pg concurrency deprecation persists.

### December 17, 2026 — E2.17 flag inconsistent duplicate decisions across review and financial workflows — awaiting_review

Codex extended the duplicate checks from E2.16 across local runs, Operations, worklists, the payment register and registered employer reports. See LOCAL_RUNS, OPERATIONS and REVIEW_PREVIEW. The same snapshot checks the original submission, patient and acknowledgment evidence and the recorded decision. The Operations alert is a routing suggestion. No new access, correction mechanism or payment authority was granted. Demo can simulate and restore an unavailable earlier 837 without changing the registry or files. Live procedures and physical device review remain open.

`npm run check` passed 154 tests. Four isolated local and fake exchange PostgreSQL tests passed. `node scripts/duplicate-review-drill.mjs` verified worklist and alert isolation, register and employer report handling, recovery, reconciliation and rollback of a two-claim reservation. The drill was added to CI. `node scripts/alert-browser.mjs` verified alert navigation and blocked JSON and CSV responses. `node scripts/isolated-operations.mjs` and `node scripts/phone-demo.mjs` passed through the full original presentation and the optional missing 837 flow at 320, 390 and 430 CSS pixels. The refreshed local preview showed 1,128 submissions with no duplicate evidence alerts. The existing pg client concurrency deprecation remains.

### December 17, 2026 — D5.7 verify rule candidates against current evidence and recorded approval — awaiting_review

Codex added current evidence checks, separate approval verification, incomplete run suppression and a limited readiness summary in the synthetic pilot export. See CLAIMS_AUTOMATION, OPERATIONS_WORKSPACE and REVIEW_PREVIEW. Local Claims shows the reasons behind the rule result. Demo shows its own current run history. No access grants, claim actions, model calls or payment behavior changed. Review remains mandatory. An independently approved contract, high-confidence cross-check and human pilot acceptance are still outstanding.

`npm run check` passed 154 tests. `node scripts/pilot-evidence.mjs` passed for both 835 timings, including malformed, incomplete and repeated evidence. Four disposable PostgreSQL tests passed in local-runs.postgres.mjs and exchange.postgres.mjs with fake S3. The four-case set had two candidates. `node scripts/alert-browser.mjs` verified an altered roster suppressed all five fresh candidates until restoration. `node scripts/isolated-operations.mjs` verified drill-down, export, desktop and phone layouts and the original walkthrough. `node scripts/phone-demo.mjs` passed before and after approval at 320, 390 and 430 CSS pixels. The local preview also passed a 659-pixel check. The latest saved run had four candidates because a professional claim had escalation history. Existing data was unchanged. Physical device review remains pending. The existing pg client concurrency deprecation persists.

### December 17, 2026 — D2.11 preview percentage pricing and cost sharing on one claim — awaiting_review

Codex added a read-only percentage preview to ClaimCostShare in Local Claims and Demo, documented in docs/REVIEW_PREVIEW.md. The domain benefit lab shares per-service rounding with localPricing. No role changes, writes, active pricing changes or payment effects. A single illustrative percentage covers all lines. Contract and benefit decisions remain open. npm run check passed 156 tests. scripts/isolated-operations.mjs passed with disposable PostgreSQL, both claim views, resize checks including 659px and the full presentation. The existing pg client concurrency deprecation warning remains. scripts/phone-demo.mjs passed all 18 actions plus patient recovery and duplicate review at 320, 390 and 430px.

### December 17, 2026 — G3.25 rehearse a payment mismatch and Finance recovery in Demo — awaiting_review

Codex added two persisted Demo stages in contracts and API, Finance escalation in the queue and payment pipeline, and a corrected notice comparison in Demo Bank and ClaimFlow. See docs/REVIEW_PREVIEW.md. The $10 discrepancy and Finance role are simulated. No Operations access, ledger or connector changes. npm run check passed 157 tests. Reran all 29 API tests after correcting the resolved flag for claims with earlier holds. Replay, duplicate payout prevention and separate reconciliation verified. scripts/isolated-operations.mjs passed with disposable PostgreSQL and standard settlement, with the existing pg deprecation warning. scripts/phone-demo.mjs passed the correction flow at 320, 390 and 430px. Refreshed the idle local preview and verified healthy services and 1,128 existing Operations rows. Finance acceptance remains open.

### December 17, 2026 — F2.10 recover an unmatched 999 in the independent Demo — awaiting_review

Codex added an Operations hold for an unmatched 999 to the independent Demo. The preview API replays both disputed and corrected delivery keys, and requires the exact current claim and run for recovery. ClaimFlow, queue and Pipeline retain the reservation and display searchable reply evidence. See docs/REVIEW_PREVIEW.md. No real X12 controls, ledger changes or partner calls. npm run check passed 158 tests including prior-run rejection and replay. scripts/isolated-operations.mjs passed standard settlement and Operations on disposable PostgreSQL with the existing pg warning. Rebuilt web and reran scripts/phone-demo.mjs at 320, 390 and 430px with reference lookup, wrong reply, recovery, Finance correction, both documents and duplicate review. Local services healthy. Partner validation remains open.

### December 17, 2026 — G3.26 rehearse a full bank return before or after reconciliation — awaiting_review

Codex added full simulated returns before and after reconciliation to the Demo contracts, API and claim flow. Finance review keeps the hold. Demo Bank and Pipeline preserve the original 835, settlement, optional reconciliation and return history across restarts. Both bank references are searchable. See docs/REVIEW_PREVIEW.md. No live transfers, ledger or role changes. Finance decisions remain open. npm run check passed 160 tests including both return paths and replay. scripts/isolated-operations.mjs passed standard presentation and Operations with disposable PostgreSQL and the existing pg warning. Local preview refreshed and healthy. After a transient queue navigation timeout on rebuild, HTTP 200 and a full scripts/phone-demo.mjs rerun verified lookup, returned balances and prior-run evidence at 320, 390 and 430px.

### December 17, 2026 — G3.27 trace settlement and return evidence in the local payment register — awaiting_review

Codex added trace, case and bank reference lookup, a Returned filter, return evidence checks and full-run CSV columns in packages/contracts/src/register.ts and the Local Claims register. See docs/LOCAL_RUNS.md. Existing recovery manifest CSV bytes matched the prior code for synthetic settlement and return examples. No access or posting changes. npm run check passed 160 tests. scripts/bank-review-browser.mjs verified lookup, missing results, full CSV, disputed evidence and resize checks including 659px on disposable PostgreSQL and a simulated bank. scripts/isolated-operations.mjs passed Operations and the full standard Demo. Existing pg deprecation warning remains. Finance acceptance is pending.

### December 17, 2026 — G3.28 investigate bank references across payment runs — awaiting_review

Codex added BankLookup in SettlementReview with cross-run reference checks, a link to the claim and 835 status. Existing authorized synthetic read endpoints only. npm run check passed 160 tests. scripts/bank-review-browser.mjs passed on isolated PostgreSQL and mock bank, including reference reuse with no command, original claim navigation and resizing from 320 to 1280px after correcting article width. Finance sign-off remains open.

### December 17, 2026 — D4.7 guide escalation investigation through human approval or denial — awaiting_review

Codex added the AI assistance header switch and investigation plan to Demo and Local Claims. AGENTS.md, docs/CLAIMS_AUTOMATION.md, docs/LOCAL_RUNS.md and docs/REVIEW_PREVIEW.md document the boundaries. Prepared Codex CLI guides and deterministic checks only. Suggestion decisions are temporary. Confirmed local referrals and owner notes use existing versioned review actions. No claim disposition, payment, live model or new permissions. npm run check passed 160 tests and five guide checks passed separately. scripts/isolated-operations.mjs verified declining, clearing the draft, versioned referral and note persistence, a different role in read-only mode and the standard Demo. Existing pg warning remains. scripts/phone-demo.mjs passed all three widths through reconciliation and return after waiting for the review stage before toggling. Read-only header checks passed from 320 to 1280px. Live governance and audit decisions remain open.

### December 17, 2026 — D4.8 verify assisted referrals and specialist notes against pinned evidence — awaiting_review

Codex added shared deterministic review templates in packages/contracts/src/investigation.ts, locked validation in LocalClaims and draft invalidation in the web reviewer. AGENTS.md and docs/CLAIMS_AUTOMATION.md explain the separation from Demo and offline Codex guides. No new permissions, production model, disposition or release. npm run check passed 160 tests. scripts/investigation-drill.mjs verified role and session changes, altered input and evidence, and one successful competing referral in disposable PostgreSQL. The CI workflow includes this drill. scripts/isolated-operations.mjs passed refresh invalidation, confirmation, role and full presentation checks. The existing pg warning remains. Local services healthy after refresh and scripts/phone-demo.mjs passed at 320, 390 and 430px. Live governance remains open.

### December 17, 2026 — D4.9 keep claim cards stable and surface the AI investigation action — awaiting_review

Codex updated Investigation, InvestigationPlan, investigation.css, both browser scripts, agent instructions and workflow guides. The switch only enables a separate action. Opening the investigation panel leaves the record unchanged. Closing it clears drafts. npm run check passed 160 tests. The final web build, node scripts/phone-demo.mjs at 320, 390 and 430 px and node scripts/isolated-operations.mjs with disposable PostgreSQL passed. Tests cover stable switch geometry, drawer resizing after animation, evidence changes, roles and confirmation. The existing pg concurrency deprecation warning remains. Guidance uses synthetic examples only. Live inference and governance remain pending review.

### December 17, 2026 — D4.10 preserve evidence for confirmed assisted reviews — awaiting_review

Codex added investigation references to local_review_actions, local contracts, LocalClaims, LocalRunPage and Operations. Demo marks only confirmed scripted referrals in preview history. Updated instructions, guides and tests. npm run check passed before the new replay case. npm test passed 161 tests with loopback access including replay. scripts/investigation-drill.mjs and scripts/isolated-operations.mjs passed on disposable PostgreSQL, including malformed references, competing confirmations, manual notes, role checks, reload and responsive evidence display. scripts/phone-demo.mjs passed at 320, 390 and 430 px. Applied migration 20261217001200 to the local synthetic preview and restarted its API. Health, preview and local-runs passed. All 1,128 claims remained and no old action was backfilled. Existing pg deprecation warning remains. No live model, external system or payment activated. Human acceptance pending.

### December 17, 2026 — H2.31 verify assisted escalation history after restore — awaiting_review

Codex updated recovery scripts, contract, API test, Operations panel and guides. npm run check passed 161 tests. npm run test:handoff verified two restores, five corrupted copies and version 3 compatibility. Mobile recovery and phone-demo scripts passed. Generated a separate local synthetic version 4 recovery result and verified Operations at phone through desktop widths. The existing pg deprecation warning remains. This exercise does not establish production recovery approval.

### December 17, 2026 — D4.11 show the assisted workflow in the claim next step — awaiting_review

Codex updated ClaimFlow, LocalRunPage, Demo, investigation components and styles, browser drills, instructions and guides. On supported reviews and holds the switch immediately replaces manual guidance with the suggested next action in the same card. Off restores the manual next step. Evidence and submission remain separate and role-gated. npm run check passed 161 tests. Isolated Operations confirmed the card swap, pricing referral and note. The final phone-demo drill passed at 320, 390 and 430 px including the specialist finding. Verified the running local preview in Chromium with an unassigned synthetic rate hold in both states. No live model or real payment enabled. Human acceptance pending.

### December 17, 2026 — E2.18 preserve reviewer queue context through claim work — awaiting_review

Codex updated queueNavigation, main, Queue, ReviewReason, LocalRunPage, Demo, ClaimFlow, DemoIdentity and walkthroughs. The claim return link keeps supported filters and page in browser history for the same workspace. Direct claim links open with a default return link. A manual keyboard check found dropped characters during deferred navigation. Synchronous routing fixed both search fields. npm run check passed 161 tests. Final web build, isolated-operations, signed-employee-browser and phone-demo passed on disposable fixtures, including rapid typing, page two, employer scope, refresh, same-role employee replacement and a resolved Pricing escalation leaving the queue with its original hold and no payment. Verified rapid typing in both running queues. Existing pg warning remains. Human acceptance pending.

### December 17, 2026 — D4.12 compare claim evidence before assisted decisions — awaiting_review

Codex updated InvestigationEvidence, Investigation, InvestigationPlan, Demo, LocalRunPage, styles, instructions and guides. Show evidence compares 837 services with dated checks and pricing, preserves missing amounts, includes source references and explains when to accept or decline. Missing or mismatched lines pause assisted writes. Demo comparisons are scripted. npm run check passed 161 tests. Isolated Operations verified missing rate, below rate, zero pay, provider failure, multi-line, missing dated evidence, role restrictions and unchanged records before confirmation. phone-demo passed at 320, 390 and 430 px through settlement and recovery. Checked the running preview at 390 px. No live model or partner lookup was used. Existing pg deprecation warning remains. Human acceptance pending.

### December 17, 2026 — E2.20 put claim actions first and group supporting evidence — awaiting_review

Codex moved both action modes above Claim evidence in LocalRunPage and ClaimFlow. Shared EvidenceCard and ReviewChecks show review, identity and service summaries. One expanded card occupies the first full row. The others divide the remaining row evenly, stacking on narrow screens. Manual reviewers can open the same recorded service comparison as the assisted flow. Updated browser checks, styles and guides. Web build and 161 workspace tests passed. Isolated Operations verified card geometry in both flows at 1440, 820 and 390 px, including switching and closing cards. Phone Demo passed at 320, 390 and 430 px through reconciliation and recovery. Inspected the running preview with desktop and mobile layouts. Existing pg warning remains. No decision or payment permissions changed. Human review pending.

### December 17, 2026 — E2.21 keep manual review in the claim flow and redesign Exceptions — awaiting_review

Manual review stays on the selected Demo or local claim. Operations Exceptions separates the next action from history, documents and replay. Removed side accents on escalation reasons, proposal impact, alerts and responses. npm run check passed 161 tests. Isolated Operations and Demo browser checks passed, including manual duplicate resolution at 320, 390 and 430 pixels. The Docker preview showed intermittent latency and a 500, then the local API returned 200. Human review pending.

### December 17, 2026 — E2.22 show one direct recommendation for reopening intake — awaiting_review

Escalated Demo receipts show a single Reopen for review action with AI on or off. Read-only claim details offer evidence. Holds and review decisions retain investigation and human gates. Exceptions separates escalation status from the underlying reason. Updated AGENTS.md and Demo guidance. npm run check passed 161 tests. Final web build, isolated PostgreSQL Operations browser checks and Demo touch workflows at 320, 390 and 430 pixels passed. Verified the action takes WM-10479 to Archive file and that the Pricing exception retains its Rate missing heading. Synthetic preview only. Human review pending.

### December 17, 2026 — E2.19 distinguish escalation age from current team wait — awaiting_review

The Operations projection derives open request and team assignment times from review revisions. Queue filters, claim detail and Demo show both waits. Missing times remain unknown. npm run check passed 164 tests. Isolated browser checks passed for filters and return navigation. npm run test:exchange verified transfers, notes and closure in disposable PostgreSQL databases over synthetic loopback HTTP and SFTP. Review pending.

### December 17, 2026 — E2.23 resolve Demo exceptions at the failed check — awaiting_review

Untouched Demo escalations use generated intake and referral events. Saved histories resume from the recorded checkpoint. Benefits and Pricing cases require a request and explicit decision, with rejection retaining the hold. Duplicate review compares sample encounter times. npm run check passed 166 tests. Isolated Operations and three mobile Demo checks passed including provider rejection, subsequent verification and separate pricing. All corrections use sample data, no partner requests. Human review pending.

### December 17, 2026 — E2.24 review the audit trail from each claim — awaiting_review

Added searchable claim timelines, Demo run and transition history, local review notes, evidence references, document events and an authorized link to the claim-specific Operations audit search. The stale running API offered only Resolve hold. Verified all 117 stored Demo actions by read-only replay, restarted the synthetic API and confirmed the actual WM-10479 timeline showed both reopens, roster request, confirmation and pricing. Added command mismatch feedback. npm run check passed 166 tests including HTTP request, stale revision and history restoration checks. Isolated Operations browser and Demo phone workflows passed at 320, 390 and 430 pixels. Demo has no authenticated actor or tamper-proof retention. The timeline cannot recreate missing past evidence. Role-restricted Operations audit remains separate. Human review pending.

### December 17, 2026 — E2.25 retain the exact Demo evidence used for remediation — awaiting_review

Added server-recorded Demo provider, coverage and fee schedule snapshots with the request revision, original finding, submitted fields and effective response. Older decisions show when evidence is unavailable. Missing or inconsistent responses cannot unlock pricing. npm run check passed 168 tests and the browser compared restored reject and confirm evidence to the live provider panel. The independent Demo passed at 320, 390 and 430 pixels. Verified 137 saved actions before restarting the local synthetic API. Only simulated records are used. Human review remains pending.

### December 17, 2026 — E2.26 prevent stale Demo decisions during reviewer handoffs — awaiting_review

Updated Demo and ClaimFlow, review preview guide and CI. The web build, node scripts/demo-handoff.mjs, phone Demo at 320/390/430 and isolated Operations browser suite passed. Two synthetic reviewers competed on a provider request. A failed refresh paused decisions, and a lost response recovered without a second request. Pilot review remains open.

### December 17, 2026 — E2.27 prevent offline or stale local claim and payment submissions — awaiting_review

LocalRunPage, Operations and command alerts now avoid deferred submissions and distinguish unknown results. npm run check passed 168 tests. Isolated Operations browser passed offline approval, stale batch and lost reservation response tests. Human pilot remains pending.

### December 17, 2026 — E2.28 resolve reviewed bank returns in Demo — awaiting_review

Demo contract, API, claim flow, audit, queue, pipeline, bank history and walkthrough now allow Finance to resolve a fully returned payment after review. The original acknowledged 835 and return remain visible with zero net paid. Replacement and correction policy remains open. npm run check passed 168 tests, isolated Operations passed, and phone Demo passed at 320, 390 and 430 px. Verified read-only replay of 143 actions on 24 claims before local API reload. Confirmed the enabled action on WM-10479 without submitting it.

### December 17, 2026 — E2.29 verify scenario paths and make claim actions visible — awaiting_review

Updated the Demo contract and API, claim screens, exception actions, review checks, walkthrough and CI. npm run check passed 170 tests. scripts/demo-scenarios.mjs drove all 24 fixtures through browser reconciliation. scripts/local-scenarios.mjs exercised 14 cases for each 835 trigger with six reconciled, five held after specialist review and three rejected in each run. Isolated Operations browser exercised all 14 action cards and exception routes. Phone Demo passed at 320, 390 and 430 px. Demo handoff, local-runs.postgres and operations drills passed, including corrected envelope replays and payment failures. Read-only replay verified 143 saved actions across 24 claims before local reload. No live access changes. Pilot acceptance, partner correction terms and Finance reissue policy remain open.

### December 17, 2026 — E2.30 record Finance review of local bank returns — awaiting_review

Updated Operations, local claim history, register and Finance permission checks. The new review matches the settlement and return under a run lock and writes the local event and actor audit together. Finance follow-up stays open. No replacement payment or correction is authorized. npm run check passed 170 tests and the expanded API suite passed 40 tests including the new role test. scripts/return-review.mjs verified role revocation, concurrency, amount and reference checks, missing journal and audit evidence. Isolated Operations browser tests passed after scoping the status assertion to the visible claim. Demo scenarios, handoff and phone checks at 320, 390 and 430 px passed. Before local reload, verified 147 existing actions on 24 claims. After reload, verified stage-specific AI actions on WM-10472 and WM-10481 and the Finance button on WM-10479 read-only.

### December 17, 2026 — E2.31 keep Finance handoffs on the selected payment — awaiting_review

Operations and Local claims now open a single verified payment with bank evidence, 835 status, role-checked Finance review and claim audit. No new posting permissions. npm run check passed 171 tests. Isolated Operations browser verified both entry paths, mismatched and repeated IDs, stale bank references, reload and return to the same claim. Demo scenarios, competing reviewers and 320/390/430 px touch workflows passed. Reissue and partner policy remain open.

### December 17, 2026 — G1.17 correct WakeMed funding, provider payment and FinThrive exchange roles — awaiting_review

Demo now separates WakeMed funding, Rezilient administration, simulated provider payments and both FinThrive S3 directions. New runs capture the payee, amount and trace at preparation. Historical runs retain their original events. Updated the claim view, audit, pipeline, README diagram and walkthrough. Production payees and banking instructions remain unverified.

Verification included npm run check (171 passing), isolated Operations browser tests across 14 scenarios, demo-scenarios across 24 claims, demo-handoff and phone-demo at 320, 390 and 430 px. Read-only replay preserved 157 actions before the local API reload. Confirmed WM-10472 shows $897.50 to Example Regional Hospital at 1280 and 320 px. No live transfers or partner file exchange.

### December 17, 2026 — G1.18 show responsibility for Demo claim actions — awaiting_review

Added simulated responsibility in the claim, steps, queue, activity and searchable audit. The role follows the action and preserves generated and assisted markers. Verified the web build, all 24 Demo claims, demo-handoff and phone-demo at 320, 390 and 430 px. No employee identities inferred or permissions changed.

### December 17, 2026 — E2.32 organize the Operations queue and claim workflow by responsible role — awaiting_review

Added a shared task view for Operations claims, the main queue and local claim details. Team and stage filters preserve queue navigation. Parallel settlement and remittance work is visible, including queued response processing. Existing server-side permissions remain authoritative. Demo keeps the AI switch at intake on restart and shows scripted, stage-specific guidance without inheriting a decision from the previous run.

Verification included npm run check (171 tests), isolated PostgreSQL and Operations browser checks for 14 scenarios, 24 Demo claim walkthroughs, demo-handoff and phone-demo at 320, 390 and 430 px. Read-only checks confirmed the queue fit at 320 and 1280 px and the preview replayed 166 saved actions over 24 claims before the API reload. No live AI or external transfers. Production roles and employee authentication still need approval.

### December 17, 2026 — G1.19 standardize claim action buttons — awaiting_review

Shared claim actions use 256 × 44 px on desktop, full width on narrow cards and extra height for wrapped text. Confirmation and escalation share a row when space permits. Web build, demo-scenarios, demo-handoff and phone-demo passed. Compared the three duplicate actions before and after confirmation and checked widths on 320, 390 and 430 px phones. Operations browser suite follows with F2.11.

### December 17, 2026 — F2.11 guide Operations through rejected 835 responses — awaiting_review

Implemented an Operations investigation for TA1 and 999 rejections. The service matches version, document, digest, reply and bank records under lock. A single audited review keeps reconciliation blocked and creates no delivery or payment. See docs/REMITTANCE_REVIEW.md. Verified web and workspace builds, 171 tests, both PostgreSQL triggers with concurrent attempts and tampered audit and evidence, all 14 isolated Operations cases including a 320 px rejection and reload, all 24 independent Demo scenarios, handoffs and all three phone widths. Real correction rules are pending.

### December 17, 2026 — F2.12 surface reviewed rejections in recovery and handoff evidence — awaiting_review

Added a shared check for the rejected delivery, matching response and later Operations review. Claim guidance, payment register and pilot follow-up show outstanding correction instructions. The payment remains unreconciled. Verified npm run check (171 tests), isolated Operations browser suite including the 320 px review and reload, both synthetic pilot modes, and PostgreSQL backup and restore in scripts/recovery.mjs. Restored history rejected duplicate review and cross-run replies. CSV, files and settlement totals matched. Local preview reload preserved 175 Demo actions. No real funds, partner traffic or approved correction rules.

### December 18, 2026 — G1.20 walk through a rejected 835 in the independent Demo — awaiting_review

Moved AI and manual actions into a right sidebar on desktop. Narrow Demo screens use Claim actions. Local forms remain inline on narrow screens. Demo Bank follows the switch. TA1 and 999 rejection reviews are tied to delivery and keep reconciliation on hold independently of settlement. Prior runs retain their evidence. npm run check passed 173 tests. Isolated browser checks passed all 24 Demo and 14 local scenarios, Operations, reviewer conflicts and phone workflows at 320, 390 and 430 px. Verified read-only replay of 182 saved actions before reloading the preview API. Simulated only. Correction and resend rules require FinThrive confirmation.

### December 18, 2026 — G1.21 filter the Demo pipeline to outstanding 835 corrections across runs — awaiting_review

The queue and Pipeline show unresolved rejections by delivery. Payment and remittance evidence open the audit on the original run. npm run check passed 173 tests. All 24 desktop scenarios, conflict recovery and touch checks at 320, 390 and 430 px passed. The cross-run test covered two rejections for one claim, separate review and settlement states, reload and unchanged history. Correction rules remain external.

### December 18, 2026 — G1.23 collapse claim actions and return to the updated claim after confirmation — awaiting_review

Demo and Local Claims keep the expanded card in place and show selected check details below the recommendation or manual actions. Compact drawers close on confirmed writes. The evidence layout remembers three card names per browser profile. Per-user storage is deferred until authentication is available. Verified npm run check (173 tests), isolated PostgreSQL Operations (14 scenarios and draft preservation across resizes), all 24 Demo claims, two-reviewer conflict and lost-response recovery, pointer and keyboard reordering with reload, and Chromium touch gestures at 320, 390 and 430 px. Verified the local preview serves the tested bundle. Browser tests used disposable synthetic data. Richard’s acceptance remains pending.

### December 18, 2026 — G1.22 distinguish funding holds and remittance holds in Demo handoffs — awaiting_review

The Escalated queue filters current funding, 835 response, settlement and bank return holds. Details and Demo Bank explain who acts next, which funds are affected and which steps remain blocked. The audit derives payment reasons from the transition, preserving the original events. Funding shortfalls no longer inherit an earlier resolution. npm run check passed 173 tests. All 24 Demo claims, two-reviewer conflict recovery, a synthetic 30-hour escalation with 2 hours in Operations, and touch workflows at 320, 390 and 430 px passed. Verified read-only replay of 195 saved actions before refreshing the local API. Simulated data only. Correction and payment release rules remain subject to external approval.

### December 18, 2026 — E2.33 confirm Demo review actions inside AI investigation — awaiting_review

ClaimFlow and InvestigationPlan now share allowed human controls in the drawer. Reconsider resets the attestation. Approval of a suggestion alone is temporary. Updated AGENTS, walkthrough and automation instructions. npm run check passed 173 tests. Demo scenarios passed all 24 claims with one audit event per WM-10472 confirmation. Demo handoff and isolated 320, 390 and 430 px phone walkthroughs passed. Human verification remains open. G1.24 was scoped before this priority fix and resumes next.

### December 18, 2026 — G1.24 verify payment authority and run-specific evidence in Demo audit exports — awaiting_review

Shared payment transitions between preview and the audit check. Added a single-run JSON export with a fresh preview comparison, recorded payee, amounts in cents and simulated roles. No raw claim files or patient fields. npm run check passed 174 tests. All 24 browser scenarios passed, including download checks at 320, 390, 820 and 1280 px, a changed payment and selection of run 2 during run 3. Legacy payments without a recorded payee remain visible without export. Human verification and live authority remain open.

### December 18, 2026 — G1.25 verify saved simulation history against the active preview before handoff — awaiting_review

Extracted in-memory replay from the API. Added npm run demo:verify, synthetic mismatch and rollback tests and an operations runbook. Verified the running preview twice against 24 claims, 196 submitted actions and 12 generated steps with the same fingerprint. npm run check passed 177 tests, then the targeted suite passed all four cases including the added generated-provenance guard. Both browser handoff and all 24 scenarios passed. No preview writes. Independent human verification remains open.

### December 18, 2026 — G1.26 rehearse isolated recovery of a Demo journal and continuation from the saved approval gate — awaiting_review

Added fingerprinted, exclusive Demo snapshots and disposable recovery checks in scripts/demo-recovery.mjs, plus operator instructions. Verified a temporary copy of the running journal for 24 claims and rejected stale revisions on all eight with history. No retained backup or running volume changes. npm run check passed 180 tests, including nine independent decision checkpoints, damaged snapshot and changed fixture checks. Two-reviewer Chromium recovery resumed a lost provider response with exactly one confirmation. All 24 Demo scenarios passed. Human verification remains open.

### December 18, 2026 — F2.13 check for missing, conflicting or late settlement evidence across simulated payment attempts — awaiting_review

Local bank checks now require one audit per financial event with matching actor, valid employee attribution and a bounded event revision. Identical timestamps were unreliable in the drill, so event order uses revisions. Added guidance for late, missing and returned statement rows. Build and 12 contract tests passed. Disposable PostgreSQL passed repeated fault and return checks and bank dispatch recovery. Desktop and mobile Operations passed for all 14 scenarios. Repeat the browser test with the final revision check during E2.34. Active services have not been redeployed.

### December 18, 2026 — E2.34 offer explicit decline and escalation alternatives inside Demo investigation — awaiting_review

Declining a Demo suggestion leaves it unrecorded and exposes the available independent human decision or a return to the queue on hold. Confirmed AI escalations stay in the panel until the claim advances. Local Claims can return to manual controls. Updated AGENTS, automation and walkthrough instructions. Web build, npm test (180 tests), 24 Demo scenarios including WM-10472 and WM-10473, isolated phone runs at 320, 390 and 430 px and all 14 Local Claims scenarios in desktop and mobile Operations passed. F2.13 rerun passed with the final revision-based audit checks. No live services changed. Human review remains open.

### December 18, 2026 — F2.14 protect bank references across dispatch, settlement and return records in separate runs — awaiting_review

Bank dispatch results, settlement, amount discrepancies and returns now share a reference lock. Only the accepted owning instruction can proceed to settlement. Added cross-run lookup and conflicting-history flags. npm run check passed 181 tests. Six disposable PostgreSQL runs verified competing lock waiters, stale references, no repeat submission and both sides of a restored conflict. Dispatch recovery and return drills, phone Finance lookup and settlement, 24 Demo scenarios and reviewer handoff passed. Synthetic only, no running services changed.

### December 18, 2026 — F2.15 verify bank rejection evidence and present the next Finance action without automatically resubmitting — awaiting_review

Separated pending and rejected instructions in the queue, worklist, claim journey and Operations exceptions. Claim audit now displays dispatch authorization and verified rejection. PostgreSQL verifies signed rejection evidence. The isolated mobile Finance browser drill confirmed both routes, audit history and missing and duplicate rejection holds. npm run check passed 181 tests. All 24 Demo claims and the two-reviewer handoff passed. No real bank or employee access enabled.

### December 18, 2026 — F2.16 record a Finance review of a rejected simulated instruction while preserving the reservation and blocking duplicate payouts — awaiting_review

Signed local Finance can confirm the rejected reference and reserved amount once. The review keeps the claim reserved without a payout or 835. Disposition, reissue and release remain unavailable. npm run check passed 181 tests. demo-scenarios and demo-handoff passed 24 walkthroughs and two-reviewer recovery. Isolated PostgreSQL runs passed bank-review-browser at 320px, dispatch-references including concurrent decisions and altered evidence, bank-dispatch-drill and return-review. No live services or funds were used.

### December 18, 2026 — F2.17 preserve bank instruction evidence and review outcomes through isolated backup and restore — awaiting_review

Version 5 verifies four bank instructions, their reservations and Finance review before and after worker restart. npm run test:handoff passed with temporary PostgreSQL, separate restores for timestamp, identity and audit changes, immutable dispatch checks and legacy v3/v4 manifest projections. npm run check passed 181 tests. recovery-status-browser passed at 320px. demo-scenarios and demo-handoff passed 24 cases and two-reviewer recovery. No existing backup or service state was changed.

### December 18, 2026 — F2.18 reconcile recovered pending instructions by lookup against the synthetic bank without duplicate submission — awaiting_review

npm run test:restore passed on disposable PostgreSQL. Both 835 timing options recovered an accepted payment after response loss, denied reviewer lookup and premature settlement, allowed only one competing Finance lookup to advance, and verified one $125 submission, one published 835 with matching hash and one reconciliation. All bank and acknowledgment data were synthetic. Production connector behavior remains unverified.

### December 18, 2026 — F2.19 compare a restored reservation with newer bank evidence and flag instructions missing local authorization for Finance investigation — awaiting_review

A matching synthetic bank instruction without local authorization now records a Finance hold at preflight. The restored reservation remains unpaid and cannot be retried. dispatch-restore passed for both timing settings including a missing local event and a surviving signed audit. dispatch-references, bank-dispatch-drill, return-review and bank-review-browser passed in isolated PostgreSQL. npm run check passed 181 tests and demo-scenarios plus demo-handoff passed. This check requires a visible bank record. Resolution and reissue policy remain open.

### December 18, 2026 — F2.20 surface unmatched bank evidence in the cross-run Finance reference search and verify the investigation on mobile — awaiting_review

The full reference search now distinguishes unmatched bank evidence from posted settlements and links to the original claim. npm run build and bank-review-browser passed on disposable PostgreSQL with a signed synthetic Finance session. Tested 320px, 390px and 430px, uppercase lookup across runs, original claim navigation, no retry button and no extra submission. No real bank access.

### December 18, 2026 — F2.21 detect bank statement references that overlap unresolved holds before a reviewer can attempt settlement — awaiting_review

Settlement preview marks held references across runs and links to the evidence before any posting. The server also blocks reuse for settlement, mismatch, dispatch and return. npm run check passed 182 tests. Seven isolated PostgreSQL runs passed dispatch-references. Signed bank-review-browser checked the CSV hold and navigation at 320, 390 and 430px without a new payment request. All 24 Demo scenarios and the two-reviewer handoff passed. No changes to live bank or partner services.

### December 18, 2026 — F2.22 surface unresolved bank authorizations in financial reporting and validate employer and carrier visibility boundaries — awaiting_review

The internal hold list distinguishes pending, rejected, reviewed and conflicting bank evidence. Receipt filters apply before calculating the subtotal. Disputed records withhold payment totals and the daily CSV. Signed dispatch-restore verified scoped employer and carrier JSON and CSV permissions and rejected registered downloads outside the affected period. bank-review-browser checked Finance and observer views on mobile. npm run check passed 184 tests, demo-scenarios passed 24 cases, demo-handoff passed independent review and isolated-operations passed desktop and mobile. Yuzu and external access remain simulations.

### December 18, 2026 — F2.23 protect registered report previews and comparisons from stale bank evidence while a report is open — awaiting_review

Registered comparisons now pause and cancel active CSV responses when Operations detects a dispute in either run. Refresh rechecks Operations before retrieving a new snapshot. npm run build passed. registered-report-browser passed with temporary PostgreSQL and Chromium, including both conflict directions, delayed CSV, sign-out, changed roles and service cohorts. Updated the walkthrough to open Claim actions for mobile checks. A change is detected on refresh, not through a live bank feed.

### December 18, 2026 — F2.24 verify the latest payment position at daily CSV download and reject stale receipt-filtered exports — awaiting_review

The daily CSV now rechecks the internal Operations session and date/source selection with a fresh snapshot. Changed rows trigger refresh instead of saving an outdated file. npm run build and npm test passed 186 tests, bank-review-browser passed changed totals, revoked sessions, source change in transit, disputed totals, invalid filters and mobile download. isolated-operations passed desktop and mobile, demo-scenarios passed 24 claims and demo-handoff passed independent decisions. New endpoints tested against isolated API processes. Existing services were not restarted.

### December 18, 2026 — F2.25 verify report and export handling across approved claims with unresolved acknowledgment, reservation and remittance evidence — awaiting_review

Daily and registered reports check reservation history, intake acknowledgments and 835 evidence. Affected comparisons and downloads pause until verification. npm run check passed 187 tests. Disposable PostgreSQL recovery and mobile registered-report browser tests passed, including changed 999, 277CA, 835 and shared reservation records. All 24 Demo claims and the two-reviewer handoff passed, including WM-10472 decline and escalation. Synthetic only. Employee attribution review remains queued.

### December 18, 2026 — F2.26 audit approval and reservation attribution in payment reporting and prevent invalid records from authorizing a payout — awaiting_review

The shared database check ties approval and reservation events to audit actors, employee roles and group attribution. Signed bank authorization requires a separate reviewer. Existing sandbox histories require matching role-only audit entries. Missing approvals stopped reservations. Missing approval or reservation audit entries blocked simulated bank requests and reports. Signed employee mobile checks, dispatch recovery under both release settings, restore, handoff and registered report browser drills passed on disposable PostgreSQL. npm run check passed 187 tests. All 24 Demo claims and the two-reviewer handoff passed. Production identity and funding remain external.

### December 18, 2026 — F2.27 verify 835 publication and recovery against employee approval evidence after a reservation — awaiting_review

scripts/dispatch-restore.mjs passed on disposable PostgreSQL for initiation and settlement. After a clean preflight, replacing the Finance employee with the reviewer blocked the sent flag. Two fresh worker runs left the same 835 on hold with one failure audit and no outbound file. Restoring the original fixture audit released the original document ID and digest once. Each scenario finished with one simulated bank submission and one reconciliation. This tests local delivery. It cannot recall a file already transmitted to a partner.

### December 18, 2026 — F2.28 surface approval and reservation audit conflicts with reviewer-specific actions on the Operations claim and Finance screens — awaiting_review

The queue, claim, payment register, settlement preview and report distinguish unverifiable approval records from statement conflicts. The API exposes a flag without employee identifiers. npm run build and the signed bank-review-browser drill passed using disposable PostgreSQL and synthetic users. Checked Finance hold guidance at 320, 390 and 430 pixels, observer access to claim-filtered signed history, no Finance link to signed records, no payout command and recovery after restoring the fixture. No live services changed.

### December 18, 2026 — F2.29 distinguish approval audit conflicts in worklist filters and operational alerts — awaiting_review

Approval audit conflicts now have a Finance alert and a dedicated worklist filter. The signed browser drill verified that an audit hold replaces the rejection task, opens the affected claim and clears after fixture restoration, returning the original bank rejection. Worklist and alert buttons use the 44 px control after the mobile drill caught undersized controls. Web build and browser checks passed at 320, 390 and 430 px. npm run check passed 187 tests. All 24 Demo scenarios, two-reviewer handoff, PostgreSQL restore and recovery handoff passed. Synthetic data only.

### December 18, 2026 — F2.30 verify approval audit visibility and suspended actions across the payment register, exports and bank lookups — awaiting_review

The full payment register checks its entire run again through a no-store CSV endpoint. Approval audit conflicts and invalid shared reservations pause totals and downloads. Ledger rows stay available for investigation. Bank lookup withdraws disputed approval amounts. Signed mobile and registered report browser drills passed using disposable PostgreSQL, including a hidden claim, changed CSV, canceled download, restored claim, invalid query and revoked session. npm run check passed 187 tests. All 24 independent Demo scenarios and two-reviewer recovery passed. The standalone browser script was updated to use the button but was not run against the persistent development environment. Synthetic testing only.

### December 18, 2026 — F2.31 verify consistent payment evidence in claim audit exports and Finance statement review — awaiting_review

Local audit roles can export one verified synthetic claim payment history after settlement and 835 publication. The API checks access, run membership and evidence before supplying a CSV. The statement preview pauses conflicting approvals. Signed mobile testing verified the blocked action, denied Finance export, wrong claim scope, changed evidence, restored download and return references. The independent Demo retains its JSON workflow. Evidence cards in df95b1a use the blue icon for touch dragging and the header for keyboard movement. Build and 187 tests passed. Isolated Operations checks, 24 Demo scenarios and touch checks at 320, 390 and 430 px passed. Synthetic data only. External identity and partner gates remain open.

### December 18, 2026 — F2.32 verify individual payment and return actions on Operations when the run and overview disagree — awaiting_review

Demo and Local claims now open Review checks in a separate sidebar card or phone drawer. Intake shows the source and response sequence. Pricing compares submitted services with recorded results. Exception history keeps the current run’s comparison and decision events. See docs/REVIEW_PREVIEW.md. Operations compares overview and run revisions, references and holds before enabling payment and return actions. Older snapshots without revisions need a refreshed API before Finance actions can resume. npm run typecheck and npm run check passed (187 tests). scripts/demo-scenarios.mjs passed all 24 claims and scripts/demo-handoff.mjs passed. scripts/phone-demo.mjs passed at 320, 390 and 430 pixels. scripts/isolated-operations.mjs covered 14 local scenarios and scripts/bank-review-browser.mjs verified stale revision blocking and recovery in disposable PostgreSQL. Synthetic only. Awaiting human review.

### December 18, 2026 — F2.33 verify automatic recovery and safe bank lookup when a payment reference changes between reads — awaiting_review

Finance lookup shares the selected run with settlement review and verifies the complete payment record for other runs. Failed refreshes and changed references withhold results. scripts/bank-review-browser.mjs passed in disposable PostgreSQL, including a changed return reference at the same version, automatic recovery with the search intact and no new command, stale versions, unavailable overview and narrow phone widths. npm run check passed 187 tests. All 24 Demo scenarios and demo-handoff passed. No changes to bank authorization or independent Demo actions. See docs/REVIEW_PREVIEW.md. Human review pending.

### December 18, 2026 — F2.34 verify bank statement matching across disputed references and multiple claims — awaiting_review

Operations identifies references shared across claims and shows links to the affected histories. Settlement, reconciliation and return actions pause for conflicting claims. A dispatch and settlement for the same claim remain valid. npm run check passed 188 tests, all 24 Demo claims and demo-handoff passed. scripts/bank-review-browser.mjs passed in isolated PostgreSQL with direct and linked conflicts, mobile resizing, hidden posting controls, and recovery without automatic writes. Synthetic overview faults only. Human review pending.

### December 18, 2026 — F2.35 verify reconciliation and recovery after conflicting bank records at the service boundary — awaiting_review

Extended scripts/bank-reference-drill.mjs in the existing CI path. Three disposable PostgreSQL runs passed. A conflicting return after 999 acknowledgment put both affected claims in Finance review. The service rejected reconciliation without changing the version, events or documents. Restoring the reference allowed one explicit reconciliation with the original settlement and 835. The third claim remained unaffected. No production data. Human review pending.

### December 18, 2026 — F2.36 verify recovery when outbound 835 delivery and bank evidence disagree across runs — awaiting_review

scripts/bank-reference-drill.mjs passed in disposable PostgreSQL. A conflicting return in a separate run blocked 835 preflight and two delivery attempts. No file was created, only one failure was audited, and an unaffected claim published. After correction the worker published the original bytes and ID once. Acknowledgment, subsequent reconciliation and return races passed. Synthetic local files only. Human review pending.

### December 18, 2026 — F2.37 verify 835 recovery when the publication journal and original outbound bytes disagree — awaiting_review

scripts/bank-reference-drill.mjs passed against disposable PostgreSQL. Substituting another claim’s valid 835 or changing the publication actor prevented worker startup. The first test expected the same summary during the actor dispute. Inspection showed the service correctly suppressed the summary and flagged a response issue. The corrected test verifies that behavior and the unchanged stored document separately. Restoring both records allowed startup without file rewrite or duplicate events, followed by acknowledgment and reconciliation. Human review pending.

### December 18, 2026 — F3.5 audit manual professional and facility 835 test artifacts against synthetic source and independent expected amounts — awaiting_review

Added scripts/verify-remittance.mjs and instructions in docs/REMITTANCE_REVIEW.md. npm run test:remittance passed for four synthetic cases in two temporary databases. Altered service units, adjustments, trace and reused references failed even after recomputing file hashes. The offline CLI passed with and without a saved digest and rejected a wrong digest. No real rates or trading partner data used. Human acceptance pending.

### December 18, 2026 — F3.6 expose per-case source and response comparisons in the generated manual review packet — awaiting_review

Generated review.html alongside the synthetic JSON examples. The page uses the Rezilient logo, separate release settings, source and response links, expandable payment evidence and a manifest digest check. npm run test:remittance -- --browser passed with temporary PostgreSQL and offline Chromium at 320, 390, 430, 820 and 1440 pixels. Verified current and previous packet formats using saved manifest digests. The check is in the validation workflow. CI itself has not run here. PostgreSQL emitted a driver deprecation warning about overlapping queries. Synthetic amounts only. Partner acceptance, real release timing and independent human evidence remain open.

### December 18, 2026 — H2.32 restore main review queue availability and verify refresh recovery — awaiting_review

The older Compose API omitted claim revisions. Reads varied from 173 ms to 12.7 s. The exact original failure was not captured. Updated the read-only queue query, bounded transient fallback and access checks in Queue.tsx, extended the overview read window only, and added a real overview probe to local-health. npm run build, npm test (188 tests) and scripts/isolated-operations.mjs passed. Corrected the browser test to require access denial to persist across a following transport error. Rebuilt and replaced only local API and web with Compose, preserving worker and volumes. Demo backup and fingerprint verification passed for 197 saved actions and 12 generated steps. Chromium verified HTTP 200 on load and refresh, 10 rows at 1440/320/390/430 px and opened a claim. First cold page render took 9.8 s. Local health reported 1128 claims, 82 runs, 863 ms overview and review status for synthetic alerts and one funding wait. No live deployment or partner activity. Human review pending.

### December 18, 2026 — H2.33 show role counts below the main review queue status cards — awaiting_review

Replaced the separate team and stage panel with role counts below the four status cards. Each role counts each matching claim once, including independent Finance and Operations tasks. Preserved team and stage links and command permissions. Updated Queue.tsx, journey.css, operations-browser.mjs and workspace documentation. The web build and isolated Operations browser suite passed on desktop and mobile across 14 scenarios. Rebuilt only the local web service. Chromium verified all six role counts against filtered lists, combined Pricing and Escalated filters, automatic refresh and claim navigation across 1,128 synthetic claims in 82 runs. Checked widths from 320 to 1440 pixels. Human review pending.

### December 18, 2026 — F3.7 verify manual test readiness and identify missing partner acceptance evidence for professional and facility cases — awaiting_review

Added manual 835 checks, pilot export, Operations and Demo views and an offline checklist. Build, pilot checks, both remittance settings at five widths, 24 Demo scenarios and handoff passed. Updated the sidebar test to measure both cards in one frame. Operations browser encountered the deliberate Pricing escalation and correctly flagged the case for review. Updated that test expectation for the combined rerun. External acceptance and human review remain open.

### December 18, 2026 — H2.34 move team counts into the main queue filter menu — awaiting_review

Replaced the role row with Filter by Team beside employer groups in Queue.tsx, removed unused styles and updated browser tests and Operations docs. The web build and isolated Operations browser passed, including F3.7 escalation history and all 14 local scenarios. A temporary preview reload timed out once during the build. The retry and running Docker web checks passed at 320–1440 px with 1,128 saved synthetic claims, all six counts, combined filtering, refresh, clearing team only and claim navigation. A transient worker health warning cleared without intervention. All four running services were healthy at final check. Human acceptance pending.

### December 18, 2026 — F3.8 verify source controls, line counts and cross-document links for each manual test case — awaiting_review

F3 / Gate F synthetic tooling. The packet drill cross-checks stored controls against parsed 837s. The independent Node verifier checks headers, trailers, counts, claim and service links against the fixed expectations. Offline review displays controls. npm run test:remittance -- --browser passed both cases at both release settings, mutation tests and five widths. CLI verified both the previous unversioned packet and v2. No app permission, pricing or delivery changes. Actual X12 output and test acceptance require partner inputs and human review.

### December 18, 2026 — F3.9 verify the archived 999 and 277CA intake acknowledgments against each manual 837 receipt — awaiting_review

F3 / Gate F synthetic drill. Copied the actual local worker 999 and 277CA bytes, verified receipt, digest, content and document uniqueness and separated intake from the later simulated response on the review page. npm run test:remittance -- --browser passed four cases at five widths, including altered acknowledgment tests. Node verified v2 and v3. No app, permission or external transport changes. Human review and partner approval pending.

### December 18, 2026 — F3.10 verify the sequence of payment, 835 publication, response and reconciliation in saved packets — awaiting_review

F3 / Gate F local tooling. Captured seven recorded claim events, revisions, synthetic roles, approval identities, posting amounts, bank reference and delivery times. A first run demonstrated that the document update can precede its audit event. Verified both writes within surrounding workflow steps. npm run test:remittance -- --browser passed four cases, both triggers, altered evidence checks and five widths. Node verified v3 and v4. No application, role or release policy change. Human and partner review remain pending.

### December 18, 2026 — F3.11 add a reusable offline review worksheet for independent 835 comparisons and outstanding partner signoff — awaiting_review

F3 / Gate F local tooling. Added a blank CSV per verified packet and a Node comparison command that checks a separately saved digest, integer balances and both release settings. npm run test:remittance -- --browser passed including worksheet download and all four examples at five widths. Direct CLI tests accepted synthetic matching amounts, flagged a balanced one-cent difference for both 837P runs and rejected a blank worksheet. No real reviewer evidence or partner signoff inferred. Continue to B3.6 while F3 awaits external inputs.

### December 18, 2026 — B3.6 distinguish inbound polling, processing and heartbeat failures in the synthetic worker — awaiting_review

B3 local synthetic worker. Distinguished polling, processing and heartbeat failures, retained the receipt stage and emitted a single recovery event. No raw exceptions or claim details. Worker build, 11 tests and local:smoke passed, including a real five-second archive retry and failure isolation. The earlier warning predates these events and its cause is unknown. Source updated, running container unchanged. No partner access. Human review open.

### December 18, 2026 — B3.7 verify saved receipt behavior after worker restarts and archive integrity failures — awaiting_review

B3 local synthetic intake. Receipt store reports replay or new receipt. Worker logs each separately. Fresh-process PostgreSQL test verifies racing first reads, archive corruption, recovery, duplicates, restart and same-size replacement, added to CI. Build, 190 tests, local smoke, restart and mixed receipt drills passed in isolation. Loopback-restricted API tests passed on authorized rerun. No remote exchange, migration or live data changes. Human review pending.

### December 18, 2026 — E2.35 connect investigation findings to specialist notes and unresolved follow-up — awaiting_review

E2 / assisted review. Connected approved fixed-template drafts to Specialist note, kept manual text separate, surfaced unresolved evidence and the related exception, and retained the confirmed note with follow-up controls. Updated agent guidance and both walkthroughs. The server rechecks the template, assignment, evidence and revision. npm build and 190 tests, isolated PostgreSQL investigation checks, desktop/mobile Operations, 24 Demo scenarios and two-reviewer handoff passed. Deployed matching local web, API and worker images without migrations. Read-only Chromium check found 1,128 claims in 82 runs and two escalations. Confirmed a draft match and a follow-up path with zero API writes. No live AI, partner contact, resolution or payment. Human review pending.

### December 18, 2026 — B3.8 verify stable-file polling across interrupted listings and files changed during read — awaiting_review

Domain poller, worker, registry backup and local, API and S3 adapters carry listed revisions through reads. Tests cover interrupted observations, the age boundary, descriptor replacement and stale ETags. npm run build, npm test (193), local:smoke, receipt-restart, mixed-receipt-drill --browser, isolated-operations (desktop and mobile), demo-scenarios (24) and demo-handoff passed on synthetic data. PostgreSQL client concurrent-query deprecation warning remains. No partner access or live worker rollout. Human review pending.

### December 18, 2026 — B3.9 verify SFTP listing and read consistency in the isolated exchange — awaiting_review

Synthetic SFTP lab and API exchange drill now check stale revisions, unpublished entries, partial listing failure and equal-length corruption. Integration build and 17 tests passed. npm run test:exchange passed both loopback transports, 14 cases each through return. The in-memory publication manifest is a lab assumption only. Partner integrity mechanism and human review remain open. PostgreSQL client deprecation warning observed.

### December 18, 2026 — B3.10 verify exchange recovery when an acknowledgment is missing or corrupted — awaiting_review

node --trace-deprecation scripts/api-exchange-drill.mjs passed 14 generated cases per loopback transport. Missing and damaged 999 inputs left the claim unchanged. No corrupt archive, duplicate payment or additional 835. Valid retry recorded once, restart identified a replay, reconciliation and return passed. The trace points to Prisma PgTransaction. Lab evidence only, partner acknowledgment contract pending.

### December 18, 2026 — B3.11 address PostgreSQL concurrent-query warnings in synthetic exchange verification — awaiting_review

Prisma submitted overlapping queries within one transaction. Enabled native ordered pipelining and aligned pg and types minimums to the locked 8.23.1. Database build, six store tests, both local payment timings, both simulated S3 runs, receipt-restart, HTTP and SFTP drills and desktop/mobile isolated Operations passed without the warning. The new local-runs.postgres transaction check passed separately with a unique violation, a subsequent write rejected as transaction aborted and successful reads after rollback. Prisma can skip batched operations following an error, so issue dependent writes sequentially and propagate failures. Synthetic local PostgreSQL only. Human review pending.

### December 18, 2026 — B3.12 verify integration retries and rollback under concurrent worker activity — awaiting_review

Local worker stages complete fixtures outside inbound and waits for the receipt set before linking claims. The new CI drill scripts/concurrent-workers.mjs passed twice with 14 receipts, 11 completed jobs, one simulated payment initiation, one verified 835 after forced rollback and restart, plus an isolated duplicate-source stop. Worker build, 17 integration tests, six database tests, three local run tests, two simulated S3 runs, receipt restart, lab HTTP and SFTP, and desktop and mobile Operations passed. Duplicate-source guard tested in the final concurrent drill. No production files, funds or deployment. Human review pending.

### December 18, 2026 — B3.13 verify concurrent recovery across mixed 837 batches and patient identities — awaiting_review

Mixed sample writer now publishes complete fixtures atomically. Two independent stores failed during family link creation, retained one receipt and rolled back partial people, claims, links and index audits. Concurrent recovery indexed once and subsequent replays preserved all six claim IDs, two patient IDs and shared subscriber coverage. Worker build, mixed-receipt-drill with browser and without, and concurrent-workers passed. Synthetic identity only. Ownership and MPI matching remain open for human review.

### December 18, 2026 — F2.38 verify synthetic API and SFTP replies against the exact 835 and claim before acknowledgment — awaiting_review

Loopback HTTP and SFTP acknowledgments now identify the exact 835 document, claim trace and digest. Worker verifies the original receipt, archived bytes and canonical lab envelope before returning only the document ID and disposition. Worker tests (16) and both 14-case exchange rehearsals passed including damaged, stale, misdirected and delayed responses. No change to partner X12, S3 or production actions. Human review pending.

### December 18, 2026 — F2.39 verify rejected and conflicting 835 responses through both isolated transports — awaiting_review

All six lab combinations passed in scripts/api-exchange-drill.mjs. Generated 999 acceptance, 999 rejection and TA1 rejection each ran via HTTP loopback and SFTP. Repeated replies were idempotent, conflicting replies failed, and only the admin recorded review. Rejected remittances stayed unreconciled after restart with one simulated settlement. npm run check (196 tests), local:smoke, 24 Demo scenarios and demo-handoff passed. Human review, live exchange formats and resubmission policy remain open.

### December 18, 2026 — F2.40 retain synthetic acknowledgment receipt links for audit after restart — awaiting_review

Database and worker bind the original loopback reply receipt to the acknowledgment event. Missing or substituted references flag response disputes. Lab startup verifies archive bytes. Six HTTP and SFTP rehearsals passed wrong-result rejection, missing links, incorrect links, missing archived bytes, restoration and restart. Database integration, local timings, simulated S3, concurrent-workers, receipt restart and desktop and mobile Operations passed. Manual acknowledgments and S3 retain their own evidence models. No live connection or deployment. Human review pending.

### December 18, 2026 — F2.41 surface verified 835 reply receipt details in the claim audit view — awaiting_review

Claim audit now combines the 835 response and verified reply references and suppresses disputed links. Browser verification ran against an actual isolated loopback rejection, including 320, 390 and 430 pixel widths and a removed receipt reference. All six exchange runs, 196 workspace tests, desktop/mobile Operations, 24 Demo cases and Demo handoff passed. The image build reported five high-severity npm dependency findings. Application rollout pending patch verification. Human review open.

### December 18, 2026 — A1.4 verify the Prisma patch against dependency findings and local claims workflows — awaiting_review

Updated Prisma CLI, PostgreSQL adapter and client to 7.10.1 with a scoped Effect 3.22.6 override under @prisma/config. npm audit and clean container install and prune reported zero findings. Workspace build and 196 tests, database migrations and integration tests, concurrent-workers, mixed family drill, receipt restart, both simulated S3 suites, test:restore, isolated Operations browser, 24 Demo scenarios and handoff passed. One parallel exchange test timed out during image build. The six-case test:exchange -- --browser rerun passed unchanged in isolation. Rebuilt and applied only local web, API and worker services. Healthy containers retained 1,128 claims, 82 runs and 1,134 receipts. Read-only Chromium verified queue, specialist workflow and acknowledgment audit on desktop and phone. local:health returned review with one funding wait, no publication failures or blocked runs. Three historical reconciled synthetic claims lacked recorded actor IDs at approval and reservation. Kept their existing integrity warnings and did not alter history. Human review and the next restore drill remain open.

### December 18, 2026 — F2.42 add response evidence integrity checks to restore rehearsals for the synthetic exchange — awaiting_review

Database and lab worker now cross-check the receipt audit, administrator attribution, response event and 835 before resuming. Worker build and npm run test:exchange -- --restore --browser passed six loopback restores including missing events, missing audits, altered bytes and mobile details. npm run test:restore and concurrent-workers passed in temporary PostgreSQL. No permanent databases or partner materials changed. Partner evidence and human review remain open.

### December 18, 2026 — F2.43 recover an archived synthetic reply interrupted before acknowledgment without a second transfer — awaiting_review

Worker build and npm run test:exchange -- --restore --browser passed for HTTP and SFTP, with 999 acceptance, 999 rejection and TA1 rejection. ReceiptStore and localRuns verified the archived reply offline. Missing audits and changed bytes blocked startup. Finance was denied, administrator replay recorded one event and payment remained initiated. Only disposable synthetic databases were used. Human review pending.

### December 18, 2026 — F2.44 expose pending response evidence and next actions in the Operations remittance review — awaiting_review

Updated LocalRuns, response evidence, administrator controls and mobile review. Worker and web builds, npm test (196 passed), npm run test:exchange -- --restore --browser passed. In Chromium on HTTP and SFTP, Finance inspected evidence and a signed administrator recorded the matching 999 rejection. A mismatched receipt was refused. All six restores passed. Only synthetic lab connections exercised. Human review pending.

### December 18, 2026 — F2.45 verify role handoff and stale evidence during pending reply review — awaiting_review

npm run test:exchange -- --restore --browser passed all six combinations. Both transports exercised the signed administrator POST after losing the receipt audit in the isolated copy. HTTP 409 refreshed the screen to verification required, hid simulated choices and preserved the original payment and history. Restoring the audit allowed one confirmation. No live exchange. Human review pending.

### December 18, 2026 — F2.46 distinguish replies awaiting administrator confirmation in the payment register — awaiting_review

Payment register and filter now distinguish receipt review from settlement. Contracts and web builds, 196 npm tests and all six npm run test:exchange -- --restore --browser cases passed. Finance found the pending row in both Chromium handoffs. Acceptance left settlement pending and rejection required verification. Neither changed outstanding or paid cents. Synthetic builds only, no live exchange or deployment. Human review pending.

### December 18, 2026 — F2.47 check remittance handoff across shared payment and reporting views — awaiting_review

Added shared archived reply evidence to Operations, payment consistency checks, role tasks and daily reporting. The internal daily CSV adds a trailing repliesToConfirm count. TypeScript and web builds, 197 npm tests and all six HTTP/SFTP restore drills passed. Signed Finance Chromium checks exercised payment and reporting views including phone widths and CSV. Stale receipt, document, disposition and missing evidence fail the payment comparison. Only generated fixtures used. Human review pending.

### December 18, 2026 — F2.48 verify the combined Operations payment and remittance changes in the local stack — awaiting_review

Rebuilt and refreshed only web, API and worker with Docker Compose. Counts stayed at 1128 claims, 82 runs and 1134 receipts. All 24 isolated Demo scenarios passed. Read-only specialist draft, follow-up, 835 audit, queue, report and Demo checks passed including 320, 660 and 1440 pixels. A first report check timed out and an alert request returned 500. Sequential retry and three paired queue and alert requests passed (580–2238 ms). No persistent cause proven. Local health remains review with one funding wait and age-sensitive alerts (611 before, 642 later). Overview flagged 45 reservations including three with approval, bank and reply flags. No history repairs or migrations. Human review pending.

### December 18, 2026 — F2.49 diagnose reservation and remittance evidence flags in the existing synthetic queue — awaiting_review

Overview, daily reports and local health now distinguish missing batch lists from missing actor IDs. Read-only PostgreSQL counts matched the refreshed local app and Chromium report (42 missing batch approvals, three missing actor records with overlapping approval and 835 flags). Totals and export stayed withheld. No records repaired. Docker web, API and worker healthy. Health exit 2 for review, 1128 claims, 82 runs, 1134 receipts and one funding wait. TypeScript/web builds, 198 npm tests, isolated 44-alert mobile test and read-only smoke passed. Phone Demo passed at 320, 390 and 430 pixels using temporary fixtures. Original approval evidence and human review remain outstanding.

### December 18, 2026 — F2.50 distinguish an archived reply from a missing reply in remittance aging alerts — awaiting_review

Separate missing and archived response states in the Operations alerts and local worklist. The existing response limit now measures pending confirmation from the verified inbound receipt. TypeScript and web builds, npm test (198 tests) and all six test:exchange -- --restore --browser drills passed including a late publication, fresh receipt, overdue review, Finance exclusion and threshold adjustment. No live partner exchange. Human review pending.

### December 18, 2026 — F2.51 verify stale response alerts and the signed administrator handoff on mobile — awaiting_review

Extended the disposable reply restore drill with aged evidence, signed administrator navigation from Operations and a Finance worklist check. npm run test:exchange -- --restore --browser passed all six cases. HTTP desktop and SFTP touch sessions opened the intended claim, rejected the stale submission with HTTP 409, recovered the verified audit, then recorded one rejection. The overdue alert cleared and the rejection alert appeared. No real exchange or payment. Human review pending.

### December 18, 2026 — H2.35 investigate intermittent review queue and alert latency under simultaneous refreshes — awaiting_review

Three paired local reads peaked at 12.45 s versus 635 ms for one pair. Added a 20 ms grouping window before the Operations overview and alert reads start, scoped by role, workspace, session and normalized filters. Every request still authenticates. No completed or in-flight snapshot is reused. API build and 199 npm tests passed including concurrent reads, denial, filter separation, retry after failure and a fresh read while a previous snapshot is open. No claim actions changed. Local deployment measurement pending.

### December 18, 2026 — H2.36 verify local queue and alert availability after the application refresh — awaiting_review

Updated local web, API and worker via Compose without recreating PostgreSQL. Health remains review with 1128 claims, 82 runs, 1134 receipts, 45 reservation flags, one funding wait and zero pending archived confirmations. The new local-refresh-smoke script and original paired read probe returned HTTP 200. Three simultaneous request pairs peaked at 860 ms then 536 ms compared with 12448 ms before. Single pairs still varied between 517 and 7587 ms. No production latency claim. Read-only browser checks passed at 320, 660 and 1440 pixels. Isolated mobile alert drill passed 44 alerts. All 24 Demo scenarios passed, and demo:verify replayed 204 saved actions and 12 generated steps. Human review pending.

### December 18, 2026 — H2.37 verify queue refresh recovery during interrupted browser navigation — awaiting_review

Queue now reloads after navigation, verifies the active role, limits stale data to 60 seconds and renders the current review reason from the latest row. Web build and node --test --test-timeout=45000 scripts/queue-navigation-browser.mjs passed at 390 and 1440 pixels. Both sessions canceled an interrupted poll, kept team and stage filters, rejected mismatched role and delayed evidence, and dismissed the note on access loss. The test is in CI. No existing claims changed. Human review pending.

### December 18, 2026 — H2.38 validate the combined role and review workflows against isolated Operations and Demo fixtures — awaiting_review

Isolated operations-browser passed all tabs, 14 scenario routes, hold resolution, 835 rejection and return persistence with temporary PostgreSQL. All 24 Demo workflows passed independently. Refreshed only the Compose web container. Read-only queue and evidence checks passed at 320/660/1440 pixels for 1128 claims in 82 runs. demo:verify verified 214 saved actions and 12 generated steps, up from 204 saved actions in the earlier check. No journal reset or attribution inferred. Human review pending.

### December 18, 2026 — H2.39 review readiness against the remaining pilot acceptance criteria and identify untested synthetic scenarios — awaiting_review

Pilot and manual review now distinguish missing, disputed and archived 835 replies. Operations confirms the reply and Finance sees any outstanding settlement. TypeScript and web build, 199 workspace tests, both pilot timing drills, isolated Operations desktop and mobile including JSON export, and all six loopback HTTP/SFTP exchange and restore cases passed. Browser injection covers the rejection display. The exchange tests use archived synthetic receipts. No live acknowledgment, funds or partner acceptance. Local web refresh verification follows in H2.40.

### December 18, 2026 — H2.40 review pilot coverage for the remaining partner and human acceptance gates — awaiting_review

Matched all 24 readiness rows to the phase plan and verified linked files. Corrected approval recovery and replay evidence and documented pending partner, pricing, Finance, employee and launch decisions. All 24 isolated Demo scenarios passed. Refreshed only the local web container. Read-only queue, remittance and Demo smoke passed at 320, 660 and 1440 pixels across 1,128 claims in 82 runs. Demo replay verified 214 saved actions and 12 generated steps. Left 42 missing batch approval lists and three missing actor IDs flagged. No invented historical evidence or live access. Human acceptance remains open.

### December 18, 2026 — G2.4 guide reviewers through disputed payment evidence — awaiting_review

Added issue counts and claim-specific payment navigation in Reports. Finance review compares approval and reservation events, missing actor IDs and batch traces without editing history. TypeScript and web builds, 199 tests, temporary PostgreSQL alert and Operations browser drills and all 24 Demo scenarios passed. Verified two distinct evidence faults, mobile fit, exact claim and run links, held exports and 44 mixed alerts. Web refresh under way. H2.41 and financial approval remain human-owned.

### December 18, 2026 — G2.5 verify reservation evidence navigation against existing synthetic history — awaiting_review

Refreshed only the synthetic web container. Read-only smoke passed on the preview and deployed app at 320, 660 and 1440 pixels. Verified all affected payment URLs and one example per category across 1,128 claims and 82 runs. Preserved 42 missing approval lists and three missing actor IDs. Demo replay verified 24 claims, 214 saved actions and 12 generated steps. Temporary PostgreSQL registered report browser drill passed including stale downloads, role checks, approval mismatches, returns and scoped exports. H2.41 and historical record recovery require external evidence.

### December 18, 2026 — G2.6 check the Finance alert handoff for missing posting identities — awaiting_review

The approval audit alert now identifies missing approval and reservation posting IDs without disclosing actor values or duplicating the alert. Both alert panels open the affected payment. Returning to the Operations alert list preserves team and page. Updated the runbook. TypeScript and web builds, 200 workspace tests, isolated PostgreSQL alerts and Operations at mobile and desktop widths, and all 24 Demo scenarios passed. Tested approval only, reservation only, both and stale alert after fixture recovery. No historical changes, live service calls or release decisions. Deployment verification follows in G2.7.

### December 18, 2026 — G2.7 verify deployed alert navigation and report consistency against preserved synthetic history — awaiting_review

Refreshed only local web and API services without migrations. Read-only verification matched all three missing actor alerts with their exact claim, run and posting, including return navigation. Checked 320, 660 and 1440 pixels, 1,128 claims, 82 runs, 42 missing batch approvals and all 214 saved Demo actions. Signed test employee browser drill passed rejected and pending instructions, lookup-only recovery, blocked early settlement, bank confirmation and returns against isolated PostgreSQL. No historical data changes. H2.41 and live acceptance remain open.

### December 18, 2026 — G3.29 review reconciliation reporting against bank, payment and 835 evidence for disputed transfers — awaiting_review

Reproduced a filtered CSV counting a disputed settlement in a synthetic overview. Daily reports now check for shared references across the overview, withhold affected daily totals, exclude disputed reserves and block CSV through the API. Finance can compare linked claims. A prior approval test also reused a reference, so it now verifies both reasons with one count per claim. TypeScript and web builds, 203 workspace tests including API 409 and clean recovery, isolated signed bank review, Operations and all 24 Demo scenarios passed. Refreshed local API and web only. Saved history replay and read-only navigation passed at 320, 660 and 1440 pixels. Saved overview had no shared references and 45 existing disputes. Final local refresh sample returned 1,128 claims in 432–479 ms. Prior overview took about 15 seconds during a concurrent build. No throughput guarantee, live bank interaction or historical repairs. H2.41 and human Finance approval remain open.

### December 18, 2026 — G3.30 check cross-run bank reference safeguards in other financial views — awaiting_review

The registered report now checks for a shared bank reference across the complete overview before showing current or comparison totals. Verified the existing API protection using three generated runs and temporary PostgreSQL. A collision between a settlement and an outside return blocked both owners, either comparison order, another employer, site CSV and an empty period with HTTP 409. An independent run remained available. Verified mobile display before API dispute flags arrived and recovery after restoring only the temporary fixture. The browser script now serves its own build. TypeScript, web build, 203 tests and the full registered report browser drill passed. Local refresh follows G3.31. No live data or acceptance decisions.

### December 18, 2026 — G3.31 verify payment register and audit exports against cross-run bank evidence — awaiting_review

The payment register and local bank totals now pause for a bank evidence conflict anywhere in a run. The register retains recorded postings for review. The payment audit already rejects disputed claims. Build, 203 workspace tests and isolated PostgreSQL registered-report and signed bank browser tests passed. Confirmed both affected register and audit endpoints returned 409 without attachments, mobile search did not clear the hold, independent exports stayed available and the original temporary fixtures produced valid downloads after restoration. No historical edits or bank actions on the shared app. Operations, Demo and deployment checks follow in G3.32. H2.41 requires external inputs.

### December 18, 2026 — G3.32 verify deployed reconciliation and approval holds against saved history — awaiting_review

Operations desktop and mobile plus 24 independent Demo scenarios passed. Refreshed only the local web and API services. Read-only smoke verified HTTP 409 and no attachment for all 45 disputed full-register requests across 82 runs, visible rows with paused bank totals and exports on representative claims, and all three missing actor alert paths. Checked 320, 660 and 1440 pixels. Demo replay verified 214 saved actions and 12 generated steps. All 1,128 synthetic claims preserved. No manual edits to historical records, external contact or financial release. H2.41 remains open for human acceptance and partner inputs.

### December 18, 2026 — H2.42 surface outstanding pilot decisions in Operations and the evidence export — awaiting_review

Operations Tests and the scenario JSON now share six pending pilot reviews covering decisions 1–11 and H2.3. Updated docs/READINESS.md and scripts/operations-browser.mjs. TypeScript build, web build, both pilot triggers, isolated PostgreSQL desktop and mobile Operations including specialist notes and unresolved follow-up, and all 24 Demo scenarios passed. Refreshed only the local web container. Read-only checks passed at 320, 660 and 1440 pixels with 1,128 claims in 82 runs, 214 saved Demo actions and 12 generated steps. All 45 incomplete historical registers remain held. H2.41 awaits external decisions. No acceptance granted or partner contact.

### December 18, 2026 — G3.33 explain savings coverage by employer site and period — awaiting_review

Updated report lab contracts, calculation, API, web preview, browser drills and docs/EMPLOYER_SCENARIOS.md. Employer sample CSV records the fictional source, coverage count and comparable total per site. Incomplete cohorts suppress savings. TypeScript and web build, 204 tests, isolated PostgreSQL Operations, report and registered employer browser drills, and all 24 Demo claims passed. Verified mismatched basis suppression, mobile role and site changes, partial coverage, negative differences and overflow. Refreshed local API and web only. Demo history verification, report browser and read-only smoke passed with 1,128 claims in 82 runs at 320, 660 and 1440 pixels. All 45 historical disputed registers remain held. Registered savings require business approval. H2.41 remains open.

### December 18, 2026 — B2.16 reject conflicting synthetic 837 evidence before indexing — awaiting_review

Updated FIXTURE parsing, worker evidence binding, single and mixed tests, mixed receipt drill and docs/LOCAL_EVIDENCE.md. TypeScript build, 206 workspace tests, isolated mixed PostgreSQL/browser verification, all 24 Demo scenarios and six loopback exchange restore cases passed. Repeated malformed inputs preserved exact bytes and receipt metadata without creating patients, claims or jobs. Initial exchange migration failed during Docker load. Alternate port correctly refused. Kept the original safety checks and reran on 54329 after build. Refreshed worker only. Demo history verified. One initial held register response was register_unavailable without an attachment. Unchanged read-only retry verified all 45 holds and 3 posting alerts, 1,128 claims in 82 runs at 320, 660 and 1440 pixels. Investigate intermittent availability separately. H2.41 and licensed guide validation remain open.

### December 18, 2026 — G3.34 distinguish transient register read failures from evidence holds — awaiting_review

Updated payment export API, CSV feedback, API and bank tests and Operations guide. Removed unused enrollment reads. One fresh read on recognized disconnection, with session revalidation and safe failure categories. The earlier cause remains unconfirmed. Workspace build and 207 tests passed. Isolated Operations, reports, bank, registered groups and all 24 Demo scenarios passed. One parallel bank rerun timed out waiting for restored reservation evidence. The unchanged standalone test passed and verified interrupted exports against both disputed and restored records. Refreshed API and web only. Demo history verified. Two consecutive read-only checks passed at 320, 660 and 1440 pixels for 1,128 claims in 82 runs. All 45 disputed registers stayed blocked both times. No payment read failure events on the refreshed API. Original records and external approvals unchanged.

### December 18, 2026 — E2.36 compare a replay with its originating claim and route the next action — awaiting_review

Operations, ReplayComparison, claim audit labels, styles and LocalClaims now distinguish the matching replay from other scenarios and reject exact duplicate replay requests. Updated Operations guide and isolated replay browser drill. TypeScript and web build, 207 tests, all 24 Demo cases and isolated PostgreSQL Operations including mobile comparison passed. Corrected envelope went to review, missing rate stayed held, duplicate API request created no run, conflicting receipt and ambiguous matches hid the action. Original records remained unchanged. Refreshed local API and web only. Read-only smoke verified 1,128 claims in 82 runs, 45 held registers, 214 saved Demo actions and 12 generated steps. Replays remain generated full runs, with no changes to original approvals or external systems.

### December 18, 2026 — E2.37 trace a replay from either claim in the signed audit history — awaiting_review

Updated LocalClaims, AuditPage, Operations audit history, styles, replay browser tests and guide. Both claims find the same recorded replay event in one repeatable-read snapshot. Reference versions, initiating actor and matching IDs are shown without adding history. Build, 207 workspace tests, isolated PostgreSQL Operations and report browser, signed role and replay tests, desktop/mobile audit and all 24 Demo scenarios passed. Duplicate request, sibling exclusion, cursor and observer versus reviewer permissions verified. Refreshed local API and web only. Both saved replays matched from both sides. Read-only smoke verified 1,128 claims in 82 runs, all 45 disputed registers stayed blocked and Demo history was unchanged. No migration or external action. H2.41 remains open.

### December 18, 2026 — H2.43 show pricing retry evidence and link job history to the claim — awaiting_review

Engineering alerts show pricing attempts, retry limits and safe failure categories. Exhausted jobs use the recorded failure time and label fallback timing. Full claim ID searches include job events. Added scripts/pricing-job-browser.mjs to CI. TypeScript and web builds, 207 tests, isolated PostgreSQL pricing recovery, alerts and desktop/mobile Operations including specialist note follow-up, and 24 Demo scenarios passed. Refreshed local API and web only. Demo verification and read-only smoke passed at 320, 660 and 1440 pixels with 1,128 claims across 82 runs. All 45 incomplete payment registers remain held. No live connections, job redrive or financial release. Human review pending.

### December 18, 2026 — H2.44 route exhausted pricing jobs to Operations for recovery — awaiting_review

Web queue and exception filters route unassigned exhausted pricing holds to Operations. Engineering alerts open the matching exception with role-aware audit navigation. The claim keeps its AI toggle and directs both modes to technical recovery. No referral or automatic retry. Updated docs/OPERATIONS_WORKSPACE.md and scripts/pricing-job-browser.mjs. Web typecheck and build, 207 tests with local loopback, isolated PostgreSQL pricing, alerts and Operations drills, and 24 Demo scenarios passed. Fixed 17px exception navigation controls found in phone testing. A new linked local replay reached review with a distinct receipt. The held original, pending alert and unpaid status remained intact. Refreshed web only. Demo verification and read-only checks passed at 320, 660 and 1440 pixels for 1,128 claims in 82 runs. No live traffic or acceptance granted.

### December 18, 2026 — H2.45 identify overdue documents and route aging alerts by responsible team — awaiting_review

Updated Operations alerts, contracts, database, API, runbook and browser drills. Overdue documents name the outstanding response and age from the configured trigger. Overdue review follows current escalations and routes exhausted pricing holds to Operations. Concurrent team reads now share a scoped repeatable snapshot. Build, 209 tests, 24 Demo scenarios, isolated PostgreSQL alert, pricing and Operations checks passed. Refreshed API and web. Before grouping, simultaneous reads failed on the saved workspace. After grouping, nine rounds of six team filters matched the full count of 895 with review=1. One browser run timed out opening the queue and another saw a temporary 503 on a held register. The unchanged full check then passed at 320, 660 and 1440 pixels with 1,128 claims in 82 runs and 45 register conflicts returning 409. Saved Demo verification passed with 214 actions and 12 generated steps. Local latency remains under investigation. No live notification, partner threshold or sign-off.

### December 18, 2026 — H2.46 harden concurrent review queue and register reads — awaiting_review

Queue and payment CSV reads share only matching pre-read work, verify current access on release and distinguish invalid records from temporary outages. Added bounded read-only transaction windows, timing categories and concurrent checks. Updated API, database, Queue, scripts and docs/OPERATIONS.md. Build, 211 tests, phone and desktop queue recovery, isolated Operations and alert drills and all 24 Demo scenarios passed. The local Docker engine stopped during verification. Restarted Docker Desktop without resetting volumes. All four services recovered. Three mixed bursts returned queue responses in 735–1022 ms and 12 expected register conflicts. Read-only checks passed at 320, 660 and 1440 pixels. All 45 disputed registers remain blocked. Demo history retained 214 actions and 12 generated steps. Local health returned review (exit 2), 1128 claims in 82 runs, 895 alerts and 3 remittance conflicts. Underlying engine failure cause is unknown. No claim repairs, approvals or external traffic.

### December 18, 2026 — H2.47 show the evidence behind 835 verification holds — awaiting_review

Updated the response contract, database checks, team routing, Operations and read-only smoke coverage. Build and 211 tests passed. Isolated synthetic remittance conflict, remittance packet and alert browser tests passed. Two of three saved authorization conflicts also lack 999 evidence. No historical changes, retransmissions or release. Combined local deployment and saved workspace verification follow in E2.38.

### December 18, 2026 — E2.38 show specialist drafts in the investigation and guide unresolved checks — awaiting_review

Updated Local Claims investigation, guidance and Operations tests. A read-only draft precedes approval. Manual edits and saved findings stay separate. Missing evidence leads to a specific check with the responsible team. Demo stays scripted. Build, isolated PostgreSQL investigation gates, Operations including phone layouts, report and replay drills, all 24 Demo scenarios and registered-report tests passed. An initial browser timeout and a drawer measurement during animation were superseded by a full passing run after waiting for the transition. Refreshed API and web locally. Verified saved Demo history and 1,128 claims across 82 runs read-only. The saved escalation with a draft matched on approval at desktop after checking 320, 390 and 430 px. The other had a saved note. H2.47 verified three authorization conflicts including two missing acceptances. All 45 register holds preserved. No live AI, partner action, historical update or release. Human review pending.

### December 18, 2026 — E2.39 prevent repeat assisted findings across specialist follow-up — awaiting_review

Updated contracts, database, Local Claims, investigation guidance and tests. The assigned team can record one assisted finding per open escalation and evidence set. Manual notes and transfers preserve it. A new referral after return permits another finding. Build, 213 tests, isolated PostgreSQL investigation and Operations browser drills, reports, replay and all 24 Demo scenarios passed. Refreshed local API and web. Verified 1,128 claims in 82 runs at 320, 660 and 1440 pixels, both saved escalations and Demo history with 214 actions and 12 generated steps read-only. All 45 disputed registers remain held. No new permissions, external connections, historical repairs or financial releases. Demo remains isolated. Human review pending.

### December 18, 2026 — H2.48 verify restored specialist follow-up and duplicate protection — awaiting_review

Extended synthetic recovery to version 6 with an independent Benefits case. The restored claim keeps the manual finding, original evidence and both transfers. Pricing cannot act after transfer back. Benefits cannot repeat the assisted finding. The verifier checks history before and after both attempts and after two worker passes. Updated recovery scripts, status contract, Operations panel and runbook. Build, 213 tests, 24 Demo scenarios, isolated handoff checks including five new evidence faults and version 3–5 compatibility passed. Prepared a new ignored synthetic backup and verified it separately. Local API and web refreshed. Verified the version 6 panel at 320, 390, 430, 660, 1024 and 1440 pixels. Saved Demo history and read-only 1,128-claim smoke passed. All 45 register holds preserved. No saved claims changed, live integrations or launch approval.

### December 18, 2026 — H2.49 verify linked claim reprocessing across backup and restart — awaiting_review

Added replay checks to the local worker and a run-specific Audit button to stopped runs. Corrected Inspect stopped run navigation. Added scripts/replay-restore.mjs to test:restore and extended the isolated browser drill. Build, 213 tests, 24 Demo cases, all three restore scripts and isolated Operations passed. Restored a corrected envelope and pending rate exception. Missing and duplicate starts, wrong role and missing link stopped processing before files changed. The same run resumed after evidence restoration and repeated commands retained one matching receipt and audit start. Current audit links use the stored batch pointer, so swapping it to another eligible original still needs independent detection. Refreshed local API, web and worker after checking no pending runs. Read-only checks passed on 1,128 claims in 82 runs at 320, 660 and 1440 pixels. All 45 disputed registers remain held. Saved Demo history verified. No historical edits, partner activity or live payout. Human review pending.

### December 18, 2026 — H2.50 protect replay source and reference history — awaiting_review

Added the local_replay_starts snapshot and local_replay_checks view in migration 20261218000100, updated replay creation and worker validation, audit and claim comparisons, runbook and recovery tests. The migration leaves earlier replays unverified. New starts record the original receipt and hash, versions, actor and audit event in one transaction. Isolated restores stopped nine faults before intake, including another eligible source and changed receipt hash. Verified immutable evidence, matching retries, scoped audit links and desktop/mobile Operations. Build, 213 tests, 24 Demo scenarios, handoff and all restore scripts passed. Tested migration first on an isolated local copy and then applied it locally with unchanged batch, claim and audit digests. Refreshed API, worker and web. Both earlier replay screens retained direct access without unverified links at 320, 390, 430 and 1440 pixels. Saved Demo and read-only smoke passed with 1,128 claims in 82 runs and 45 register holds preserved. No historical backfill, live integration or financial action. Human review pending.

### December 18, 2026 — H2.51 route replay evidence conflicts to Operations — awaiting_review

Added one Operations alert per completed replay conflict with scoped audit navigation and check-specific guidance. Verified npm run build (existing bundle size warning), 214 tests, nine isolated restore faults, replay browser navigation, recovery and 44 mixed alert scenarios including phone layouts. Local preview refresh and independent Demo verification pending. No historical evidence backfill.

### December 18, 2026 — H2.52 guide unresolved investigations into specialist follow-up — awaiting_review

Updated the Local Claims investigation drawer and specialist form. An authorized specialist can resume manual text, open review after decline or start a separate follow-up after a saved finding. Opening the form never submits a command. Updated automation and preview guides. Web build passed with existing chunk size warning. Disposable PostgreSQL and Playwright passed via scripts/isolated-operations.mjs, including mobile focus and draft preservation, approval and decline, permission checks, all 14 local scenarios, reports and replay recovery. All 24 Demo scenarios passed. Refreshed local API and web only. npm run demo:verify confirmed 214 saved actions and 12 generated steps. scripts/local-review-smoke.mjs passed at 320, 660 and 1440 pixels on 82 runs and 1,128 claims. Both previous replays remain unverified without conflict alerts. The 45 historical payment evidence holds remain intact. Human review and external inputs remain outstanding. No live inference, partner calls or money movement.

### December 18, 2026 — E2.40 filter both review queues by receipt age — awaiting_review

Added shared calendar-day receipt filtering in both queues, separate from team and escalation clocks. Web build passed with existing bundle warning. scripts/queue-navigation-browser.mjs passed at 390 and 1440 pixels including the spring clock change, future timestamps, filter recovery and independent Demo calendar dates. Local refresh follows E2.41.

### December 18, 2026 — E2.41 verify role-specific queue counts and claim navigation across unresolved evidence holds — awaiting_review

Queue, claim responsibilities and Operations now direct reservation conflicts to Finance and preserve independent evidence checks. Browser checks passed for queue navigation, alerts, concurrent 835 conflicts, bank recovery, all 14 local cases, reports, replays and 24 Demo scenarios. Web build passed with existing bundle warning. Refreshed web only. Local read-only checks matched 42 missing batch approvals and three missing posting identities by full ID across Finance pages at 320, 660 and 1440 pixels. Saved workspace retained 82 runs, 1,128 claims and 214 Demo actions. No changes to ledger or access.

### December 18, 2026 — H2.53 reconcile claims delivery history with Jira and Confluence — awaiting_review

Published and read back Integration page 251363329 version 1 under Integrations with 22 commit references, next steps and dated milestones. Updated README and AGENTS with the claims-only tracking cadence. Checked the RP-1718 hierarchy, eight phase tasks and 35 subtasks. All assigned to Richard Fong with integrations label. No existing comments found. Verified 77 Git references across 40 dry-run notes and checked both rendered tables per note. Jira posting awaits content approval. No Jira field changes, production access or financial actions.

### December 18, 2026 — C2.27 compare specialist evidence before routing mixed claims — awaiting_review

RP-1733 · Generated dated enrollment and contract evidence from isolated archived 837 checks. Expired or overlapping evidence keeps each claim held. A unique match requires explicit specialist confirmation in the Files rehearsal. No change to active intake, identity or payment. Web build passed with existing size warning. Mixed receipt database and browser drill, Operations phone and desktop flow and all 24 Demo scenarios passed. H2.53 baseline Jira notes published and verified as Richard Fong after approval. C2.27 follows the approved baseline and is pending the next RP-1733 note revision.

### December 18, 2026 — H2.54 maintain a daily Integration log beneath the Claims home — awaiting_review

Created rezilient-claims under Integrations with links to all 40 verified work notes. Reparented and renamed the existing timeline as rezilient-claims-integrations, preserving the link in RP-1718. Confirmed page 251363329 has parent 251428865 and all 367 commits through a49d216. Documented the Denver daily cadence. After refreshing web only, saved Demo verification and read-only checks passed for 82 runs and 1,128 claims. No ticket status or assignment changes.

### December 18, 2026 — G1.27 exclude disputed claim evidence from routing and funding previews — awaiting_review

RP-1750 and RP-1733 · Disputed claim evidence now prevents the synthetic routing, registered employer and funding previews from presenting an affected proposal. Repaired a small touch target on the funding form. No financial command changes. Web build passed with existing size warning and npm test passed 216 checks. Isolated registered-report browser checks withheld one claim after 999 damage, both after roster damage and restored the original totals on evidence recovery. Operations and Demo passed all 14 and 24 cases respectively. Web refresh retained 82 runs, 1,128 claims and 214 saved Demo actions. RP-1733 comment 38827 and RP-1750 comment 38844 await approval for new text. Partner mappings, sandbox access and Finance approvals remain external.

### December 18, 2026 — H2.55 verify approved claim references before reporting — awaiting_review

RP-1756 · The daily report now flags disputed identity, duplicate review, reference version, roster and fee schedule evidence on approved claims. Registered reports verify saved references before filtering either run. npm run build passed with the existing chunk warning. npm test passed 217 checks. Disposable PostgreSQL registered-report-browser and isolated-operations verified mobile holds, direct CSV denial, independent run access, recovery after restoring references, 14 scenarios and replay history. demo-scenarios passed all 24 claims. Refreshed local web and API only. local-review-smoke and demo:verify confirmed 82 runs, 1,128 claims, 45 existing disputed holds and 214 saved Demo actions. Employer measures and carrier permissions still need approval. G1.13 still requires test account access.

### December 18, 2026 — H2.56 recheck employee scope before delivering reports and claim records — awaiting_review

RP-1744 and RP-1756 · Reused session verification after delayed daily, registered, schedule, audit, registry, employer, intake, worklist, alert, reference and local claim reads. Source failures and missing results are withheld on access loss. This covers verified employee sessions and named simulations. The default cookie-free sandbox is still unrestricted and simulated. No change to role grants or write paths. Local API build and npm test passed 240 checks, including 23 delayed request cases. Disposable PostgreSQL registered-report-browser, isolated-operations and demo-scenarios passed mobile exports, all 14 Operations cases, audit replay and all 24 Demo claims. Local API refresh, local-review-smoke and demo:verify preserved 82 runs, 1,128 claims, 45 disputed holds and 214 saved Demo actions. Live Okta mapping, G1.13 sandbox credentials and report audience approval remain open.

### December 18, 2026 — H2.57 verify employee authorization at submission after request data arrives — awaiting_review

RP-1744 · Claim commands, Operations, reference imports and route checks now revalidate access after parsing and before dispatch. Offline employer and reference saves require a fresh click. This covers signed employee sessions and named synthetic sessions. The cookie-free sandbox remains unrestricted. Work already dispatched is not canceled or automatically retried. Live Okta policy and G1.13 sandbox credentials remain external. npm run build passed with the existing bundle warning. npm test passed 252 tests including 12 interrupted uploads. Disposable PostgreSQL employee-audit verified revoked approval, grouped reservation and initiation left the original claim, ledger and completion audit unchanged. signed-employee-browser passed twice after waiting for pending gateway reads at teardown. isolated-operations and demo-scenarios passed 14 Operations scenarios, reconnect checks and 24 Demo claims. Rebuilt local API and web. local-review-smoke and demo:verify confirmed 82 runs, 1,128 claims, 45 existing disputed holds and 214 saved Demo actions.

### December 18, 2026 — H2.58 verify cancellation and recovery in the browser after session changes — awaiting_review

RP-1744 · A browser action carries the role and workspace that displayed its evidence. A mismatch stops submission, refreshes employee access and requires a new decision. The API still verifies credentials and role independently. The default sandbox and fixed-role previews have no individual key. Direct API callers may omit this UI guard. The independent Demo is unchanged. Live Okta and G1.13 test access remain external. npm run build passed with the existing bundle warning. npm test passed 253 checks. Added workspace-action-browser to CI. Two isolated 320px runs verified same-role replacement, Finance handoff, a late denial and a single attributed fresh approval. Employee audit, signed mobile sessions, isolated Operations with 14 cases, all 24 Demo claims and replay passed locally. Rebuilt web and API only. Employee sign-out, local-review-smoke and demo:verify preserved 1,128 claims, 82 runs, 45 disputed holds and 214 Demo actions.

### December 18, 2026 — H2.59 verify role changes during file and payment evidence review — awaiting_review

RP-1744 · Protected evidence requests carry the displayed role and workspace. File details and CSV downloads recheck access after receiving bytes. Stale sessions and unavailable verification withhold the file until a fresh request. Already downloaded files remain on the device. The default sandbox and fixed-role previews lack individual keys. Live Okta and G1.13 remain external. npm run build passed with the existing bundle warning. npm test passed 254 checks. Added workspace-evidence-browser to CI and ran the 320px session replacement and failed verification cases twice. Disposable PostgreSQL workspace-action-browser, mixed-receipt-drill --browser, registered-report-browser, isolated-operations and demo-scenarios passed, including 14 Operations scenarios and 24 Demo claims. Rebuilt local API and web. employee-browser, local-review-smoke and demo:verify preserved 1,128 claims, 82 runs, 45 disputed holds and 214 saved Demo actions.

### December 18, 2026 — H2.60 verify reviewer evidence access on restored and background tabs — awaiting_review

RP-1744 · Protected views hide on page hide or backgrounding. A fresh access check precedes display. A matching session retained an open 837 and unsaved specialist note without submitting it. The first reveal after a same-role session replacement excluded the old receipt. Offline recovery cleared the register and the independent Demo stayed accessible.

Build, 254 tests, mobile session and audit checks, 14 Operations scenarios and all 24 Demo claims passed locally. The refreshed preview retained 1,128 claims across 82 runs and 214 saved Demo actions. Browser lifecycle events were simulated in Chromium. Device suspension and live Okta remain unverified.

### December 18, 2026 — H2.61 verify draft recovery across interrupted claim reviews — awaiting_review

RP-1744 · An unconfirmed save retains the AI-assisted specialist finding in the current review and points to review history before a manual retry. No automatic retry or browser persistence was added. A replacement Pricing session lost access to the draft on resume. A switch before submission declined the stale note and left the run unchanged.

Build, 254 automated tests, 14 Operations scenarios, mobile workspace handoffs and 24 Demo claims passed on isolated synthetic data. Chromium simulated the handoff and a 503 followed by an explicit save. Live employee and physical device tests remain open.

### December 18, 2026 — F3.12 reconcile manual remittance evidence with the pilot readiness checklist — awaiting_review

RP-1748 · Manual 835 review compares the original 837 charge, adjustment, payable total, original settlement and remittance amount against the fixed synthetic examples. Missing amounts, zero, multiple records and mismatches remain distinct. A return identifies the reversal without overwriting the original settlement. The pilot export includes the same evidence.

Build and 254 tests passed. Both release settings, four offline cases at five widths, 14 Operations scenarios and 24 Demo claims passed. Confirmed mobile column alignment at 320, 390 and 430 pixels and inspected the saved 320-pixel preview. The local preview retained 1,128 claims, 82 runs and 214 Demo actions. Partner sample approval, independent amounts and real exchange validation remain open.

### December 18, 2026 — F3.13 verify pilot review evidence after corrected remittance and bank returns — awaiting_review

RP-1748 · A bank return and rejected 835 now remain visible under both team filters. The claim, rejection investigation, return review, pilot cards and export distinguish the unpaid claim from the original settlement. Tested both review orders, unchanged delivery, zero net paid, a single transfer and denied reconciliation. Demo verified the replacement 999 for an unmatched delivery and a later bank return. A rejected delivery remains on hold for approved FinThrive correction instructions.

Local build and 254 tests passed, as did isolated Finance review, both 835 triggers, 14 Operations scenarios, all 24 Demo claims and phone interactions at 320, 390 and 430 pixels. Saved preview retained 1,128 claims across 82 runs, 214 Demo actions and 12 generated steps. Synthetic only. No partner submission or money movement.

### December 18, 2026 — F3.14 verify archived replies received after a bank return across queue and pilot evidence — awaiting_review

RP-1748 · The payment register, team filters, claim guidance and pilot evidence preserve both a returned payment and an archived 999 or TA1 pending confirmation. The sandbox JSON distinguishes recorded settlement from return and includes the pending response without receipt details. A signed administrator can confirm the reply. Finance cannot confirm it. No automatic payout or reconciliation.

All six local HTTP and SFTP reply combinations passed the browser drill, including the sandbox export and signed desktop or phone handoff. Standard exchange backup and restore passed. Build, 254 tests, 14 Operations scenarios and 24 Demo claims passed. The refreshed local preview retained 1,128 claims in 82 runs and 214 Demo actions. Synthetic fixtures only. Partner configuration and corrected delivery rules remain open.

### December 18, 2026 — F3.15 verify post-return reply recovery across service restart and audit replay — awaiting_review

RP-1748 · Extended the offline recovery drill and CI to restore synthetic post-return backups before and after Operations confirms an archived reply. Repeating confirmation leaves one decision, the original return reference and the full unpaid balance. Finance cannot reconcile the returned payment. Removing the return audit puts the register on hold. Missing receipt evidence and altered archive bytes block startup.

Verified 254 workspace tests and both browser exchange drills with --restore. All six return-first combinations of loopback HTTP or simulated SFTP and accepted 999, rejected 999 or rejected TA1 passed at both checkpoints. No external exchange access during offline replay. No live bank, partner or deployment changes.

### December 18, 2026 — F3.16 validate pilot evidence for group payments and multi-claim remittance exceptions — awaiting_review

RP-1748 · Operations → Tests now filters batch reservations and shows each claim’s recorded 835 reply separately from the approved group total. The sandbox JSON uses a report-local number and withholds disputed membership and totals. Each synthetic claim has its own payment and 835. This does not establish partner rules for combined remittances.

Verified npm run build and all 254 npm tests. In temporary PostgreSQL, scripts/pilot-evidence.mjs checked both release settings, cross-claim reply refusal and independent reconciliation. scripts/registered-report-browser.mjs checked mobile layout and disputed and restored JSON. scripts/recovery.mjs verified two paused publications alongside an independent delivery and one publication each after repair. scripts/isolated-operations.mjs and scripts/demo-scenarios.mjs passed all 14 local scenarios and 24 Demo claims. No live exchange, funds or partner approval.

### December 18, 2026 — F3.17 route pilot exceptions to the matching 835 investigation or Finance evidence — awaiting_review

RP-1748 · Added claim-specific buttons in Operations → Tests for archived replies, rejected 835s, disputed payment records, reservations and returns. An operator can inspect both a bank return and an outstanding clearinghouse issue. Back restores the filter. A late response can no longer dismiss a newer claim drawer. Existing action permissions still apply.

Verified npm run build, 254 npm tests, 24 Demo claims and all 14 local scenarios. scripts/registered-report-browser.mjs passed delayed escalation and mobile reservation navigation using a disposable API. scripts/isolated-operations.mjs passed both review destinations, history checks and replay recovery on the final build after a timeout during a rebuild. scripts/api-exchange-drill.mjs --return-first --browser passed all six simulated exchange cases with signed sessions and the earlier --restore run passed. Opening a handoff did not change the original claim. No live partner or payment activity.

### December 18, 2026 — F3.18 check outstanding manual 835 acceptance criteria against the generated comparison packet — awaiting_review

RP-1748 · F3.18 includes the offline feedback validation originally queued separately. The manual 835 guide maps F3.1–F3.3 to the generated artifacts and open decisions. A packet-specific CSV repeats five review checks across the two fixture types and both release settings. The offline command verifies a saved manifest digest, groups open feedback by reviewer and checks optional amount differences. It cannot grant partner acceptance.

Verified npm run test:remittance -- --browser in disposable PostgreSQL. Four synthetic cases passed at 320, 390, 430, 820 and 1440 pixels. Checked duplicate, missing, mismatched and malformed rows, a wrong digest, a reordered facility follow-up and independent professional differences under both triggers. Original generated sheet has 20 pending rows. No partner files or transfers. F3 still requires approved samples, licensed guides, agreed amounts, timing, actual delivery checks and human feedback. Move to synthetic G2 evidence while those inputs remain open.

### December 18, 2026 — G2.8 compare synthetic ledger postings with independent balances across replay and reversal — awaiting_review

RP-1751 · Added the synthetic append-only ledger migration, source comparisons and derived balance view. Verified that a failed second reservation rolls the entire group back, competing submissions post once, a mismatched confirmation cannot settle, and a return leaves the settlement intact. The $525 group ended at $400 net paid and $125 returned. Restored rows matched exactly. The prior-schema drill marked five reconstructed postings and preserved source events. The shared preview database has not been migrated. Production Finance policy, independent examples and any general reversal or reissue remain open.

Verified npm run build, 254 workspace tests, six PostgreSQL integration tests, five local run and exchange tests, scripts/ledger-drill.mjs, operations-drill.mjs, recovery.mjs, registered-report-browser.mjs and all 24 Demo scenarios. Local run and exchange tests now discard entire isolated databases to preserve append-only constraints. Adjusted the retry timing test to compare PostgreSQL timestamps at the stored millisecond precision. Corrected an outdated return test to expect the earlier bank evidence rejection on a mismatched actor and verified balances are withheld.

### December 18, 2026 — G2.9 surface posting discrepancies and independent balance checks in the Finance workspace — awaiting_review

RP-1751 · Added scoped ledger snapshots and a responsive Finance comparison with links to disputed postings. The affected register export pauses until evidence matches. Command checks follow in G2.10.

Verified npm run build, 254 tests, all 24 Demo claims, ledger-drill, recovery, isolated-operations and registered-report-browser in disposable local environments. A one-second settlement shift held totals and the register at mobile widths while an independent run remained exportable. Restoring the evidence cleared the hold. No shared migration or live payments.

### December 18, 2026 — G2.10 enforce ledger verification at the payment command boundary and on Finance exports — awaiting_review

RP-1751 · Financial commands check ledger availability and source consistency under the batch lock. Reservations compare available funds with prior commitments. Bank-specific failures retain their existing message. The register export retains its G2.9 hold.

Verified build, 254 tests, ledger-drill, recovery, registered-report-browser and bank-reference-drill in isolated environments. A changed funding time prevented group reservation, initiation, settlement, reconciliation and return with unchanged postings and claims. Restoring the time allowed each action. Updated a stale restart assertion to expect the explicit publication failure reason. No real disbursement or partner traffic.

### December 18, 2026 — G2.11 verify ledger consistency before 835 publication and during recovery — awaiting_review

RP-1751 · Check funding and claim posting evidence at 835 preflight and again under the run lock before recording delivery. A shared funding issue pauses the run. A claim-specific mismatch preserves independent file delivery. Existing group checks still hold every member of a broken reservation.

Verified DB build, ledger-drill, bank-reference-drill and recovery on disposable fixtures. A changed settlement time rolled back publication after successful preflight. No file was written on a blocked retry. The original ID published once after recovery. The restart test exposed an overbroad initial hold, corrected and verified with an unrelated settlement in the same run. No partner exchange.

### December 18, 2026 — G2.12 compare Finance reporting snapshots against the run ledger — awaiting_review

RP-1751 · Registered reports compare net and returned balances with the full ledger before grouping or filtering either run. Daily reports flag affected rows. Claim audit downloads check the same scoped postings as 835 delivery.

Verified build, 254 automated tests, 24 Demo and 14 Operations scenarios, recovery, bank-reference-drill, ledger-drill and registered-report-browser using disposable fixtures. A disputed settlement withheld daily and registered reports, filtered comparisons in both directions and the affected published audit. An independent audit stayed available. Restoring evidence reopened downloads. The audit check runs after the 835 publishes. Independent Finance approval and shared migration remain outstanding.

### December 18, 2026 — G2.13 align Finance actions and funding previews with ledger holds — awaiting_review

RP-1751 · Suppress payment commands, funding proposals and settlement totals during disputed postings. Claim actions link to the selected ledger or reservation group. Imported statements remain available when the overview changes during reconciliation.

Verified npm run build, 254 tests, 24 Demo scenarios, 14 local scenarios, registered-report-browser and bank-review-browser in isolated labs. Phone checks covered a held claim, correct ledger navigation and restored reservation. A disputed overview suppressed settlement without submitting a command. Restoring the overview rechecked the existing statement. Finance rules and independent approval remain open.

### December 18, 2026 — G2.14 surface disputed ledger postings in the Finance review queue — awaiting_review

RP-1751 · Review queue and claim responsibilities distinguish a disputed posting from an approved payment waiting on a sibling. Finance can reach the run ledger and return to the filtered queue. Unrelated 835 delivery and separate Operations reply tasks remain visible.

Verified npm run build, 257 automated tests, registered-report-browser, phone and desktop queue navigation, 14 Operations and 24 Demo scenarios with isolated fixtures. No shared database changes or live payment actions.

RP-1718 · Consolidate new Jira notes, commits, PRs and verification once daily in Denver time. The six December 18 comment revisions remain pending. GitHub returned no PRs updated today at the time of review. Recheck before publishing, including late changes. Confluence continues to record every commit.

### December 18, 2026 — B2.17 validate original 837 fixture amounts and positions before numeric conversion — awaiting_review

RP-1724 · Original numeric tokens in generated 837 JSON must contain unsigned integer digits. The worker rejects fractional or exponent syntax for amounts and positions, including fractions that JSON parsing would round to the expected integer. Decimal units remain strings. No production mapping or signed pricing rule changed.

Worker build, 258 tests, mixed-receipt-drill --browser and 24 Demo scenarios passed. Five malformed variants retained exact receipts and archived bytes across two indexing attempts with no patients, claims or jobs created. Licensed guides and independently reviewed samples remain open.

RP-1718 · The shared Jira format and posting skills now start work updates from the dated Confluence record. Consolidate the summary and PR evidence before daily Jira approval. Use page IDs to preserve title changes.

### December 18, 2026 — E2.42 searchable replay references and exception evidence cards — awaiting_review

RP-1743 · Operations now groups history, files and eligible replay actions in responsive evidence cards. Replay searches reusable reference versions and checks known service dates in the picker. npm run build, 258 unit tests, 24 Demo claims and isolated Operations passed. Chromium checked 14 scenarios, single-card expansion, 320/390/430 px layouts, invalid searches, expired schedules and a linked zero-payment replay that preserved the original and remained held. Prior-claim matching, AI review of links and final zero-payment policy remain proposals in DECISIONS.md. B2.18 is queued.

### December 18, 2026 — B2.18 verify generated 837 interchange metadata and reject unsupported controls before indexing — awaiting_review

RP-1724 · Generated 837 intake validates fixed ISA fields, numeric controls and scalar claim references with delimiter-aware checks. All three X12 and 21 worker tests passed. The isolated mixed-receipt browser drill retained all nine malformed archives across preview and two indexing attempts each, with no people, claims or jobs. Valid multi-group and alternate delimiter cases passed. No new partner rules.

### December 18, 2026 — B2.19 verify that a supplied synthetic exchange companion matches the generated source before indexing — awaiting_review

RP-1724 · Reproduced a substituted synthetic member in envelope-only decoding. The decoder now requires the trusted batch and scenario, exact generated JSON and matching archive bytes. npm test passed 261 tests. Three isolated PostgreSQL exchange tests passed including four and 14 simulated S3 cases, two rejected substitutions with no new identities or work, and two successful retries creating only one patient, claim and job. The transport drill initially refused an alternate database port. npm run test:exchange passed all six local HTTP and SFTP cases using disposable databases on the configured test port. All 24 independent Demo claims passed. No real partner transport or funds.

### December 18, 2026 — E2.43 compare historical claims during zero-payment and duplicate investigations with reviewer confirmation — awaiting_review

RP-1743 · Reviewers can search earlier verified patient submissions in Operations History and Local Claims patient evidence for zero-payment and possible-duplicate holds. Each comparison saves both snapshots and one finding without altering disposition or payment. Migration 20261218000300 applied only to disposable databases. npm run build, npm test (261), 24 Demo scenarios, isolated Operations (14 scenarios and replay), prior-only, duplicate-review and investigation drills passed. Verified approved history, signed concurrent confirmations, rejected wrong-patient, stale and damaged records, and mobile use at 320/390/430 px. Production tenant scope, MPI ownership and zero-payment disposition require decisions. No AI conclusion is derived from comparison notes yet.

### December 18, 2026 — E2.44 surface verified prior-claim findings in assisted investigation and the audit view — awaiting_review

RP-1743 · Migration 20261218000400 ties each new reviewer comparison to its immutable confirmation and exact audit event. Search either claim, see matched fields and findings in assisted review, and retain historical status snapshots. Missing and altered evidence pauses assisted writes. Legacy comparisons without an event link remain unverified. The full build, 261 automated tests, 24 Demo claims, 14 Operations scenarios, desktop and mobile audit, duplicate review and assisted investigation drills passed. Compared signed and sandbox events and tested altered actors, patient evidence, deleted comparison fields and later approval. Disposable databases only. No shared migration or live model request.

### December 18, 2026 — E2.45 verify comparison history across backup and recovery drills — awaiting_review

RP-1755 and RP-1743 · Recovery handoff v7 verifies a signed prior comparison, both audit searches, the unchanged duplicate hold and exclusion of the saved pair before and after both worker passes. Only a digest goes in the separate manifest. npm run build, 261 automated tests, 24 Demo claims, npm run test:handoff and the isolated recovery status browser passed. Two clean restores and prior manifest versions 3–6 passed. Altered reviewer, comparison, note and digest failed verification. Disposable PostgreSQL and generated claim files only. Shared deployment, retention and acceptance remain open.

### December 18, 2026 — E2.46 flag disputed prior comparisons for follow-up in Operations — awaiting_review

RP-1743 · Unverified comparisons appear in the Operations worklist, alerts, team filters and Exceptions with an audit button. Existing reviewer and finance work stays visible. Malformed saved submissions are isolated in queue and run views. Valid later decisions remain historical. No changes to claim disposition, authorization, pricing, payments or partner connections. Verified npm run build, npm test (261), scripts/isolated-operations.mjs (14 scenarios, reports, comparison and replay), focused --prior-only browser checks, investigation and duplicate review drills and 24 Demo scenarios with generated fixtures. Changed actor, missing finding and malformed provider checks cleared on restoration. Shared databases unchanged. Human review pending.

### December 18, 2026 — E2.47 guide reviewers through follow-up on historical comparisons — awaiting_review

RP-1743 · Eligible held claims show prior and current status in the History and patient evidence cards. A reviewer can record a new finding against a historical revision. Both findings remain auditable and only the current one informs assistance. The original intake link, payment and hold stay unchanged. Migration 20261218000500 limits each finding to one successor. Tested in disposable PostgreSQL only. npm run build, npm test (261), scripts/isolated-operations.mjs (14 scenarios, reporting and replay), --prior-only (mobile reassessment, stale selection, incorrect pair, role denial, assisted guidance and original audit damage) and 24 Demo scenarios passed. Human review pending.

### December 18, 2026 — E2.48 verify reassessments in recovery and restart drills — awaiting_review

RP-1755 · Recovery version 8 verifies both reviewer events, the link between revisions, original hold and absence of a duplicate payment through restoration and two worker passes. npm run build, npm test (261), npm run test:handoff and scripts/isolated-operations.mjs --recovery-only passed. The b8cc9d4 version 7 writer and version 8 verifier also passed in a temporary laboratory using the current synthetic schema. No shared backup or production environment changed. Human review pending.

### December 18, 2026 — E2.49 surface changed prior submissions in the reviewer team queue — awaiting_review

RP-1743 · Reviewer queue filters now expose changed prior claims with direct navigation to History. Tested reviewer grant revocation and restoration, stale links, mobile focus, saving, return with filters and absence of a second task. npm run build, npm test (261), 14 Operations scenarios with replay and reporting, focused prior-claim browser checks and 24 Demo scenarios passed on generated data. Verified the four-case synthetic remittance packet at five widths. All 20 external checks remain pending. See READINESS for the non-Demo delivery summary. GitHub main at 3b46b7d remains behind the local implementation. No shared database changes or deployment.

### December 18, 2026 — B2.20 verify archived 837 exchange routes and index transaction boundaries — awaiting_review

RP-1724 · §§6–8. Codex added a read-only archive index in packages/x12 and a test-only worker entry point. Explicit profiles check both parties and all transaction boundaries. The local and fake S3 rehearsals use generated transport profiles. The isolated PostgreSQL drill rejected damaged archives, mixed document types and incorrect duplicate links with zero downstream claims, jobs or sends. Workspace build, local smoke, 265 automated tests, mixed-receipt browser drill, four remittance cases at five widths and 24 independent Demo scenarios passed. CI step added. No live partner, cloud write, payment or policy change. Licensed mappings, approved controls, real 835 generation and human review remain pending.

### December 18, 2026 — B2.21 verify archive routing across interrupted pickup and mixed files — awaiting_review

RP-1724 · §§6–8 and I1. Codex implemented fresh-file stability checks across size, timestamp and revision. A new worker verified both original transactions after interrupted pickup and rejected a same-size replacement with a changed second route. No downstream writes. Build, 267 tests, 24 Demo scenarios, archive recovery, remittance review at five widths and six loopback HTTP/SFTP cases passed. The exchange worker rejected the alternate port, so exchange checks used disposable databases on the designated local test container. Synthetic only. Partner mappings and human review remain pending.

### December 18, 2026 — B2.22 identify conflicting control numbers across distinct archived 837 receipts — awaiting_review

RP-1724 · §§6–8 and I1. Codex added the explicit register837 test worker operation and PostgreSQL migration on a follow-up branch after PR #17. Only verified originals register. Concurrent reuse links to the first successful registration with a separate audit event. Build passed. Loopback tests initially failed with EPERM in the sandbox, then all 267 tests and 24 Demo scenarios passed with local listeners enabled. Two isolated archive drills verified retries, concurrency, distinct senders and zero claims, jobs or sends. No shared migrations or partner responses. Confirm control scope and rollover with FinThrive before activation. Human review pending.

### December 18, 2026 — B2.23 surface archive control conflicts and duplicate links in File intake — awaiting_review

RP-1724 · §§6–8 and I1. Codex added a protected Operations receipt viewer, retained Demo intake and exposed test control conflicts with a linked receipt comparison on both routes. First mobile run caught small touch targets, corrected and verified at 320–1280 px. Build, 267 automated tests, 24 Demo scenarios, isolated control browser and mixed receipt browser drills passed. Test registry migration required before use. No shared database modified. Registration is explicit, partner rules and human review pending.

### December 18, 2026 — B2.24 verify registered archive evidence after database restore — awaiting_review

RP-1724 · §§6–8 and I1. PR #17 merged at eefef12. Codex added local startup checks for registered interchange routes, duplicate and conflict links and audit events. A fresh PostgreSQL restore passed and seven damaged copies were rejected before processing. Build, 267 tests, 24 Demo scenarios, replay restore and mixed receipt and intake browser drills passed. Only generated test routes. An independent inventory is needed for simultaneous record and audit loss. Human review pending.

### December 18, 2026 — B2.25 process verified synthetic 837 drops through the control registry on intake — awaiting_review

RP-1724 · §§6–8 and I1. Codex connected four generated test drops to automatic registration on local ticks. An altered intake audit actor prevented registration. Concurrent restarts recovered after a missing archived file was restored, with no original drops remaining. The alternate contents under a reserved name stayed transport-only. Build, 267 tests, all 24 Demo scenarios, browser pickup and restore checks and replay recovery passed. No shared writes, live controls or partner responses. Partner identifiers, samples and rollover rules remain open. Human review pending.

### December 18, 2026 — B2.26 add a guided intake comparison for generated examples in Operations — awaiting_review

RP-1724 · §§6–8 and I1. Codex added a guided comparison to Operations and Demo based on matching generated file provenance. Both routes displayed registered, duplicate and conflicting outcomes and opened linked receipts without raw file requests. Build, 267 tests, 24 Demo scenarios, responsive control pickup and browser restore drills passed. No live intake enabled. Human review pending.

### December 18, 2026 — B2.27 allow sandbox operators to request the generated intake exercise from Operations — awaiting_review

RP-1724 · §§6–8 and I1. Codex added a sandbox-only button for generated intake. The local worker stages fixed examples and preserves conflicting files. Duplicate requests, stale retries and missing-file recovery were tested. Build, 268 tests, 24 independent Demo scenarios, control pickup, seven damaged restores and mixed-file browser checks passed. Local migration required and tested only on disposable PostgreSQL. No shared migration, outbound response or partner access. Human review pending.

### December 18, 2026 — B2.28 connect control outcomes to a read-only simulated response preview — awaiting_review

RP-1724 · §§6–8 and I1. Codex implemented read-only structural 999, reuse TA1 and duplicate previews for the four generated files. Incorrect audit actors, control digests and duplicate links withheld the affected results. Build, 268 tests, all 24 independent Demo scenarios, control pickup, restore and mixed receipt browser checks passed. No 277CA decision, outbound file or partner exchange. Human and partner review pending.

### December 18, 2026 — B2.29 show the receipt audit timeline and linked response evidence in Operations and Demo — awaiting_review

RP-1724 · §§6–8 and I1. Codex added the receipt audit trail and withheld invalid timelines in Operations and Demo. Browser checks verified timestamps and automation labels, missing actor evidence and rejection of an out-of-order control event at worker startup. Build, 268 tests, 24 Demo scenarios, control pickup, restore and mixed-file checks passed. No live messages or partner sign-off. B2.30 now follows the user request to manage partner exchange templates. The mixed claim 277CA preview remains queued.

### December 18, 2026 — B2.30 manage partner exchange profiles and companion guide drafts — awaiting_review

RP-1724 · Added admin and sandbox EDI templates, audited version history, export and a partner checklist. npm run check passed 268 tests. Chromium exercised 24 Demo scenarios, template permissions, mobile layout, conflicts, restoration, control pickup and archive recovery on isolated data. Three test examples were checked separately for structure and the professional pair balanced. No approval, production exchange or automatic use of settings is implied.

The narrow-screen browser test opens Claim actions before checking possible and exact duplicates. The synthetic browser sequence passed through escalation, funding, reconciliation, CSV and both duplicate states on disposable PostgreSQL.

### December 18, 2026 — B2.31 validate partner profile selections against generated 837 and 835 examples — awaiting_review

RP-1724 · Added synthetic route comparisons under Settings with the same pure envelope inspector used after receipt verification. No new access, persistence or live connections. Build, 270 tests, isolated EDI editor, pickup, archive restore and all 24 Demo scenarios passed. Phone preview matched three example routes. Partner certification and actual identifiers remain open.

### December 18, 2026 — B2.32 compare generated claim and remittance service lines and adjustments — awaiting_review

RP-1724 · Added generated professional and institutional pair comparison with explicit claim-reference, adjustment and payment discrepancies. Build, 272 tests and isolated Settings browser checks passed. Fixed the narrow service card after a 320px failure. No partner processing or change to payment authority. See local evidence.

### December 18, 2026 — B2.33 inspect and translate 837 and 835 template fields in Settings — awaiting_review

RP-1724 · Added a searchable field explorer and internal Settings navigation. Build, 272 automated tests, disposable PostgreSQL browser checks and all 24 independent Demo scenarios passed. Only admin and sandbox can explore drafts. Browser-only synthetic input is temporary. The dictionary is partial and does not establish partner compliance. No change to operational approval gates.

### December 18, 2026 — B2.34 exercise mixed remittance batches with zero-pay and ambiguous claim references — awaiting_review

RP-1724 · Added multi-claim 835 comparison and corrected mobile navigation height. Verified the normal local preview on port 4311 after backup and migration rehearsal. All prior local counts retained. 275 tests, independent Demo scenarios and browser checks passed. Synthetic examples only. No production change.

### December 18, 2026 — B2.35 connect remittance exceptions to exact segment positions in the field explorer — awaiting_review

RP-1724 · Payment, reference and service comparisons link to parsed positions in generated source documents. Browser checks covered selection, multiple identical references, keyboard dismissal, scenario retention and phone sizing. Workspace tests and Demo passed. No new access or live processing.

### December 18, 2026 — B2.36 validate generated 835 evidence against the local payment and remittance register — awaiting_review

RP-1724 · Compared 835 document identity, delivery, response request and approved service evidence in the payment views. Build, 276 tests, bank-review browser drill and restored-copy audit passed. All 60 available summaries agreed across 82 restored synthetic runs, with three withheld. The local 4311 preview retained all counts and passed field inspection. No live payment or partner integration.

### December 18, 2026 — B2.37 surface itemized 835 reconciliation evidence to Operations reviewers — awaiting_review

RP-1724 · Settings sections retain their own URLs. Bank reference history links to the verified payment comparison. Build, 276 automated tests, isolated EDI and bank browser drills and 24 independent Demo claims passed. Verified the local web refresh on port 4311 at 320, 390, 430 and 1366 pixels, including Settings selection, refresh, Back and a simulated payment comparison. No live transfers or partner files.

### December 18, 2026 — B2.38 verify multi-line 835 comparisons and withheld service evidence — awaiting_review

RP-1724 · Operations shows service totals and Local Claims validates the same lines before showing a match. The 837 link stays within Operations. Build, 276 automated tests, dedicated PostgreSQL multi-line and bank browser drills and all 24 independent Demo scenarios passed. Confirmed the updated links, comparison and Settings on port 4311. Synthetic service numbering only, partner rules remain open.

### December 18, 2026 — B2.39 explain mismatched service lines and route Finance to the source evidence — awaiting_review

RP-1724 · Local API and UI report service positions and check names for verified document associations. Withheld amounts and labels stay hidden. Build, 276 tests, disposable multi-line browser drill, both synthetic remittance triggers at five widths and 24 Demo scenarios passed. Normal port 4311 Settings, payment and receipt links verified. Local claim count remained 1,128. The 20 partner review checks are still pending.

### December 18, 2026 — B2.40 connect disputed 835 review to role-owned corrective follow-up and audit history — awaiting_review

RP-1724 · Admin or sandbox review records a correction need with immutable evidence linked to the attributed audit event. Payment, delivery, revision and the hold remain unchanged. Build, 276 tests, multi-line and bank browser drills and all 24 Demo scenarios passed. Restored 82 synthetic runs in isolation and verified 60 linked and three withheld summaries. Applied the tested additive migration locally. All 1,128 claims remained, with zero service reviews inserted into the normal database. Port 4311 links and mobile checks passed. One unfiltered /api/local-runs request returned 500 after refresh, then four Local Claims reads and Operations returned 200. Cause unconfirmed.

### December 18, 2026 — B2.41 surface outstanding and reviewed 835 discrepancies in the role worklist — awaiting_review

RP-1724 · The Operations team queue and all-runs worklist distinguish new service reviews, correction pending and audit verification. Build, 277 automated tests, service review browser drill, both synthetic remittance triggers and 24 Demo scenarios passed. All 18 overlapping local reads across two runs before and after the update passed. Port 4311 links and mobile layout verified. The earlier HTTP 500 did not recur and its original cause is unknown. Quick database disconnects now retry once for authorized reads only.

### December 18, 2026 — B2.42 validate restored correction history and reconcile stale review evidence after recovery — awaiting_review

RP-1724 · Complete and partial database restores preserve correction history or route missing evidence to Operations. The audit hold persists after the original 835 is restored. Build, 277 automated tests, full restore suite, mobile service review drill, 24 Demo scenarios and port 4311 checks passed. Local API, worker and web healthy with 1,128 claims and zero synthetic service reviews added to the regular workspace. Paired loss still requires an external manifest check.

### December 18, 2026 — B2.43 verify service review history against the independent recovery handoff — awaiting_review

RP-1724 · Version 9 binds the historical 835 review and audit to the independent manifest. Paired loss with a matching dump checksum failed verification. Build, 277 tests, handoff, mobile recovery, 24 Demo scenarios and port 4311 Settings and payment checks passed. Local services healthy with 1,128 claims. Earlier manifests lack the new check.

### December 18, 2026 — B2.44 validate recovery of pending inbound acknowledgment evidence — awaiting_review

RP-1724 · Pending 999 and 277CA now verify the paired publication before transport and at confirmation. Both interruption points recovered with one publication per document. Build, 277 tests, 24 Demo claims, 42 acknowledgment faults, backlog, three fake S3 tests, full restore suite and desktop/mobile port 4311 checks passed. API and worker healthy with 1,128 claims. Synthetic JSON only. Partner conformance remains open.

### December 18, 2026 — B2.45 verify professional and institutional line mappings against synthetic 837 transactions — awaiting_review

RP-1724 · Generated 837P and 837I service checks distinguish original and paid quantities, verify single dates and expose claim and line charges. Matched references with conflicting evidence require review even with balanced payment totals. Build, 280 tests, isolated template browser drill, 24 Demo claims and desktop/mobile port 4311 checks passed with 1,128 local claims intact. Live partner mapping remains open.

### December 18, 2026 — B2.46 compare synthetic billing provider and subscriber context before matching claim references — awaiting_review

RP-1724 · Linked 837 and 835 examples now require unique references and matching provider, subscriber and patient context. Conflicts show source fields and withhold service comparisons. Build, 283 automated tests, isolated desktop and mobile template checks, 24 Demo scenarios and local port 4311 checks passed with all 1,128 claims retained. Direct payment is a synthetic assumption. Partner mappings, MPI linkage and identity ownership remain open.

### December 18, 2026 — B2.47 expose synthetic intake identity conflicts in the reviewer workflow without changing patient links — awaiting_review

RP-1724 · Non-Demo patient evidence now distinguishes seven failures. Combined registry and payer faults show both findings in the evidence card. Assisted and manual guidance agree. Build, 283 tests, isolated identity and remittance drills, 24 Demo claims and port 4311 checks passed. All nine concurrent reads succeeded. Local API, worker and web healthy with 1,128 claims preserved. No MPI link, ownership decision or automatic correction.

### December 18, 2026 — B2.48 verify patient-link evidence across Operations worklists and receipt navigation — awaiting_review

RP-1724 · Operations surfaces identity findings and withholds suspect receipts. Claim evidence and File intake open verified synthetic 837 segments at the selected claim. Demo and Pipeline use labeled illustrative fields. Build, 283 unit tests, all 24 Demo cases, isolated Operations, template drill, mixed-receipt drill with --browser, patient link browser (twice after stabilizing mismatch interception) and local port 4311 checks passed. Mobile coverage includes 320, 390 and 430 pixels. Local services healthy with 1,128 claims. No live partner file access or production conformance is implied.

### December 18, 2026 — B2.49 validate and explain identity evidence when opening a receipt directly in File intake — awaiting_review

RP-1724 · File intake re-parses verified synthetic receipts, explains registry, member and payer conflicts and hides history on mismatch. No automatic relinking. Build, 283 unit tests, all 24 Demo cases, patient-link browser checks including all 14 local scenarios, mixed receipts with --browser and remittance packet for both triggers passed. Verified local 835 to receipt, explorer and history navigation on port 4311 with 1,128 claims. Partner mappings and MPI ownership remain open.

### December 18, 2026 — B2.50 verify service line evidence and link receipt lines to their LX segments — awaiting_review

RP-1724 · File intake now opens each service at its exact LX position with claim and line checks, Return to LX01 and companion provenance. Demo Pipeline uses illustrative fields and keeps the drawer open after closing analysis. Web build, patient link browser, mixed receipt drill with --browser, cross-claim line tampering, 24 Demo cases and 320, 390 and 430 pixel touch walkthroughs passed. Local port 4311 refreshed. No live trading partner file read.

### December 18, 2026 — B2.51 connect claim review service evidence to verified receipt positions and explain conflicting lines — awaiting_review

RP-1724 · Service cards in Operations and Demo open at the original line. The comparison distinguishes original and recorded service fields. Web build, targeted changed line and restored line tests, all 24 Demo cases and all three touch walkthroughs passed. Isolated Operations reached the AI line checks, then a session-change test raced the drawer transition. Re-run after a trial tap in progress. A separate disposable test demonstrated that balancing a changed charge with its adjustment allowed approval. B2.52 tracks that gate.

### December 18, 2026 — B2.52 check the original receipt against stored services before local payment approval — awaiting_review

RP-1724 · Verified original submission now required before approval, reservation, bank commands, 835 publication and response, reconciliation and assisted review actions. Balanced charge and adjustment drift reproduced before the fix, rejected after. Verified corrected bad-ISA and reused-control replays. Build, 283 unit tests, 24 Demo cases, six DB integration tests, three local workflow tests, three fake S3 tests, Operations drill, patient-link browser and both remittance timings passed. B2.51 Operations rerun passed including session changes and replay. Local API, worker and web healthy with 1,128 claims. Queue and reporting visibility tracked next. No external financial or partner activity.

### December 18, 2026 — B2.53 surface changed source evidence in the reviewer worklist and hold affected reporting — awaiting_review

RP-1724 · Operations now routes claims with unverified original submissions to source review. Payment, reply, reconciliation and affected financial reports wait for verified evidence. The local sandbox contains 27 flagged claims in two unverified historical replays. No records were changed. Build, 283 tests, six database tests, 24 Demo claims, Operations desktop and phone drills, original receipt inspection, both 835 triggers and recovery passed. Synthetic verification only.

### December 18, 2026 — B2.54 verify source consistency for claim history and employer attribution across downstream views — awaiting_review

RP-1724 · Patient history retains receipt and claim links while suppressing service, payer and type on unverified submissions. Review queue and local runs omit affected employer coverage. Build, 283 unit and API tests, six database tests, 14 Operations cases and restored history on mobile passed. Port 4311 verified the historical replay prompt and 837 inspection from a claim, receipt and 835. Existing records remain unchanged.

### December 18, 2026 — B2.55 check source verification during historical reassessment and prior claim selection — awaiting_review

RP-1724 · Prior search, confirmation and historical reassessment now verify both receipts and replay links. TypeScript and the isolated prior-claims browser drill passed. Changing either receipt size blocked confirmation and hid the comparison while preserving its audit record. Restoring the fixture restored the historical comparison.

### December 18, 2026 — B2.56 verify receipt provenance for duplicate resolution and linked original disclosures — awaiting_review

RP-1724 · Both duplicate receipts now use the same size, replay, source and service checks as the claim viewer workflow. Damaging either receipt blocked resolution and removed the duplicate link. Restoring the originals allowed the simulated claim through reconciliation. TypeScript, 283 unit and API tests, six PostgreSQL tests, isolated duplicate, prior, mobile patient and both 835 timing drills passed. External acceptance remains open.

### December 18, 2026 — B2.57 review source verification across batch approval and recovery diagnostics — awaiting_review

RP-1724 · Payments identifies source holds before and after group reservation and links to the affected claim. The restore handoff checks every scenario before resuming the 835. Build, operations-drill, patient-link-browser at 320/390/430 px and recovery-handoff.test passed. A last-member source fault left both approvals unconsumed, no reservation and no manifest. A matching dump checksum did not mask altered units on an unpaid claim. No external transactions.

### December 18, 2026 — B2.58 verify the source on simulated bank dispatch and return workflows — awaiting_review

RP-1724 · New simulated bank returns and Finance decisions verify the original 837 before posting. Exact retries preserve the existing posting. Build, 283 unit and API tests, 24 Demo cases, return-review, bank-dispatch-drill, bank-review-browser, patient-link-browser and local preview smoke passed. The preview retains 1,128 synthetic claims including 27 flagged records from two historical replays. Live exchange and real funds remain off. Goal paused for QA after publication. B2.59 remains not_started.

### December 19, 2026 — B2.59 review pending bank confirmation and recovery evidence on held claims — awaiting_review

RP-1724 · Both GitHub jobs on merged PR #21 stopped when the overdue 835 test changed payment event timestamps but expected publication despite a ledger conflict. The isolated drill now verifies the hold and retries after restoring timestamps from the unchanged ledger. Bank alerts and claim actions show the Operations source hold while preserving pending and rejected instructions. Successful local checks include the build, 283 unit and API tests, 24 Demo cases, mobile bank review, dispatch recovery, both alert clocks, pricing jobs, remittance conflicts and service lines. Synthetic only. No live exchange or funds.

### December 19, 2026 — B2.60 verify source holds across the remaining browser regression suite — awaiting_review

RP-1724 · Signed mobile workspace replacement, revocation, employee audit, stale claim actions, evidence checks and role-scoped assisted investigation passed in isolated runs. Extended the workspace evidence drill to open the 837 analyzer over raw receipt text. Both are hidden during revalidation, restored for the same session and absent on first reveal after replacement by a different session with the same role.

### December 19, 2026 — B2.61 expand the Demo 837 and 835 field explorer using recorded walkthrough values — awaiting_review

RP-1724 · Demo claim evidence and Pipeline now inspect generated 837P and 837I party, service and charge fields and sent 835 trace, recipient, adjustment and line amounts. The explorer omits unknown fields and identifies earlier runs without saved payee snapshots. The local preview, web build, all 24 Demo cases, multi-run remittance tests, queue navigation and 320/390/430 px touch walkthroughs passed. Production mappings and independent confirmation remain open.

### December 19, 2026 — E2.50 review the evidence and next action when a held claim crosses team boundaries — awaiting_review

RP-1743 · Matched exception teams to queue tasks. Preserved Finance and Operations handoffs for a return with a pending 835 reply. Local zero-pay investigations now show the saved specialist finding and require explicit Pricing confirmation to return the escalation. A separate audit entry returns ownership to the reviewer and leaves payment on hold for policy review. No automatic disposition or live AI. Verified the existing QA record read-only. Web build, 285 unit tests, isolated Operations and Demo walkthrough, pricing recovery and six simulated HTTP and SFTP exchange cases passed. Earlier concurrent exchange runs timed out or saw incomplete intake. The full isolated rerun passed. Final zero-pay desktop and mobile test verified reload, manual drafts and no repeated referral. Human QA and partner rules remain open.

### December 19, 2026 — E2.51 align the Pricing confirmation checkbox with its label — awaiting_review

RP-1743 · Inspected the rendered Pricing sidebar and investigation drawer. Checkbox stays beside the first line, wrapped text stays aligned and the primary and secondary buttons have matching widths and an eight-pixel gap. Web build and isolated specialist-return-browser checks passed at 1440, 430, 390 and 320 pixels. Clicking the label enables the return action. Confirmed the separate audit entry, retained hold and reviewer ownership after reload. No payment or policy changes.

### December 19, 2026 — E2.52 order exception review before the confirmed specialist return — awaiting_review

RP-1743 · Zero-pay Pricing shows Review exception first and Resolve and save follow-up second. The specialist confirms the service and rate to save the displayed note on the return event. Separate manual follow-up remains available in the sidebar. Moved Audit trail beside Analyze 837 in Local Claims and Demo. Checked screenshots of both evidence headers at 320 and 1440 pixels and confirmed drawer navigation. The web build, all 24 Demo scenarios and isolated Pricing return passed. Browser regression covers the note, audit, action widths, order and alignment at 320, 390, 430 and 1440 pixels. Payment remains on hold for separate policy review.

### December 19, 2026 — E2.53 record specialist review confirmations for audit and reporting — awaiting_review

RP-1743 · Assisted and manual specialist returns require explicit confirmation in the UI and on the server. Added immutable confirmation evidence and audit CSV for one claim or its run. Historical returns remain unconfirmed. Web build, 285 unit tests, local PostgreSQL, signed employee and sandbox evidence, both CSV scopes, stale and missing confirmation, Operations and Demo walkthrough and both remittance timings passed. Inspected desktop and 320px audit history. Local migration preserved 1,128 claims and added zero confirmations to 35 existing returns. No production deployment.

### December 19, 2026 — E2.54 separate investigation evidence, recommendation and decision — awaiting_review

RP-1743 · Actionable investigations start with evidence and explicit confirmation. Reviewers can revisit the evidence before or after declining, or proceed to a separate confirmation. Local Claims records sign-off and decline without changing the claim revision. Demo choices stay in the walkthrough. The audit CSV includes evidence references and the reviewer identity when available. Verified 285 tests, signed role and stale evidence checks, all 24 Demo claims, isolated Operations and a zero-pay decline followed by a separate specialist return. Inspected desktop and phone screenshots. The local migration retained 1,128 claims without backfilling decisions.

### December 19, 2026 — E2.54a simplify the verified Pricing follow-up actions — awaiting_review

RP-1743 · Removed the duplicate exception shortcut from the Pricing decision. Both surfaces show resolution first and manual follow-up second. Desktop and 320px screenshots confirmed matching widths, an outlined secondary action and wrapped checkbox text. Browser checks at 320, 390, 430 and 1440px verified the two actions, protected draft, explicit return, hold and audit CSV.

### December 19, 2026 — E2.54b route zero-payment findings to manual resolution — awaiting_review

RP-1743 · Verified the returned Pricing case on desktop and at 320px. The reviewer can document missing evidence or send an explicit question to Benefits or Pricing. The correction picker blocked a second zero and previewed a synthetic corrected entry at $95 without changing the held claim. Passed 285 tests, the specialist browser flow and isolated replay checks. Confirmed the local example opens manual review without an exception link. Final disposition and override rules remain open in DECISIONS.md.

### December 19, 2026 — E2.55 role-based manual review and optional guidance — awaiting_review

RP-1743 · Added team defaults for fresh employee queues and a manual-only web build option. Verified 285 tests, queue filters at 390 and 1440px, the assisted specialist flow and two manual browser runs with simulated roles against disposable data. Reviewed desktop and phone screenshots. Fixed a low-contrast heading and replaced repeated notes with the latest handoff. At 320px the Benefits next step and action fit in the drawer. Organization-specific rules within a shared deployment remain open.

### December 19, 2026 — E2.56 extend role-specific review to other exception types — awaiting_review

RP-1743 · Codex updated Demo and Local Claims to place Audit trail beside the claim ID and Analyze 837 inside Review checks. Recorded assistance stays available for the responsible reviewer or specialist after zero-payment handoffs. Employee views prioritize assigned work and separate Finance from Operations. Sandbox retains additional simulation controls. Server permissions, sign-off requirements and payment holds are unchanged.

Both web builds and 285 unit tests passed. Browser checks covered all 24 Demo claims, specialist returns at 320, 390, 430, 768, 1024 and 1440 pixels, patient-link integrity and manual role controls under both preference and deployment opt-out. Inspected phone and desktop captures. The 837 control wraps below the heading on narrow screens and the simulated 835 selector fills its row. Both dialogs opened in the refreshed local preview. Role tests use synthetic sessions and a simulated concurrent payment and 835 state. No live AI calls, partner exchanges or funds. Human review remains open.

The isolated Operations suite passed all 14 scenarios, including payment returns, rejected 835 review, role checks and replay history.

### December 19, 2026 — E2.57 add optional Codex analysis for synthetic investigations — awaiting_review

RP-1743 · Codex implementation on PR #26. Shared instructions, controlled vocabulary, timeout and output validation in scripts/analysis serve any compatible adapter. Local sandbox uses an explicit loopback request for a fixed fictional example only. The current adapter uses Codex CLI. A separate local report groups optional ratings. Claim commands, audit events, authorizations and scripted Demo remain separate.

289 tests passed, including the adapter contract across eight examples and invalid results. Checked a live CLI zero-rate example end to end in Chromium with isolated claims and the actual loopback preview. A mock adapter covered rating and unavailable responses. Opening the investigation made no request. Analysis left the claim unchanged and decline remained available. Verified 24 Demo cases, specialist return, manual-only web build and role handoffs. Inspected the expanded result at 320 and 1440 pixels and checked layout at 390, 430 and 768. Provider and fictional scope were visible above the check, with process feedback collapsed by default. Production inference, direct claim analysis and cross-provider quality testing remain outside this synthetic lab. No live partner or financial activity.

### December 19, 2026 — E2.57a standardize claim menus — awaiting_review

RP-1743 · Codex removed the extra cost-sharing padding. Compare cost sharing, Review team and Files and history share a full-width header with a 44 px minimum height. Longer labels can wrap. The web build, manual role browser and 24 Demo scenarios passed. Browser checks at 320, 390, 430, 768 and 1440 px verified matching header widths, heights, left alignment and edge clicks. Phone and desktop captures showed matching labels and spacing. Refreshed the local web preview. No permissions or claim actions changed. Human QA pending.

### December 19, 2026 — E2.58 plan rule correction and scenario coverage — awaiting_review

RP-1743 · Richard confirmed external plan responses are recorded by Claims Review or Benefits without external access. Codex added a synthetic zero-payment reference exercise with request, clarification, link, draft, correction, rejection and verification recorded in existing claim history. Shared publication and final disposition remain open. See PLAN_RULES.md for 20 scenarios, including ten gaps and eight partial cases.

Web and API builds and 292 tests passed. Isolated browser and database checks covered manual and guided paths, rejected transitions, stale requests, recorded findings, reload and retained holds. Manual role and specialist return regressions passed. Inspected 320 and 1440 pixel views and checked 390, 430 and 768 pixel layouts. Service dates stayed together, audit text was expandable and the confirmation shared its row with the checkbox. Refreshed local API and web. The scripted Demo has no plan-rule editor. No actual plan evidence, communications, external login, active plan updates, remittance or payment. Human QA pending.

### December 19, 2026 — E2.56a restore browser validation for claim handoffs — awaiting_review

RP-1743 · Pending archived 835 replies stay visible for Finance. Recording remains restricted to authorized users. Pricing recovery checks both saved guidance settings without offering specialist decisions on an unpriced job. Scoped the specialist test to the review disclosure and waited for the 837 dialog to detach. Local builds, pending reply comparison and administrator action, pricing recovery, specialist return, conflicting replies and mobile workspace actions and evidence passed. Both exchange restore sequences passed locally after one loopback retry. GitHub then exposed an outdated Pricing note step. The browser now selects the outcome and checks that the confirmation starts unchecked and gates the return. The mobile bank test waits for the selected claim before opening the run alerts. Local browser workflow, bank review, alerts, registered reports, patient link and multiline remittance passed. GitHub rerun pending.

### December 19, 2026 — E2.59 route investigations by evidence and decision — awaiting_review

RP-1743 · Shared decision routing selects affected lines and approved referral or specialist drafts. Provider conflicts stop assisted proposals. The comparison policy requires fresh, unambiguous evidence. No secondary source connector is active. Moved fictional AI tests to Operations → Tests. No real records are sent to a model. Build and 295 tests passed. Checked the opt-in lab with a test adapter, unavailable adapter, manual roles, specialist return, plan rule and provider review at 320, 390, 430, 768 and 1440 pixels. GitHub validation pending.

### December 19, 2026 — E2.59a reduce duplicate CI runs and retain regression coverage — awaiting_review

RP-1743 · Removed feature push duplication and enabled superseded PR cancellation. Markdown uses five baseline commands. Code PRs keep 30 commands including cleanup and the recent failure cases. Main and manual runs retain all 74 commands. Parsed YAML, compared commands and environment in order, and tested code, documentation, full and missing-parent selection. See [validation map](CI_VALIDATION.md). Full-only failures may surface after merge. No change to claims runtime or permissions.

### December 19, 2026 — E2.59b consolidate the claims implementation reference — awaiting_review

RP-1743 · Consolidated intake, pricing, role-based review, investigation, audit and Demo requirements in [the claims reference](../agent-ref.md). Verified all 13 reference links, the Claude import and active handoff links. No runtime changes.

### December 19, 2026 — E2.59c orchestrate scoped agent evidence comparisons — awaiting_review

RP-1743 · Added scoped read reuse, late-result rejection and cited proposal verification. All 299 tests, local smoke, manual role and specialist return browser checks passed. Codex CLI proposed a recheck for the active fictional roster and a request for the expired entry. Unchanged and overlapping examples skipped inference. No claim data enters the lab. A persistent source and audited inspection history remain open.

### December 19, 2026 — E2.59d persist Benefits roster inspections — awaiting_review

RP-1743 · Local Benefits receives a versioned sample roster and confirms the comparison. Missing and competing entries stay with Benefits. One match allows a separate held return. Audit records and exports preserve the receipt and inspection. All 299 tests plus roster, plan rule, manual roles and specialist return browser checks passed. Verified reload, duplicate submission, role gating, hold preservation and 320 to 1440 pixel layouts. No shared reference changes, external requests, live inference or automated repricing.

### December 19, 2026 — E2.59e unblock Benefits follow-up — awaiting_review

RP-1743 · The local missing-provider workflow now opens roster review after a saved Benefits note. Follow-up is optional. The editor preserves the draft for the selected revision and supports explicit discard. Web build, roster response, specialist return and manual role browser checks passed. Confirmed queue exit, assisted save, mobile manual mode, draft resume and unchanged revision on cancellation. A held return still requires an active response and separate sign-off.

### December 19, 2026 — E2.59f compare supplied provider dates in Operations — awaiting_review

RP-1743 · Operations compares supplied dates or a synthetic provider CSV with the 837. The latest result stays visible above the timeline. Demo intake uses walkthrough records and separate preferences. All 301 tests passed. Browser checks covered mobile and desktop roster entry, conflicting dates, confirmation, held return, manual roles, intake, mixed receipts and workspace isolation. The final summary layout passed the web build and roster and manual role checks. Limited to one line and one provider issue. No shared roster update or release of funds.

### December 19, 2026 — E2.59g record zero-pay rule evidence — awaiting_review

RP-1743 · Claims Review and Benefits record dated plan evidence on a held zero-pay claim. Existing sample comparisons reopen at entry. Verification ends the request and shows the evidence needed for bundling, exclusion or cost share. All 303 local tests passed. Browser checks covered both internal paths, corrections, audit export, role gates, held return, roster review and widths from 320 to 1440 pixels. Apply the additive plan evidence migration. No shared policy publication, adjudication or payment change.

### December 19, 2026 — PM1 versioned plan lookup and workflow library — awaiting_review

RP-1743 · The read-only resolver uses effective-dated enrollment and comparison versions. Added Operations → Settings → Workflow diagrams, exact-revision approval records, a workflow documentation rule and coverage checks for 122 actions, routes and cases. Fourteen diagrams rendered at 320 and 1440 pixels. Five restricted roles were denied API access. No existing approval records were inferred.

### December 19, 2026 — PM2 link zero-pay evidence to change requests — awaiting_review

RP-1743 · Linked two verified zero-pay findings to one change request. Tested stale revisions, overlapping dates, role gates, immutable events, rejection, historical lookup and held-claim integrity. All 305 tests passed, plus the diagram, plan manager, rule review and roster browser drills. The local_plan_events migration is additive. Sandbox publication affects comparison only. Automatic rechecks, unlinked impact reporting and independent release authorization remain open.


### December 19, 2026 — PM3 and PM4 — awaiting_review

RP-1788 · Started from main after PR #33. An additive migration preserves older events without creating retrospective approvals. Preview found two linked holds plus one unlinked hold. The browser drill checked unchanged claims, history, ledger, payment, files and plan state before a decision. Changing a link invalidated the earlier preview. A comparison publication recorded three findings. Concurrent approval succeeded once, a later version restored the prior provision, and the original reviewed snapshot remained readable. The recorded comparison is exportable as CSV. No live pricing or payment authority.

RP-1789 · Updated the plan diagram. Fourteen workflows rendered at desktop and phone widths with five restricted roles denied. No business approval inferred.

RP-1790 · Fictional plan examples test a bounded provider request, both required citations, repeated evidence suppression and manual fallback. This is a tool-level exercise. The employee-facing workflow and policy authorization remain separate. Next, connect the permitted evidence check to Benefits and reviewer actions. Confirm production reviewer authority and group scoping before enabling employee publication. December 19 Jira notes after the published cutoff await review.

### December 19, 2026 — RP-1790 plan evidence routing — awaiting_review

[PR #34](https://github.com/Rezilient-Health/rez-claims/pull/34) · The fictional adapter and plan review use the same provision checks. The assisted view cites the verified section. Manual review supports the same editable internal request. Saved requests hide repeat suggestions. A missing dated reference no longer implies bundling. No external contact, model call or financial action.

Checked the plan handoff, role restrictions, AI toggle, unchecked confirmation, audit notes, preserved holds and comparison export in isolated browser runs. The independent Demo touch checks passed at 320, 390 and 430 pixels. Next, distinguish received evidence from a recorded request before allowing a reviewer to consider disposition. The additional RP-1788, RP-1789 and RP-1790 notes are pending daily approval.

### December 19, 2026 — RP-1738 dated supporting evidence — awaiting_review

After RP-1790 provision routing, Claims Review can record and compare a written response against the verified plan and service date. Disputes require a distinct correction with the same request and a receipt date no earlier than the previous response. The original decision and evidence remain in history and the review export. Verification covers metadata and reviewer confirmation. Source interpretation remains with the reviewer. Final policy authority and 835 treatment remain open.

All 307 local checks passed. Two isolated held claims retained their financial and outbound state. Browser checks covered internal roles, correction, fresh confirmation, reload, audit and phone through desktop layouts. The plan manager and workflow library browser suites passed. Next, surface the evidence status and next action in the reviewer queue. Jira notes after the published cutoff await daily review.

### December 20, 2026 — RP-1738 plan responses and role queue — awaiting_review

[PR #35](https://github.com/Rezilient-Health/rez-claims/pull/35) passed CI and merged into the PR #34 branch as `59696af`. Claims Review and Benefits now have separate response paths for linking an eligible plan revision, adding a provision, correcting a prior entry, preparing a clarification or withdrawing a request. The API rechecks the selected revision at link and verification. Clarification is sent outside the platform by the internal owner. Withdrawal closes the request and preserves the hold. The audit and CSV retain the selected reason or linked revision.

The queue shows the current owner task and supports searching task text. A newer claim revision supersedes earlier tasks. Local checks passed across 307 tests, isolated PostgreSQL review and browser flows from 320 to 1440 pixels. The next item is RP-1737 comparison of dated accumulator records. Final zero-payment policy and 835 treatment remain open. The RP-1738 daily note awaits review.

### December 20, 2026 — RP-1737 dated accumulator comparison — awaiting_review

Claims Review records the written service-date balance and benefit period separately from the reply. Individual, embedded family and aggregate family comparisons use cents and explicit member coinsurance. The server rejects unsupported confirmation. Conflicts and incomplete evidence can be disputed. A written allowance that differs from recorded pricing requires a separate reviewer confirmation to route the held claim to Pricing. Review history and CSV retain comparison inputs and results. No active benefit, HSA, payment, remittance or accumulator posting changes.

All 310 local tests passed. The isolated PostgreSQL exercise covered stale dates, inconsistent member responsibility and unchanged financial records. The final two-step form, Pricing handoff and diagrams passed browser checks on generated claims at phone and desktop sizes. PR #34 passed CI. PR #36 remains open. The current Jira note awaits daily review. Next, use the confirmed written evidence to guide Pricing without repeating the plan review. Production authority, same-day sequencing, policy terms and disposition remain open.

### December 20, 2026 — RP-1790 Pricing evidence and correction routing — awaiting_review

The confirmed allowance, service, response and schedule entry now travel together to Pricing. A specialist can flag the schedule for an Operations comparison or confirm the rate and return the same request for corrected evidence. The server rechecks the source and schedule. The return and specialist confirmation share an immutable audit event. Changes leave balances, original payment and outbound documents untouched. The optional guidance is local. A separate adapter exercise uses fixed fictional contract evidence only.

The local suite passed 311 checks. All eight analysis lab tests passed after adding the allowance case. Isolated PostgreSQL checks covered stale revisions, unauthorized actions, duplicate correction attempts, return confirmation identity and unchanged financials. Browser checks covered assisted and manual choices, Operations and reviewer queues, source correction, CSV history, diagrams and phone widths. PR #36 passed CI. Daily notes for RP-1790 and prior unpublished work await review. Next, check mixed-batch routing against dated eligibility under RP-1735. Live policy authority and release decisions remain open.
