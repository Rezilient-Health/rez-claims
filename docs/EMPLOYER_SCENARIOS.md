# Employer groups, identity and reporting test plan

Jamie raised these scenarios on December 17, 2026. They are proposed acceptance tests for a synthetic pilot. They do not authorize new pricing, identity merges, benefit decisions or access. Track implementation separately from this plan.

## C2.6 synthetic results

Run `npm test -w @rez-claims/domain` for the [six routing tests](../packages/domain/tests/syntheticRouting.test.ts). The independent dry run covers ID-01 through ID-04 and GR-01 through GR-03 at the rule level. A family number returned two active records for each of the first two labeled people. A verified individual discriminator selected the expected person in all three labeled cases. This small fixture does not measure real-world accuracy or resolve whether MPI is required.

Three claims in one simulated batch used three different synthetic contract versions across two employers and two systems. The existing line calculator used the selected rate in each case. Missing identity evidence, overlapping routes and mixed funding accounts prevented a usable route. The experiment assumes trusted group, issuer, system, location and individual identifiers. Confirm their sources before connecting it to intake.

The dry run does not persist identities, activate groups, update payments or produce audit events. The setup test exercises missing field and role checks only. Production readiness, real roster accuracy, persistent replay effects and onboarding audit history are still open.

## Dated setup review · RP-1733

In Operations → Employers, Admin selects the reporting group, dates and required plan and site. Choosing a professional or hospital outpatient claim adds the comparison permission check. Select a provider network to require that version throughout the period. Narrowing by site never removes group-wide eligibility gaps.

For a multi-line claim, check the whole interval between the earliest and latest service, including dates without a line. A temporary change or gap at the selected site sends the comparison to Admin for review. Continuous renewals with identical assignments are allowed. This check cannot deny coverage or authorize payment.

Check a period spanning a network change. The affected dates should show the mismatched version. A site with comparison off or an excluded form needs review even if another site allows it. A site-only result checks setup without certifying a claim type. The recorded-claim preview compares enrollment and location independently. It cannot authorize funding, change the assignment or bypass the separate claim processing gate.

## What we can test today

The local fixture namespace links repeated person tokens across runs. A malformed claim without a token remains unlinked. The current eligibility check uses a synthetic employer and payer. The worker picks one schedule per batch. Reports summarize operations by receipt date and source. These checks do not establish that eligibility identifies a person uniquely, that two systems can share an employer, or that external reports are ready.

## Proposed records and test data

Keep the claims person ID stable and opaque. Give the employer group, plan, coverage enrollment, provider system, location, contract version and funding account independent identifiers. Record the issuer and validity dates of each external identifier. Keep the future MPI link optional. A coverage change should not rewrite an earlier claim's evidence. A group association for coverage or reporting does not decide who owns the identity.

Use invented fixtures only. Group A has locations North and South, systems X and Y, and two plans. Group B also uses X. One family in A shares a subscriber number. Include a dependent, a member who changes plans and a member whose eligibility number also occurs in B. Include a provider with two locations. Send a mixed file containing claims for both systems, then replay one and correct another.

## Acceptance cases

| ID | Exercise | Expected result |
| --- | --- | --- |
| ID-01 | Replay a claim, then renew coverage with a changed eligibility ID and an authoritative crosswalk | One claims person, distinct coverage records, original evidence preserved. A replay adds no utilization or payment. |
| ID-02 | Submit a subscriber and dependent with the same family identifier, then omit the individual discriminator | Two people when supported by evidence. Ambiguity goes to review without an inferred merge, even if both are eligible. |
| ID-03 | Reuse an eligibility number in group B, omit the issuer or supply conflicting MPI evidence | No cross-group data leak or automatic link. Record candidate count and reason for escalation. |
| ID-04 | Compare eligibility-only matching with independently labeled synthetic truth, then repeat with verified identity evidence | Report correct unique matches, wrong links, missed links and ambiguous cases by scenario. Investigate each wrong link. Decide on MPI needs from evidence. |
| GR-01 | Configure group A with two systems and group B with a different contract for X. Process all three combinations in one file | Resolve group, plan, system, location, contract and funding route per claim and service date. Verify each line's schedule version. Never inherit the first claim's route. |
| GR-02 | Move a member between locations, submit a late claim, overlap two contracts, then omit a required route | Use service-date coverage for the late claim. Hold conflicting or missing routes. Do not default to the newest contract or another group's account. |
| GR-03 | Onboard a synthetic group and omit the plan, roster mapping, schedule, funding route or reporting scope in turn | Show each missing prerequisite before activation. Verify role permissions, audit history and isolation from existing groups. |
| PL-01 | Run the same service under a standard plan and a high-deductible plan with an HSA indicator. Test below, at and above the remaining deductible | Use independently approved plan examples for allowed, member and plan amounts. The indicator alone cannot determine responsibility. Missing plan or accumulator data holds affected decisions. |
| PL-02 | Exercise individual and family limits, simultaneous claims, benefit-year rollover, late claims, a reversal and a replay | Validate with the designated accumulator source. Apply each event once, reverse the original effect once and reconcile balances. No automatic member billing in this exercise. |
| RP-01 | Produce employer utilization and financial totals by group, period, location and system | Separate people, encounters, claims and lines. Show billed, allowed, member share, plan liability, net payments and returns separately. Reconcile against the ledger and exclude duplicate counts. |
| RP-02 | Compare billed charges and an approved benchmark against the same allowed amounts | Name the baseline, date basis, exclusions and calculation. Show contractual discounts separately. Suppress savings when no baseline is approved. |
| RP-03 | Produce an authorized carrier or stop-loss detail extract for one group and policy period | Reconcile person-level detail to the same scoped totals. Verify incurred versus paid dates, reversals, resubmission and exclusion of unrelated groups. No eligibility or reimbursement decision inferred from the extract. |
| YZ-01 | View the same fixture as an internal reviewer, employer analyst and carrier recipient in a proposed Yuzu view or export | Verify allowed fields and group scope for screen, download and direct requests. Employer summary has no person-level drill-through by default. Keep partner file transfer separate from employee access. |

## Decisions before implementation

1. **Eligibility and identity** — Obtain a synthetic sample of the roster layout and confirm person-level identifiers, dependents, identifier reuse and the authority for linking records. Organization ownership remains deferred under C2.5.
2. **Routing** — Confirm group hierarchy, service location evidence, contract precedence, funding and return destinations. Separate the submitter from the employer and health system.
3. **Benefits** — Establish who calculates cost share and owns accumulator balances, including adjustments and reversals. Confirm whether the claims platform consumes results or calculates them. Keep current payment behavior unchanged.
4. **Reporting** — Agree on utilization definitions, savings baseline, date basis, stop-loss audience, field list and delivery format. No external exports are enabled by this plan.

Start with ID-02, ID-03 and GR-01. They expose whether a successful eligibility lookup can still select the wrong person, contract or funding account. Record expected versus actual results, claim trace, version IDs and reconciliation differences for each run.

## Review queue coverage comparison

Use **Employer coverage** on the main review queue or under **Submissions** in Local claims. The group comes from the current synthetic enrollment history for the claims person. Every service date must match exactly one coverage term and all terms must agree on group and plan. A renewal can change the eligibility identifier without breaking the match.

| Filter | Meaning |
| --- | --- |
| A SYN group code | One group and plan cover all service lines. |
| Missing identity | Intake could not link the claim to a synthetic person. |
| No coverage | At least one service date lacks a registered term. This alone does not establish ineligibility. |
| Overlapping coverage | Several terms match a service date. Confirm the correct enrollment before routing. |
| Group or plan changed | Lines span more than one group or plan. |
| Outside local comparison | S3 rehearsals and replay runs are excluded from registered payment comparisons. |

These labels are a current comparison and may change as registrations are added. The original run keeps its pinned roster, price and funding. The filter never assigns identity ownership or grants access to an employer. For this local exercise, sandbox, admin, reviewer and benefits see the derived label. Pricing, finance and observer do not receive it. The employer directory and registered payment report remain admin and sandbox only. Confirm production permissions separately.

## Audience-specific CSV checks

Open Operations → Reports → Audience preview. Each preview and CSV request uses the same group, site, audience, date basis and inclusive period. The download endpoint rechecks the current session and generates a fresh report. It rejects duplicate filters, unknown fields and invalid dates. An empty scope has no download. The filename records the selected filters. CSV amounts are integer cents.

| Local role | Employer summary | Carrier detail |
| --- | --- | --- |
| Admin or sandbox | SYN-A and SYN-B | SYN-A and SYN-B |
| Observer | SYN-A | No access |
| Finance | No access | SYN-A |
| Reviewer, Benefits or Pricing | No access | No access |

The sample preview checks the selected group before applying location or date filters. Each encounter reference must identify one person within the group. Multiple claims and sites may share that encounter. Conflicting ownership, invalid dates or conflicting copies of a posting ID block the preview and export, even across the period cutoff. Identical journal retries count once. Confirm partner identifier scope and cross-system matching before production use.

Employer rows aggregate by site and system. People and encounter counts are distinct within each row, so use the on-screen overall counts for a person who attended multiple sites. Missing benchmark values leave savings blank. Carrier rows include fictional claim, encounter and person identifiers. Payment dates select the original payment cohort. Later returns affect that cohort only through the selected end date. These test grants do not provision external logins or authorize delivery to an employer or carrier.

**Check the sample savings calculation** in Operations → Reports → Audience preview. Select SYN-A, all sites, service dates and calendar year 2026. The fictional SYN-REFERENCE-2026 baseline covers two of three claims. North shows $195.00 in reference amounts less $150.00 allowed, or $45.00 in sample savings. Its $100.00 contractual discount is billed less allowed. South has no reference amount, so South and the combined report suppress savings. A zero reference counts as present and a negative difference stays negative. Bank returns affect net paid without changing the allowed comparison.

The employer sample CSV includes `benchmarkSource`, `benchmarkClaims` and `benchmarkCents` for each site and system. A blank benchmark total or savings means incomplete coverage. Do not sum available site savings into an employer total when another site is incomplete. The preview checks the group, audience, location, date basis and inclusive dates against the response before displaying results or offering a download. Registered employer reporting remains separate and has no approved savings baseline.

## Registered group payment checks

### Bank holds in Operations reports

The internal **Claims report** uses receipt dates in UTC and the selected exchange source. Finance, admin and sandbox reviewers can open **Bank holds** to inspect pending instructions, rejected instructions, reviewed rejections and disputed bank history. A reviewed rejection still reserves funds. The subtotal counts each pending or rejected reservation once and excludes disputed amounts. It is part of the outstanding balance.

The internal report separates **835 replies to confirm** from **835 acknowledged**. The trailing CSV column `repliesToConfirm` counts archived replies awaiting an administrator decision. An unconfirmed 999 acceptance does not count as acknowledged. Reply review leaves net settlement unchanged.

**Download daily CSV** requests a fresh Operations snapshot using the selected exchange source and inclusive UTC receipt dates. The browser checks the returned aggregate rows against the displayed report. If they differ, it discards the file and refreshes the totals. Review the new totals before trying again. Changing the selection or leaving the report cancels an unfinished download. The file contains daily counts and cents without patient, claim or bank identifiers. This internal report uses the same employee access as the Operations overview.

**Payment evidence** identifies claims that need an approval or reservation check and approved claims with unverifiable 999, 277CA or 835 history. An invalid shared reservation affects every member of that group. A documented pending or rejected 835 response remains reportable. Select **Review claim** to inspect the original records.

If any selected claim has disputed bank or payment evidence, payment totals and the daily CSV are withheld. The daily table marks the affected dates. Open **Review claim** to compare the instruction and audit trail. The registered payment report verifies the entire selected run and any baseline before applying service dates or employer filters. A bank or payment evidence conflict blocks those exports even if the affected claim falls outside the requested period.

The audience preview uses separate synthetic records for YZ-01. The observer test role can preview an employer summary for SYN-A. Finance can preview carrier detail for SYN-A. Neither audience receives the internal bank hold list or bank references in the preview or CSV. These test grants do not enable partner sign-in or a live Yuzu integration.

### Registered employer totals

In Operations → Reports, an administrator or sandbox user can choose one completed local run and select a registered employer. The selected employer limits matched group rows and the CSV. Choose all groups to see the full run summary and unresolved coverage counts for reconciliation. The sample audience preview uses a separate set of fictional claims.

Use **First service date** to compare a period across both runs. Both endpoints are inclusive. Clear the dates for the entire run. This local reporting convention puts a whole claim in the period containing its earliest service date, regardless of line order. All lines still need coverage. Later payments and returns follow the claim, so historical figures can change. Cash reporting and production period rules require separate review.

The API checks the complete run before applying a period and reconciles the selection against a separate sum of its settlement and return events. Incomplete or reversed ranges hide all amounts and downloads. When a selected employer has no claims in the period, the filter remains selected. The report version covers the dates and both runs. Both CSV filenames include the dates when a period is selected.

Expand **Break down by system and location** to see each matched plan split by synthetic site. The location comes from the routing exercise profile because the generated 837 lacks verified site evidence. Never derive a location from billing NPI alone. A site counts only when every service date has exactly one route for that employer, plan, system and location. Missing or conflicting evidence stays in **Unverified site** under the matched plan. Missing or conflicting coverage remains outside all employers. Changes in site attribution invalidate a previously displayed download version. No route changes the original approved amount, pricing, payee or identity ownership.

The report verifies that site claims, lines and financial totals add back to each plan. Distinct people can appear in multiple rows. Use the plan and employer totals for deduplicated counts. A generated fixture with two systems and plans under one employer exercises this in the mobile walkthrough.

The API rebuilds the download using current enrollment history and the recorded service dates. Every included claim needs one matching recorded approval amount. A missing approval amount on a legacy run prevents a verified export. Settlement and return events must reconcile to the journal. The report records billed less approved in cents. This difference is not evidence of benchmark savings. There is no approved benchmark for these runs.

The default CSV includes only matched group and plan totals. Expand **Break down by system and location** and select **Download site CSV** for one row per employer, plan and site in the selected run. Both exports use integer cents. A site status of `synthetic` identifies a fixture site with matching routes. An `unverified` row has blank system and location fields and keeps its financial totals. Neither export contains person identifiers. The site download requires the version of the displayed report, including the baseline when selected. If either run changes, refresh the figures before downloading.

Under the comparison, expand **Compare systems and locations** to see baseline and selected amounts for every site appearing in either run. Compare net, outstanding and returned amounts. A row with no approved claims in a run is shown explicitly. The comparison never combines the two runs into one total.

Replays and S3 rehearsals are outside this report. One person enrolled in several plans may count in several rows. Use the full run people count for unique individuals across the run. If later enrollment changes make a selected group unavailable, select a current match. An old group link will return no file when there are no matching claims.

Run `node scripts/registered-report-browser.mjs` with a built workspace, Chromium and disposable PostgreSQL available. The drill starts a temporary web preview and uses three generated runs to check a two-employer run, unmatched and overlapping enrollment, a bank return, mismatched approvals, a role restriction and a mobile download. The phone test holds an authorized CSV response while another tab switches to reviewer. It checks that the report disappears, the pending response saves no file, sign-out leaves Demo available and restoring sandbox access starts with a clean employer filter. Tabs use BroadcastChannel when available and recheck access through the session API. Previously saved files remain on the device. This is an internal synthetic comparison. External distribution and production group authority remain open.

Choose a baseline in **Operations → Reports → Compare all groups** to compare two completed local runs. The change is the selected run minus the baseline. Group and plan rows appear even if they have approvals in only one run. Both runs use one repeatable-read database snapshot for enrollment and payments. Select **Refresh payment report** after an edit to check both runs together. If either run fails verification, the panel hides cached figures and the download until the problem clears or the baseline is removed. Repeated test cohorts are never added together. Changing the primary run clears the comparison.

Selecting an employer filters the summary, plan rows, CSV and both sides of the comparison. Each employer total counts a person once across plans. The report checks each employer’s financial and claim totals against its plans and reconciles those totals plus unresolved claims to the run. Only the unfiltered view includes unresolved claims. A missing baseline group appears as no approved claims. These filters are for internal analysis. They do not grant external organization access.

If Operations detects a bank conflict in the selected run or its baseline, the registered payment panel hides the totals for both runs, removes export controls and cancels downloads still in progress. **Refresh payment report** checks the latest Operations evidence during a hold. When the evidence clears, the panel requests a new report for the same selection. Receipt-date filters on the daily report cannot clear a registered report hold.

A **Shared bank reference** can involve a third run outside the comparison. Review each owner of the reference in **Payment evidence**. The browser checks the complete Operations overview before displaying cached figures. The server checks settlement and return history in the same database snapshot as the report. Selecting another group, a single site export or a period with no service dates cannot bypass a dispute in either run. An unrelated run remains available on its own.

### Download checks

The internal report supplies a version derived from its verified aggregate data. In comparison mode this covers both runs. The download button submits that version with the selected run, group filter and any baseline. The server rechecks access and rebuilds the report before sending a file. If a payment, return or coverage change affects the displayed report, the server returns HTTP 412 and the panel refreshes. Review the new amounts and tap Download again. Changing the selection cancels an in-progress export.

Existing single-run requests without a version still return the latest verified CSV. Comparison exports require a version. The version is a consistency check. Every request requires the same reporting permission.

## Funding simulation

In Operations → Payments, select a completed local run with approvals awaiting reservation. The simulation treats that run's pending approvals as one comparison cohort. The original local bank still uses SYN-E. No proposed account, payee or hold changes the recorded claim, creates a TRN or authorizes payment.

An approval with conflicting receipt, acknowledgment, identity, duplicate, roster or schedule evidence stays out of account demand. The same applies to disputed approval, bank or 835 records. Follow the claim link to verify the original evidence with the named team. Other pending approvals can still be compared, but the run cannot show fully covered while an exception remains. A failed refresh hides the simulation.

The mixed employer fixture assigns SYN-A two payees sharing SYN-FA. SYN-B uses SYN-FB and shares one payee with SYN-A. Each proposed batch has a single employer, funding account and payee. Expand a batch to see amounts and open its claims. Try a missing location route, conflicting identity or missing payee to see affected approvals leave the proposal. Existing reservations, settlements and returns are outside the comparison.

Production approval batches, authoritative payee mappings, funding sources, trace linkage and separation of preparer and approver require finance review under section 12 of the build handoff.

Enter a hypothetical dollar balance for each employer account. Two payees on the same account compete for the same dollars. Surplus on another account cannot cover a shortfall. One cent short keeps the entire proposal waiting. The inputs stay in the current view until cleared or the run changes. They never replenish the simulated bank.

### Payment evidence

The local simulation assigns separate fixture identities to the reviewer preparing an approval and the finance operator reserving funds. Reservations check the saved approval actor. Payout, return, registered financial reports and 835 verification also check the saved reservation actor when a reservation exists. Missing or unexpected actor evidence requires review. Existing records are never rewritten to fill in identities.

Each approval and reservation needs one matching claim audit entry. For signed actions, the reviewer and Finance employee must differ. Each reservation in a batch must match the employee who reserved the group. A separate Finance employee can initiate payment if they did not approve the claim. The bank dispatch audit must identify that employee. Missing or conflicting entries pause the affected payout and reports. Check the original audit trail and group membership before recovery.

**Verify approval audit** routes the claim to Finance. In **Run tools**, choose **Operational alerts** and filter by Finance, or open the worklist and select **Check approval audit** under **Needs attention**. Resolving the audit discrepancy can reveal an existing bank rejection that still needs review. Open the payment and select **Audit trail** to compare the recorded approval and reservation. Operations staff with audit access can select **View signed and service audit records** to inspect that claim's signed history. Finance should keep the payout on hold until the discrepancy is resolved and the claim passes verification again. A separate **Check bank history** warning calls for checking the bank statement.

Sandbox role switching can simulate both steps in one browser. This verifies event consistency only. Production separation of duties still requires distinct authenticated employees and approved permissions.

### Group reservation trace

When a reviewer’s approved claims are reserved together, the local database now saves the exact claim IDs, pre-reservation versions and cents with one batch trace. The append-only record, audit entry and reservations commit together. A mismatch on any member blocks the affected group’s payout and outbound 835. It also prevents a verified registered report for that run. Individual reservations have no batch trace and keep their own evidence checks.

Earlier grouped reservations without this independent record require review. No claim history is reconstructed. The trace is an internal reservation identifier. Partner TRN rules and actual bank release remain open.

Under **Operations → Payments → Reservation checks**, expand a batch to compare each approval against the corresponding reservation. The claim name opens the review workspace. **View 837** opens the original receipt’s verified synthetic reconstruction, including when the receipt is outside the current File intake page. A failed check opens automatically. Finance should compare all linked claims with their original approvals before investigating the discrepancy. The claim page, settlement review and return action pause affected payments. Other independent reservations remain available.

To find discrepancies across runs, open **Local claims → Run tools → Open worklist** and choose **Reservation mismatch**. Each affected claim appears once, even if the same claim belongs to a saved batch and has a different recorded trace. The worklist suppresses instructions to reserve, initiate, confirm settlement or reconcile until the check passes. Open the claim and choose **Review batch evidence**. Operational alerts also flag each affected claim with its intake date. Resolving the source discrepancy clears the derived alert on refresh. No automated repair or financial action occurs.

### Comparing family deductibles

Reset examples in Benefits and select Aggregate. Either person can meet the shared family deductible. With $800 already credited against $1,500, the first $1,000 service uses $700 of deductible plus $60 of coinsurance. Add the earlier $500 example to see the first service change to $360 in member responsibility. Reverse the added service to restore $760. Embedded applies the smaller remaining individual or family amount. Changing the HSA indicator alone leaves both designs unchanged.

Claim comparisons use separate fictional balances. Changing designs resets deductible progress to the sample. Neither comparison writes to a claim or authorizes a plan.

### Checking a late service in Operations → Benefits

Reset examples, then add the default $500 subscriber service dated February 1, 2026. In the standard example the added service assigns $420 to the member. The March subscriber service falls from $520 to $200 because the February service used the remaining individual deductible. Across both services the member total increases $100 and the plan total increases $400. The high deductible example assigns all $500 to the member.

The latest change lists the event first and then any other services whose deductible or coinsurance changed. Reverse the new event to undo both allocations. Replaying an event leaves the split unchanged. Missing opening evidence hides the comparison. These results use the same fictional opening balances for both calculations. No cost share is posted to a claim or sent to a member.

### Comparing services on the same day

Choose **Reset examples** and **Try same-day services** in Operations → Benefits. Both services now fall on March 10. The standard example has $700 of family deductible left. Subscriber first allocates $400 to the subscriber deductible and $300 to the dependent. Dependent first allocates the full $700 to the dependent. At 20% coinsurance the subscriber share changes from $520 to $200 and the dependent share changes from $440 to $760. Combined responsibility stays at $960. In the high deductible example each member owes the entire fictional $1,000 allowance under either ordering.

Only the comparison changes processing order. Event history, replay checks, reversals and the main results keep their original order. With three or more services on one day, the comparison shows the opposite order only. The benefit administrator still needs to confirm how simultaneous claims are ordered.

### Missing opening balances at rollover

In Operations → Benefits, reset the examples and choose **Try year rollover**. The January 1 service (SYN-3) lacks a 2027 opening balance. The example lists the affected service and withholds the combined calculation for both plans. Select **Missing 2026** to see SYN-1 and SYN-2 instead. **Missing both years** shows both groups. Replay does not add another affected service, and a reversal removes the original service from the list.

Select **Available** under Opening balances. The supplied fictional zero balance for 2027 lets the $500 January allowance count toward the new deductible. The standard example shows $1,460 in combined member responsibility and the high deductible example shows $2,500. No opening balance is inferred from a previous year's closing amount.

### Correcting an opening credit

In Benefits, reset the examples and open **Adjust opening balances**. Change the 2026 subscriber credit from $600 to $800. With the same services, the standard example assigns $360 to the subscriber for SYN-1, down from $520. Total member responsibility falls $160 and the plan share increases $160. The high deductible example still allocates both allowances in full to the members.

A $1,000.01 subscriber credit exceeds the standard example's individual deductible. Only that plan stops. A blank credit stops both examples for an available year. Marking a year missing disables its inputs and keeps the affected services on hold. **Restore sample credits** restores only the opening values, preserving the service history and missing-year selection. **Reset examples** restores the entire exercise. These changes stay in the browser and have no effect on claims or payment records.

### Checking a group transfer

In Operations → Employers, use **Enrollment history** to select a synthetic claims person. The list follows the person across registered groups even when the group editor is showing a different employer. Each entry shows the plan, dates, eligibility ID and individual ID. The existing administrator and sandbox permissions apply.

For a transfer on January 1, enter December 31 and January 1 as service dates. Each line should show the group active that day. When the groups differ, the combined claim shows **Group or plan changed** and stays outside either employer's attributed totals. An uncovered date shows **No coverage**. Concurrent active terms show **Overlapping coverage**. Only entered dates are checked. This read-only comparison uses the registered reporting rules and leaves eligibility, identity ownership, MPI linkage and funding unchanged.

### Reviewing a proposed route against full coverage

**Check a recorded claim** limits location choices to the selected employer and checks all registered enrollments for the claim's person and service dates. A date covered by a different employer or by overlapping employers needs Benefits review. Changing the selected employer cannot bypass an overlap. A claim spanning two plans within one group may have valid dated line matches. In that case the comparison retains those line details, warns about the plan change and hides the proposed schedule and funding account. A funding change across lines still requires Finance review. These checks affect the read-only simulation only.

### Checking employer setup on a service date

In Operations → Employers, select a registered group. **Employer setup check** defaults to January 1, 2026 to match the sample forms. Enter the date to test and choose a proposed reporting group. The proposal resets on an employer change. It does not grant access or persist a reporting permission.

The check lists active plan routes by system and location, their contract, schedule and funding references, and the number of active enrollments for that plan. Enrollment counts repeat across locations of the same plan. A missing route, plan without active enrollment, enrollment with no matching plan route, duplicate route, overlapping coverage or mismatched reporting group prevents a passing result. The check uses stored synthetic identifiers. A pass establishes neither financial authorization nor actual schedule, account or roster validity. Only administrator and sandbox sessions can inspect the setup.

### Finding a gap inside a service period

Enter **Check through** to include both endpoints. The setup check splits the period at each relevant route or enrollment change. It includes other groups' terms for people enrolled in the selected employer so that a brief overlap stays visible. Invalid dates hide the previous result.

Select **Required plan and site** to require a particular registered combination for the full period. A route at a second location cannot satisfy that check. Leaving **Group checks only** selected does not assume every historical site is required indefinitely. For example, if a north site ends April 30 and resumes May 2 while an east site stays open, requiring the north site identifies May 1 as the uncovered day. This comparison does not activate a route.

### Enrollment through a route renewal

The synthetic coverage editor and API accept a single enrollment spanning consecutive route versions within the same employer, plan, system and location. A new schedule or funding reference does not by itself end enrollment. Claim comparisons still check the dated routes and hold funding changes for Finance review. The employer check does not authorize payouts.

A June 30 end date and July 2 restart leave July 1 uncovered. The editor identifies the date where continuous coverage stops and the API rejects the write. Add the missing route or narrow the enrollment to the supported dates. A route at a different site cannot bridge the missing day. This synthetic setup convention does not decide who owns the claims identity.

### Single claim comparison for PL-01 and PL-02

**Compare cost sharing** runs the existing Benefits examples against the selected claim’s positive priced lines. It starts each illustration from its own sample balances. Edits in the Benefits lab and prior claims are excluded. The two possible family roles are hypothetical. Selecting a role creates no enrollment or identity link.

Services apply by date, then original line order. Each line rounds coinsurance to the nearest cent with a half cent rounded up. A missing date, unavailable year, incomplete price or inconsistent sum withholds the comparison. The displayed family remainder includes both members’ credits. **Individual met** credits just the selected person up to the individual cap in each plan. **Unknown** never supplies an assumed zero.

These are synthetic assumptions for testing. D2.4 still requires an approved plan, responsibility for calculation, accumulation source, sequencing rules and expected outcomes. No amounts enter adjudication, employer reporting, payment or the 835.

## Organization onboarding and payment setup

Open Operations → Integration → Onboard organization as an administrator. Settings → Organization onboarding opens the same workflow. Use synthetic codes only. A saved registration creates an employer group within the workspace. It does not create a tenant, a bank account, a patient identity or an employee grant.

1. Register the employer group with its identifier issuer and roster revision. Resume existing groups from saved history.
2. Confirm the plan, system, site, contract, schedule, funding reference and dates. Comparison stays disabled. Review enrollment separately with Benefits.
3. Check the connections provisioned by the host for the group. An unmatched group stays pending. The funding reference is a label and cannot grant access to a bank account. Integration checks the mapping against the approved funding records before connecting and testing.
4. Finance verifies the destination and funding account. Integration selects the verified connection for new reservations. Finance handles funding and payment approval separately. The current Stripe sandbox remains limited to its assigned batch, claim and provider.

Open Integration → Connections setup to resume an existing connection. Under Payment holds, check the owner, payer, approved claim and amount. Review connection opens the affected account directly for its owning team. Configuration changes refresh queue ownership without initiating payment or replacing existing reservations. See the enrollment workflow in Settings → Workflow diagrams.
