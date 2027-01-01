# Claims operations

Open [Operations](http://127.0.0.1:4311/operations) for synthetic work. [Demo](http://127.0.0.1:4311/demo) still uses the separate walkthrough history. The default landing page is **Review → Pipeline**. Select a status card to filter the list. Counts reflect the search and state filters. **Review queue** shows work for the selected team and **Activity** shows recent claim events. Demo → File intake shows only the walkthrough submissions.

Use the main header to change workspaces. On narrow screens, open the workspace menu next to Review. **Settings → Show Demo in header** turns the Demo shortcut on or off for this browser. It starts hidden. Direct walkthrough links still work. This preference changes neither permissions nor claim processing.

Open **Settings → Developer tools → Local claims** to manage synthetic runs.

## Reviewing a held claim

For a reviewer hold such as a missing fee schedule entry, choose **Review exception**. When guidance is available, inspect the evidence before confirming the proposed handoff. With guidance disabled, the same button opens the manual review form. **Review options** groups the manual switch and exception records where available. Returning from specialist review keeps the underlying hold until the evidence supports a disposition.

## Approval referrals

Open **Operations → Flagged for Operations** to see unresolved approval audits that Finance has handed off, oldest first. Each row shows the claim, run and referral time. Finance can also open **View Operations queue** from the flagged claim. Viewing the queue does not grant review permissions.

Select the claim as Operations and choose **Locate signed records**. Compare the original actor, revision and time for each missing handoff.

- **Original records located** opens **Prepare verification request**. Choose **Flag for audit administrator** to record the internal handoff. Once the audit administrator confirms correction, recheck the records.
- **Missing or conflicting records** opens **Flag for Operations lead** for a decision on a new review. A draft does not send a message or clear a hold.

Refresh the queue after correction. The referral leaves the queue when the approval audit passes. Separate bank and remittance exceptions still require their own checks.

### Batch reservations

Open **Review batch evidence** to compare the selected claim with the other reservations on the same trace. A mismatch elsewhere in the batch can block a matching claim. Finance can flag an unresolved batch for Operations. Operations can escalate missing records to the lead. A handoff records ownership for this claim revision and leaves the ledger untouched. Once the source is corrected, refresh to verify the entire batch. Keep the audit history and respect any separate approval hold.

## Exchange evidence holds

Integration opens **Resolution paths** for the failed check. Start with the receipt, revision and signed records. For an original 837 mismatch, compare the archive with the parsed claim before requesting a correction. Preserve both versions. Operations investigates internal archive discrepancies.

For **Verify 999 acceptance**, use the outbound 835 reference, publication time, inbound reply, reply time and acceptance event. A 999 sent at intake acknowledges a different transaction. It cannot establish that FinThrive accepted the 835. Keep independent Finance findings open until verified.

Use **Need records from FinThrive** only if the internal review cannot establish the missing evidence. The draft asks for confirmation and preserves the existing transaction. Copying it neither contacts FinThrive nor triggers replay. After receiving evidence, match the original controls and recheck the affected record. Escalate contradictory evidence to the Integration lead.

## Finance payment runs

Open Finance and choose a funded local run. **Payment runs → Select claims** shows approved unpaid items on supported local routes. Compare the obligations and remaining balance, then review the selection. After reservation, **Review release** opens the saved group. Follow any claim link to check payout and remittance evidence. Use [the Finance walkthrough](PAYMENT_REHEARSAL.md#selected-finance-runs) for recovery steps. Stripe payments retain individual controls.

## Employer filters in Review

Review starts with all employer groups available to the current session. Use **Settings → Organization onboarding** to record an optional group name with the group ID when registering a group. The Employers registration form accepts the same field. Only use synthetic names in this workspace.

Pipeline, Review queue and Activity share the selected employer group. The name selector appears when claims have verified named groups. Each option includes its ID so groups with the same name stay separate. Both selectors filter by the same ID. Unnamed groups remain available by ID. Coverage exceptions appear separately in the ID selector. Activity filters the events in the recent feed.

These labels describe enrollment for the service dates. They do not assign identity ownership, determine the payer, change payment routing or expand access. Disputed enrollment history cannot supply a group name.

## Team views

Choose **Team view** to open assigned claims. The number beside a team counts distinct claims with work for that team before search and status filters. A claim can have separate tasks for two teams. Operational alerts have their own count and owner filter. The schedule inbox is separate. A direct link to a run shows that run across teams.

In **Operations → Team queue**, the signed-in team’s total includes its mixed-file holds. Other team counts cover run assignments only. Switching views cannot retrieve another team’s mixed-file work. **Review hold** opens the assigned claim in its original receipt. Run filters apply to the run list only.

Benefits checks missing, conflicting or expired coverage and failed eligibility checks. Operations checks an unavailable roster version. Claims Review confirms the dated system and location. A completed rate comparison leaves the site queue without releasing payment. Specialist requests move with the current handoff. Each claim is counted independently, even when two encounters share a patient or claim reference.

| View | Work shown | Default session |
| --- | --- | --- |
| Integration | Intake and remittance work assigned to the administrator, including file delivery | Select explicitly |
| Operations | Other administrator tasks, exceptions and audit | Administrator |
| Benefits | Eligibility, roster and plan evidence | Benefits |
| Claims Review | Review, holds and specialist findings | Reviewer |
| Finance | Pricing, payments and reconciliation | Pricing or Finance |

Sandbox and observer sessions start with **All teams**. Integration uses existing permissions. Pricing and Finance retain separate action permissions. Switching views changes the list and navigation only. The workspaces share one set of claim records.

| Workspace | Start here |
| --- | --- |
| Operations | Check volume and alerts. Open Exceptions under More tools. |
| Integration | Review transport tasks and payment connection holds. |
| Benefits & Claims | Start with Claims Review or select Benefits for coverage work. Use Plan rules and the permitted patient registry for evidence. |
| Finance | Open Payments, the team queue or Reports. The no-sign-in workspace can only exercise local payments. Team selection cannot authorize Stripe dispatch. |
| Review → Activity | Review recent claim events in chronological order. |
| Review → Pipeline | Search across teams for a claim. Review each current stage, responsible role and next action, then open the claim for its history. Choose Files to inspect inbound receipts, archives and outbound documents. |

**Settings** groups configuration, reference data, employer administration, access and tests. Audit is available there to administrators, observers and sandbox sessions. **More tools** lists other sections. On smaller screens use **Section**. Bookmarks and workspace shortcuts enforce the same permissions.

Open a claim by selecting its row or pressing Enter. Recent activity opens the same review. Back to Claims restores the last search, status and page in that session. Specialist alerts can open exception, replay or payment evidence directly. Return to alerts to resume the same page.

### Track claims across teams

In **Pipeline**, search the run claims and narrow by state. The status buttons count each matching claim once. **Escalated** and **Rejected** have their own counts. **On hold** includes blocked claims and payment or delivery exceptions. **Complete** requires reconciliation with no outstanding work. Approval alone leaves the claim in progress.

Open a row to see the owning role. If Finance and Integration both have work, the claim shows both tasks. Ownership describes responsibility for the next action and does not grant permission to act. For a linked Stripe sandbox claim, Finance and Integration admins can open **Audit trail → Payment setup** below Files and history to review the ten most recent connection events, including role, result and time. The connection history is separate from the payment ledger.

## Verify an original 837

From the Review queue, open **Verify original 837** for the reason, then open the claim and select **Analyze 837**. Select a segment and field to inspect its meaning and submitted value. Compare the service lines with the stored claim. From File intake, select a receipt and use **Analyze 837** to inspect the same source. From an 835, use **Open original 837**.

An unverified source may indicate a missing replay link. Check the run history before concluding that a service changed. Operations owns this review. Financial actions and affected report totals stay paused until the original evidence verifies. Opening the viewer does not clear a hold.

Patient history keeps the receipt and claim links for a verified person. While the 837 is unverified, the history hides the service date, claim type and submitted payer. The queue withholds the employer label. Use **Open receipt** to inspect the source.

In **Payments**, use **Review 837** on the batch warning to open the affected claim. Before reservation, one unverified source pauses the whole request. After reservation, **Reservation checks** retains the recorded amounts and marks the affected claim for Operations. Opening **View 837** leaves the original approval and reservation history intact.

If the bank has a pending or rejected instruction when an 837 becomes unverified, Finance keeps the instruction and its reservation visible. Operations verifies the source first. Once verified, **Check bank confirmation** looks up the existing instruction. **Record payout review** records a rejection without releasing funds.

### QA walkthrough

1. In [Settings](http://127.0.0.1:4311/operations?tab=Settings), switch between EDI templates, Environment & defaults and Integration routes. Only the selected section should appear. Reload and use Back to verify navigation.
2. In [File intake](http://127.0.0.1:4311/operations/intake), open a generated 837 receipt. Inspect its claim reference and service fields, then close the analysis. The same receipt should remain open.
3. In [Payments](http://127.0.0.1:4311/operations?tab=Payments), select a settled claim with an 835. Compare the service amounts and follow **Open original 837** from the claim’s 835 review. In a narrow window the fields should remain accessible.
4. In [Patient history](http://127.0.0.1:4311/operations?tab=Patients), check a historical replay with an unverified link. The claim and receipt remain accessible while submitted service and payer details are withheld.
5. Use [Demo](http://127.0.0.1:4311/demo) for the independent payment and return walkthrough. In Operations a simulated return requires a verified original submission. Finance review preserves the original 835 and leaves the balance outstanding.

All examples are synthetic. Avoid changing stored records to provoke holds. The automated drills use temporary databases for that purpose.

## Compare incoming 837 files

In the local sandbox, open **Operations → Files → View all receipts** and select **Run intake example**. The worker stages four generated files. After pickup, open **Compare test submissions**. If all four examples are already present, open the comparison directly. The exercise keeps one set of test receipts.

- **Same content** shows the duplicate receipt and the original.
- **Changed reference** shows a different facility claim under the same control number. Select **Inspect linked original** to check the first receipt.
- **New control** shows a separate control registration. This check stops before claim mapping and payment.

The **Simulated response** section shows what the recorded intake result would mean for this exercise. A 999 preview covers structural checks. A TA1 preview shows a rejected interchange when different content reuses the control. An identical resend creates no second response. A 277CA requires separate claim edits, which these examples do not perform. **Response withheld** means Intake needs to review the evidence. Nothing is sent to FinThrive.

If a staged file disappears, select **Restage missing files**. If staging is blocked, have the local operator inspect the inbound folder before retrying. The worker preserves conflicting files. These actions are available only in the sandbox. Operations → Files → View all receipts can inspect the results.

## Exception review

Filter **Exceptions** by team and select a claim. The next step shows the reason and routes finance cases to payment review. Expand History for notes or Archive and outbound files for receipts and responses. For held and rejected claims, expand **Reprocess in a fresh local run** to review replay options. Opening the panel does not start a run. **Back to exceptions** retains the team filter.

## Phone workflow

Use the **Operations section** picker to reach Claims, Payments, Reports and other sections available to your role. The claim queues and register stack fields under each record. Tap a claim ID for its next action, or tap a review badge to read why the claim needs attention. In **Demo**, tap **View steps** to see all 14 stages without leaving the current claim. **Hide steps** returns to the compact view.

After building the web preview, run `node scripts/phone-demo.mjs` for an isolated touchscreen walkthrough at 320, 390 and 430 CSS pixels. It uses a temporary Demo fixture and checks all 18 actions including escalation, funding shortfall, payment, reconciliation and access to both documents. The Operations and registered report browser drills check the queues, navigation, rate comparisons, payment register and employer reporting. These tests emulate phones in Chromium. Physical iOS and Android review remains open.

## Find a patient or claim

Open [Patients](http://127.0.0.1:4311/operations?tab=Patients) as an administrator or sandbox user. Search by synthetic name, individual token, patient ID or claim ID. **Next patients** changes the list of matching people. Select a record to open its history. **Next** below the claim list moves through that person's visits. A claim ID search narrows the displayed visits. Clear the search to browse again.

In **Mixed-file holds**, Benefits opens **Roster update required** to compare each service date with the verification cutoff. If the old roster lacks a provider match, request dated participation evidence with the updated roster. Keep the claim on hold pending verification. A missing match in an outdated file cannot establish nonparticipation. For the combined case run `node scripts/mixed-receipt-drill.mjs --browser --stale`.

In **Mixed-file holds**, Admin can open **History unavailable** to identify an employer audit issue. Reconcile the employer change and its audit event before retrying. Every patient linked to a disputed group stays on hold even if another group has a valid enrollment. Other groups retain their evidence. If the event cannot be attributed or the directory is invalid, all comparisons stop. Neither manual nor assisted review may substitute a different employer.

If a service, source receipt, replay status or claim state changes during review, refresh the registry and reopen the patient before relying on the visit history.

Opening **View patient history across runs** from a receipt, claim or remittance pins the selected claim first. This view shows one person's visits even when a subscriber and dependent share coverage. Choose **Browse all patients** to leave the focused view. If a new submission changes page ordering, the registry pauses navigation. Choose **Refresh records** to restart at the first page. A link from a claim keeps that claim selected. A directory search keeps the search text and returns to the first matching person. Verify the patient ID before continuing.

## First rehearsal

1. Open Tests and run 14 scenarios. Wait for the local worker to archive, price and publish the synthetic acknowledgments. The checks use fixed baseline prices in cents and expected rejection and hold reasons. The [scenario evidence panel](LOCAL_EVIDENCE.md#following-a-scenario-after-intake) retains the baseline check after a matching approval and tracks payment separately. Select **Open payments** to follow outstanding approvals or **Evidence issues** to investigate discrepancies. Custom reference runs, replays and S3 runs are outside this baseline.
2. Select professional. Inspect the 837, then open the claim in Local claims and approve it as priced. Repeat for facility. Each case has an immutable receipt link.
3. Select the same run under Payments. Approve and reserve the group. The service checks every pending approved item and the expected total under a run lock. Any stale selection, revoked grant or shortfall cancels the entire transaction. For an empty account, use the bank controls to request funds and replenish before retrying the group.
4. Open a reserved claim, initiate the simulated payout, confirm its settlement and match the 999 when the synthetic 835 is visible. Reconcile the matched payment. For a return exercise, select Record bank return on a locally settled or reconciled claim. The original events remain visible. A return reduces net settled, increases outstanding and flags finance review. Funds stay unavailable pending a human reversal policy. There is no automatic reissue.
5. In Exceptions, select a bad ISA or reused control and expand **Reprocess in a fresh local run**. Choose Correct envelope and replay. A new local run regenerates the scenario with a corrected envelope. Wait for **Replay comparison** to show the original and the matching result. **Open replayed claim** leads to the new claim for review. **Review remaining exception** opens the new hold or rejection. The comparison checks for one matching scenario and a different receipt. An ambiguous result has no action button. For roster and pricing experiments, import a new synthetic version under Local claims and select it when replaying a held case. Duplicate holds still require review. Stopped runs and failed S3 demo documents use explicit retry controls. A separate synthetic exchange worker must be running for S3 pickup.

A conflict warning replaces the comparison when the start evidence and current records disagree. Earlier runs without separately recorded start evidence keep their individual claim views. Open **Audit** with the run ID to inspect what was recorded. The link to the original claim is withheld in both cases.

For a completed run, open **Operational alerts** and filter by **Operations**. **Replay evidence conflict** appears once per affected run and shows when the replay started. Check the listed differences in the source, receipt, reference versions, start event or operator. Authorized users can open **Review run audit**. The alert clears when the original evidence agrees again. Earlier runs without independent evidence stay unverified.

For a stopped replay, choose **Inspect stopped run** and **Review run audit**. Operations can check the run history before any replacement receipt exists. See [reprocessing recovery](OPERATIONS.md#reprocessing-paused) before retrying. Demo stays in its independent walkthrough.

From the original claim or exception, **Compare replay** returns to a specific replay. A matching replay links back with **Compare with original**. The other scenarios in that run share its run history only. A replay never changes the original submission, grants approval or transfers money. Exact duplicates cannot start replays. To verify corrected envelopes, persistent pricing holds, conflicting receipts and duplicate protection in a disposable database, run `node scripts/isolated-operations.mjs --replay-only` after building the workspaces.

## Follow one payment

Open **View payment** from a payment batch, **Review payment** from a Finance exception or **View payments** from a returned local claim. The focused view keeps the claim and run together. Check the approved amount, net paid, outstanding balance, bank references, 835 response and audit trail. **Open claim** returns to the same submission. **View payment batch** exposes the separate run-level controls.

If the selected claim cannot be verified against the run, refresh the records. A stale link, competing payment state or inconsistent bank reference hides the decision until matching records are available. Finance can record a verified full return without releasing funds. The unpaid balance remains open.

## Finding evidence

Overview aggregates linked synthetic submissions across runs. UTC days use receipt timestamps. Aging includes review and held claims. Claims searches across run, claim, member, receipt, document and bank IDs. Select the scenario for history or follow the review link to act. Files shows inbound and archive evidence, outbound JSON and response states. File text is regenerated from synthetic fixtures and checked against the receipt digest and size. The viewer never reads arbitrary archive keys. Acknowledgments and remittances are structured test data. The global index is designed for local volumes and currently loads all linked cases before client-side filtering and pagination.

## Permissions and settings

The API reads `CLAIMS_LOCAL_ROLE` at startup. The default `sandbox` enables all synthetic actions. Open the top bar role button to simulate a 30-minute employee session. `pricing` and `benefits` can act only on escalations owned by their specialist role. `reviewer` allows decisions and notes. `finance` allows reservations, payout, bank returns and reconciliation. `admin` controls runs, references, settings, simulated responses and grants. `observer` is read-only for operations. Access can revoke and restore the synthetic reviewer or payment approver on each run. Backend grants apply to Local claims and Operations. The independent presentation Demo is unaffected. This models role enforcement with fixed test identities. Authenticated staff sessions, production provisioning and actual payment approval require separate review.

Settings saves a version-checked profile in PostgreSQL. Refresh frequency controls the global index. Funding and remittance defaults apply to newly launched console and replay runs. Partner identifiers and test paths are planning fields only. They cannot turn on an exchange or redirect the S3 worker. No production mode, credentials, PHI or live bank connections are supported.

## Verification

After the standard build, run `node scripts/operations-drill.mjs` against local Docker PostgreSQL. It creates a disposable database using the current migrations. Run `node scripts/operations-browser.mjs` against the rebuilt stack with Chromium installed. It adds a generated local run, approves and reserves one simulated payment and checks all Operations tabs. The Demo journey uses a temporary preview store, including escalation, resolution, funding recovery, payout and reconciliation. Both scripts run in CI.

These tests do not grant partner, pricing, security or finance acceptance. See [current dependencies](STATUS.md#external-inputs).

## Reviewer labels and connections

In Claims, select the colored review badge to see what happened, the next step and the internal code. Red marks an exact duplicate or another blocking issue. Amber marks a possible duplicate or a review hold. A count indicates additional reasons. Search by the display label or the original code. Tests retains technical expectations. These notes explain recorded checks and do not change the claim decision.

In Settings, use Integration routes to preview inbound and outbound connection profiles. See the [connection and bank roadmap](INTEGRATIONS.md) for the ten routes, credential boundaries and activation checklist.


## Processing and reporting

- **Overview** shows the intake worker heartbeat and bounded schedule. Scheduling is off until an admin chooses an interval and run count.
- **Reference data** shows the versioned schedule and roster library. **Payments** previews test bank statements and reconciles matched settlements. See the [local run guide](LOCAL_RUNS.md) for templates and controls.
- **Reports** groups current outcomes by UTC receipt day and source. Every generated submission and replay is counted. Returned payments reduce net settled and restore outstanding amounts. Approval time uses claims with an approval event. Billed less approved covers approved claims with known amounts and is not an estimate of realized savings.
- **Audit** lets admins, observers and sandbox users search 50 events per page by action, simulated actor, entity or complete record ID. Identifiers open separately from the claim history. Events identify test roles and services. Employee attribution and production retention are pending.

### Trace a replay in Audit

In **Operations → Audit**, search by the full original or replayed claim ID. Both searches include the same **Replay started** event. It retains the time, run ID and actor recorded when the run began. Signed actions show the employee ID and role. A simulated action without an employee ID stays attributed to its recorded actor.

The event shows the reference versions selected for the two runs. **Baseline** means that the run had no selected reference version. Expand **Identifiers** to compare the complete claim IDs. **Compare replay** opens the current outcomes. Only the matching scenario with a different receipt links back to the original. The replayed ID is unavailable until that receipt exists. A missing replay event is never reconstructed from a claim or written during a search.


### Proposed schedule review

With Python 3 and openpyxl 3.1.5, run `python3 scripts/stage-schedules.py professional.xlsx facility.xlsx` on the two trusted local exports in that order. The command creates the private file `.local/proposed.schedule-review.json` (mode 0600). It contains confidential text, source hashes and unrounded values. Keep it outside Git, tickets and logs. Run `python3 scripts/test-stage-schedules.py` for synthetic regression checks.

Professional, ASP and Facility must each include rate rows. A facility divider cannot hide a service with a missing setting. The private report supports at most 30,000 rows, including notes. Correct incomplete inputs before restaging. Staging rejects fractional, negative or oversized numeric identifiers and reports the source row. Valid numeric codes and modifiers retain their five- and two-character widths. Review every occurrence of a repeated code and modifier, including case differences. Negative rates and unsupported text modifiers require source review.

In Operations → Reference data, open **Proposed fee schedules** with reference access. Select the private file locally (Cmd+Shift+G in the macOS picker to enter the path). Filter by section or issue. Clear the schedule when finished. This viewer has no upload, activation or pricing connection. Verify notes and overlaps against the original sheets. Header dates are not coverage dates. See DECISIONS.md.

### Claims identity

Open a submission in Operations → Claims, then expand **Claim evidence → Patient and coverage** in the claim review. Intake links a decoded local fixture to one UUID in the same transaction as claim creation. The generated SYN-P fixture set assigns individual SYN-M tokens that remain stable across runs. A repeat, hold or duplicate does not create a new person. Existing matching synthetic rows are backfilled. A malformed envelope without a decoded person stays unlinked. A receipt alone never creates a person.

The UUID identifies a provisional claims record only. Do not reuse the synthetic rule for family or subscriber IDs. Organization ownership, membership history and MPI crosswalks remain open in C2.5. There are no external lookups, organization defaults, identity editing permissions or changes to eligibility and payments.

Operations → Patients displays the submitted relationship on each verified family encounter. Check Riley Example and Avery Example. Their coverage identifier is shared, their claims patient IDs differ, and the registry omits the subscriber number. Never infer relationships on other encounters from the shared patient profile. Conflicting family evidence stops indexing before any patient link is created.

The [identity review interface](../packages/domain/src/identityReview.ts) has no deployed reader. A future internal adapter needs an authorized authority, claims patient UUID, registry revision and service date. Synthetic tests reject unexpected fields and conflicting or stale responses. A single dated candidate still requires manual review. No merge, payer assignment, external transmission or MPI write is implemented. Resolve R15 and identity ownership before adding an adapter.

### Compare routing without changing the run

Open [Operations → Tests](http://127.0.0.1:4311/operations?tab=Tests), run the 14 baseline cases and scroll to **Routing comparison**. Expand a submission to compare its recorded schedule with the proposed contract, funding and per-line evidence. Change the scenario to **Missing individual ID** and select **Benefits holds**. Professional should show two family roster candidates and no verified individual. With **Overlapping contracts**, select **Pricing holds** to see a contract conflict. Switch back to **Mixed employers** to restore the comparison. No changes are submitted.

| Input | Current source | Evidence still needed before activation |
| --- | --- | --- |
| Submission and dates | Local run claim status, decoded service lines and provisional claims ID | Confirm partner field mappings and resubmission rules |
| Person and eligibility | Separate fictional issuer, family and individual identifiers mapped by scenario | Verify issuer, dependent identifier, renewal crosswalk and conflict handling |
| Employer and plan | Synthetic dated enrollment | Confirm group boundaries and authoritative roster, including effective dates |
| System and location | Fictional test profile | Confirm provider directory and service location mapping. Do not use transport partner as owner |
| Pricing | Recorded review schedule ID compared with proposed test versions | Confirm contract scope, location precedence and signed effective versions |
| Funding | Synthetic routing directory | Confirm group accounts and authorization before using a route for payment |

The browser compares a baseline local run only. Rejected, queued, unlinked and undecoded rows are skipped. The proposed role is a suggestion. Only the existing review workflow can change assignments. A matched route does not imply a verified provider or a payable claim. No rate recalculation, MPI lookup, new membership, or account movement occurs.

### Synthetic employers

Open [Operations → Employers](http://127.0.0.1:4311/operations?tab=Employers) as a simulated administrator or in the sandbox. Other roles cannot retrieve or change the directory. Use only generated SYN- codes. The roster, contract, schedule and funding labels are synthetic references. Saving them does not activate pricing or connect a bank.

1. Register a unique group code, issuer and roster version.
2. Add a plan route with the health system, location, contract, schedule, funding reference and effective dates. Separate locations can use distinct routes. Overlapping routes with the same plan, system and location are rejected.
3. Choose an existing synthetic claims person and record coverage. If the directory has no people, run the 14 local cases first. Two dependents can share an eligibility ID with distinct individual IDs. Each term must fit within one dated route for the selected plan. For this experiment only, overlapping terms for one person within a group are blocked.
4. Add a subsequent period to record renewal. Group history retains each entry. Search Operations → Audit using the history entry UUID to verify the corresponding action.

The history and audit entry commit together. Stale revisions, invalid dates and unknown person IDs cannot add records. The simulated actor is role-level. No entry assigns identity ownership, links an MPI record, modifies the original claim, or updates the baseline routing comparison.

### Check a saved route

In Employers, after adding a route and enrollment, choose the group and use **Check a recorded claim**. Select a local run, a submission and a system/location pair. The location is a test input because the synthetic 837 does not establish it. The comparison uses the existing person UUID, each line's service date and the selected group's history. It shows the recorded schedule alongside proposed plan, contract, schedule and funding references.

A service date outside coverage goes to Benefits review in the comparison. Missing routes go to Pricing. Changes of funding account within one claim go to Finance. The whole proposal is withheld on any conflict. Rejected and queued claims are skipped. A missing identity without a recorded conflict also skips the comparison. When a recorded identity, duplicate, acknowledgment or reference check fails, the simulation identifies the responsible team even if the directory would otherwise match. Benefits checks roster conflicts, Pricing verifies the fee schedule, and Operations checks the remaining source conflicts. Check the original claim before repeating the comparison. This does not prove member matching accuracy or activate any financial or review action.

### Private rate simulator

Under **Reference data → Proposed fee schedules**, open a staged review file. Select **Test row** on a professional service or enter a five-character code and an exact modifier. Select the facility or non-facility column explicitly. Enter fictional charges and whole units. For instance, a synthetic source value of 10.005 and three units produces 30.03 rounded per unit and 30.02 rounded on the whole line. Both use half-up rounding for comparison. Neither is an approved pricing rule.

The simulator uses exact integer ratios and integer cents. Results include the workbook hash prefix, sheet, row, method and exception evidence. No automatic modifier fallback is allowed. For outpatient fixed amounts, select one visit or one case manually. The simulator cannot classify service bundles, establish effective dates, resolve inpatient or drug terms, or select a benchmark or percentage basis. It flags unsupported methods, ambiguous matches, missing fields, zero amounts and charges below the example allowance.

The selected row and inputs stay in browser memory. **Clear schedule** removes the source and its example. Do not supply real claims. The simulation has no pricing, payment, model or database write path.

### Private proposal comparison

Stage each trusted pair with a different label, for example `python3 scripts/stage-schedules.py professional.xlsx facility.xlsx earlier`. The optional third argument selects `.local/earlier.schedule-review.json`. An identical rerun leaves the existing copy untouched. If the contents change, use a new label. Concurrent imports cannot overwrite an earlier copy. The default is still `proposed`. Keep the resulting files private.

Open the proposed version first, then expand **Compare with an earlier proposal** and select the other staged file. Matching uses professional code and modifier, ASP code, facility section and service name, or note sheet and row. A renamed service appears as a removal and addition. Moved notes and formatting differences may need manual review. Duplicate keys are marked ambiguous. Hash prefixes identify source workbooks as reported by the staging file. They do not certify the JSON or contract.

Use **Test proposed row** for an individual example. Enter an independently calculated **Expected allowance** to compare unit and line rounding. An agreement cannot clear a contract exception or approve a rate. **Clear comparison** removes the earlier file. **Clear schedule** removes both and resets the simulator.

### Fictional benefit comparison

Open [Operations → Benefits](http://127.0.0.1:4311/operations?tab=Benefits). Both examples use the same two people, opening balances, service history and member coinsurance. Only the illustrative limits differ. The HSA indicator alone changes no amount. These examples are independent of active claims, pricing, coverage, bank and 835 records.

Add a fictional service in 2026 or 2027. The comparison applies the smaller remaining individual or family deductible, then computes member coinsurance on the remainder in integer cents using half-up rounding. The plan takes the residual. There is no modeled out-of-pocket maximum, copay or benefit exclusion. The dates, embedded family rule and amounts are test assumptions only.

- Enter an earlier service date to see later allocations change. Same-day events use entry order.
- Replay an event to verify that balances do not move twice. Reverse a service to remove it and recompute the active history.
- Choose missing opening balances to verify that the panel withholds all splits. Reset examples restores the two original services. Leaving the tab discards the experiment.

The lab tests deterministic event ordering in memory. It cannot establish results for concurrent writes at an external accumulator. D2.4 requires approved plan examples, a designated authority and independent validation before any live integration or patient responsibility adjustment.

### Audience preview

Open [Operations → Reports](http://127.0.0.1:4311/operations?tab=Reports). **Audience preview** uses an independent fictional ledger and two sample groups. The existing daily report above it uses local runs. The preview is an internal design test for employer and carrier outputs. It is not a Yuzu integration, a real grant or external delivery.

| Simulated employee | Allowed sample outputs |
| --- | --- |
| Administrator or sandbox | Both audiences for A and B |
| Observer | A employer summary only |
| Finance | A carrier detail only |
| Reviewer, benefits or pricing | No sample report access |

The server checks role, group, audience and request parameters. The employer response contains aggregate totals and site/system subtotals only. The carrier response includes synthetic person, encounter and claim tokens. The CSV is built only from the scoped response. All export amounts are integer cents. No external organization receives console access.

- Service date selects incurred claims, including unpaid items. Original payment date selects paid claims by their first payment, excluding unpaid items. Both include only postings through the selected end date. Returns follow the selected claim cohort. This is not a cash-flow report of returns by bank posting date.
- Sample contractual discount equals billed less allowed. The fictional benchmark comparison is benchmark less allowed and is suppressed if any included claim lacks a benchmark. It is not a validated savings claim.
- People and encounters are distinct within each scope. A person can appear at more than one site. Do not sum distinct counts across sites. Repeated identical records are deduplicated by key. Conflicting source records and unbalanced payments stop generation.
- For all of 2026, group A has three claims across two encounters, five lines and two people. One payment returns and a third claim is unpaid. Net paid is $30. Group B is a separate person and claim.

Real outputs still require authoritative group assignment, definition of encounters, carrier policy and paid-date rules, approved benchmarks, recipient grants, disclosure controls and validated delivery paths.

### Registered group payments

In **Operations → Reports**, an administrator or sandbox user can select a completed local run under **Registered group payments**. This uses the selected run's approved claims, recorded settlement and return events, and current synthetic enrollment history. It is independent of the fictional audience preview and the receipt-date filters. Custom reference runs are supported. S3 and correction replays are excluded.

Use **First service date** to filter whole claims by their earliest service date. Dates include both endpoints. The same dates apply to both runs and their later payments and returns. Expand **Break down by system and location** for site totals and a separate CSV. **Compare systems and locations** shows the changes against a baseline. See [registered payment checks](EMPLOYER_SCENARIOS.md#registered-group-payment-checks) for location and period assumptions.

- Each service date must have exactly one enrollment for the recorded person. All lines must agree on group and plan. A renewal within the same group and plan is acceptable. Missing identity or coverage, overlapping coverage, and changes of group or plan place the entire claim in an unresolved bucket. Later changes in enrollment history can change the attribution.
- Net is settled minus returned. Outstanding is approved minus net. Reserved and initiated amounts are outstanding. A full return restores the outstanding amount. The read transaction checks claim states and amounts against a separate aggregate query over the same run's local payment events. It stops on mismatch. This is an internal consistency check, not independent bank confirmation.
- Select an employer to see its total across plans and compare that employer across two runs. The employer total counts each person once across plans. Clear the filter to restore the full run and unresolved amounts. Both runs refresh together. If coverage becomes ambiguous, the selected group stays selected and its download disappears when no claims qualify. Check enrollment history, refresh the report and choose another group or clear the filter to investigate unresolved claims.
- The run total includes unresolved claims. Only uniquely attributed group and plan aggregates appear in the matched CSV. The file contains integer cents and no individual IDs. People counts are distinct within a row and should not be summed across rows.

### Review readiness

In **Operations → Tests**, choose a completed local run. The comparison separates claims with recorded acceptance from intake exclusions. A rule candidate needs a linked synthetic person, accepted sent acknowledgments, evidence of eligibility and provider verification for all service dates, complete rate evidence, matching line arithmetic and balanced amounts. A recorded hold, duplicate resolution or escalation keeps the submission in the manual group. No record is finalized by this comparison.

In the standard 14-case set, three are excluded at intake and five of the eleven accepted examples pass. These are deliberately selected fixtures. Do not use this fraction to forecast production automation. A reviewer approval is counted separately when its recorded amount matches the priced total. A missing or inconsistent approval is flagged for inspection. The check uses recorded rates and does not independently verify the contract or perform an AI cross-check. D5 production requirements remain open.

Use **Evidence conflicts** to inspect source verification warnings for a patient link, duplicate comparison, intake response, fee schedule, roster or reference version. **Candidates awaiting review** shows the subset that passes the recorded rules and has no decision yet. **Manual exceptions** includes prior holds and escalations even when a reviewer later approves the price. Open a claim and expand **Review checks** for its reasons and recorded outcome.

The comparison requires a complete synthetic set with distinct submissions and receipts. It checks every service line against its eligibility evidence, including multiple lines on one date. A recorded approval must be unique, follow review or duplicate resolution, carry the simulated preparer's identifier and match the positive priced total. **Decision mismatch** flags inconsistent decisions independently of the rule checks. Passing the rules does not validate an inconsistent approval.

**Download all scenarios (JSON)** includes the run's readiness counts and a limited list of scenario outcomes and reasons. The readiness section omits claim and patient identifiers, submitted services and notes. An incomplete or inconsistent set exports only an incomplete status in that section.

## Propose a line change

Open an unapproved, priced **Local claims** submission in review. Under the service lines choose **Propose a line change**, select the service and enter the proposed payable amount and a short synthetic reason. The preview shows how the line adjustment and claim total would change. The billed amount stays fixed. The preview requires integer cents and a balanced claim before and after the change.

**Send to Pricing** adds the original and proposed amounts to review history and pauses approval. Open the escalated claim as Pricing to see the reason and impact, record findings and return it to review. The reviewer can then approve the original price or keep investigating. A specialist response never replaces the pinned rate. Do not approve a price known to be incorrect. Active overrides still require reviewed rules under Q4.

The proposal is local to synthetic runs. Reviewers need the batch grant. Held, rejected, already escalated and approved claims are excluded. The API checks the revision, rebuilds the pinned price, calculates the preview again and stores the proposal, escalation and audit event together. There is no financial posting or new payment instruction when a proposal is sent.

Run `node scripts/line-proposal-drill.mjs` after a build with local PostgreSQL running. The isolated drill checks competing submissions, stale edits, missing reasons, revoked permissions, wrong roles, the Pricing response and preservation of the original 835 amount.

## Review hold reasons

Open **Operations → Tests → Hold reasons** and choose a run. **In this run** lists documented reasons on claims currently held, with a link to each claim and the role currently assigned. **Not in this run** identifies scenarios still worth exercising. Expand a reason to see what it means, the evidence to check and its internal code. Local cases such as zero payment appear separately when they have no documented reason.

The unmodified 14-case run demonstrates five of the 13 reasons in the handoff. A reason disappearing when a claim is resolved changes the current count. The guide does not activate a policy, price a claim, or establish acceptance.

Choose **Run hold checks** to test all 13 reasons independently. Expand a reason to see whether the rule detected it and whether that reason alone prevented approval. A clean claim must pass the same approval preflight. The local endpoint uses generated inputs, simulated reviewer permissions and fixed advisory responses. It reads no stored claims and records no decisions. The unsigned schedule check evaluates a proposal in isolation. Live AI and contract pricing remain off.

### Who investigates a hold

The hold guide suggests Benefits for eligibility and roster questions and Pricing for rate, setting or balance questions. These are local hints. They do not change the owner. If issues span teams, choose the first team to investigate and explain the question in the escalation note.

**Review team** shows the destination and the simulated role that recorded each new action. A transfer keeps the escalation open until the receiving specialist returns it. A return closes the investigation and preserves any original hold. Earlier entries without recorded roles remain unattributed. The simulation shares a local reviewer grant across these review roles. Production employee identity and permissions still require confirmation.

In **Local claims → Run tools → Operational alerts**, choose **Selected run** to check the current run without paging through older alerts. The count and pages use the same scope. Switching runs returns to **All runs**. The choice is temporary and does not acknowledge or remove alerts.

### Investigate a stalled pricing job

In **Operational alerts**, select **Engineering**. A stalled job shows whether it is waiting for a worker or a worker has already started it. The attempt count includes any active attempt. The last failure describes a previous attempt when one is recorded. An expired lease can be recovered automatically. A dead letter means the attempts are exhausted and pricing has stopped. The time comes from the dead-letter record. When that record is missing, the alert explicitly labels the fallback as the claim receipt time.

Open the dead-letter alert from the Operations overview to review the exception. Once the worker records the hold, **Review queue → Filter by Team → Operations** also lists it under **Review failed pricing job**. Both assisted and manual review lead to **Review exception**. A failed pricing job provides no result for a Benefits or Pricing specialist to verify. Existing escalations retain their assigned team.

Use **Review pricing attempts** with audit access to see the original job history. Check prior effects and linked runs with Engineering. After worker recovery, an authorized operator can select **Replay with references** to generate a separate local run of all 14 scenarios. Compare the matching claim, then open it for review or follow its remaining exception. The original claim stays on hold. Viewing or replaying the exception leaves its dead-letter alert intact and never restarts the failed job or authorizes a payment.

Run `node scripts/pricing-job-browser.mjs` against the disposable lab after a workspace build to exercise waiting, lost leases, retry exhaustion, restart, mobile navigation and claim history.


## Check service dates against schedules

In **Operations → Reference data → Schedule dates**, administrators and sandbox users can select a completed local run. Expand a claim for each distinct service date, its line count and the signed schedule references. **Open claim** returns to the original review. Use **Refresh dates** after the catalog changes.

- **Unsigned only** means proposals cover the date. **Coverage gap** means no current version covers it.
- **Missing signer** flags a signed record with an empty signer. **Overlapping versions** means several signed versions cover a date. **Spans versions** means different dates have different single matches.
- **One signed version** means the same signed record covers every service date. The check includes both endpoints, skips superseded schedules and excludes intake rejections from the accepted count.

The report compares dates across the local catalog. It cannot establish which employer, provider system, location or plan a contract covers. It does not validate rate entries, record a signature or change claim pricing. The synthetic worker still uses the run's fixture proposal. Contract sign-off and routing evidence remain open.

For a browser rehearsal with a disposable database, build the workspace, start the local web preview on port 4311 and local PostgreSQL on port 54329, then run `node scripts/isolated-operations.mjs`. It runs the Demo and Operations browser checks with a temporary API, worker and synthetic files. Use `node scripts/registered-report-browser.mjs` for the separate mobile schedule and access checks.

### Preview a draft period

Select a completed local run under **Schedule dates**. In **Reference library**, choose a source version. Under **Prepare a version**, change the effective dates to see **Draft date impact** before saving. The comparison uses the source period you chose, which can differ from the schedule used to price the run. It counts a claim once even when dates move in both directions. Expand a claim to inspect the dates and service line counts. Units do not multiply the line count. Invalid drafts hide the comparison. Editing the dates does not update stored claims or approve a schedule.

### Compare draft pricing

In **Prepare a version**, import generated fee schedule rows, then choose **Compare line pricing**. The selected source and unsaved draft run through the same service-line calculator as the local worker. Expand a claim to compare billed units, matched rows, amounts and hold guidance. Filter to changed lines or new, cleared and remaining draft holds.

The change in dollars includes an entire claim only when both schedules price all of its lines without a pricing hold. A missing rate, ambiguous match or zero-pay review excludes the claim from both sums. With no comparable claims the totals stay hidden. This measures a rate change on the selected synthetic services. Eligibility, duplicate review, contract selection, payment authorization and savings reporting remain separate. The comparison reads only a completed local batch, omits intake rejections and sends no draft to the server.

### Reconcile a preview with saved versions

Run `npm run test:draft-pricing` after building the workspace and starting local PostgreSQL. This creates a disposable database, generates a 14-case baseline and runs three saved versions through the local worker. It verifies independently specified cents, hold reasons and unchanged original claims. The revised version changes the visit rate, adds a missing service and prices a lab line at a synthetic percentage. The other versions create tied matches and an out-of-period schedule. No contract or bank is involved.

**Recheck recorded pricing** compares the worker review with the original synthetic schedule version attached to the selected run. The draft comparison pauses if a review is missing, refers to a different schedule, or differs in a service line or total. Inspect the affected claims and the saved reference before retrying. This check does not repair records, verify eligibility or authorize an adjustment.

**Schedule mismatch** can also mean the imported version has changed. The worker checks the complete synthetic schedule against the run’s saved reference, including dates, source and import hashes, entry identifiers, modifiers and rates. Pricing, approval, simulated payout and 835 publication stop on a mismatch even when the altered entry belongs to another service. Verify the source with the reference owner before retrying. Keep the existing pending document and check publication history before recovery. A matching import does not establish contract approval.

After a build with local PostgreSQL running, use `npm run test:schedule-integrity` for an isolated rehearsal of changed metadata, inconsistent rates, altered reviews and publication recovery.

**Eligibility evidence** uses the roster attached to the synthetic run. Before pricing, claim decisions, simulated payment and 835 publication, the system verifies the roster input hash and the full parsed snapshot. A substituted snapshot, changed member record or invalid source pauses processing even if the selected member still appears eligible. The outbound check also rebuilds the original decision and compares its evidence. Preserve the original snapshot and review the discrepancy with Benefits.

Use `npm run test:roster-integrity` after building with local PostgreSQL available. The rehearsal creates a disposable database, changes the roster and eligibility evidence, checks blocked actions and restores the original records to verify recovery.

### When verification stops an action

The claim and payment screens show the next step when a decision fails verification. Pricing reviews changed schedules, Benefits reviews roster discrepancies, and an administrator reviews the saved reference version. If the decision cannot be reproduced, compare both the eligibility evidence and service line amounts. The warning does not transfer ownership. Use the review team controls for a handoff where permitted.

A failed batch reservation leaves the entire requested batch unreserved. Check the refreshed run before retrying. Access denials and unrelated conflicts retain their separate messages.

In **Local claims → Run tools → Open worklist**, use **Needs attention** to find a reference, schedule or roster mismatch across completed runs. A changed schedule or roster can affect multiple claims. A wrong snapshot link affects the individual claim. A bad saved version is isolated to runs using that version. Reservation, initiation, settlement and reconciliation prompts disappear from the worklist for affected records. Unrelated review and delivery issues remain visible. The worklist rechecks the stored inputs on refresh and clears these warnings when the evidence matches again.

## When eligibility or pricing needs verification

Open the red warning in Review queue for a plain-language explanation, then follow **Open claim history**. Compare the recorded 837, service dates and evidence with the original import. Benefits checks the eligibility roster. Pricing checks the fee schedule. If the original reference itself cannot be verified, check both with the import owner. Review team remains available for notes and escalation on claims under review.

The displayed amounts are historical. The warning is calculated on read and leaves the original intake reasons unchanged. Affected claims pause approval, price proposals and settlement. A single affected pending claim pauses reservation of the entire selected payment group. If evidence changes after the page loads, the server checks it again before committing the decision.

Use **Run tools → Open worklist** to find other affected claims. After verified recovery, refresh and check that the warning has cleared before retrying. A new import applies to new runs. It cannot replace the evidence on an existing claim. Recovery never approves a claim or releases funds automatically.

**Operational alerts** checks the same evidence as the worklist. Select **All runs** to find shared failures or **Selected run** to investigate one batch. Roster, schedule and saved reference mismatches appear without waiting for an age threshold. Each row links to the affected claim. The timestamp is the receipt time because the exact time the evidence changed may be unknown. A claim with separate schedule and roster issues contributes two alerts. When the original import cannot be verified, investigate that single alert first. Refresh after recovery and confirm the affected claims are clear before resuming work.

## Intake acknowledgment discrepancies

In **Review queue**, select **Check acknowledgments** to see why Operations needs to investigate. Follow **Open claim history** for the original 837 receipt and intake decision. A TA1 covers an interchange rejection. Otherwise check the 999 for syntax and the 277CA for the claim outcome. A claim can pass syntax checks and still be rejected as a duplicate.

Use **Run tools → Open worklist → Needs attention → Check acknowledgments** to see affected claims across runs. Operational alerts also show a mismatch immediately. Ordinary pending deliveries do not trigger this warning. A missing member of the response set, inconsistent outcome, altered digest or conflicting publication history does. The recorded hold, escalation and payment history stay intact.

Approval, settlement, 835 actions and reservations involving an affected claim pause while the evidence is inconsistent. Review team remains available for notes and escalation. Compare against verified originals and the publication journal with Operations before retrying. Refresh after recovery. Clearing the warning never releases funds.

### Reading the response history

Open **Files and history → Intake responses** on a claim or **Archive and outbound files** in Operations. Each row separates the decision from the delivery state. For example, a published 277CA can report a rejected claim. Expand a response to see the reason, recorded time, identifiers and file digest. A 999 about file syntax does not confirm payment or the resolution of a claim review.

If a warning identifies an affected response, use the following checks before retrying.

| Warning | What to compare |
| --- | --- |
| Intake records disagree | Match the original receipt to the first claim event. |
| Missing or unexpected response | Check the response set for the saved interchange outcome. |
| Receipt mismatch | Confirm the response refers to this specific 837 receipt. |
| Outcome mismatch | Compare the acknowledgment with the intake decision, including rejection reasons. |
| File verification failed | Compare the original published bytes with the recorded digest. |
| Delivery history mismatch | Confirm one worker publication, the right exchange and the recorded delivery state. |

Intake responses are synthetic. Partner X12 validation and acceptance remain open.

### Matching a gateway reply to an 835

**835 response** shows the recorded delivery and reply times. This reply is separate from the 999 sent during intake. A matching 999 records gateway acceptance of the remittance. Bank settlement still requires its own evidence. A rejected 999 or TA1 goes to Operations for investigation. Do not reissue payment in response to a file rejection.

**Verification required** pauses response matching and reconciliation. Compare the remittance document, receipt, payment trace, publication record, order of events and gateway reply. A reply timestamp before the recorded publication is inconsistent. In the S3 simulation, verify the original request and the recorded size, digest and verification state of each inbound, processing and archive copy. These checks use local evidence and do not contact the bucket.

Once the evidence is restored, refresh the claim. Confirm bank settlement separately and reconcile only when both records agree. Test both publication timings with `npm run test:remittance`. Use the isolated exchange integration suite for missing archive evidence.

### Finding disputed remittances

Use **Check 835 response** in Review queue or **Run tools → Open worklist** to locate conflicting evidence. The matching operational alert is **Remittance mismatch**. The queue suppresses the normal reply and reconciliation prompts until the records agree. This is separate from a verified rejection or a reply that is still pending. A disputed response does not reverse an existing bank settlement or authorize another payout.

### Checking disputed payments

Open **Run tools → Payment register** and select **Needs verification**. Review the exception and open the case to compare the recorded payment, intake responses, reservation and 835 history. A previously reconciled payment can still need verification. A disputed settlement stays in both **Paid** and **Paid, unmatched** until the evidence agrees. A recorded return removes the payment from both totals.

**Export full register** includes every approved claim in the run, regardless of the filter. The API checks the selected run again when you download. The browser discards the file if its contents differ from the open register. Review the refreshed amounts before trying again. Closing the register or switching runs cancels an unfinished download.

If **Payment records could not be loaded** appears, wait briefly and retry the export. No file was downloaded. The register and payment audit use fresh payment history without loading employer enrollments. A lost connection can trigger one fresh read with a session check. The API checks the session again before returning data. A failed read returns HTTP 503. The `payment_export_read_failed` event identifies a connection, pool timeout, transaction or other read failure without including claim data. Payment commands never run during export.

An approval audit conflict or an unverified reservation group pauses the full register export and bank totals, including when a filter hides the claim. Clear the search and choose **Needs verification**. Ask Finance to compare the recorded amounts with the original approval and reservation. Bank reference lookup links back to the affected claim while verification is pending.

Use the verification column for the current assessment and the payment column for recorded history. Amounts are in cents. Restoring evidence does not create a payment or record a new reconciliation.

### Claim payment history

Open the claim’s **Audit trail**. Admin, observer and sandbox sessions can select **Export payment audit** after settlement and 835 publication. The CSV follows the recorded payment events for one claim, including any return. The final payment and 835 status columns reflect the current snapshot on every row. A pending 835 response can appear here. Check for an acknowledgment and reconciliation before treating the payment as reconciled.

The file includes simulated roles, event timestamps, amounts in cents, bank references and the 835 identifier and digest. It excludes patient details, employee identifiers and reviewer notes. The API checks access, run membership and evidence again before download. Disputed evidence pauses the export. Signed employee records remain in **Operations → Audit** for authorized roles.

**Settlement review** compares the run and Operations overview. If they disagree, refresh and inspect the affected claim before posting. An approval audit conflict pauses settlement for that claim. A matching bank statement alone cannot clear it.

### Duplicate bank references

In **Operations → Payments**, import a synthetic statement for the selected run. A repeated reference within the file blocks every affected row. **Reference in use** means a prior posting already uses that identifier. Choose **Inspect prior posting** or enter the full reference under **Find a bank reference across runs**. Compare the recorded event, claim, 835 and any return against the statement. The lookup leaves the selected run unchanged. **Already posted** means that settlement matches the recorded trace, reference and amount.

The local simulator treats a settlement, an amount discrepancy and a return as distinct bank postings. Each needs a unique reference across all runs. An unchanged retry of the same posting has no additional effect. The server checks again when recording a payment, including when two runs submit the same reference concurrently. A corrected settlement needs fresh bank evidence. Confirm the production bank’s identifier rules before connecting a live account.

### Verifying bank history

**Check bank history** flags a conflict between recorded payment stages, amounts, actors or references. Use the original bank statement to verify the initiation, any corrected confirmation, settlement and any return. A matching 835 reply alone cannot clear this warning.

Recorded ledger values remain visible for investigation. Affected settlements cannot be confirmed or reconciled and new returns are paused. A run with inconsistent bank records cannot produce a registered employer report, its CSV or the full payment register CSV. Bank totals are paused, and the affected claim’s payment audit export requires verification. An 835 still awaiting publication stays pending while the bank evidence is inconsistent. After Finance verifies the original records, refresh and review any pending actions. Do not create another payout to resolve a history warning.

The isolated recovery drill checks missing confirmation and return references, a return reference reused from a settlement, an incorrect return actor, an incorrect reconciliation actor and an inconsistent discrepancy amount. Only disposable restored fixtures are changed by the drill.

Use **Check bank history** in the main review queue or **Run tools → Open worklist**. Operations lists the issue under **Exceptions → Finance**. The **Bank history conflict** alert opens the affected claim. **Files and history** shows the confirmation and return references separately. A valid amount discrepancy with an intact record still follows the ordinary correction workflow. A conflicting history suppresses the correction and reconciliation prompts until Finance verifies the original postings.

## Role handoffs

The main review queue opens with four status cards. Choose **Filter by Team** beside **All employer groups** to filter by responsibility. Counts reflect other active filters. Each claim counts once per responsible role and once in the unfiltered queue, which also includes completed claims. Team and stage links still narrow the claim list. Choose **Clear filters** to return to all claims. Open a claim to see the current work and return through **Review queue** to restore your filters. **Operations → Claims** shows the same responsibilities. Changing a filter never changes permissions, assignments or claim status.

| Work | Responsible team |
| --- | --- |
| Publish queued files and verify queued responses | Automation |
| Check failed deliveries, intake rejections and 835 responses | Operations (admin session) |
| Review pricing, investigate holds and request specialist review | Claims reviewer |
| Review assigned escalations | Benefits or Pricing |
| Reserve funds, review the payout, check settlement, reconcile and follow up on returns | Finance |

A single claim can appear under both Payment and Remittance. For example, Finance can verify settlement while Operations matches the 835 response. A link with both a team and a stage matches claims where the same task satisfies both filters. Completed claims have no pending team. Observers can inspect work. Server permissions and run checks govern each action.

## Partner exchange templates

In Operations → Settings → EDI templates, choose **Review template** to start with FinThrive and WakeMed. Admin and local sandbox users can also start blank or copy a template. Check every copied rule with the new partner. Supply only synthetic identifiers and a route alias. Leave undecided values open. Keep credentials and patient data out of these fields.

Save each partner, employer and environment combination independently. Review previous versions and restore one as a new draft to keep the original history. Download the guide for review alongside the [partner checklist](EDI_EXCHANGE_DRAFT.md). Production is a planning label. Saving a draft never connects to a partner, changes claim processing, sends files or authorizes a payment.

### Compare synthetic envelopes

Open **Test routes** in a valid template. Expand any included transaction to compare ISA, GS, payer and guide values and inspect generated segments. The sample 835 reverses the application and interchange addresses. Test profiles offer **Example IDs** to preview matching addresses without filling or saving fields. **Template IDs** restores the comparison with your own values. Real partner IDs will normally differ from these fictional IDs. Never change an agreed partner setting to make a synthetic example match.

Production profiles show the test usage mismatch. Excluded formats are skipped. This browser-only comparison shares the archive route checker but has no archive receipt, storage, partner traffic or approval authority. Sample bodies are abbreviated and unsuitable for submission. A match does not establish content compliance, enrollment, pricing or financial readiness.

### Compare a sample 835

Under **Compare 835**, choose a Test profile with at least one claim type and remittance enabled. Select a professional or institutional example. The two-line institutional case includes a patient share and two contract adjustments. Inspect the source segments alongside the reported amounts. Switch scenarios to see a one-cent service discrepancy, a payment header mismatch or a different claim reference. A reference conflict hides the linked line comparison until the correct pair is chosen.

The examples are generated locally and independent of the supplied files, plan rules, bank and template identifiers. They never create claims, investigations, payments or audit events. The abbreviated examples do not represent a complete X12 implementation guide. A balanced pair still requires separate verification of pricing, eligibility and settlement.

### Explore an X12 template

Open Operations → Settings. Select **EDI templates** and **Explore format**. Choose 837P, 837I or 835. Find a position such as ISA06, a label such as payer, or a segment such as CLM. Select a result and then a token or a field row. Next and Previous move between matching segments in file order. Enter and Shift+Enter do the same in the search box. An exact field ID takes precedence over text within that segment. The same controls apply to received evidence. Empty fields keep their original positions. A colon in the generated procedure field separates the qualifier and code. For a mapped ID, **View identifiers** opens the profile editor. Switching between Settings sections retains unsaved values. Environment defaults and integration routes share one save action. EDI drafts have a separate version history.

**Open test file** reads a synthetic test interchange in the browser. Do not select private claim data. One ISA marked T, one transaction family, up to 512 KB, 3,000 segments, 100 fields per segment and 512 characters per value are supported. The viewer masks selected authorization and banking positions, not patient identifiers. Clear the file after review. A test marker does not guarantee de-identification.

This is a field reference for common positions, not a required-field validator. Unmapped positions need the implementation and partner guides. Compare the public X12 examples for [professional claims](https://x12.org/examples/005010x222) and [remittance](https://x12.org/examples/005010x221). The embedded samples use fictional data and abbreviated bodies.

### Compare several claims in one 835

In Settings → EDI templates → Review template → Compare 835, choose **Mixed batch** for a Test template including both 837 types and 835. The three generated submissions arrive in a different order from the payment entries. Expand the zero-payment row to compare the full charge with the fictional patient share. A zero payment by itself cannot establish the reason for a payment decision.

Switch to the repeated reference scenario. Both payment entries remain visible in the source document, and their amounts still contribute to the reported payment sum. The comparison withholds the ambiguous link while retaining independent evidence for the other unique claim. Review the missing submission separately. A balanced header cannot clear reference or service discrepancies. This exercise is read-only and has no connection to settlement.

### Verify who the comparison belongs to

In **Compare 835**, choose **Patient IDs differ** for a generated mixed batch. The dependent shares a subscriber with a second claim. The institutional example stays on hold even though the payer, claim number and dollars match. Use **Inspect identities** to see the submitted patient field first and select the next field to see the 835 patient. A self claim uses the submitted subscriber as the patient. A dependent has a separate patient identifier. Repeated claim references remain unresolved even when the identities appear to agree.

The generated direct-payment scenario expects the billing provider and payee to use the same synthetic identifier. A mismatch calls for checking the authorized recipient. The placeholder is not a valid NPI. Partner-specific payee mapping, enrollment verification and MPI linkage remain separate decisions. The inspector never relinks a person, changes a claim or initiates a payment.

### Inspect a discrepancy

In **Compare 835**, choose **Inspect payment totals** to open the payment header and switch to individual claim payments in **Source field**. **Inspect references** includes all matching occurrences and their segment positions, including repeated references. **Inspect line** opens the adjustments, original charge, reported charge and paid amount. The source selector uses one-based segment numbers in each generated document. Return to the selected position after exploring other fields, then use **Close evidence** or Escape to return to the same comparison. The viewer uses the actual generated transaction from that scenario. It does not save the document or create a claim link.

For **Original units differ**, **Inspect line** opens the submitted quantity in SV104 or SV205. Choose the next source field to compare it with SVC07. SVC05 shows paid units separately. A missing original quantity in this exercise needs review even if the paid quantity happens to match. For **Service dates differ**, compare DTP03 and DTM02. For **Claim and line charges differ**, use **Inspect charges** to check CLM02 and CLP03 against each service charge. A zero payment difference alone cannot clear any of these discrepancies.

These checks cover the generated examples with whole units and single service dates. They do not establish partner rules for fractional units, date ranges or optional fields. The uploaded test-file viewer remains read-only and separate.

### When the payment record changes

The Operations overview and claim detail refresh separately. A missing, repeated or changed 835 document ID, conflicting delivery status, or conflicting response request makes the payment views disagree. Refresh Operations before using settlement or return controls. If the warning persists, inspect the receipt, remittance history and payment events before taking further action.

For local synthetic runs, the register also compares each available remittance line with the submitted and approved service, including units, billed amount, paid amount, adjustment and recorded dates and modifiers. Withheld summaries cannot establish a match. Explicitly flagged cases remain available for investigation. These checks supplement the existing server-side payment and remittance controls.

### Settings navigation and service evidence

Open [EDI templates](http://127.0.0.1:4311/operations?tab=Settings&section=edi), [Environment and defaults](http://127.0.0.1:4311/operations?tab=Settings&section=environment) or [Integration routes](http://127.0.0.1:4311/operations?tab=Settings&section=routes). Only the selected section is visible. Refresh keeps that section. Browser Back and Forward step through previous selections. Template access requires configuration permissions. Switching sections retains drafts in memory. Save changes before reloading.

From a matched bank reference, choose **Review payment and 835**. On the payment, expand **Compare 837 and 835** to check the billed charge, approved adjustment and payment against the generated 835 for each service. The delivery status describes the file. Bank settlement and returns determine net paid. A returned payment keeps its original 835 amounts for review.

### Review several services on one claim

Under **Local claims → Files and history → Review 835**, use **Open original 837** to inspect the Operations receipt or **Compare service payments** to open the payment. For multiple services the comparison shows totals before the individual lines. Check the billed amount, adjustment and approved payment against each reported service. A payment can still be awaiting settlement when an initiation-triggered 835 is available.

The generated local format uses consecutive 837 service numbers starting at one and the same line order in the 835. An equal claim total cannot verify a shifted payment between services. When verification fails, check the receipt and approved pricing before reconciling. If the server withholds the 835, follow the displayed verification instructions. Partner service identifiers and sequencing still require confirmation.

### Investigate a disputed 835 service

In the **835 response** card, **Services to check** identifies disputed service positions and the fields that need review. Select **Review source 837** to open that claim's original Operations receipt. Compare the reported positions with approved pricing and the archived file. Operations owns the content review. Finance should keep reconciliation on hold and avoid repeating the payment.

The card lists check names only. If the document cannot be tied to the claim, the service counts differ, or the source positions are ambiguous, use the document-level guidance. A missing list does not verify a match. Resolving the source discrepancy requires separate evidence. Viewing the receipt never clears the hold.

### Record the need for a service correction

From a disputed payment, choose **Operations service review** to open Exceptions. A reviewer can inspect the 837 and the affected service checks. An Operations administrator or the synthetic sandbox can confirm that the submitted services and approved pricing were compared, then select **Record correction needed**. The record is internal. No notice goes to FinThrive, no replacement 835 is issued, and the bank and claim state stay unchanged.

**Audit trail → 835 service correction needed → Reviewed services** shows the affected positions and checks at the time of review, the document reference and the audit event. A change to the source, pricing or disputed payload requires a fresh review. Prior reviews remain visible as history when the original discrepancy no longer matches. A review that cannot be verified should be investigated by Operations. The current workflow stops at correction pending until verified evidence is available. No production correction policy is assumed.

### Find 835 service work

In the main Review queue select **Operations** under **Filter by team**. Search for the task name and choose **Open service review**. Back returns to the filtered queue. In Local claims, open **Run tools → Open worklist → Needs attention** to filter across runs.

| Task | Action |
| --- | --- |
| Review 835 services | Compare the affected services with the original submission and approval. A material change to previously reviewed evidence brings the claim back here. |
| 835 correction pending | The current evidence was reviewed. Follow up on the correction while reconciliation remains on hold. |
| Verify 835 review history | Check the audit trail with Operations before recording another review. |

The general 835 mismatch filter still includes these claims. Specific service filters open the exception review. Other unresolved payment and intake checks stay visible. The worklist contains no disputed service values.

### After restoring an 835 dispute

If **Verify 835 review history** appears, open **Operations service review → Audit trail**. Check that the saved service review belongs to the claim and original 835 and that the audit event identifies the Operations role. Restore missing evidence from a verified backup before continuing. Another confirmation cannot replace the missing record. A matching 835 alone cannot clear this hold.

A changed 835 requires fresh review. Once the original verified evidence is restored, earlier findings remain in the claim history. The normal response checks and Finance reconciliation still apply. Never resend the 835 or repeat a payout to repair an audit gap.

### Patient link verification in Local claims

When a claim shows **Check patient link**, open **Patient and coverage**. The summary shows the first failed check and the count of additional findings. Expand the card to review every finding. Both assisted and manual guidance direct the hold to Operations.

- For a missing or conflicting registry link, compare the individual identifier with the record created at intake. Shared subscriber coverage cannot establish an individual match.
- For a member or payer discrepancy, compare the original 837 with the recorded submission and eligibility evidence for the service date.
- For receipt, duplicate or archive discrepancies, establish the original receipt and verify the archive before relying on the linked file.

The comparison uses synthetic fixture identities and stored receipt metadata. A reference mismatch does not by itself prove the archived bytes changed. The hold hides the patient link and coverage. It never edits a registry record, chooses an MPI identity or approves a payment. After authorized recovery of the original evidence, refresh and confirm all findings have cleared before continuing review.

### Receipt checks

The review queue and worklist flag patient link problems and hide unverified member identifiers. A receipt or archive conflict withholds the 837 preview. A registry disagreement alone leaves the verified submission available for comparison. Open **Patient and coverage** for the specific checks. Operations receipt links stay in Operations. See [Inspect a received 837](LOCAL_EVIDENCE.md#inspect-a-received-837) for field navigation and synthetic file limits.

### Approval audit handoff

Finance opens **View audit trail** to compare signed handoffs with approval, reservation and payout records. **Flag for Operations** requires confirmation. The referral records a timestamp and actor, keeps the original claim revision intact and appears in Operations alerts. A repeated request for the same claim cannot create a second referral. A note or referral never authorizes payment.

If a handoff fails, read the message in the claim sidebar. Select **Recheck records** to retrieve current approval and referral evidence. A successful recheck shows the time and the team still responsible for an unresolved hold. If Operations already received the referral, wait for the signed records to be corrected. If no referral was recorded, Finance can confirm a new handoff after resolving any access issue. A failed refresh leaves the hold in place. Rechecking never submits another referral or retries payment.

```mermaid
flowchart TD
  A[Approval evidence fails verification] --> B[Finance checks signed records]
  B --> C{Confirm referral?}
  C -->|Cancel| B
  C -->|Confirm| D[Operations alert and claim audit entry]
  D --> E[Verify original records and recheck]
  E -->|Still inconsistent| D
  E -->|Verified| F[Clear referral alert and retain history]
  F --> G[Evaluate remaining payment and remittance controls]
```

### Resolution paths and follow-up

Open **Resolution paths** on an assigned exception. The drawer separates the evidence to compare, the internal owner and the circumstances that warrant outside help. A role view never grants new access. The receipt and document references are local pointers. Verify the full exchange control and destination before contacting a partner.

- Integration checks the archived interchange, acknowledgment and pickup evidence. A reused interchange control needs a unique replacement. A confirmed duplicate stays rejected. A missing acknowledgment requires a status check before retransmission.
- Claims Review asks WakeMed Revenue Integrity about source coding or distinct encounters. An internal missing rate belongs with Finance and Pricing. Benefits verifies coverage or participation with the authorized source.
- Finance looks up existing bank instructions and open funding requests before taking further action. A reply never authorizes another transfer.
- Operations uses **Review resolution options** for referred approval conflicts. Original evidence must be verified by the audit administrator. When records are unavailable or conflicting, prepare the internal escalation for an authorized re-review decision. Keep payment and remittance held.

**Prepare follow-up** opens an editable template. The app does not send, save or count a draft as a contact. Use the approved channel, track the request there and compare the reply with the original receipt and request. Follow the agreed escalation clock and preserve unresolved holds. The app cannot replace missing signed records.

The approval comparison runs locally. Optional model guidance for matching evidence patterns is prepared offline with the fixed exercises in `scripts/analysis/recovery-guidance.mjs`. No claim, note, identifier or amount is sent to the provider. The model does not adjudicate claims. Unmatched evidence stays in manual review. Use `node scripts/verify-resolution-rows.mjs PORT` to compare every queue row to its local detail and check path coverage. This checks routing, not external delivery or partner acceptance.
