# Phase plan

**January 1 · Phase 11** · [Pilot and recovery](PHASE_11.md) covers expandable enrollment, assisted and manual checks, rollback and support decisions. Eligibility mapping and pilot acceptance remain open.

Phase 10 [#505](https://github.com/Rezilient-Health/rez-claims/pull/505) and [#506](https://github.com/Rezilient-Health/rez-claims/pull/506) merged. [Main validation](https://github.com/Rezilient-Health/rez-claims/actions/runs/53240595920) passed after the mobile report selector fix.

**January 1 · Phase 10 · Local validation** · [Reporting, deadlines and audit](PHASE_10.md) covers group and period filters, daily CSV and PDF evidence, high-dollar inbox rules and payment timing. Finance and Operations still need to approve report definitions, recipients, calendars and deadlines. Verify the merge on main before the Phase 11 pilot exercises.

[Phase 9 #504](https://github.com/Rezilient-Health/rez-claims/pull/504) passed [main validation](https://github.com/Rezilient-Health/rez-claims/actions/runs/53215643412). [Reconciliation, corrections and appeals](PHASE_09.md) covers the original 837, prior payment, dispute decisions and separate HB and PB posting evidence. WakeMed import and Cash Management evidence, adjustment authority and workflow approvals remain open.

[Finance settings #503](https://github.com/Rezilient-Health/rez-claims/pull/503) passed [main validation](https://github.com/Rezilient-Health/rez-claims/actions/runs/53206771917). The existing [transfer hold](PAYMENT_REHEARSAL.md#rejected-stripe-sandbox-transfer) still requires the original rejection log.

**December 31 · RP-1804 · Phase 8 · internal validation**

[Phase 8 evidence, owner decisions and next steps](PHASE_08.md)

The [workflow index](WORKFLOW_INDEX.md) tracks the implemented routes. The [intake flow](workflows/intake.md) separates quarantine, test publication, pickup and control-only resubmission. Keep urgent employer inquiries independent of batch rejection handling. Validate the original and replacement separately.

Verify [communications](CORRESPONDENCE.md) by employer and role, including disabled routes, unmatched receipts, duplicate prevention and manual fallback. Keep external delivery separate from FinThrive file exchange and acceptance.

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

[Platform readiness and acceptance evidence](PLATFORM_READINESS.md) · [Access gates](EMPLOYEE_ACCESS.md) · [Schedule controls](SCHEDULE_PROCESSING.md) · [837 coverage](SUBMISSION_COVERAGE.md) · [Scenario instructions](GUIDED_ASSISTANCE.md) · [Review queue](http://127.0.0.1:4311/) · [Local claims](http://127.0.0.1:4311/runs) · [File intake](http://127.0.0.1:4311/operations/intake) · [Demo](http://127.0.0.1:4311/demo) · [Workflow and limits](REVIEW_PREVIEW.md)

**Local implementation authorized December 16, 2026. [Verification by phase](LOCAL_EVIDENCE.md) covers the current synthetic scope. Human acceptance remains open for all 24 packages.** Documentation setup is PREP-01 and is not completion of A1. [Current handoff](STATUS.md) · [Decisions](DECISIONS.md) · [Full specification](CLAIMS_BUILD_HANDOFF.md).

Work-package IDs (A1–H2) differ from pipeline step IDs (I1–I9, C1–C4, A1–A8, O1–O5, P1–P6). Y = agent-led; P = agent-assisted with human review; N = human-owned. Estimates and target windows are source planning assumptions, not staffing or delivery commitments. Every item below starts `not_started`; individual checkboxes are completed only with linked evidence in STATUS.md/history. Dependencies and three-part breakdowns are proposed sequencing. Source section references refer to the build handoff.

Lane 1.8 queue and warning checks passed locally. Lane 1.9 coding ownership awaits written agreement under R08. Local 2.1 checks preserve original links across revisions. Local comparisons and correction work continued through Lane 2. Lane 3 now distinguishes claim-only findings from shared provisions in verification and preview. Reviewed competing decisions, reassessment and historical instructions locally. Contract decisions remain open under R06, R07 and R09. Claim audit and report checks passed locally. Reporting authority remains open. Lane 2 local replay covered original linkage, pre-settlement and paid replacements, voids, disputes, posting confirmations and shared 835 controls. Written financial authority and deadlines remain open under R09. Lane 3.1 private staging now preserves earlier versions and rejects empty rate sections. Lane 3.2 separates current service-date comparisons from prior claim links. Lanes 3.3–3.4 protect corrections and direct exact matches to existing rules. Lane 3 exit tests passed locally through impact, approval, recheck and rollback. Contract decisions remain open. Lanes 4 through 9 have local evidence in the assessment. Human acceptance remains open.

Lane 8.4 · Verify the [Engineering closure](workflows/service-clock.md) against the failed and replayed jobs after restore. Local checks passed. Human approval remains open. See the [8.5–8.9 rehearsal](READINESS.md) for local results and remaining decisions.

## Additional acceptance checks · Scope review

Apply the [detailed criteria and ticket map](SCOPE_REVIEW.md#five-additions-to-the-current-build) to the existing packages. [Open risks](RISK_REGISTER.md) remain separate from technical completion.

- [ ] B, D, E · Trace a coding exception to a corrected submission or internal pricing resolution.
- [ ] D, E, G · Resolve a disputed payment and prevent duplicate recovery.
- [ ] F, G, H · Verify both HB and PB posting and reconcile Epic exceptions.
- [ ] E, H · Verify role ownership, overdue routing and outstanding balance reporting.
- [ ] B, F, H · Retain FinThrive certification evidence for both directions.

## Local integration outside production gates

Employee grants and unpaid replacement comparisons merged in #51. Follow the revised nine-step build order. Human acceptance remains open.

- [x] **RP-1743 / RP-1790** Verify role queue filters and paired manual and guided missing-rate comparisons locally. Keep the 1.9 coding responsibility decision open.

- [x] **RP-1801** Locally exercise incomplete and confirmed coding replies, verified mapping recheck and separate request closure. Keep external delivery and corrected 837 linkage open.

- [x] **RP-1790** Locally verified missing-rate inspection, optional guidance, manual finding and recheck for applicable, mismatched and absent amendments. Next, confirm scope and expand to remaining scenarios before paid corrections.

- [x] **RP-1790** — Exercise assigned receipt rechecks, employee evidence confirmation, prepared guidance, local void offsets and quarantined 835 corrections.

- [x] **RP-1790** — [Managed review](SCHEDULE_PROCESSING.md) with an isolated employee host, signed schedule checks, guided pricing examples and correction routing.

- [x] **RP-1790** — Gate test comparisons by approved schedule context, preserve review revisions and exercise corrections and financial follow-up.
- [x] **RP-1724 / RP-1790** — Generate test 837s and verify claim-level routing and role handoffs without downstream writes.
- [x] **RP-1790** — Preserve the zero-payment workflow across modes and record written confirmation of no governing rule.
- [x] **RP-1790** — Map the supported scenarios to evidence requirements and exercise synthetic comparison and manual fallback paths.
- [ ] **RP-1790** — Require an exact signed review for each assisted action before integrating the adapter.
- [x] **PM1** — Build the service-date resolver and admin diagram viewer.
- [x] **PM2** — Verify proposal linking, rejection and comparison history.
- [x] **PM3** — Compare linked and unlinked service lines, bind confirmation to the snapshot and test stale decisions, rejection and independent review in isolation.
- [x] **PM4** — Record comparison findings for held lines, preserve financial history and test retrospective amendment, rollback and audit export.
- [x] **RP-1790** — Cite the verified provision and offer the reviewer a controlled, editable evidence draft for each rule type. Suppress duplicate guidance after save.
- [x] **RP-1724** — Stabilize popup dimensions and keep Close visible across segment changes and scrolling.
- [x] **RP-1787** — Preview required evidence and atomically submit or link an eligible service rule when verifying a claim. Keep claim-only handling available.
- [x] **RP-1735** — Compare per-line enrollment and imported roster evidence for accepted mixed receipts with the individual eligibility checks.
- [x] **RP-1733 / RP-1736** — Bind verified encounter system and location to the correct mixed claim and service date, then resolve the dated schedule and recheck the route.
- [x] **RP-1736** — Check mixed funding and route rate exceptions across service lines.
- [x] **RP-1738** — Surface mixed receipt holds in role queues and record specialist follow-up against the current evidence.
- [ ] **RP-1738** — Record the dated reply from the receiving team, verify the resulting corrections and expose the history for reporting.
- [x] **RP-1790** — Guide Pricing through the allowance discrepancy using the recorded comparison and the fee schedule.
- [x] **RP-1737** — Compare dated written balances with the service period and verified provision. Keep the claim held through Pricing review.
- [x] **RP-1738** — Separate link, add, correction, clarification and withdrawal. Show the next evidence action and owner in the review queue.
- [x] **RP-1738** — Validate incoming supporting evidence against the open request and original claim revision. Keep policy disposition gated.
- [x] **E2.59g** — Collect and verify a dated rule in the claim and stop repeated external requests.
- [x] **E2.59f** — Replace outcome selection with dated evidence and group the roster and notes disclosures.
- [x] **E2.59e** — Keep the roster action accessible after an assisted specialist finding and during optional edits.
- [x] **E2.59d** — Connect synthetic roster comparisons to the assigned Benefits specialist and claim audit.
- [x] **E2.59c** — Validate retrieval, repeat suppression and recommendation citations with synthetic adapters.
- [x] **E2.59b** — Check the claims reference and handoff links.
- [x] **E2.59a** — Verify PR and full check selection against the failure history.
- [x] **E2.59** — Verify provider handoff and separate fictional model tests.
- [x] **E2.58** — Map missing scenarios and exercise manual and assisted plan evidence handoffs.
- [x] **E2.57a** — Align the three claim disclosure headers and verify mobile touch targets.
- [x] **E2.57** — Implement and test standardized findings and process feedback.
- [x] **E2.56a** — Verify archived 835 and technical pricing recovery in the PR workflow.
- [x] **E2.56** — Guide manual exception, payment and remittance work by assigned team.
- [x] **E2.55** — Verify the zero-payment journey across roles with guidance disabled.
- [x] **E2.54b** — Separate policy review, schedule correction and pending evidence.
- [x] **E2.54a** — Keep only resolution and manual follow-up in the Pricing decision.
- [x] **E2.54** — Guide review before showing suggestions and preserve the decision record.
- [x] **E2.53** — Require explicit confirmation on specialist returns and verify the audit report.
- [x] **E2.52** — Verify the exception link and a single confirmed return with its follow-up note.
- [x] **E2.51** — Verify checkbox alignment and action spacing on desktop and mobile.
- [x] **E2.50** — Align exception team filters and next actions with the review queue.
- [x] **B2.61** — Use the same field explorer in Demo for billed and remitted amounts and trace links.
- [x] **B2.60** — Check held claims through signed employee, staff audit and workspace switching paths after the CI failure.
- [x] **B2.59** — Reproduce the overdue 835 failure and verify held bank confirmations without another submission.
- [x] **B2.58** — Verify source checks for simulated bank authorization, initiation, returns and Finance review.
- [x] **B2.57** — Check reservation groups for changed member evidence and test restore diagnostics.
- [x] **B2.56** — Check both receipts before exposing a duplicate link or accepting a separate encounter.
- [x] **B2.55** — Verify receipt size and replay provenance for both sides of a prior claim comparison.
- [x] **B2.54** — Retain receipt links while withholding unverified service details and employer attribution.
- [x] **B2.53** — Flag disagreement with original 837 evidence in Operations and suppress financial actions and unverified reporting.
- [x] **B2.52** — Reject balanced changes to the original 837 before human approval, reservation, bank and 835 operations using the verified synthetic source.
- [x] **B2.51** — Open original line evidence from the reviewer and Demo cards, show field-level differences and keep action panels in place.
- [x] **B2.50** — Open the exact 837 LX segment from each service in File intake and Demo, verify claim boundaries and explain the source of accompanying service details.
- [x] **B2.49** — Check the receipt and patient in one snapshot, distinguish verified source fields from conflicting records and withhold patient history on mismatch.
- [x] **B2.48** — Surface identity findings in Operations, withhold suspect receipts and open the X12 field explorer from claim evidence and File intake.
- [x] **B2.47** — Explain registry, member, payer, receipt and archive verification failures on the held claim without revealing unverified IDs.
- [x] **B2.46** — Compare generated provider, subscriber and patient identifiers before showing linked 835 service evidence.
- [x] **B2.45** — Validate 837P and 837I service units, dates and totals and link discrepancies to their source fields.
- [x] **B2.44** — Restore interrupted 999 and 277CA deliveries and block contradictory publication evidence before retry.
- [x] **B2.43** — Compare restored 835 reviews with separate backup evidence before and after worker restart.
- [x] **B2.42** — Verify restored review links, audit attribution, held payments and worklist routing. Detect missing service review records.
- [x] **B2.41** — Distinguish unreviewed and correction-pending 835 services in Operations and all-runs worklist. Recheck concurrent local reads.
- [x] **B2.40** — Let Operations record a service discrepancy review against current evidence and preserve the hold and audit history.
- [x] **B2.39** — Report service positions and failed checks on withheld 835s and link to verified Operations receipts.
- [x] **B2.38** — Show claim totals and line counts and test offsetting service discrepancies and suppressed evidence.
- [x] **B2.37** — Add direct Settings links and show submitted, approved and remitted amounts per verified service.
- [x] **B2.36** — Block stale 835 links and compare submitted, approved and remitted service lines in Operations.
- [x] **B2.35** — Expose the exact 837 and 835 source fields used in batch and single claim comparisons.
- [x] **B2.34** — Compare a multi-claim 835 with generated 837P and 837I sources, including zero payments and repeated references.
- [x] **B2.33** — Expose selectable segments, elements and components with translated values and profile mapping.
- [x] **B2.32** — Verify generated professional and institutional pairs by claim, service line, adjustments and payment totals.
- [x] **B2.31** — Exercise both directions against fixed synthetic envelopes and show missing and conflicting identifiers in Settings.
- [x] **B2.30** — Draft the companion guide and build versioned exchange settings with separate test and production plans.
- [x] **B2.29** — Show verified receipt events, timestamps, linked originals and specific reasons for withholding a response.
- [x] **B2.28** — Show a read-only simulated intake response from verified registration, duplicate and conflict evidence.
- [x] **B2.27** — Stage four fixed 837 examples through a sandbox-only request, poll for recorded evidence and prevent overwrite.
- [x] **B2.26** — Compare generated 837 control and claim references using verified receipt links.
- [x] **B2.25** — Register generated 837 files from verified local receipts and resume interrupted pickup without the original drop.
- [x] **B2.24** — Recheck test control links, audit events and 837 routes from restored archives before worker startup.
- [x] **B2.23** — Show the original receipt, conflict reason and comparison in File intake.
- [x] **B2.22** — Check archived 837 controls atomically across concurrent workers and retries.
- [x] **B2.21** — Test same-size 837 replacement and interrupted archive routing through a worker restart.
- [x] **B2.20** — Validate sender, receiver, direction and transaction controls against a supplied route before handing an archive to a mapper.
- [x] **E2.49** — Route outstanding reassessments to the reviewer queue and open changed evidence directly.
- [x] **E2.48** — Verify both signed findings and their link before and after restoring the synthetic backup.
- [x] **E2.47** — Show status changes and record an audited reassessment of a historical comparison without clearing the hold.
- [x] **E2.46** — Identify disputed comparisons in the queue and verify Operations routing and recovery.
- [x] **E2.45** — Verify signed prior comparisons before and after restoring the synthetic recovery handoff.
- [x] **E2.44** — Verify saved comparisons against both submissions and the reviewer audit record before showing advice.
- [x] **E2.43** — Validate prior patient claims and record a reviewer comparison without changing payment or disposition.
- [x] **B2.19** — Bind envelope-only intake to the trusted batch and scenario and test substitutions before claim creation.
- [x] **E2.42** — Group exception evidence and validate searchable replay choices against available versions.
- [x] **B2.18** — Verify generated ISA metadata, paired controls and scalar claim references across single and mixed receipts.
- [x] **B2.17** — Reject lossy JSON number tokens and test single and mixed receipts through archive replay.
- [x] **G2.14** — Route posting conflicts to Finance, display the reason on the queue and verify recovery.
- [x] **G2.13** — Remove blocked payment actions and stale funding proposals. Link reviewers to the affected run and test recovery.
- [x] **G2.12** — Verify registered and daily reports against ledger evidence before export and test filtered comparisons.
- [x] **G2.11** — Test 835 preflight, transactional publication and retry against disputed run postings.
- [x] **G2.10** — Check locked run postings before simulated financial changes and verify independent run isolation.
- [x] **G2.9** — Compare per-run ledger balances to claim history and show the affected postings in Finance. Verify mobile holds, recovery and isolation.
- [x] **G2.8** — Compare ledger entries and balances to hand-calculated amounts during duplicate requests, simultaneous reservations, settlement and reversal.
- [x] **F3.18** — Inventory the verification evidence and provide a packet-specific review record for unresolved partner checks.
- [x] **F3.17** — Link pending and rejected replies, returns and reservation disputes to scoped evidence and verify independent handoffs.
- [x] **F3.16** — Show grouped reservation membership and verify each claim retains its own 835 response and Finance status.
- [x] **F3.15** — Restore pending and confirmed replies after a return. Verify unpaid balances, matching receipts, idempotent decisions and no external effects.
- [x] **F3.14** — Exercise signed confirmation of archived 999 and TA1 replies after a full return. Keep both review tasks visible without reopening payment.
- [x] **F3.13** — Keep bank returns and rejected 835 reviews visible to both teams, show each outcome independently and verify that reviews never trigger payment or resubmission.
- [x] **F3.12** — Show the observed 837, pricing, settlement and 835 amounts beside fixed expectations for both sample types. Flag missing and conflicting evidence without inferring partner acceptance.
- [x] **H2.61** — Preserve a specialist draft after a failed save within the same review and clear it when another specialist takes over.
- [x] **H2.60** — Hide suspended claim views until access is verified and preserve work only for the same session.
- [x] **H2.59** — Bind evidence reads to the displayed workspace and recheck access before opening received files or saving report downloads. Test late mobile handoffs.
- [x] **H2.58** — Bind pending browser decisions to the displayed workspace and require a fresh decision after access changes. Verify mobile recovery and audit attribution.
- [x] **H2.57** — Recheck the original session before dispatching synthetic actions and prove delayed requests cannot apply after sign-out or role changes. Require an explicit save after reconnecting for employer and reference drafts.
- [x] **H2.56** — Recheck session, employee, workspace and role after delayed reporting, registry, audit and claim reads. Verify revocation and recovery.
- [x] **H2.55** — Pause daily totals and registered comparisons and exports on disputed approved claim evidence. Verify recovery and scope isolation.
- [x] **G1.27** — Withhold proposals on failed intake, identity, reference or financial checks and verify recovery with isolated fixtures.
- [x] **H2.54** — Preserve the existing timeline ID, record all commits by Denver day and verify both pages.
- [x] **C2.27** — Use verified mixed receipt projections for failed and successful specialist checks. Verify claim isolation and mobile controls.
- [x] **H2.53** — Publish the Claims timeline in Integration and prepare issue-specific work notes with sign-off gaps.
- [x] **E2.41** — Route claims with missing reservation evidence to Finance, explain each hold, and check the filtered queue against payment records.
- [x] **E2.40** — Filter by calendar days since receipt, preserve team and escalation filters on return, and test date boundaries and mobile layouts.
- [x] **H2.52** — Open the assigned specialist form from an unresolved investigation and preserve existing notes. Verify authorization, saved findings and mobile handoff.
- [x] **H2.51** — Report one Operations alert per completed replay conflict. Show the mismatched checks and scoped audit history. Verify recovery and exclude earlier unverified runs.
- [x] **H2.50** — Pin new replay starts to their source receipt, scenario, reference versions and audit actor. Verify substitutions fail before intake and cannot redirect reviewer links.
- [x] **H2.49** — Verify pending and completed replay links, attributed audit and original receipts after restore. Stop processing when replay authorization evidence is missing or inconsistent.
- [x] **H2.48** — Add a versioned Benefits handoff to the synthetic recovery drill, verify team transfers and repeat protection before and after restart, and show the result in Operations.
- [x] **E2.39** — Check current escalation history before drafting or recording the same finding after manual notes and team transfers. Verify new escalations independently.
- [x] **E2.38** — Preview the specialist field in the drawer, explain why assisted work stops and guide the reviewer to the next check without making an automatic update.
- [x] **H2.47** — Distinguish missing posting actors, publication and reply gaps on held remittances and link to scoped Finance and Operations evidence. Test isolated faults and inspect saved records read-only.
- [x] **H2.46** — Measure concurrent queue and payment reads, reduce repeated snapshot work and verify access changes and failures with isolated tests.
- [x] **H2.45** — Show pending 999, TA1, 277CA and 835 deliveries and route overdue reviews by current escalation or technical hold before pagination. Verify transfer and recovery on synthetic claims.
- [x] **H2.44** — Connect job alerts and review queues to the Operations exception, audit and linked local replay. Verify isolation and recovery with a synthetic worker failure.
- [x] **H2.43** — Use the recorded dead-letter time, expose attempt counts and safe failure categories in Engineering alerts, and include job events in the claim audit search.
- [x] **E2.37** — Include recorded replay starts in both claim searches, show the reference versions and preserve role checks, pagination and sibling isolation.
- [x] **E2.36** — Show the matching replay outcome and link to its claim or remaining exception. Keep sibling scenarios separate and enforce exact duplicate replay exclusion on the server.
- [x] **G3.34** — Isolate payment export reads from enrollment lookups, bound recovery of connection failures and verify unresolved evidence and session changes still block downloads.
- [x] **B2.16** — Reject duplicate JSON keys, conflicting companion fields and unsupported envelope fields in generated single and mixed 837s. Verify malformed archives retain receipts without creating claims or patients.
- [x] **G3.33** — Validate sample benchmark cents, show the comparison basis and coverage per site, and bind employer CSV and preview to the selected reporting period.
- [x] **H2.42** — Show pending decisions by review area with responsible parties and required evidence in Operations Tests and the JSON download.
- [x] **G3.32** — Check held register downloads on the refreshed local services and verify Operations and Demo history.
- [x] **G3.31** — Withhold disputed bank totals and full-register downloads while retaining evidence rows, and verify claim audit checks.
- [x] **G3.30** — Check registered employer totals, comparisons and scoped downloads for shared references outside the selected runs.
- [x] **G3.29** — Verify that a shared bank reference blocks every affected daily report even across source and date filters.
- [x] **G2.7** — Compare deployed Finance alerts to the claim and run in Reports, then verify return navigation and signed Finance access.
- [x] **G2.6** — Identify missing approval and reservation actors in Finance alerts and open the matching payment evidence.
- [x] **G2.5** — Compare report filters and posted evidence to the current local overview at phone, tablet and desktop widths.
- [x] **G2.4** — Filter report exceptions by reason and carry the specific evidence check into the claim payment view.
- [x] **H2.40** — Reconcile readiness guidance with local approval recovery, investigation, routing and exchange results.
- [x] **H2.39** — Distinguish verified pending replies from missing, disputed and recorded replies in the pilot handoff for both release timings.
- [x] **H2.38** — Exercise the role, escalation and payment journeys and refresh the web container without changing PostgreSQL, API or worker.
- [x] **H2.37** — Verify interrupted refresh, claim navigation, team filters and access changes without reviving an earlier queue or review note.
- [x] **H2.36** — Refresh local application images, compare paired requests, confirm no data changes and recheck role and mobile flows.
- [x] **H2.35** — Measure queue and alert contention, prevent redundant database work and verify role and evidence isolation.
- [x] **F2.51** — Verify signed mobile navigation from a late reply to evidence and stale review recovery.
- [x] **F2.50** — Distinguish missing and archived replies in alerts and worklists, time the review from receipt and test both transports.
- [x] **F2.49** — Identify missing evidence by reason and verify the same rules on isolated reservations.
- [x] **F2.48** — Refresh the application containers only and compare health, review queue, report and Demo before and after.
- [x] **F2.47** — Match archived reply evidence across independently refreshed views and count outstanding confirmations separately from acknowledged 835s.
- [x] **F2.46** — Show receipt review separately from bank settlement and verify the register before and after confirmation.
- [x] **F2.45** — Withdraw the archive audit after opening a restored reply and confirm stale administrator actions cannot record or settle it.
- [x] **F2.44** — Show the matched receipt and administrator action in place of simulated choices and verify mobile layout.
- [x] **F2.43** — Recover only the matching archived reply from a restored pending 835 and require the administrator acknowledgment gate.
- [x] **F2.42** — Restore a disposable exchange database and archives, challenge missing or substituted response evidence and prove safe recovery.
- [x] **A1.4** — Check the matching Prisma patch set, rebuild, re-audit and verify database, exchange and app behavior.
- [x] **F2.41** — Show claim, receipt and remittance references together and hide disputed evidence on desktop and mobile.
- [x] **F2.40** — Record response receipt IDs with claim events and detect missing or conflicting archived evidence before reconciliation.
- [x] **F2.39** — Run accepted 999, rejected 999 and rejected TA1 replies through both transports with duplicate, conflict and role checks.
- [x] **F2.38** — Bind synthetic replies to the archived original receipt, published 835 digest, document ID and claim trace.
- [x] **B3.13** — Publish mixed samples atomically and verify simultaneous retries keep patient IDs and claim links stable after rollback.
- [x] **B3.12** — Exercise two workers on shared synthetic inputs and prove safe retry after transaction and publication failure.
- [x] **B3.11** — Use the locked pg driver's native pipeline for overlapping Prisma reads and verify rollback and recovery.
- [x] **B3.10** — Verify delayed and corrupt 999 responses leave the 835 pending until a verified retry, with no second payment.
- [x] **B3.9** — Reject partial SFTP listings and verify each read against the synthetic publication digest.
- [x] **B3.8** — Bind local reads to the listed file revision, reject mid-read changes and verify interrupted listings reset stability.
- [x] **E2.35** — Draft a specialist finding, preserve human confirmation and show the next safe action for unresolved claims.
- [x] **B3.7** — Distinguish replays from new receipts and verify repeated deliveries, archive faults and recovery across fresh worker processes.
- [x] **B3.6** — Separate worker failure stages and verify recovery without exposing claim data or masking archive failures.
- [x] **F3.11** — Generate a blank independent comparison worksheet and validate entered amounts against a pinned offline packet without granting approval.
- [x] **F3.10** — Verify the recorded event order and roles for both release settings and expose the timeline on the offline review page.
- [x] **F3.9** — Attach original synthetic 999 and 277CA files to the manual packet and verify receipt, type, acceptance and digest.
- [x] **F3.8** — Validate 837 envelope controls, line references and 835 links in offline packets and show control pairs in the generated review.
- [x] **H2.34** — Replace the role buttons with Filter by Team next to employer groups and verify combined filters.
- [x] **H2.33** — Show role counts under the four status cards and preserve linked queues on desktop and mobile.
- [x] **H2.32** — Diagnose intermittent Operations reads, verify the current reader against saved synthetic runs and exercise refresh recovery on the main queue.
- [x] **F3.7** — Check baseline 837P and 837I evidence against fixed synthetic cases, separate local outcomes from outstanding partner requirements and expose both in Operations and the review packet.
- [x] **F3.6** — Generate and verify a responsive offline review page for both trigger settings with links to all original synthetic documents.
- [x] **F3.5** — Add an offline verifier for the generated manual remittance packet and challenge altered inputs, outputs and manifest references.
- [x] **F2.37** — Validate worker restart against a substituted outbound 835 and altered publication journal, then verify original file identity and acknowledgment recovery.
- [x] **F2.36** — Exercise a bank collision before publication, verify the 835 stays unsent, and retry only the original document after correction.
- [x] **F2.35** — Challenge a saved settlement with a return from another run, verify reconciliation is rejected, then restore evidence and verify exactly one reconciliation.
- [x] **F2.34** — Detect cross-claim bank reference conflicts, show each affected claim and withhold settlement and return controls until records agree.
- [x] **F2.33** — Share the verified run snapshot between settlement review and lookup, withhold inconsistent results and test automatic recovery without posting.
- [x] **F2.32** — Compare claim revisions, return and settlement references, and approval holds across the Operations overview and payment detail before enabling Finance actions.
- [x] **F2.31** — Verify local claim payment evidence on export and suspend statement actions when the run or overview reports disputed approval records.
- [x] **F2.30** — Recheck the complete payment register at export and pause disputed approvals in the register and bank lookup.
- [x] **F2.29** — Separate Finance approval audit alerts and worklist entries from bank history disputes and verify recovery.
- [x] **F2.28** — Distinguish approval audit conflicts from statement discrepancies and guide Finance to claim evidence without exposing employee IDs.
- [x] **F2.27** — Challenge signed 835 publication before release and after worker restart, then verify recovery with the original file and payment.
- [x] **F2.26** — Check employee roles, independent Finance review and audit completeness before reserving or paying and in payment reports.
- [x] **F2.25** — Check approval and reservation evidence, intake publication and 835 history before displaying or exporting daily, registered and comparison totals.
- [x] **F2.24** — Generate daily CSV from a fresh server snapshot and compare it with the visible receipt selection before saving. Block changes to filters, session, bank evidence or totals.
- [x] **F2.23** — Hide cached report and comparison figures and cancel in-flight exports when Operations detects a bank conflict in either selected run.
- [x] **F2.22** — Separate reserved payment holds from disputed bank evidence. Withhold unverified financial totals and check audience screen and export boundaries.
- [x] **F2.21** — Block statement rows referencing unresolved bank authorizations across runs and link directly to the original evidence.
- [x] **F2.20** — Verify a Finance reviewer can search a bank reference across runs, inspect a missing authorization and return to the original claim on mobile.
- [x] **F2.19** — Retain a signed Finance exception if the test bank finds a matching payment without local authorization. Block replay even if the bank later becomes unavailable.
- [x] **F2.18** — Restore an uncertain instruction with a surviving bank record. Verify role checks, lookup only, settlement and exactly one 835 under both release settings.
- [x] **F2.17** — Verify pending, accepted, rejected and reviewed instructions before and after restoring a synthetic handoff and restarting the worker.
- [x] **F2.16** — Record the Finance decision against the exact rejected instruction. Preserve the audit trail, reservation and no-resubmission guard.
- [x] **F2.15** — Separate pending and rejected bank instructions from new payout work and verify rejection audit evidence for Finance.
- [x] **F2.14** — Check reference ownership across bank dispatches, settlements, mismatches and returns under a shared lock. Show outstanding dispatches in Finance lookup.
- [x] **E2.34** — Keep a declined suggestion read-only and show the current alternative or return to queue. Verify separate escalation and reviewer decisions.
- [x] **F2.13** — Require matching audit evidence for bank events and explain missing and conflicting late statement rows before settlement.
- [x] **G1.26** — Restore a verified Demo snapshot into an isolated directory, reject stale decisions and prove that reviewer and Finance gates survive recovery.
- [x] **G1.25** — Compare the persisted Demo journal with a fresh replay and the running queue. Reject drift during verification and support a retained fingerprint.
- [x] **E2.33** — Confirm the proposed WM-10472 review step in the investigation drawer and verify the audit event.
- [x] **G1.24** — Check the role sequence, recorded payee and amount, delivery and settlement for one selected run. Block stale or incomplete evidence.
- [x] **G1.22** — Separate funding, settlement, bank returns and 835 response handoffs. Verify queue filters, wait clocks and cross-run evidence.
- [x] **G1.23** — Verify responsive drawers, confirmation, review check details and browser-cached evidence card ordering.
- [x] **G1.21** — Link the queue to unresolved deliveries, distinguish review from correction and verify per-run evidence and audit on phones and desktop.
- [x] **G1.20** — Place AI and manual actions beside the claim. Show TA1 and 999 rejection evidence, independent settlement and Operations review, with replay and phone tests.
- [x] **F2.12** — Verify the payment register and pilot evidence distinguish reviewed rejections before and after restore.
- [x] **G1.19** — Unify AI, manual, confirmation and follow-up button dimensions and verify phone and desktop layouts.
- [x] **E2.32** — Filter by team and flow stage, surface parallel payment and remittance tasks and show role handoffs on claims. Preserve Demo guidance across restarts.
- [x] **G1.18** — Show automation and role handoffs on each claim, in the queue and throughout activity and audit history.
- [x] **G1.17** — Show WakeMed funding the account, Rezilient administering provider payment, and FinThrive exchanging the 837 and 835 through S3.
- [x] **F2.11** — Compare the original delivery and verified rejection with payment history, show the appropriate investigation and preserve the reconciliation block.
- [x] **E2.31** — Carry claim and run through payment review, display matching evidence and reject mismatched handoffs before showing controls.
- [x] **E2.30** — Match the returned amount and references under the run lock, record the human review and keep the payment unpaid and open for follow-up.
- [x] **E2.29** — Exercise every Demo fixture and local scenario, repair missing or misleading transitions and use explicit action buttons.
- [x] **E2.28** — Reconcile full returns with a Finance decision and retain the original unpaid outcome in audit and payments.
- [x] **E2.27** — Pause decisions after failed reads, avoid queued writes on reconnect and verify recovery without duplicate approvals or payments.
- [x] **E2.26** — Verify competing reviewers, preserve the winning decision and suspend stale actions until the claim refreshes.
- [x] **E2.25** — Capture synthetic reference snapshots for future decisions and mark older entries where only an action was recorded.
- [x] **E2.24** — Show receipt, reopening, review, remediation and financial history with available attribution and links to associated records.
- [x] **E2.23** — Open each Demo hold with relevant evidence and require a specific resolution before resuming the interrupted step.
- [x] **E2.22** — Use a single reviewer action for an escalated receipt and reserve investigation for evidence checks and decisions.
- [x] **E2.21** — Keep manual review inside the selected workspace and present exceptions with reviewer actions and expandable evidence.
- [x] **E2.20** — Show manual or assisted action immediately after the switch, then reviewer-facing evidence cards in both flows.
- [x] **D4.12** — Show submitted services beside recorded pricing and eligibility checks, explain decision tradeoffs and verify gaps.
- [x] **E2.19** — Track open requests and active assignments through transfers, notes and returns without substituting receipt time.
- [x] **E2.18** — Restore the filtered review queue after opening a claim, reloading, or completing an escalation in Operations and Demo.
- [x] **D4.11** — Replace manual next-step guidance with the recommended action when AI is on and keep confirmation separate.
- [x] **H2.31** — Verify the assigned team, confirmed referral, specialist note, evidence and audit records across restore and worker restart.
- [x] **D4.10** — Record verified evidence references with confirmed review actions and distinguish assisted referrals in Demo history.
- [x] **D4.9** — Open a separate AI review panel from a stable claim header and verify geometry across Demo and Local Claims.
- [x] **D4.8** — Recheck the permitted team, action, exact note, current claim and service date evidence before an assisted write.
- [x] **D4.7** — Evaluate synthetic evidence and offer reviewer-controlled recommendations in Local Claims and Demo.
- [x] **G3.28** — Trace disputed statement references to the recorded payment, return or mismatch and original 835 across runs.
- [x] **G3.27** — Verify settlement and return lookup, full-run CSV, exception handling and resizing against the simulated bank.
- [x] **G3.26** — Verify the original payment, returned balance and 835 history through Finance review and a fresh Demo run.
- [x] **F2.10** — Check a synthetic reply against the exact 835 delivery and retain the disputed reference through recovery.
- [x] **G3.25** — Show a bank discrepancy, preserve the reservation and require a corrected confirmation before reconciliation.
- [x] **D2.11** — Compare billed, recorded and hypothetical amounts with member and plan impact in Local Claims and Demo.
- [x] **D5.7** — Check evidence exceptions, decision mismatches and incomplete runs in Operations, Local Claims and the independent Demo.
- [x] **E2.17** — Verify that changed duplicate evidence pauses worklist actions and registered reporting, and confirm recovery after restoration.
- [x] **E2.16** — Verify both synthetic sources under the run lock and show the original submission alongside the flagged encounter in Local Claims and Demo.
- [x] **D2.10** — Compare standard and high deductible examples on the selected claim in Local Claims and Demo, including missing opening evidence.
- [x] **C2.26** — Show a persisted Demo hold, source comparison and separate reviewer approval without changing patient records.
- [x] **H2.30** — Surface missing or mismatched patient links on the affected claim and in Operations alerts, then verify safe recovery.
- [x] **H2.29** — Extend the synthetic handoff, verify restored family and repeat-visit links and show version-specific evidence in Operations.
- [x] **C2.25** — Detect changes between directory and visit pages and require an explicit refresh before presenting shifted records.
- [x] **C2.24** — Page directory matches and claim history on the server, preserving exact claim navigation and family isolation.
- [x] **C2.23** — Limit focused lookups to a single linked patient and verify role, isolation and ambiguity handling.
- [x] **C2.22** — Link authorized claim views to exact registry history and test missing links, repeat visits and narrow layouts.
- [x] **C2.21** — Show separate person and submitted payer evidence in Operations and the full Demo with MPI disconnected.
- [x] **E2.15** — Remove fixed label sizing and verify controls, navigation and patient details at narrow and intermediate window widths.
- [x] **B2.15** — Verify the 835 against the original receipt and patient link and show what each document carries on mobile.
- [x] **C2.20** — Add an Operations patient registry with separate claim history, eligibility links and unlinked MPI status.
- [x] **B2.14** — Verify a synthetic subscriber and dependent in a mixed receipt, with same-file duplicates and separate routing outcomes.
- [x] **B2.13** — Apply intake checks in archived order before routing, isolate duplicate and invalid claims, and show outcomes in receipt detail.
- [x] **B2.12** — Import a known generated original and duplicate through local archive verification, test repeat execution and open both in File intake.
- [x] **B2.11** — Provide checked receipt summaries and individual service lines for mixed files and duplicate deliveries on mobile and desktop.
- [x] **B2.10** — Re-read mixed archives and verify every saved claim and identity link before startup without creating or repairing records.
- [x] **B2.9** — Reuse the existing synthetic person registry for multiple claims and verify links survive replay and rollback.
- [x] **B2.8** — Persist verified claims atomically by receipt, verify exact replay and suppress duplicate receipts without posting jobs.
- [x] **B2.7** — Expose the generated mixed file, hold reasons and resolution comparison in a mobile-friendly Files rehearsal.
- [x] **B2.6** — Verify per-claim routing, role ownership and duplicate suppression from a single archived synthetic file.
- [x] **B2.5** — Verify every group, transaction, claim, line and companion in one archived fixture before returning the batch.
- [x] **G3.24** — Check dispatch authority, reservation, initiation and settlement references together and exercise inconsistent records in isolation.
- [x] **G3.23** — Rehearse signed bank status recovery and manual settlement on mobile.
- [x] **G3.22** — Expose unresolved test-bank dispatches in Finance review and the register.
- [x] **G3.21** — Verify settlement and returns against the test bank before changing the register.
- [x] **G1.16** — Verify uncertain bank outcomes across process restarts and concurrent attempts.
- [x] **G1.15** — Gate bank submission on signed Finance authorization and persist the attempt before dispatch.
- [x] **E1.13** — Prevent one signed employee from preparing and reserving the same payment.
- [x] **E1.12** — Attribute synthetic employee review and payment actions to individual operators.
- [x] **E1.11** — Exercise employee replacement and revocation on mobile with signed sessions.
- [x] **E1.10** — Verify signed synthetic employee credentials and enforce session-specific expiry and workspace isolation.
- [x] **G1.14** — Explain missing approval evidence on reservation alerts.
- [x] **H2.28** — Preserve the alert queue when returning from claim review.
- [x] **H2.27** — Verify filtered alerts across runs and mobile claim navigation.
- [x] **H2.26** — Filter alerts by team before pagination and show next actions in Operations.
- [x] **H1.15** — Verify payment exceptions in the exported handoff.
- [x] **H1.14** — Include recovery checks in the pilot evidence handoff.
- [x] **H2.25** — Verify recovery status refresh, failed checks and access boundaries on mobile.
- [x] **H2.24** — Surface recovery drill status for reviewers in Operations.
- [x] **H2.23** — Verify payment and 835 continuity across a persisted recovery handoff.
- [x] **H2.22** — Verify locally archived member and employer evidence during handoff recovery.
- [x] **C2.19** — Verify employer evidence after backup and restore including dates and transfer links.
- [x] **C2.18** — Verify stored employer history and audit evidence before using registered enrollment.
- [x] **C2.17** — Verify concurrent group onboarding and rejected enrollment changes leave audited history intact.
- [x] **C2.16** — Allow continuous synthetic enrollment across adjacent compatible plan routes.
- [x] **C2.15** — Identify enrollment and route gaps across a selected onboarding period.
- [x] **C2.14** — Check employer onboarding prerequisites for missing route and coverage dates.
- [x] **C2.13** — Flag discrepancies between an explicitly selected route and whole-claim coverage.
- [x] **C2.12** — Verify enrollment changes across group transfers without asserting identity ownership.
- [x] **D2.9** — Show how correcting a synthetic opening balance changes deductible allocation.
- [x] **D2.8** — Rehearse missing opening balances for a single benefit year.
- [x] **D2.7** — Compare simultaneous service ordering in the synthetic benefit lab.
- [x] **D2.6** — Compare member and plan amounts before and after each new event, including replays and benefit-year boundaries.
- [x] **G1.12** — Build a human-confirmed $1 transfer with an offline path, a fixed sandbox destination and independent verification.
- [ ] **RP-1750** Verify hosted sandbox onboarding, signed Stripe events, direct purchase, refund and dispute against the [direct charge diagram](workflows/direct-test.md). Keep claim disbursement evidence independent.
- [ ] **G1.13** — Verify an authorized Stripe Connect sandbox account and transfer reference when provisioned.
- [x] **H2.21** — Verify sandbox volume and recipient failure handling before confirmation.
- [x] **H2.20** — Verify payment authorization recovery on mobile after a lost response.
- [x] **H2.19** — Protect uncertain sandbox transfer attempts across API restarts.
- [x] **H2.18** — Verify restoration of pending and rejected remittance evidence under both timing settings.
- [x] **H2.17** — Verify pilot evidence after restoration of a reconciled or returned payment.
- [x] **H1.13** — Run synthetic regression checks against the pilot evidence and record release dependencies.
- [x] **H1.12** — Verify the cross-phase synthetic pilot acceptance matrix and remaining evidence gaps.
- [x] **G3.20** — Verify service-period filters and ledger reconciliation for registered employer payments.
- [x] **G3.19** — Add scoped site CSVs and side-by-side site comparisons to registered payments.
- [x] **G3.18** — Verify employer report attribution for multiple plan and system combinations.
- [x] **G3.17** — Verify narrow phone layouts for detailed carrier and employer reports.
- [x] **G3.16** — Test employer and carrier report permissions across mobile session changes.
- [x] **G3.15** — Verify employee session expiry and recovery on mobile.
- [x] **G3.14** — Verify registered payment report scope across employee role changes.
- [x] **G3.13** — Prevent stale CSV downloads when payment or enrollment totals change.
- [x] **G3.12** — Make employer reports and payment review usable on narrow phones.
- [x] **G3.11** — Verify employer report exceptions and recovery across historical plan changes.
- [x] **G3.10** — Reconcile scoped funding reports and bank evidence for employer groups.
- [x] **G3.9** — Surface bank history conflicts in alerts and the reviewer worklist.
- [x] **G3.8** — Flag incomplete bank evidence in payment review and financial reporting.
- [x] **G3.7** — Verify settlement, return and reconciliation history after recovery.
- [x] **G3.6** — Verify duplicate bank reference handling across payments and statement imports.
- [x] **G3.5** — Distinguish disputed remittance evidence from confirmed reconciliation in the payment register and export.
- [x] **A2.4** — Ensure newly queued claims are immediately eligible at database timestamp precision.
- [x] **F2.9** — Include inconsistent remittance responses in alerts and reviewer worklist.
- [x] **F2.8** — Verify response correlation and expose follow-up for pending or disputed 835 replies.
- [x] **F2.7** — Show acknowledgment delivery evidence and recovery steps per document in claim history.
- [x] **F2.6** — Surface acknowledgment mismatches in worklist and explain recovery.
- [x] **F2.5** — Verify published local acknowledgment evidence before approval and payment.
- [x] **F2.4** — Check local acknowledgment payloads and receipt correlation before release.
- [x] **H2.16** — Verify local publication audit entries against document state.
- [x] **H2.15** — Reconcile local outbound artifacts against the publication journal on restore.
- [x] **H2.14** — Recheck local archive evidence before outbound publication.
- [x] **H2.13** — Check archive hashes before restarting local processing.
- [x] **H2.12** — Verify reference integrity after synthetic backup restoration.
- [x] **H2.11** — Alert on changes to saved schedules, references and roster snapshots.
- [x] **E2.14** — Show reference failures directly in review and prevent invalid actions.
- [x] **E2.13** — Flag reference integrity exceptions in the local worklist.
- [x] **E2.12** — Show action-specific verification failures in claim review and payments.
- [x] **C2.11** — Verify pinned eligibility inputs before pricing and claim decisions.
- [x] **C1.13** — Verify schedule provenance before approval and release.
- [x] **C1.12** — Show saved-version differences against recorded worker pricing.
- [x] **C1.11** — Reconcile draft pricing with the worker on a saved synthetic version.
- [x] **C1.10** — Preview the effect of a synthetic draft on line pricing and holds.
- [x] **C1.9** — Compare draft and source periods against run dates before sign-off.
- [x] **C1.8** — Check signed schedule coverage across claim service dates without activating rates.
- [x] **D3.6** — Test all documented hold paths with independent synthetic scenarios.
- [x] **D3.5** — Verify role suggestions and ownership against escalations.
- [x] **D3.4** — Check reviewer-facing explanations against the hold inventory.
- [x] **D4.6** — Enforce bounded synthetic Codex guide generation and safe failure logging.
- [x] **H2.10** — Keep fresh outbound deliveries and retries progressing through a failure backlog.
- [x] **G1.11** — Exercise mismatched group traces and payment recovery after restore.
- [x] **G1.10** — Expose reservation mismatches in worklist and alerts.
- [x] **G1.9** — Show group reconciliation and receipt links in Payments.
- [x] **G1.8** — Check grouped reservation membership and shared trace consistency.
- [x] **G1.7** — Verify distinct recorded actors before and after reservation.
- [x] **G1.6** — Compare combined demand with separate synthetic balances by employer and account.
- [x] **G1.5** — Review mixed employer funding boundaries using synthetic routing only.
- [x] **H1.11** — Reject inconsistent employer report totals and duplicate rows.
- [x] **H1.10** — Compare group and unresolved totals across local runs without double counting repeated cohorts.
- [x] **H1.9** — Verify registered approvals and add scoped financial downloads with benchmark limits.
- [x] **H1.8** — Check report API and export scope by audience, period and group.
- [x] **E2.11** — Show dated group matches and unresolved coverage in the internal review queue and local claims.
- [x] **H2.9** — Avoid scanning historical synthetic files and rerun both browser suites.
- [x] **D5.6** — Verify the approval outbox, rollback, replay and recovery after restore.
- [x] **F3.4** — Prepare synthetic professional and institutional manual remittance evidence.
- [x] **E1.9** — Prepare a role-restricted synthetic line override proposal with a reason and balance checks. Keep unapproved rules outside active pricing.
- [x] **H2.8** — Distinguish safe failure stages for archive and worker interruptions and verify recovery.
- [x] **H2.7** — Verify local readiness and map acceptance dependencies to remaining work.
- [x] **H2.6** — Identify concurrent transaction reads, verify isolated exchanges and rehearse restore.
- [x] **D2.5** — Test synthetic plan differences, family balances, replay, reversals, rollover and late claims outside active pricing.
- [x] **C1.7** — Compare proposed workbook versions and test expected synthetic results without activation.
- [x] **C1.6** — Simulate proposed schedule matches privately and explain unmatched or unsupported methods without activating rates.
- [x] **C2.10** — Compare saved employer routes with selected intake records using explicit simulation inputs.
- [x] **C2.8** — Build synthetic group onboarding and enrollment history with role checks and an audit trail. Keep identity ownership deferred.
- [ ] **C2.9** — Confirm authoritative partner field mappings and ownership before real routing activation.
- [x] **C2.7** — Document input sources and compare proposed routes with baseline synthetic intake in Operations.
- [x] **C2.6** — Build synthetic identity and mixed-group fixtures for ID-01–04 and GR-01–03. Keep C2.5 ownership open.
- [ ] **D2.4** — Exercise plan design and accumulator cases PL-01–02 against approved examples once responsibility is confirmed.
- [x] **E1.7** — Verify simulated employee identity mappings and fail-closed role handling before external sign-in.
- [x] **E1.8** — Verify pending review and payment commands after revocation and role changes.
- [x] **D5.5** — Compare deterministic review readiness against recorded synthetic decisions while leaving automatic finalization off.
- [x] **H1.7** — Check report attribution against registered group history and recorded synthetic payments.
- [x] **H1.6** — Verify employer reporting, scoped carrier exports and Yuzu visibility using RP-01–03 and YZ-01. [Scenario matrix](EMPLOYER_SCENARIOS.md).
- [x] **H1.5** — Map identity, multi-system routing, benefits and reporting cases to synthetic acceptance criteria.
- [x] **D4.5** — Regenerate and verify the synthetic investigation guides using Codex CLI.
- [x] **D4.4** — Enable advisory investigation for generated claim issues with an off switch.
- [x] **D5.4** — Document synthetic behavior, production decisions and human checkpoints.
- [ ] **C2.5** — Deferred by Richard. Decide organization ownership, onboarding, membership history and MPI matching before implementing links. See [open decisions](DECISIONS.md).
- [x] **C2.4** — Link decoded synthetic submissions to reusable claims identities without assigning ownership.
- [x] **C1.5** — Stage both workbooks privately and verify source rows, unmatched rules and activation gates.
- [x] **H1.4** — Add operational reporting, audit review and end-to-end regression evidence.
- [x] **G3.4** — Extend payment reconciliation and exception recovery controls.
- [x] **C1.4** — Build fee schedule and eligibility administration with version comparisons.
- [x] **E2.10** — Build a role queue with aging and audited reassignment.
- [x] **H2.4** — Add scheduled synthetic intake controls, worker health and retry monitoring.
- [x] **E2.9** — Test connector settings with isolated adapters and show diagnostic results.
- [x] **E1.6** — Build a synthetic employee session UI with role enforcement, sign-out and expiry.
- [x] **E1.5** — Map employee access and connectors, restrict specialist returns and verify partner drop and pickup isolation.
- [x] **E1.4** — Verify short-lived operator sessions, revocation and role separation across the exchange.
- [x] **B3.5** — Exercise inbound and outbound SFTP with ephemeral client keys and a pinned server key.
- [x] **G1.4** — Verify simulated funding, submission, uncertain results, settlement and returns.
- [x] **B3.4** — Exercise API intake and F2 publication with generated data and isolated services.
- [x] **E2.7** — Connect the landing queue and activity to Operations and present the [local claim flow](LOCAL_RUNS.md) independently of Demo.
- [x] **E2.8** — Show the escalation request and specialist response in Operations. Start Demo in Review queue and open the walkthrough from each claim.

- [x] **E2.6** — Add reviewer labels and configure ten offline connection routes. Track [SFTP, API, archive and ACH connector work](INTEGRATIONS.md) under A2/E1, B3/F2, G1–G3 and H1/H2. Live activation requires approved endpoints and credentials.

- [x] **E2.5** — Add [Operations](OPERATIONS_WORKSPACE.md) with dashboard, cross-run search, file evidence, exception replay, payment groups and returns, run permissions, baseline tests and settings. Synthetic checks cover E1/E2, G1–G3 and H1–H2. The original human approvals remain open.

[Local claims](LOCAL_RUNS.md) exercises A2 receipt and state persistence, B5 accepted-only jobs, synthetic whole-unit pricing, D5 manual review, E1/E2 local actions, F2 JSON publication and a G1–G3 simulated payout. H1.1 has local coverage for all 14 cases. Independent reference prices, licensed mappings and human approvals remain outstanding.

## Demo milestone outside production gates

- [x] **DEMO-03** — Review synthetic 837 and 835 documents without changing claim state.

- [x] **DEMO-02** — Restore the review landing page and move File intake under Demo.

- [x] **DEMO-01** — Implement the [interactive 837 to reconciliation walkthrough](REVIEW_PREVIEW.md), including holds, synthetic payout, 835 and 999. Awaiting Richard’s review. Local integration is tracked separately.

## Target windows

| Window | Planned scope |
| --- | --- |
| Dec 16–23, 2026 | A1, A2 start, F3 manual 835, companion guide draft, C1 structure start |
| Dec 24, 2026–Jan 18, 2027 | B1–B5, C1–C2, D1–D2, D5 and F1–F2 happy path |
| Jan 19–Feb 14, 2027 | Seven-patient WakeMed testing (initial claims Jan 19–21; weeks of Jan 18 and 25), D3–D4, E1–E2, exceptions and G1 start |
| Feb 15–Mar 1, 2027 | G1–G3, H1–H2, employee pilot and go-live decision |

F3 is an early milestone despite its Phase F label. After authorization, proposed first item is A1.1; A2/C1 preparation and F3 follow readiness. D5’s early happy path must use review-all mode until D3/D4 and all gates are satisfied. No missing rates, guides or partner IDs may be invented to meet a date.

## Cross-phase prerequisites and deliverables

- [ ] X1: Supply licensed 5010 implementation guides/code lists and approved synthetic 837P, 837I and 835 samples (blocks guide-dependent B/F work).
- [ ] X2: Confirm S3 layout, naming, Object Lock and retention with infrastructure; provision externally owned resources (B3/F2/H2).
- [ ] X3: Supply signed schedule or structured proposed copy for flagged test use only (C1/D2/F3).
- [ ] X4: Confirm FinThrive submitter ID, ISA05 qualifier and payer ID; draft, review and publish Rezilient companion guide (B4/B5/F2/F3).
- [ ] X5: Name EDI/backend, pricing/data, frontend and QA owners; confirm technical lead capacity before dates are committed.
- [ ] X6: Obtain BAA/retention and PHI-control decisions; keep AI off and development synthetic pending approval (D4/H2).
- [ ] X7: Resolve source ambiguities Q1–Q4 and record the approved contract for affected work.

[External inputs by owner](STATUS.md#external-inputs) identify what stops each remaining production package. A blocked package can have verified local components. Review status does not grant production acceptance.

## Phase A — Foundations

Status: `blocked` · Estimate: 15 person-days · Gate: A1 reproducible build/local environment; A2 isolated-database reliability evidence. Proposed internal gate, not a separate source acceptance gate.

### A1 — Repo, CI, tooling, docker-compose, local adapter

Status: `awaiting_review` · Estimate: 7 days · Class: Y · Owner: Codex (AI), Richard (review)

Prerequisites: User authorization recorded; Node 24.22.1 / npm 11.19.0 verified locally. Source: §§3–5, 14.

- [x] **A1.1** — Validate runtime pins; configure npm workspaces, strict ESM TypeScript and build/test commands.
- [x] **A1.2** — Add non-root Docker, local PostgreSQL and synthetic-only folder configuration.
- [x] **A1.3** — Implement the local-folder adapter and CI; demonstrate reproducible local build and focused checks. [Detached preview](LOCAL_DEVELOPMENT.md) verified with Chromium.

Acceptance evidence: [A1 build/test/container evidence](A1_FOUNDATIONS_EVIDENCE.md). Local build, 8 tests, browser check and hosted CI passed. [PR #1](https://github.com/Rezilient-Health/rez-claims/pull/1) merged. Package acceptance remains open.

### A2 — DB foundation, job queue, dead letters, audit, control sequences

Status: `awaiting_review` · Estimate: 8 days · Class: P · Owner: Codex (AI), human review pending

The [local worker and receipt API](LOCAL_DEVELOPMENT.md) use the first A2.1 migration. Concurrent receipt replay and audit writes passed against isolated PostgreSQL. Queue primitives and transactional control allocation passed isolated PostgreSQL tests. Q1/Q3 are resolved for [synthetic runs](LOCAL_RUNS.md). Source: §§6, 8, 13–14.

- [ ] **A2.1** — Model core tables and reviewed forward migrations, idempotency keys and status history.
- [x] **A2.2** — Implement SKIP LOCKED queue, retry/backoff, stale-lock recovery, dead letters and transactional control sequences.
- [x] **A2.3** — Prove constraints, concurrent claims, rollback, retries and audit writes against isolated PostgreSQL.

Acceptance evidence: Isolated concurrency, rollback, recovery and dead-letter tests passed. Local schema, acceptance transaction and replay verified. Production migration review remains open.

## Phase B — 837 intake and acknowledgments

Status: `blocked` · Estimate: 25 person-days · Gate: Gate B/C: parse all fixtures, return 999 and 277CA, and hold a versioned, dated fee schedule.

### B1 — x12 core: tokenizer, envelope, control checks

Status: `blocked` · Estimate: 4 days · Class: Y · Owner: Codex (AI), human review pending

Prerequisites: A1; licensed guides and synthetic samples. Source: §7.

- [x] **B1.1** — Derive separators from fixed-width ISA and tokenize without hardcoded delimiters.
- [ ] **B1.2** — Validate envelopes, counts, control pairs and supported versions from licensed guides.
- [x] **B1.3** — Verify valid, malformed, alternate-delimiter and reused-control scenarios.

Acceptance evidence: Structural tests passed against abstract fixtures. Version allowlist has no default. B1.2 guide verification pending.

### B2 — 837P/I parsers and canonical mapping

Status: `blocked` · Estimate: 8 days · Class: Y · Owner: Codex (AI), human review pending

Prerequisites: B1; canonical contracts. Source: §§6–8.

- [x] **B2.1** — Define canonical Zod claim contracts and source provenance.
- [ ] **B2.2** — Map professional and institutional parties, lines, codes, units, dates and bill types.
- [ ] **B2.3** — Golden-test both formats against synthetic samples and reject unsupported input.

- [x] **B2.4** — Bind the fixture mapping to the archived bytes, transaction type, service line positions and cents, and reject unsupported batches before posting.

Acceptance evidence: Professional and institutional contract tests and synthetic archive checks passed. Partner loop mappings and golden comparisons pending guides and samples.

### B3 — S3 intake, archive, receipts, stable-file detection

Status: `blocked` · Estimate: 5 days · Class: Y · Owner: Codex (AI), human review pending

Local B3.1–B3.3 coverage includes stable-file polling, archive verification, retry and duplicate receipts. S3 integration still needs decision 9 and infrastructure resources. Source: §§3, 8, 13.

- [ ] **B3.1** — Implement all-object polling, stable-file checks and durable receipts with read-only inbound access.
- [ ] **B3.2** — Copy original bytes to immutable archive and verify SHA-256 before parsing.
- [ ] **B3.3** — Prove repeated delivery, duplicate-content receipts, archive failure and restart safety.

Acceptance evidence: [Isolated S3 round trip](S3_READINESS.md) passed for generated files only. Runtime permissions, separate archive, Object Lock and partner directories remain blocked.

### B4 — 999, TA1 generation and X12 validation

Status: `blocked` · Estimate: 4 days · Class: Y · Owner: unassigned

Prerequisites: B1, B3; decisions 5/9; guides. Source: §§7–8.

- [ ] **B4.1** — Implement guide-backed 999/TA1 builders and environment-usage validation.
- [ ] **B4.2** — Correlate outbound acknowledgments and quarantine invalid interchanges/transactions.
- [ ] **B4.3** — Golden-test acknowledgment outcomes, control numbers and segment counts.

Local evidence includes the [acknowledgment drill](../scripts/acknowledgment-drill.mjs) and [response controls](../scripts/synthetic-exchange.test.mjs). Licensed generation rules, matched partner examples and named acceptance remain open.

### B5 — Intake edits, duplicate check, 277CA

Status: `blocked` · Estimate: 4 days · Class: P · Owner: Codex (AI), human review pending

Prerequisites: A2, B2, B4; Q1 resolved; guides. Source: §§7–8.

- [x] **B5.1** — Validate required fields, payer, NPI check digit, totals, dates, CI indicator and claim types.
- [ ] **B5.2** — Reject exact duplicates; flag potential duplicates; build guide-backed 277CA.
- [x] **B5.3** — Prove only intake-accepted claims reach pricing and retries preserve claim/job identity.

Acceptance evidence: Canonical tests passed with configured synthetic payer, charge checks and [CMS NPI check digit](https://www.cms.gov/regulations-and-guidance/administrative-simplification/nationalprovidentstand/downloads/npicheckdigit.pdf). The local batch test preserves claim, job and receipt identity across replay. B5.2 still requires guide-backed responses.

## Phase C — Reference data

Status: `awaiting_review` · Estimate: 15 person-days · Gate: Gate B/C shared with Phase B; source provenance and approved schedule controls retained.

### C1 — Fee schedule model, loader, versioning

[Local evidence](LOCAL_EVIDENCE.md) · Preview and pin synthetic roster and fee schedule versions.

Status: `awaiting_review` · Estimate: 7 days · Class: P · Owner: Codex (AI), human review pending

Prerequisites: A2; working schedule; decision 2 for production. Source: §§6, 9.

- [x] **C1.1** — Model dated schedule versions, ranges, modifiers, setting and pricing basis.
- [x] **C1.2** — Load structured schedules with provenance, validation and explicit signed/proposed state.
- [ ] **C1.3** — Verify effective dating and production exclusion of proposed rates; obtain human rate sign-off.

Acceptance evidence: Schedule migration and isolated PostgreSQL tests passed. Proposed import only. C1.3 human rate sign-off remains open.

### C2 — Roster, employer and provider loaders

Status: `awaiting_review` · Estimate: 8 days · Class: Y · Owner: Codex (AI), human review pending

Prerequisites: A2; decision 7; source owners. Source: §§2, 6, 16.

- [x] **C2.1** — Define validated CSV snapshots and external member/employer/provider IDs.
- [x] **C2.2** — Load dated eligibility, engagement, Raleigh status, active employers and provider lists.
- [x] **C2.3** — Test replay, rejected rows and source snapshot provenance with synthetic data.

Acceptance evidence: Synthetic CSV bundle and isolated database replay tests passed. Confirm live source format, fields and overlap rules with roster owners.

## Phase D — Pricing and decisions

Status: `blocked` · Estimate: 36 person-days · Gate: Gate D/E: independent price comparison matches to the cent; held claims reach the review UI with evidence.

### D1 — Eligibility and provider checks

Status: `awaiting_review` · Estimate: 6 days · Class: P · Owner: Codex (AI), human review pending

Prerequisites: B5, C2. Source: §§2, 8.

- [x] **D1.1** — Check engagement, Raleigh and employer eligibility on service dates.
- [x] **D1.2** — Validate billing NPI against effective provider lists and retain evidence.
- [x] **D1.3** — Verify missing member, ineligible date and unknown provider produce review holds.

Acceptance evidence: Local eligibility policy tested. B5 synthetic integration passed. Production source verification pending.

### D2 — Pricing engine with range resolution

Status: `blocked` · Estimate: 10 days · Class: P · Owner: Codex (AI), human review pending

Prerequisites: C1, B2; decisions 2–4; Q4. Source: §9.

- [ ] **D2.1** — Implement signed effective schedule selection and exact/narrowest-range candidate resolution.
- [ ] **D2.2** — Implement approved deterministic cents/basis-point pricing and lesser-of handling.
- [ ] **D2.3** — Compare independent expected prices to the cent; verify ambiguous/missing codes and disabled inpatient methods hold.

Acceptance evidence: Local-only fixture rates support exact matches, numeric suffix ranges and basis points. Signed schedule, independent QA and Q4 remain open.

### D3 — Exception checks, disposition, adjustments

Status: `blocked` · Estimate: 8 days · Class: P · Owner: Codex (AI), human review pending

Prerequisites: D1, D2; approved denial list; Q4. Source: §§8–9, 12.

- [ ] **D3.1** — Implement all documented hold reasons and potential duplicate review.
- [ ] **D3.2** — Apply approved disposition and CO-45 rules; keep PR disabled absent approved cost-sharing.
- [ ] **D3.3** — Verify no automatic denials and require approved reasons/evidence for reviewer denial.

Acceptance evidence: Local holds, duplicate resolution and denial blocking tested. Approved disposition codes and adjustments remain open.

### D4 — Claude integration, decision log, mode flag

Status: `blocked` · Estimate: 8 days · Class: P · Owner: Codex (AI), human review pending

Prerequisites: D2; decision 8 for live use; model verification. Source: §10.

- [x] **D4.1** — Implement validated candidate mapping, cross-check and reviewer-note boundaries.
- [ ] **D4.2** — Add off/synthetic_only/live modes, timeouts, retries, token/budget controls and safe decision logs.
- [x] **D4.3** — Prove invalid candidate/output and low confidence hold; test minimum input and pilot sampling.

Acceptance evidence: Offline stubs exercise bounded calls, strict minimum input, disagreement and candidate validation, awaited digest-only audit and seeded sampling. Raw output retention, model, BAA and live use need approval.

### D5 — Auto-finalize, result outbox, balancing gate

Status: `blocked` · Estimate: 4 days · Class: P · Owner: Codex (AI), human review pending

Prerequisites: A2, D1, D2; D3/D4 for full acceptance; Q3. Source: §§6, 10, 12.

- [ ] **D5.1** — Define transactional finalization, state/audit writes and idempotent result outbox.
- [ ] **D5.2** — Enforce rule/balance/high-confidence checks and review-all behavior when AI is off.
- [ ] **D5.3** — Test hold isolation, concurrent retries and line/claim/run invariants; obtain balancing-rule approval.

Acceptance evidence: Manual approval writes one result consumed on reservation. Repricing, balancing, shortfalls and competing commands tested. Automatic finalization and production balancing rules remain gated.

## Phase E — Manual review

Status: `blocked` · Estimate: 10 person-days · Gate: Gate D/E shared with Phase D; backend authorization and reviewer action history verified.

### E1 — Review API

[Local evidence](LOCAL_EVIDENCE.md) · Assign a team, record a note and escalate without clearing holds.

Status: `blocked` · Estimate: 4 days · Class: P · Owner: Codex (AI), human review pending

Prerequisites: A2, D3, D5; decision 11; Q3. Source: §11.

- [ ] **E1.1** — Define review DTOs, filters, evidence detail and internal bearer-JWT role policy.
- [ ] **E1.2** — Implement approve-as-priced, reasoned override, approved denial and duplicate resolution.
- [ ] **E1.3** — Prove backend authorization, concurrent decisions, audit/review history and repricing/balance validation.

Acceptance evidence: Synthetic scoped grants checked under lock. Revocation, competing reviews, duplicate evidence, balances and repricing tested. Real issuer, grants and disposition policy pending.

### E2 — Review UI

[Local evidence](LOCAL_EVIDENCE.md) · Chromium exercises Demo and the local review workflow.

The [synthetic preview](REVIEW_PREVIEW.md) uses the Platform Rezilient wordmark and blue palette and covers queue navigation, sample evidence and local actions. The checklist below tracks production integration with E1 and remains open.

Status: `blocked` · Estimate: 6 days · Class: Y · Owner: Codex (AI), human review pending

Prerequisites: E1. Source: §11.

- [ ] **E2.1** — Build queue filters and detail views for trace, eligibility, AI advice and history.
- [ ] **E2.2** — Implement review actions and role-aware screens using Platform table/list conventions.
- [ ] **E2.3** — Verify held claims reach reviewers with evidence, action errors and safe state refresh.

Acceptance evidence: Local claims includes filters, receipt and pricing evidence, simulated role labels and published remittance details. Real identity and approved disposition rules remain open.

## Phase F — 835 remittance

Status: `blocked` · Estimate: 18 person-days · Gate: Gate F: balanced professional and facility 835 files delivered to outbound and accepted by WakeMed in test.

### F1 — 835 builder and invariants

Status: `blocked` · Estimate: 8 days · Class: P · Owner: Codex (AI), human review pending

Prerequisites: B1, A2, D5; guides; decisions 1/6; Q2/Q3. Source: §§7, 12.

- [ ] **F1.1** — Build guide-backed 835 segments with CLM01 correlation and unique control numbers.
- [ ] **F1.2** — Enforce line, claim, run and segment-count invariants including approved adjustments.
- [ ] **F1.3** — Golden-test professional/facility, denied and confirmed zero-pay cases with independent totals.

Acceptance evidence: Domain and preview balance checks passed including 1,000 generated runs. Approved adjustments and guide-specific cases pending.

### F2 — Delivery to S3, response handler

Status: `blocked` · Estimate: 6 days · Class: Y · Owner: Codex (AI), human review pending

Prerequisites: F1, B3; decisions 1/5/9; Q2. Source: §§12–13.

- [ ] **F2.1** — Implement idempotent test/prod outbound delivery at the explicitly agreed release trigger.
- [ ] **F2.2** — Correlate 999/TA1 responses with control IDs and persist delivery/ack states.
- [ ] **F2.3** — Test retries, missing/mismatched responses and partner acceptance evidence.

Acceptance evidence: Local publication, retries, response targeting and 999 or TA1 rejections tested with both timing options. The [S3 demo](S3_READINESS.md) verified both triggers. Partner permissions, files and production timing remain open.

### F3 — Manual test 835 and facility test cases

Status: `blocked` · Estimate: 4 days · Class: P · Owner: unassigned

Prerequisites: Approved synthetic samples, guides, structured test schedule and partner IDs; A1 tooling. Source: §§7, 14–15.

- [ ] **F3.1** — Inventory source samples and agree independent expected amounts for the manual test.
- [ ] **F3.2** — Prepare reproducible manual test-835 tooling and add the missing facility case.
- [ ] **F3.3** — Validate balance/control counts with human review and record FinThrive/WakeMed test feedback.

Acceptance evidence: [Manual review guide](REMITTANCE_REVIEW.md) and `scripts/remittance-packet.mjs` cover generated professional and facility samples under both release settings. `scripts/pilot-evidence.mjs` checks the amounts and failures shown in Operations. The [feedback sheet](REMITTANCE_REVIEW.md#record-review-feedback-offline) tracks open reviews against a saved manifest. Approved source samples, independently agreed amounts, licensed guides and recorded partner feedback remain open.

## Phase G — Payment and reconciliation

Status: `blocked` · Estimate: 21 person-days · Gate: Gate G: approved payment, ledger entries and reconciliation against bank references.

### G1 — Payment runs, funding check, approval

Status: `blocked` · Estimate: 8 days · Class: N · Owner: Codex (AI), human review pending

Prerequisites: D5, F1; decisions 1/11; Q2/Q3; finance owner. Source: §12.

- [ ] **G1.1** — Have finance approve grouping, unique TRN linkage and funding/release rules.
- [ ] **G1.2** — Prepare funding checks, AWAITING_FUNDS behavior and distinct preparer/approver workflow.
- [ ] **G1.3** — Demonstrate manual approval and no unauthorized or partial release; record human acceptance.

Acceptance evidence: Revoked grants, synthetic funding waits, replenishment and one-time reservation tested. Real balance source, grouping and release pending finance review.

### G2 — Ledger and posting rules

Status: `blocked` · Estimate: 7 days · Class: N · Owner: unassigned

Prerequisites: A2, G1; human-approved posting rules. Source: §§6, 12.

- [ ] **G2.1** — Have finance define append-only event postings, derived balances and reversal rules.
- [ ] **G2.2** — Prepare unique posting keys and atomic reservation/initiation/settlement/return recording.
- [ ] **G2.3** — Prove replay cannot double-post and reconcile derived balances with independently approved examples.

Acceptance evidence: [Synthetic ledger drill](LOCAL_EVIDENCE.md#synthetic-ledger) covers rollback, concurrent requests, retry, return, immutable history, restore and upgrade. Production posting rules and independent Finance acceptance remain open.

### G3 — Reconciliation and bank-reference handling

[Local evidence](LOCAL_EVIDENCE.md) · Inspect unpaid balances and export the synthetic payment register.

Status: `blocked` · Estimate: 6 days · Class: P · Owner: Codex (AI), human review pending

Prerequisites: G1, G2; bank process confirmed. Source: §12.

- [ ] **G3.1** — Implement authorized manual bank-reference recording linked to run and TRN.
- [ ] **G3.2** — Reconcile amount and bank-confirmed status; handle returns and discrepancies.
- [ ] **G3.3** — Test duplicate references, mismatches and settlement confirmation with finance.

Acceptance evidence: Local tests cover duplicate and conflicting bank references, a short transfer, correction and both 835 timing choices. Finance must confirm bank data, returns and reconciliation rules.

## Phase H — Production acceptance

Status: `blocked` · Estimate: 20 person-days · Gate: Gate H: WakeMed sign-off, pilot complete, runbook tested and Sam go-live decision.

### H1 — End-to-end WakeMed test support, QA hardening

Status: `blocked` · Estimate: 10 days · Class: P · Owner: Codex (AI), human review pending

Prerequisites: B–G evidence; partner test readiness. Source: §§14, 18.

- [ ] **H1.1** — Run all 14 documented partner scenarios using synthetic data and independent expected prices.
- [x] **H1.2** — Exercise replay, mid-job crash, duplicate delivery, dead letters and recovery.
- [ ] **H1.3** — Record professional/facility remittance acceptance and close release-blocking defects.

Acceptance evidence: [Local and integrated S3 results](LOCAL_EVIDENCE.md) include both timing settings, 131 verified test objects and five simulated reconciliations. Partner sign-off pending.

### H2 — Runbook, monitoring, pilot

[Local evidence](LOCAL_EVIDENCE.md) · Exercise configurable alerts, concurrent operations and isolated recovery.

Status: `awaiting_review` · Estimate: 10 days · Class: P · Owner: Codex (AI), human review pending

Prerequisites: H1; security/infrastructure approvals; named operators. Source: §§13, 18.

- [ ] **H2.1** — Document receipt/ack/aging/funding/reconciliation alerts, recovery and operational ownership.
- [ ] **H2.2** — Exercise runbook and employee pilot with approved access and retention controls.
- [ ] **H2.3** — Record WakeMed sign-off, Alex funding/reconciliation evidence and Sam go-live decision.

Acceptance evidence: [Draft operations runbook](OPERATIONS.md) and local health check exercised. Named operators, alert channels, thresholds and pilot sign-off pending.

## Excluded from launch

No benefit adjudication, accumulators, NCCI/medical necessity, COB, appeals, multiple health systems, 837D, 276/277 inquiries, NACHA generation or member portal. RH App/S7 read-only data integration is Phase 2 design only; it is not one of the 24 launch packages. Revisit scope through an approved decision if patient cost-sharing is required.

## Local delivery sequence after E1.5

The following items extend the synthetic rehearsal. Use the tracked checklist above for active work and verification. Partner acceptance remains separate.

| Item | Deliverable |
| --- | --- |
| E1.6 | Employee session and role simulation |
| E2.9 | Settings connector checks with isolated test data |
| H2.4 | Processing schedule, worker health and retry visibility |
| E2.10 | Role queue, age and escalation handoff |
| C1.4 | Fee schedule and roster administration |
| G3.4 | Payment reconciliation and exception controls |
| H1.4 | Operational reporting, audit and regression checks |
