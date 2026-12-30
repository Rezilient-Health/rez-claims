# Fee schedule processing controls

RP-1724 and RP-1790 · Test worker only · [Routing diagram](workflows/schedule-gates.md)

## Service evidence before pricing · RP-1736

In the synthetic medical profile, an original bill may omit REF 6R. When provided, the line reference must be nonblank, occur once on that service and identify only one line in that claim. Operations requests a corrected source for ambiguous references. Keep the original archive and hold the entire affected claim. Never assign the first matching line, invent a reference or use assistance to choose between duplicates. A different claim may reuse the same reference. A replacement still needs verified stable controls for line comparison.

For the synthetic medical profile, read the statement period (DTP 434) at claim level. Require the corresponding SV1 or SV2 before accepting a service date (DTP 472) or line control (REF 6R). A misplaced segment sends the claim to Operations for source verification. Preserve the original receipt and request corrected data. Do not move fields between lines, compare partial amounts or link a replacement using the disputed evidence.

## Dated provider participation · RP-1731

[Benefits workflow](workflows/provider.md) · Test hosts can provision a scoped `providerRoster` with the policy. Existing profiles have no roster gate by default. A roster version binds the organization, employer group, verified-through date and dated records. A version cannot name two different rosters in the same configuration. Once provisioned, retain the roster when revising that policy. Never infer authority from an 837 or the Demo.

For an original professional or outpatient claim eligible for Pricing, Benefits opens **Operations → Claims → Verify provider participation**. Compare the billing provider and each required clinician on the service date. The comparison uses the full identifiers on the server. The employee sees the role, masked suffix, matched periods and any line override. Professional billing requires rendering evidence. The facility path checks attending and any submitted rendering provider. Production role requirements remain open.

- For missing, expired, overlapping or nonparticipating evidence, confirm **Record evidence request**. Benefits contacts the external source separately. Admin activates the corrected, provisioned policy under Reference data. Recheck the archived submission. Open **Previous Benefits reviews** for audited requests and masked role findings on the same assigned claim. Confirm the current roster independently. Pricing receives only the confirmed version.
- If every required role matches, confirm the review and choose **Confirm and send to Pricing**. The employee event and separate Pricing task are saved together. **Request clarification** remains available if evidence needs further review. No payment, enrollment, claim approval or external transmission follows from this decision.
- Run `node scripts/provider-review-browser.mjs` with the built workspace and disposable local PostgreSQL. For a separate Demo check, use WM-10479. New sample replies retain clinician role and reference. Earlier history retains only the evidence originally captured.

## Default behavior

All comparison and assistance flags default to off. The worker host supplies a versioned [ProcessingPolicy](../packages/contracts/src/processingPolicy.ts) for the authenticated organization and employer group. Never accept these settings from a claim, browser, model or file drop. The supplied subscriber group is checked against the host configuration. It cannot establish eligibility or organization ownership.

| Control | What it permits in the test worker | Additional checks |
| --- | --- | --- |
| professional | Compare original professional lines | Exact location, HC code, modifier sequence, entry and whole units |
| outpatient | Compare original 13x institutional lines | Exact facility, revenue code, procedure, entry and whole units |
| assistance | Offer a comparison for an unresolved rate | Pricing role, current evidence, individual preference and an unused authorized amendment |

The worker requires a signed version, matching source digest, inclusive service dates, explicit setting mappings and one exact per-unit entry for every line. A missing, competing, zero or excessive allowance leaves the entire claim held. One claim's comparison is independent of its siblings. Rate ranges, fractional quantities, visits, cases, drug conversion, inpatient grouping and percentage rules need separate validated methods. A range covering the same code, setting and modifiers blocks even an exact match on an original or replacement. Pricing must verify the method and precedence before rechecking signed terms. No automatic pricing fallback is configured. The drug-detail check looks for product segments and selected drug revenue codes. It is not a comprehensive drug classifier.

The existing private workbook preview stays browser-only. Opening a proposal cannot turn on processing. Under Operations → Reference data → Proposed fee schedules, choose a section to filter the source rows. Flags count rows with one or more source warnings. A clean row still needs approved terms, dates, units and mapping. No private proposal was promoted.

## Evidence and decisions

1. The explicit worker entry point `reviewTest837` verifies the archived receipt and registers the trusted synthetic control. Duplicate and conflicting receipts stop before task creation. Existing pollers and Demo continue to use their own workflows.
2. The store evaluates the service lines against the pinned database schedule. It saves immutable tasks by receipt and claim ordinal. Replaying unchanged inputs reuses the task. A changed schedule or policy creates a fresh evidence revision on reevaluation.
3. The worker host supplies a verified employee context for an explicit confirmation, dispute or request. The store rechecks current evidence, ownership and fingerprint. A confirmation can acknowledge a comparison only. Every outcome leaves payment disabled. A dispute or request records internal work and does not contact an external party.
4. Pricing compares a dated amendment for a missing rate. For outpatient services the amendment must identify the same four-digit revenue code as the submitted line. Ask for corrected terms if the code is absent or differs. For professional services compare place of service without a revenue code. A match still requires an approved schedule change. The helper uses the existing manual question and evidence requirements. It does not perform inference or grant an adapter document access.
5. A correction or void needs one verified original in the same organization, group and form. Prior payment or remittance exposure requires Finance review. Payment amount, trace, settlement, 835 discrepancies and acknowledgment are separate checks. These decision helpers run against supplied test history and comparison results. Connecting live history, posting reversals and sending corrected remittances remain open.

## Verify

Run `npm run check`, then `npm run replay:837`. The task report separates the disabled default from an explicit fictional comparison profile. Run `node scripts/schedule-tasks.postgres.mjs` and `node scripts/schedule-scope-browser.mjs` with the local sandbox database available. The database drill uses an isolated database and a fictional signature.

## Managed employee review

A trusted host creates one `createScheduleTasks(...).workspace(host)` per employer group. It supplies the approved profile list, trusted test route and verified archive reader. Retain the active profile during deployment. Resolve the workspace from verified employee membership through the schedule access callback on `createApiServer`. The standard local server has no such membership resolver. Simulation roles and Demo cannot enable this panel.

1. In **Operations → Reference data**, an administrator reviews the group, version and settings and explicitly confirms activation. An enabled comparison requires a signed schedule with matching digest and mapped per-unit entries. To suspend comparisons, provision a newer revision with both settings off. No browser request can supply a new rate or edit a profile.
2. The worker calls `process(receiptId, ordinal)` for each registered, scoped receipt. After a change call `recheck()` to replay prior managed tasks. Pending rechecks remain counted for Operations. Failed reads need investigation and a new worker pass. The previous revision remains in history.
3. **Review queue** and **Operations → Claims** show the assigned team's current tasks. Inspect the service evidence, choose a finding and check the confirmation box. Only a complete comparison permits confirmation. A dispute or evidence request records an internal finding. The source and policy are checked again on submission.
4. A trusted history reader may supply verified prior controls and an independently matched settlement snapshot for the receipt and ordinal. Refresh after evidence changes. A missing original remains with review. A prior payout or remittance requires Finance. A balanced settlement still needs reversal review. The host must ensure consistent snapshots. The isolated void flow below records a test offset and stages an approved test document. It has no external effects.

Run `node scripts/schedule-inbox-browser.mjs` with the isolated database available after building. This exercises the managed host with disposable employee identities. Production directory mapping, authoritative history feeds and partner signoff remain open.

## Pricing investigation lab

With the local AI lab enabled, start `npm run ai:lab` and open **Operations → Tests**. Select a fictional missing rate, dated amendment or competing entry and confirm the scenario. The lab accepts only fixed case keys. It passes fictional facts through the shared question, citation checks and configured model adapter. An applicable amendment leads to a linked recheck for human review. Missing terms or precedence require written clarification from Pricing. An invalid response leaves the manual check available. The lab has no access to managed review actions or real claim data.

## Isolated managed processing

Run `npm run build` and then `node scripts/managed-processing.mjs` with local test PostgreSQL available. The drill creates a disposable database and signs short-lived employee tokens. It exercises two distinct roles at phone, tablet and desktop widths. It leaves the regular sandbox and Demo unchanged.

For a dedicated installation use `docker compose -f compose.yaml -f compose.managed-test.yaml --profile app config --quiet` to validate the overlay. Keep a separate database, archive and gateway for one test employer. The overlay uses separate volumes and loopback ports 4320 and 4321. The API reads the archive through a read-only mount. Keep the following inputs local under `.local/managed`.

| Input | Trusted source |
| --- | --- |
| public.pem | Test issuer public key in SPKI format. Keep the signing key outside the platform. |
| sessions.json | Current internal directory bindings validated against ManagedSessions. Bind each tokenId, sub, employeeId and workspaceKey to a grantId and expectedRole. Give every session a fresh token ID and workspace key. |
| grants.json | One EmployeeGrants entry per internal employee in this employer deployment. Each entry provides grantId, employeeId, sub, organization, group and role. Only the internal directory assigns the role. Rotate the grant ID on reassignment and issue a new session. Remove the grant to revoke access. |
| workspace.json | ManagedSettings with provisioned profiles and receipt assignments. Pin each receipt ID, archive digest and claim ordinal independently. Supply only synthetic approved terms or financial snapshots. |

The gateway must attach the short-lived bearer credential to each request. The [test verifier](../apps/api/src/employeeAccess.ts) accepts only its disposable issuer and lab audience. The directory is read again at submission. The disposable issuer asserts employee identity only. Tokens carrying groups or role are rejected. The test host checks both bindings and the shared PostgreSQL sign-out ledger before authorizing requests. Sign out of Claims revokes the current credential across tabs and API restarts. The gateway must stop attaching that credential and require a fresh login. This does not sign the employee out of other apps. Live Okta comes last. No fallback session is available in managed mode. Existing Operations data in the dedicated database must belong to the same employer.

The worker registers assigned archives on its first active poll, on restart and after a policy revision changes. Successful items are skipped for the rest of that revision. Failed items remain pending for another pass. Replace the trusted snapshot and restart both services for new assignments or evidence. An activation changes the processing scope without signing a schedule or modifying historical claims.

### Pricing

Opening a rate review in Operations checks the selected task against its current assignment and the original 837 digest. Listing tasks does not fetch archived files. If verification fails, Operations must restore the matching original before Pricing can retry. A successful retry restores review access and leaves the disposition unchanged.

Optionally run `node scripts/analysis/prepare-guidance.mjs` to evaluate fixed lab questions. The optional guidance field requires a validated pair of results with exact source citations and gaps. Regenerate older uncited test guides before use. An unavailable or invalid guide leaves manual review enabled. The model receives fictional questions independently of any receipt. The application compares the selected line against the approved amendment locally. A missing guide or disabled policy leaves the manual review available.

For a missing rate, inspect the service, modifiers, setting and dates. Confirm inspection to see the prepared suggestion. Accepting it selects a draft request. Declining leaves the manual finding available. Recording the finding requires a separate confirmation. Both decisions retain the hold. A matching amendment cannot create a payable rate.

### Finance

Only a verified void with a unique original, matched settlement and acknowledged remittance qualifies. Confirm the settlement first. An independently approved correction must match the supplied source hash, original reference, provider, billed and paid amounts and payer control before Finance can record a local offset. Confirm staging separately. Both void and replacement corrections require the same fixed test sender and destination qualifiers, empty authorization and security fields, 00501 version, nine-digit interchange control and nonpayment instruction. A new digest cannot override a profile mismatch. The immutable step record stores the negative amount once per scoped original and quarantines the supplied test 835. Replacement pricing, actual bank recovery, partner-format certification, publication and acknowledgment of the correction remain separate work. The abbreviated test envelope cannot establish production acceptance.

## Unpaid voids and reversal retries

Claims Review confirms an unpaid frequency 8 request against a verified unpaid original with no remittance. Record the decision without creating a ledger entry or staging a correction. Request evidence or dispute when the references cannot be confirmed. A scoped original can have only one unpaid void or one financial reversal. Rechecking an identical assignment retains the recorded result across schedule revisions. A failed offset rolls back the audit event and blocks staging until Finance successfully records the reversal. External reporting requirements remain open.

## Original claim identity across files · RP-1724

For managed corrections, match the verified 837 reference to the assigned original. Within the employer and group, a payer control for one claim form can identify only one original. The original must also keep the same form and control. The first verified pairing links to its immutable task. Processing under the employer and group lock prevents two concurrent files from establishing contradictory pairs.

A conflict routes to Claims Review for source confirmation. Retain the original, hold the incoming correction and obtain the verified original ID and payer reference before reprocessing. No comparison, void, reversal or payment is authorized by this check. Historical replacement and unpaid void evidence with both identifiers is carried forward. Older records missing the control still require verification against the archive. There is no automatic correction of an erroneous existing link.

### Restoring original links

Check links by receipt and claim ordinal across revisions as well as by scoped original ID and F8. A restored row can point to the correct task but carry two different identifiers or a different employer, group or form. Route that conflict to Claims Review without inserting a replacement link or authorizing a void. Operations verifies the archived submission and restores the original association before reprocessing.

When a lookup is missing, the managed processor checks prior task evidence under the same employer and group lock before creating a link. The original claim ID must remain unique across forms. The F8 payer control is scoped to its form. A conflicting pair or a second receipt using an existing pair goes to Claims Review. Prior financial activity keeps the Finance verification requirement.

New managed tasks retain the verified F8 alongside the original ID, including paid cases. Existing signed evidence is unchanged. When an older task and the restored lookup both lack a control, the archived 837 is required to reconstruct it. Operations must reconcile missing historical controls against that archive before admitting a restored environment. An absent control cannot rule out reuse under a different original ID.

Run `node scripts/managed-processing.mjs` with a disposable database. The test removes paid and unpaid lookups, retries the same pair from another receipt, changes each side independently and verifies that a held submission cannot establish a new link.

## Unpaid replacements

Replacement comparisons are off unless an active profile explicitly sets `replacementComparison` to `true`. Omit that field to disable it. Professional or outpatient processing must also be enabled for the submitted setting. Supply an independently verified `unpaidOriginal` on the assigned receipt with original ID, payerControl, form, billed cents and explicit NONE values for payment and remit. Absence of a bank record alone cannot establish this status.

For unpaid institutional replacements, verify that every original service belongs to a 13x outpatient bill, including any removed services. If a different setting appears, Pricing checks the original 837I and keeps the comparison on hold. A corrected outpatient bill cannot establish the original setting. This restriction does not apply to professional places of service.

The assigned original needs a verified `comparison` snapshot with `stableControls` set to true and original `lines` containing control, service, modifiers, ISO date, location, revenue (null for professional), units and billed cents. Use only where the source confirms stable REF 6R values. Check every original procedure and modifier against the supported syntax, including removed lines. An unsupported code or repeated modifier requires source verification before a comparison can be confirmed. Unique controls identify added, removed and retained lines regardless of order. A change in any service detail marks the retained line changed. Missing or duplicate controls or an unbalanced original prevent confirmation. Pricing can request evidence or dispute the result. R08 tracks partner confirmation.

Pricing checks the original billed total against the replacement and compares each corrected line with a dated signed fee entry. The summary shows the billed increase or decrease and the total allowed by the signed schedule. Removed services contribute no replacement allowance. A disabled comparison has no allowance or inherited sign-off. Frequency 7 and the original payer control are preserved. Missing controls, conflicts, unsupported cases and unresolved rates prevent comparison confirmation. The reviewer can request evidence or dispute the finding. A prior settlement or 835 requires separate Finance review. Findings leave both the original record and payment hold in place.

A dated amendment comparison identifies differences in service, setting, location, modifiers and effective dates. The same evidence is available manually. After the employee confirms inspection, **Guided review** shows the question, the submitted line and date, cited fields, the dated amendment and any missing authority. A conflicting amendment leaves the applicable signed entry unresolved. If the guide disappears on refresh, the manual finding stays available without repeating inspection. Restoring guidance cannot replace a manual selection. No claim content is sent to a model.

## Missing-rate investigation · RP-1790

In the managed Pricing queue, open the affected service. The archived 837 line, active schedule dates and applicable amendment are pinned to the task revision. Confirm inspection before choosing a finding. The server reopens the archive and checks the active assignment, role, employee and evidence fingerprint.

| Available evidence | Pricing action | Recheck |
| --- | --- | --- |
| Amendment matches | Request a signed schedule revision | Compare the line after activation |
| Amendment conflicts | Request terms addressing the listed differences | Compare corrected terms against the original line |
| No usable amendment | Obtain a dated entry from the schedule owner manually | Wait for authorized terms |

Prepared guidance uses the shared decision table and an optional validated response for fixed fictional examples. Only the inspecting employee can act on the suggestion. Decline keeps manual findings available. Acceptance prepares a request for separate confirmation. Neither choice approves a rate. A recorded request remains visible as **Awaiting terms**. Pricing coordinates follow-up outside Claims. The worker rechecks the receipt after activation and preserves the prior finding. A new comparison requires a fresh decision.

Run `node scripts/managed-processing.mjs` after a build against disposable PostgreSQL. The three missing-rate cases verify employee inspection, decline, manual fallback, signed findings, review after reload, unchanged prior requests, stale submission rejection and recomputation of both lines. External correspondence and plan publication remain separate.

## Competing schedule entries

Pricing sees the affected archived service line, dated schedule and entries mapped exactly once to the site and revenue code. The entire claim stays held even if the employee can see only one eligible entry. Never infer precedence from entry order, amount or a matching amendment.

The assigned Pricing employee confirms inspection before recording a request or dispute. Obtain written precedence from the schedule owner outside Claims. No second investigation is offered without a source that can establish precedence. Recheck the archive after a corrected signed revision is activated. An inspection from an earlier revision or another employee cannot authorize this finding.

Run `node scripts/managed-processing.mjs` against the disposable test database to verify the two visible rates, excluded site, manual confirmation and held request. The [workflow](workflows/schedule-gates.md) awaits revision approval.

## Previous Pricing decisions · RP-1743

On the Review queue, open an assigned schedule task and expand **Pricing history**. A new comparison shows the prior evidence request, service, date and current matching amount. When Pricing already confirmed a comparison, review each previously allowed amount alongside the current entry. An unmatched line has no current amount.

History includes confirmed evidence requests and comparisons signed by Pricing for the same employer, group, assignment, archive, receipt and claim ordinal. The newest decision appears first. No employee identifiers, drafts or model output are returned in this history. A colleague can read the old finding without inheriting a signature, finding selection or approval. Coding responses and disputes retain their separate histories.

## Schedule review filters

Select **Review**, **Waiting** or **Recorded** to narrow the schedule queue. Opening a Pricing task reads the archived 837. If that check moves the task outside the current filter, the panel switches to **All work** and keeps the same task open. An explicit filter change closes the task.

A failed Benefits sign-off or facility amendment check stays under **Waiting** while the panel is open, including after the row is collapsed. Operations reconciles the source records. Use the recheck button to retrieve the current result. The panel remembers only the task key and reason in memory. Reloading clears that display state. A fresh summary cannot authorize a decision.

## Coding and mapping follow-up · RP-1801

In the managed Pricing inbox, inspect the affected service and signed terms. A missing or competing rate alone cannot establish a coding error. Request signed terms if the cause is uncertain. The two additional findings require an assigned original claim, a current evidence inspection by the signing Pricing employee and a separate confirmation. A changed selection clears confirmation.

- **Question the submitted code or modifier** records an internal follow-up for Pricing to obtain Revenue Integrity confirmation through the agreed channel. The application sends nothing. A schedule revision cannot correct the original submission.
- **Request a mapping correction from Pricing** records the internal discrepancy. After an authorized revision the worker rechecks the archived line. Pricing sees the prior request, its time and the matching entry or remaining gap. A new comparison requires a separate review.

Neither route edits the 837, approves payment or issues a denial. History follows the same organization, group, assignment, archive and claim ordinal within Pricing. Partner authentication and corrected 837 linkage remain open. R06–R08 and R13 govern channel, responsibilities and timing.

### Dated replies and request closure

When Pricing opens a task or submits a decision, Claims checks the original employee inspection, confirmed request, ordered replies and closure against the same claim and service. On selection and before each Pricing decision, the service compares the original request with the verified 837 at the assigned claim ordinal. The form, line number, service code, ordered modifiers, service date, setting, location, units and billed amounts must agree even after a schedule change. Queue summaries alone cannot establish that match. A mapping confirmation requires one eligible match on a newer revision. A closure must follow a confirmation for the requested route. If the history fails verification, Operations reconciles the source records. Pricing uses **Recheck coding history** after repair. The recheck cannot change the original 837, close a request or release funds.

1. Open the Pricing follow-up. Compare the archived service, modifiers, date and request revision with the response obtained outside Claims. The queue shows the line and elapsed time since Pricing recorded the request. Opening a follow-up rechecks the original 837 even after a new schedule matches the line. No service deadline is assumed.
2. Enter the receipt date in UTC and a synthetic evidence reference. The employee attests to the reviewed source. This step stores an internal record and does not authenticate an outside document. Changing the date, reference or outcome clears the confirmation.
3. A partial reply or correction request stays open. For a submitted error, await a corrected 837 through the agreed channel. A changed schedule or partial reply never clears the need for a corrected submission. If Revenue Integrity later confirms the original code, Pricing must verify that new dated response against the earlier correction request and separately confirm closure. Both events remain in the history. For a mapping issue, the current recheck must match the original line before Pricing can confirm the mapping.
   If Pricing marks a matched entry **Correction required**, the request moves to **Waiting**. The affected line must match a different entry or a new signed schedule version. An incomplete response, reopening the same task or changing an unrelated setting cannot make that entry eligible again. Returning to a previously rejected version restores the block. The original reply remains in response history.

4. A confirmed original code or verified mapping allows a separate **Close request** action. A newer mapping revision requires a new verification. Closure leaves the original request and replies visible. It never clears the claim hold, approves a rate or authorizes funds.

The worker verifies the current archive, employer assignment, task fingerprint, role and ordered response history under lock on every write. The request blocks another finding on that assigned task until closure. Duplicate references within a request, concurrent repeats, pre-request dates and future dates fail. Every accepted response and closure has an immutable event with employee, role, time, task and request linkage. Review the [workflow](workflows/schedule-gates.md) before approving this revision.

## Disputed findings

Before showing a proposal or accepting a decision, match each signed dispute action to a result on the same task and claim across revisions. If a restore loses a decline, keep the proposal unavailable. Operations must reconcile the original records before Finance rechecks the case. Restoring a decline leaves the proposal declined.

The assigned team selects Dispute finding, records the reason, disputed dollars, response deadline and a synthetic evidence reference, then confirms the decision. The opening task fixes the contract version and owner. The user enters the deadline because contractual response times are unconfirmed. Dates use UTC. The same team can inspect the history after a revision for the same archived submission and employer group.

When reprocessing changes the team during an open dispute, the opening team keeps the case, its original contract and its deadline. The case shows the next team without that team's claim or financial fields. Escalation and decline remain available under the original independence requirements. Confirmation of no change records the decision and routes the held claim together. An authorized adjustment cannot be staged against changed evidence.

A fresh response reference and confirmation are required to escalate or close without adjustment. After escalation, a different employee on the same team must review the response. This is a local safeguard pending R09. The team coordinates externally. No partner account or outbound message is created. Closure records the dispute decision only. The claim and any financial holds remain in place. Financial adjustments require separate authorization.

After posting confirmation or staging, Finance can rely on the same checks in the queue, reprocessing and correction audit. Verify the employee signature, original claim, historical policy, adjustment and either the fresh posting reference or the three 835 traces and three interchange controls. If a signed result is missing or conflicts with the records, Operations must restore the original evidence before rechecking the dispute history. Do not repeat the financial action to recreate missing proof.

Before staging a correction, verify the proposed amount against the opening dispute and saved comparison. Match the authorization to the employer, group and original claim. If a restored approval points elsewhere, hold the case for Operations to verify the original records.

Before reprocessing, the service checks open and closed disputes against the archived claim, owning team, task revisions and employee audit events. A no-change closure signed by the escalator cannot clear the dispute. If the history fails verification, the queue hides its decisions and keeps the claim on hold. Operations verifies the source records before the assigned team selects **Recheck dispute history**. The recheck reads existing records without submitting another decision.

## Payment differences on paid replacements

The controlled profile requires both `replacementComparison` and `adjustmentReview` explicitly enabled. The host supplies separately verified posting evidence for the original claim with the bank trace, a synthetic source reference and posted cents. An acknowledgment alone never proves posting. The replacement must have a complete dated comparison against the active signed schedule. Holds continue if evidence is missing, out of scope, pending, returned or inconsistent.

A zero original obligation or zero bank entry cannot establish a paid original for an adjustment. Finance checks the original obligation, bank trace and remittance first. Suppress proposals and correction staging until the evidence establishes a positive obligation and settlement. A zero posting or zero remittance can still require correction when a positive settlement is verified.

Finance compares the corrected schedule total with the settled amount, remitted amount and posting. Reconcile a bank versus 835 difference first, then a posting difference. A proposed 835 correction requires the settled amount to match the original expected amount. If they differ, Finance verifies the original amount and bank trace before choosing a correction. Expand Declined proposal to see the original schedule entries, payment, remittance, posting and evidence reference. This read-only comparison remains available after escalation and closure. A new task fingerprint resets an unfinished decision and its confirmation. Only matching payment records can support a supplemental payment or recovery proposal. The amount must equal the recorded dispute. An independent Finance employee can decline or authorize the proposal with fresh evidence. If one employee escalated the dispute and a second proposed the adjustment, a third Finance employee must decide. The escalator remains excluded from dispute decisions after a decline. A revision change blocks authorization. Declining preserves the dispute and its history. Authorization is unique per scoped original and records an internal decision only. No ledger delta, outbound transmission or bank instruction is issued. Actual authority, sequencing and external follow-up remain subject to R09.

### Confirm a corrected posting

The test profile must explicitly enable `postingConfirmation` along with the two comparison controls. After independent Finance authorization for a posting discrepancy, the host must supply a verified posting under a new reference. Reprocess the same archived claim and service ordinal. The original, settled trace, bank amount, acknowledged 835, signed schedule, service entries and processing policy must still agree. A note or an acknowledgment alone cannot advance the case.

Finance compares the two postings, checks the confirmation box and selects **Confirm corrected posting**. This records one immutable confirmation linked to the authorization and evidence revision. **Download correction audit** shows both amounts, scoped reference digests, employee and time. No 835, ledger entry or transfer is created. If the bank and 835 show $9 and the posting changes from $1 to $9, only the $8 posting difference is addressed. A $30 schedule total still leaves $21 for separate Finance review. The original authorization cannot release that amount. R09 remains open.

## Corrected 835 history · RP-1746

The original settlement trace, correction trace and corrected interchange number (ISA13) are reserved together with a void reversal. Staging checks the same reservations. Replacement 835 chains use the same register within the organization and employer group. A collision rolls back the new action, including its audit event and any local offset. Finance should compare the original files and traces before requesting corrected evidence. A restored reversal with inconsistent reservations requires Operations review.

The upgrade reserves both traces for prior reversals and reads ISA13 from previously staged files. Earlier offsets without a staged file reserve ISA13 on staging. Conflicting historical ownership stops the upgrade for investigation. Preserve the source records and reconcile them before retrying.

The optional correctionStaging control requires replacementComparison and adjustmentReview. Supply the original, reversal and subsequent test files with approved digests in the server-side prior snapshot before proposing the adjustment. A changed file or changed settlement invalidates the old review. Retain the hold and refer stale authorizations to Finance. Posting-only differences do not require an 835. For both voids and replacements, read the element separator from ISA. Compare each payment, trace, payee and claim field in place, including empty fields. The test profile rejects merged fields and composite or repeated values even with a matching approved digest. Keep invalid files on hold.

For a remittance-only correction the subsequent 835 and its audit export report the verified bank payment. For a supplement or recovery they report the corrected schedule total. For example, if the first 835 reports $1, the bank settled $9 and the corrected schedule totals $30, Finance reverses the $1 remittance and reports $9. The remaining $21 pricing difference requires separate review. Staging does not move money.

Finance opens the authorized comparison, inspects each CLP amount and trace, then explicitly confirms the three records. The fixed test profile binds the original to the prior submission and the replacement to its 837 reference. Both carry the original payer control. A status 22 reversal must cancel billed and remitted cents. Distinct controls and traces and a unique authorization prevent duplicate staging. The record and audit event commit together. This abbreviated nonpayment profile has no partner approval, payment release or outbound delivery.

Run node scripts/schedule-inbox-browser.mjs against the built workspace to exercise the before and after settlement replay, mismatched files, independent authorization, concurrent staging, audit retention and blocked retries.

## Verified proposal intake · RP-1730

Private workbook intake checks the professional, ASP and facility headers and rejects omitted cells, formulas and fractional numeric identifiers. It preserves the workbook decimal text for precision review. Outpatient and inpatient services are grouped separately. A missing service name or repeated name within a setting requires review, even for older preview files. Compare the conflicting source rows with the contract owner before preparing an inactive proposal.

The host constructs the store with an independently provisioned Ed25519 public key. Only isolated fixture callers explicitly select synthetic-fixtures. No browser upload, partner key or production importer is configured.

For the internal test format, supply source bytes plus a detached signature over the UTF-8 prefix `rez-claims/proposal/v1\n` followed by JSON.stringify of the parsed Schedule. This binds the source SHA-256, dates, version, reference, settings, modifiers and integer terms. The test format needs independent approval before any partner use.

Signed lookup, profile activation and managed Pricing and Finance decisions reconstruct the original proposal from stored terms in signed order. The host must supply the trusted public key independently. Each check verifies the import event, digest and signature. A changed rate or missing proof blocks use. An older attested schedule without saved order requires replay of the exact verified proposal and source proof. Never infer order by sorting IDs. If unavailable, keep the schedule inactive and request the original from its owner.

Pricing should obtain a corrected source for invalid settings, duplicate terms or inclusive overlaps within a setting, code system, code width and modifier sequence. Site-specific precedence cannot be inferred. Return source or signature mismatches to the source owner. A conflicting version requires a new version. Never edit accepted source evidence.

The import transaction saves an inactive proposal, audit ID, public key fingerprint, normalized digest, original entry order and signature. Replaying the same verified proposal returns the existing schedule ID, including after sign-off or supersession. It does not add another import event, change the signer or restore an inactive version. Database guards preserve its terms. Contract authority must separately approve use. Multiple signed versions covering a date remain ambiguous without a verified route. Run node scripts/schedule-tasks.postgres.mjs to verify these controls.

## Mixed-file written responses · RP-1738

From Review queue → Mixed-file holds, Pricing or Finance opens the original receipt and confirms a verification request. Benefits handles site and policy responses. Admin handles internal schedule and route checks. Record the source reference, date received, effective interval and finding after obtaining evidence outside the application. The external party has no login. No message is sent.

The requesting specialist checks all affected service dates. Clarification sends the reason back to the internal owner. An inconclusive reply or partial interval cannot be accepted. A confirmed correction goes to the owner for a source change and recheck. A matching response or withdrawal remains on manual hold for specialist review. The reply cannot set rates or release funds. View dated decisions under Follow-up history. Earlier evidence and duplicate receipts are read-only.

Run node scripts/mixed-receipt-drill.mjs --browser against the built workspace for the role handoff and correction drill.

## Finance payee verification · RP-1735 and RP-1750

A confirmed comparison requires a single attributable Pricing decision, a single Benefits finding when required and one Finance event for each enrollment change. If a sign-off is disputed, the affected row identifies which team should reconcile the original evidence. Recipient details, enrollment controls and funding routes stay hidden. Neither manual nor assisted review may treat a duplicate as a second approval. Preserve the audit history and investigate through the controlled recovery process.

For a verified archived 837P or 837I, `inspectPayee` checks the billing NPI and TIN against the scoped directory. If the first date has one approved mapping, check for a competing entry during that period or the first uncovered day. Switching mapping IDs within the service range is a conflict even for the same payee. Return only the first affected line, date and effective entry count. Keep fully matched ranges on hold. The Finance queue still requires confirmed pricing.

A managed test host may supply `finance.directory` and up to 50 `finance.assignments`. Each assignment independently binds a receipt and ordinal to organization, employer group, contract, plan, location and directory revision. Leave this setting absent until test evidence is available. The trusted host supplies scope and test mappings. The browser cannot register identities, submit a destination or choose an alternate directory.

1. Benefits confirms participation when the active profile requires it. Pricing separately confirms the original service comparison. Replacements, voids, unresolved rates and unconfirmed reviews stay outside this list.
2. In Operations → Payments, Finance expands **Payee verification**. The server rechecks the archived test 837, assignment, active policy, review events and one approved billing NPI and TIN mapping across every service date. Missing or conflicting records require corrected evidence from the authorized source. Full billing identifiers stay on the server. When the roster gate applies, the server reconstructs the dated findings and compares the stored Benefits review and fingerprint before any lookup or enrollment action. **Verify Benefits review** withholds payee details on that claim. Benefits must reconcile the source with the signed record. Preserve the original evidence and obtain a new reviewed revision if correction is needed.
3. **Recheck signed schedule** means the original service lines, signed schedule or calculated rates no longer match the Pricing decision. Finance must ask Pricing to verify the original source and review any corrected version. Each read and command repeats the professional or outpatient comparison against the locked schedule. A change anywhere in that version blocks preparation, approval and funding review. Finance may still revoke an existing enrollment with verified provider and mapping evidence.
4. Prepare a new revision with dated authority and a synthetic evidence reference. A pending revision immediately blocks the previous enrollment for that mapping. A different Finance employee confirms the same pending version. Revocation also requires evidence and confirmation. The immutable history includes the task and evidence fingerprint. Editing a field clears confirmation.
5. A current independent match leads to funding group review only. A positive claim decision, employer funding authority and payment authorization remain separate requirements. No payment, bank submission, 835 or external request results from this panel.

Run `node scripts/provider-review-browser.mjs` after the build with disposable PostgreSQL available. Check both employees, a missing hospital mapping, a stale revision, session loss during approval, competing revocations and the three linked history entries. The funding diagram awaits review. Test evidence does not establish contracted payee rules.

### Pricing handoff between employees

An inspection belongs to the employee who signed that task revision. A colleague sees the shared evidence and recorded finding, but must confirm their own inspection. Once someone accepts or declines guidance, colleagues continue manually without inheriting a suggested selection or repeating that decision. The audit retains each inspection and the original decision. A finding still requires separate confirmation.

### Reconstructing a staged 835 correction

Finance can download a single authorized correction while its employer profile permits staging. Sort by sequence and check receipt, claim ordinal, archive digest and the policy revision on each row. The opening request and optional escalation have no proposed comparison. The proposal and independent authorization record expected, bank-paid, remitted and posted cents. Compare the authorization event ID with the three staged rows. The original plus reversal must equal zero. The subsequent amount must equal the verified bank settlement for an 835-only correction or the corrected schedule total for a supplement or recovery. Never add the proposal amount to the staged rows.

STAGED_ONLY records document preparation. Delivery, posting, fund movement and any remaining pricing difference require separate evidence. Original and posting references are employer-scoped digests. Raw transaction contents and patient fields are excluded. A disabled profile, missing historical policy, mismatched group or incomplete decision chain blocks the download.

### Corrected schedules in local comparisons

A matching allowance alone is insufficient. Each named reference must match its saved version and digest and have exactly one draft import event with consistent actor and role evidence. Operations excludes unverifiable choices. Admin checks the original import history before retrying. Reimporting identical content cannot repair history or authorize payment. Built-in baseline fixtures remain separate.

## Contract comparison in the test worker

Use the [component review](COMPONENT_ROUTING.md) first. A held line keeps the entire claim out of pricing. Only the isolated worker imports `previewContract`. The host supplies a fresh component result and an independently retrieved comparison record. The author and reviewer must differ. The record pins the exact staged bytes, term mapping, encounter and component decision. An altered file, changed approval scope, reserved claim or paid claim requires separate review. The test record exercises comparison only. It confers no operational permissions.

1. Stage both source workbooks and retain the ordered source hashes. Finance confirms the applicable schedule and service periods. Map each source row explicitly. Preserve the original 837 and every review revision. Changes to plan benefits follow [Plan Manager](PLAN_MANAGER.md) with separate approval and impact review.
2. Compare the archived claim reference, group, plan, relationship, form, code, modifiers, site or facility, units, charges, revenue and service dates. Hold any discrepancy. No automatic selection of a new plan or fallback rate.
3. For professional services map each place of service to a column and specify whether to round per unit or after extension. Confirm a lesser-of rule before capping. Anesthesia needs separate base units, minutes per unit and a conversion source.
4. For outpatient encounters check each service before ranking. The lowest numeric rank wins among encounter terms. Allocate the result proportionally by cumulative billed charges in line order. Hold equal competing winners and separate visits. Keep explicitly mapped ASP carve-outs separate. Medicare comparisons need a dated benchmark. A scoped Other percentage requires a positive mapping and cannot override exclusions.
5. For inpatient comparisons verify case days, additional days, per diem dates or the DRG and sourced weight. Reject overlapping days. The test stop-loss method applies to whole charges strictly above its threshold. Insurance recovery follows a separate process.
6. Apply the specified plan and dated accumulator opening. Reconcile billed charges to contractual adjustment plus member responsibility plus employer payable on every line. Hold missing rates, zero allowances and zero payable lines for review. Preserve the original ledger and any prior disbursements.

Run `node --test scripts/contract-comparison.test.mjs scripts/component-review.test.mjs` after building. The test methods exercise explicit assumptions. Finance must confirm method mappings, thresholds, rounding and ties. Benefits must confirm eligibility and plan terms. Data must supply approved external references and accumulator history. Original drug details and unsupported service formats remain held at component review. Neither comparison nor a corrected reference can authorize payment or issue an 835.
