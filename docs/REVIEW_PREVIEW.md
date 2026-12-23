# WakeMed claim walkthrough

[Start the local workspace](LOCAL_DEVELOPMENT.md) and open [Demo](http://127.0.0.1:4311/demo). **Review queue** opens first. Select a claim row for its next action or **Details** for the sample record. Filter by **Escalated** to see the reason and open the claim for guidance. Demo keeps its own history separate from Operations.

## Claim actions

On a wide screen, the right sidebar shows the current step, acting role and available actions. **AI assistance** switches between the recommendation and the manual workflow. Demo Bank appears under the switch once the claim reaches payment preparation. On smaller screens, select **Claim actions** to open the drawer. A confirmed action closes it. If the service reports a conflict, review the updated status before deciding again.

### Inspect and arrange claim evidence

Select **Analyze 837** to inspect the synthetic patient, member ID, submitted payer, service location, charges and dates. Select **View line 2 in 837** on a multi-line claim to jump directly to the second service. Once the current run has sent its remittance, **Analyze 835** appears beside it. Search for **TRN02** to inspect the payment trace, **N102** for the payee, **BPR02** for the payment total or **SVC03** for a service payment.

For keyboard review, search for a field and press **Tab** to enter the results. Use **↑** and **↓** to move between matches, or **Home** and **End** to jump to the first or last match. Press **Enter** to focus the matching field. Use **Return to** to revisit the original field. Close the analysis to return to the button that opened it.

To inspect an earlier run, choose **Demo → Pipeline → Outbound**, find the run and select **Review 835 → Analyze 835**. Check the run number against the payment trace. An 835 shows the recorded advice. The bank history separately shows settlement or return.

These are partial field examples built from walkthrough values. Empty positions represent information the walkthrough does not supply. They are unsuitable for partner submission. Use **File intake** to inspect an actual received synthetic file.

Expand **Review checks** in the main column. Select an intake, pricing, exception or approval row to see its supporting records in a separate card below the AI or manual workflow. Closing that evidence card leaves the workflow open. On smaller screens the row opens the drawer. Close it to return to the expanded card. Inspecting a row never updates a claim.

Drag a card header onto another card to move it to that position. On touchscreens, use the blue icon to drag without scrolling. With a keyboard, focus the card header and press an arrow key. Focus follows the card and its new position is announced. At either end, an arrow beyond the list leaves the card open. An expanded card temporarily uses the full first row. Collapsing it restores the chosen order.

Demo and Local Claims share this browser preference. The saved order contains only card names. Until authenticated profiles are available, anyone using the same browser profile sees the same arrangement.

## Find the team responsible for a payment hold

In **Demo → Review queue**, select **Escalated** and use **Payment hold**. The counts cover current escalations across the queue. Search, reason, employer and wait filters narrow the displayed claims. **Details** explains the effect on funds and the next action. The claim audit shows the reason for entering or leaving a hold.

| Payment hold | Who acts | What remains blocked |
| --- | --- | --- |
| Funding | WakeMed replenishes the simulated account. The preparer checks funds again. | Reservation, payment and 835 delivery |
| 835 response | Operations compares the delivery and the clearinghouse response. Demo Bank can confirm the original transfer separately on a rejection. | Reconciliation until the response is resolved |
| Bank settlement | Finance compares the corrected confirmation with the original trace and approved amount. | Settlement and reconciliation. Funds remain reserved. |
| Bank return | Finance reviews the full return and closes the case unpaid. | No replacement payment is authorized. The original 835 stays acknowledged. |

In the main **Review queue**, select **On hold** and choose **Finance** under **Filter by Team**. Use **All reasons** to select **Batch approval missing**, **Posting identity missing** or **Reservation mismatch**. Open the reason and choose **Review payment evidence**. Compare the recorded approval, reservation, trace and posting identities. **Back to review queue** preserves the current filters. A claim can be approved for pricing while payment remains paused. An independent 835 issue may also require Operations review.

Use **Any receipt age** on either review queue to narrow the list and status counts by the date received. Days follow the calendar shown in your browser. For example, **7+ days old** includes claims received seven calendar days ago. **Age unavailable** includes future timestamps. Receipt age stays independent of time in escalation or with a team.

**Total escalation time** starts when the hold opens. **Current team wait** restarts when responsibility changes. Recording an 835 rejection review can move the next action from Operations to Demo Bank and back to Operations after settlement. Neither handoff clears the rejection. Use **View open corrections** for earlier runs.

## Investigate a rejected 835

1. After **Send simulated 835**, choose **Simulate TA1 rejection** or **Simulate 999 rejection**.
2. As Operations, compare the FinThrive reply with the original delivery, provider amount and bank trace. A TA1 points to interchange controls. A 999 points to group and transaction controls. These examples do not supply partner-specific error codes.
3. Confirm the comparison and select **Record 835 rejection review**. Demo Bank can confirm the original settlement before or after that review.
4. Inspect **Pipeline → Outbound** for the original 835 and **Payments** for the bank record. Both survive **Restart demo**. Reconciliation stays blocked pending correction instructions from FinThrive. No replacement file or second payment is issued.

### Find a rejection after restarting

In **Demo → Review queue**, choose **View open corrections**. The count covers all runs, even when a newer walkthrough has moved past the old exception. [Open 835 corrections](http://127.0.0.1:4311/demo/pipeline?view=outbound&corrections=open) filters both **Outbound** and **Payments**. Each delivery has one entry in each view. An unmatched reply, rejected inbound 837 or returned payment alone does not qualify.

Search for a delivery, trace or bank reference to narrow the list. **Operations review needed** means a reviewer must compare the original response and payment. **Awaiting correction** means that comparison has been recorded and the rejection remains open. Check settlement separately. **Review 835** opens the original evidence. **Audit trail** starts on the selected run and can show all runs. **Open current run** goes to the latest walkthrough and leaves earlier history intact.

## Scenario outcomes

Demo uses fictional evidence and bank responses. Operations evaluates generated files against local references. A specialist returning a case to the reviewer records a finding. Only successful checks can clear an underlying hold.

Before recording a signed return, Operations verifies the original 837, patient link, published acknowledgments, dated roster and schedule, calculated amounts and outstanding holds. A duplicate check also verifies the original submission pair and any distinct encounter decision. Changed evidence blocks the return. Refresh the claim and investigate the discrepancy with the assigned specialist. The original owner, escalation and payment hold stay in place until a valid handoff. Returning a finding never initiates another intake, payment or 835.

| Scenario | Reviewer action | Expected outcome |
| --- | --- | --- |
| Professional, facility, multi-line, multi-unit, modifier | Check the units, rates and service lines. Approve the reviewed amount. | Finance must reserve and initiate the payment separately. |
| Possible duplicate | Compare both visits. Restore missing evidence first. Confirm a distinct encounter only with supporting records. | The claim returns to review for separate approval. |
| Exact duplicate | Compare the original submission and 277CA. Close the confirmed duplicate in Demo. | The local rejection remains final. No pricing, payment or 835. |
| Invalid ISA or reused control | Operations checks the envelope and requests a corrected interchange. Use the corrected envelope rehearsal in Exceptions. | A separate linked run retains the original rejection. |
| Unknown provider or ineligible member | Benefits verifies the provider roster or coverage on the service date. | Demo accepts or rejects the simulated match. Local holds require verified reference evidence. |
| Unlisted code | Pricing checks the applicable fee schedule entry. | Demo resumes pricing on confirmation. A local replay with unchanged references stays held. |
| Below-rate or zero-pay result | Pricing reviews the billed amount, allowed amount and applicable rules. | No automatic adjustment or release. Approved rules are still needed. |
| Patient mismatch | Operations compares the original 837 with the patient and payer evidence. | Demo retains the verified original link. Approval remains separate. |
| Shortfall | The employer funding team replenishes the simulated balance. | A fresh funding check and explicit approval are required. |
| Unmatched 999 | Compare delivery references. Match a verified replacement reply in Demo. | Continue to settlement after a verified match. |
| Rejected 835 | Operations records its review of the linked TA1 or 999. | Settlement remains independent. Reconciliation awaits an approved correction process. |
| Bank discrepancy | Finance checks the trace and amount against the approved payout. | Confirm corrected settlement on the original payment before reconciliation. |
| Bank return | Finance reviews and matches the full return. | Demo closes the escalation unpaid. Local Finance retains the exception for follow-up. No automatic reissue. |

Run `node scripts/demo-scenarios.mjs` after building the workspace to drive all 24 fixtures in an isolated browser session. With the local test PostgreSQL service running, `node scripts/local-scenarios.mjs` exercises all 14 local scenarios in disposable databases at both 835 timings. The six payable cases include a verified separate encounter. The other five holds and three rejections must have zero payments and no 835.

## When another reviewer changes a claim

Demo submits the claim revision shown to the reviewer. If another reviewer acts first, the earlier view refreshes and reports the last recorded action. If a reply is lost, check **Audit trail** before retrying. Demo does not automatically repeat the decision. A failed refresh pauses decisions and offers **Refresh claim**. The previous comparison can still be viewed while paused.

Run `node scripts/demo-handoff.mjs` after the web build to exercise this behavior in two isolated browser sessions with a temporary Demo history.

## Trace an 835 response in Operations

Open **Audit trail** on the local claim and search for **835 response**. Expand **835 and reply evidence** to compare the document ID, claim trace, file checksum and the times of publication and response. A reply received in the isolated API or SFTP rehearsal also shows its receipt ID. The simulated gateway can record a manual acknowledgment without a file receipt.

If the entry says **Response evidence needs verification**, check the original 835 and reply before reconciliation. The drawer withholds disputed references. A 999 acceptance confirms file acceptance. Finance still checks the bank settlement separately.

## Follow one claim across runs

Open **Audit trail** on the selected claim. Search for an action such as Reopen or Reject, choose oldest or newest first, or narrow the history to a single run. Reopening keeps the same run. Restarting the Demo or resubmitting a correction begins a new one. Each recorded transition retains its revision, time and outcome. An 837 received date without a timestamp is shown as a date.

For new provider, coverage and fee schedule requests, expand **Evidence at request** or **Evidence at decision** to see the submitted fields, original finding and dated response. Each comparison identifies the request revision. Rejecting a response and requesting a new one preserves both versions. The fee schedule example includes the sample allowed amount for the affected service. These records are scripted and do not verify a live roster, coverage file or contract.

Earlier actions without a saved comparison say so in the timeline. A pending request with missing evidence needs a new response. A response outside the service date or inconsistent with the claim can only be rejected. Rejection keeps the hold active.

Generated intake steps are labeled separately from walkthrough actions. Demo records confirmed AI referrals and accepted changes, including requests for evidence and rejected matches. It has no authenticated employee identity and does not log opening a panel or dismissing an unsubmitted suggestion. This local rehearsal record has no production retention or tamper-resistance guarantee.

## Compare a prior claim

Use a sandbox or claims reviewer session. Run two local batches to create an earlier zero-payment example. In **Operations → Exceptions**, open the newer zero-payment hold and expand **History**. The same action appears under **Patient and coverage** on the local claim. For a possible duplicate, the original identified by intake can also appear in the same run.

1. Choose **Compare prior claims**. Search by claim ID or 837 reference. The list shows up to ten matching submissions for the verified synthetic patient, including approved claims. Refine the search for older results.
2. Select an earlier submission. Compare both 837 references, providers, service lines, charges and payment states. A matching patient or charge alone cannot establish a duplicate.
3. Choose **Possibly related**, **Appears separate** or **More evidence needed**. Select **Confirm comparison**. An unassigned claim moves to the reviewer team. Existing reviewer ownership stays in place.
4. Open **Saved comparison** in the history to see both records as they appeared at confirmation. The same pair drops out of the picker. A future submission can still reference either claim.

Intake responses are checked on both submissions. If one earlier record fails verification, the picker can still show other verified matches. If the current claim or all returned matches fail, refresh after Operations checks the receipt and response history. A saved comparison with a discrepancy appears under **Comparison unverified**. It stays out of assisted review until the evidence is restored. The original decision remains in the audit trail.

This action records evidence only. It cannot authorize payment, resolve a hold, change the intake duplicate link or send an 835. A zero-payment disposition still requires policy confirmation. If the underlying claim or reviewer role changes before submission, refresh and review the latest evidence.

### Verify a saved comparison

In Local Claims, turn on **AI assistance**, open the investigation and select **Show evidence**. Expand **Saved comparison** to see what matched, what differed and the reviewer’s finding. A possible duplicate uses the finding for its original intake pair. A zero-payment comparison still requires Pricing to check the dated rate.

In **Operations → Audit**, search for either full claim ID and open **Reviewer comparison**. A historical snapshot shows the states at confirmation. If a status changed, check the latest claim before acting. If verification fails, ask Operations to check the original receipts and review event. The app hides disputed comparison details and pauses assisted updates. Older comparisons without a recorded event link cannot be verified.

## Check a reference version in Operations

Open **Exceptions** and select the claim. Under **Claim evidence**, use **History** to review events and notes, or **Archive and outbound files** to inspect the receipt and responses. Use **Compare replay** to check a linked result before starting another run.

For eligible held or rejected examples, open **Reprocess in a fresh local run**. Search by version, then select a result. **Baseline references** uses the built-in schedule and eligibility roster. The picker checks submitted service dates against a named schedule’s effective period. A matching date alone cannot confirm a rate or coverage. If dates are missing, the picker says so. Exact duplicates have no replay action.

Replay creates a separate local run with all 14 scenarios. Only the corresponding replacement appears in the comparison. The original keeps its status and audit trail. A zero-dollar result still requires policy review. Selecting a schedule never links a prior encounter or authorizes payment.

## Resolve the displayed exception

[WM-10479](http://127.0.0.1:4311/demo/flow?claim=WM-10479) opens at provider verification in a fresh walkthrough. Compare the submitted facility, billing provider and service date with the missing roster entry. Choose **Request updated provider roster**. Review the simulated response. Rejecting the match keeps the hold. Confirming the match resumes pricing with the original intake acknowledgments. Approval remains a separate decision.

If an older walkthrough was reopened before provider verification, **Continue to provider review** runs only the remaining simulated intake checks. Existing archive and response history stays intact. Use **Request coverage history** for an eligibility gap or **Request fee schedule entry** for a missing rate. A duplicate requires a comparison of both visits. No partner request is sent.

For provider, coverage and rate exceptions, **What happens next** shows the specific request and confirmation actions directly when AI is off. For other manual decisions, choose **Review manually**. The available actions open inside the current Demo claim. Escalation, resolution and approval are separate decisions. Closing the panel without choosing an action leaves the walkthrough unchanged.

The Escalated queue can sort and filter by total time or current team wait. Only recorded Demo events supply times. Missing history appears as **Time unavailable**.

After opening a claim, the walkthrough’s **Review queue** link and the Demo **Review queue** tab restore the last search, status, employer, review reason and page in this tab. The filters survive a refresh and switching to another visit. Updated claims appear only if they still match. Choose **Reset** to clear filters.

In the main column, **Claim evidence** groups **Review checks**, **Patient and coverage** and **Services and rates**. Open one card at a time. The selected card moves above the others and uses the full width. The Demo shows sample pricing only once the walkthrough reaches that stage.

Open [Pipeline](http://127.0.0.1:4311/demo/pipeline) to inspect files and payments. Each of the 24 samples has an independent walkthrough. Select **Review 837** on a received claim to inspect the submitted services and billed amount. **Process claim** opens the walkthrough. Each step identifies the responsible role and the next action.

## Demonstrate a guided investigation

For an unresolved hold, show the evidence gap and the team that needs to act. Demo uses sample requests and responses. A missing or mismatched roster requires new evidence before confirmation. For a hold without a supported decision, keep it assigned and return to the Demo queue. These actions stay inside Demo.

For the specialist note workflow, open an assigned Pricing or Benefits escalation in Local Claims. Choose **Investigate with AI**, compare the prefilled **Specialist note draft** with **Show evidence** and choose **Approve suggestion** to fill **Specialist note**. **Save specialist note** records the finding and keeps ownership with the current specialist. Choose **Write specialist follow-up** in the investigation or **Write follow-up** in the sidebar to open the separate human controls. Add a manual update and reopen the claim to see the saved finding alongside the later update. The same assisted finding is unavailable for repeat submission during this escalation. See [the investigation guide](CLAIMS_AUTOMATION.md#work-an-unresolved-escalation).

On WM-10472 at the potential duplicate hold, select **Investigate with AI → Show evidence**. Compare the 9 AM and 3 PM visits. **Approve suggestion** reveals the reviewer controls inside the investigation. Check the separate-visit attestation and select **Confirm separate encounter**. The hold clears and the claim returns to review. Open **Investigate with AI** again, verify the amount and select **Approve suggestion → Approve claim**. The audit trail records each confirmed action separately. Payment still requires Finance. Reconsidering or closing an unconfirmed plan saves nothing.

**Decline suggestion** leaves the claim unchanged. On WM-10472, a specialist can keep the duplicate on hold and return to the Demo queue. After the separate visit is confirmed, a reviewer who declines approval can choose **Escalate review** in the panel. The specialist must resolve that review before the claim can be approved. On WM-10473, declining a suggested escalation exposes **Approve claim** for an independent reviewer decision. Neither decline creates a denial or an audit event. The next confirmed action is recorded once.

On WM-10481, proceed to manual review after pricing. Turn on **AI assistance**. The **What happens next** card changes to **AI recommendation**. Choose **Escalate with AI** there. Choose **Show evidence**. Compare the facility visit and diagnostic imaging charges with their sample allowed amounts and adjustments. Read **How to decide** before selecting a response. Choose **Decline suggestion** to leave the walkthrough unchanged. Then choose **Review suggestion again**, **Approve suggestion** and **Send demo escalation**. Only the final button moves the example to a specialist hold. Look for **AI-assisted referral** in Demo activity and the claim history. Review the sample finding, resolve separately, then approve the claim separately. The simulated bank still requires human approval. [Outside Demo](CLAIMS_AUTOMATION.md#work-through-an-escalation), a confirmed request or specialist note becomes part of the local claim history.

## Recover an unmatched 999

After sending the simulated 835 for WM-10481, choose **Simulate unmatched 999**. The original reply references another run. The payment stays reserved and the 835 remains unacknowledged. In **Pipeline → Outbound** search for the disputed reference shown on the claim and open **Review 835**.

Reopen the claim from **Review queue**. Select the disputed reference to see why **Verify replacement 999** is disabled. Choose the reference matching the 835 delivery and verify it. Continue to settlement. After reconciliation, **Review 835** still shows both references. These are fictional delivery keys. Partner control numbers and response rules require separate validation.

## Rehearse a bank discrepancy

On WM-10481, send the simulated 835 and match the 999. Choose **Simulate bank mismatch**. Demo Bank shows $1,050 against the $1,060 remittance. The full $1,060 stays reserved. Find the Finance hold under **Pipeline → Payments** or reopen the escalated claim from **Review queue**.

Choose **Request corrected confirmation**. Compare the corrected $1,060 and bank trace with the acknowledged 835. Choose **Confirm corrected settlement**, then **Reconcile payment**. The original payment and 835 remain on the same run. Finance ownership and the $10 shortfall are scripted for the walkthrough. No bank is contacted.

## Review a returned payment

After settlement of WM-10481, choose **Simulate bank return** either before or after reconciliation. The bank returns the entire $1,060 to the simulated account. Net paid falls to zero. The original 835 and its acknowledgment remain visible.

Reopen the escalation from **Review queue** and compare the payment trace, settlement and return references. **Record return review** keeps the hold until Finance confirms the full amount and trace. **Resolve bank return** closes the escalation as **Resolved · Unpaid**. The audit trail and bank history retain the decision. The original 835 remains acknowledged and no replacement payment is issued. Choose **Restart demo** to begin a separate walkthrough. Under **Pipeline → Payments**, search by the original settlement or return reference to see the prior run and open its 835. Finance must still determine the real follow-up and remittance correction rules.

### Verify a bank reference

In **Operations → Payments**, paste a full settlement or return reference into **Find a bank reference across runs**. The selected run uses the same records as the settlement form. A match in another run loads that run separately. Finance can compare the claim trace, bank events and 835 against the statement.

If multiple claims use a bank reference, choose **Compare claims** in Settlement review. Each result shows the run, claim and type of bank record. Open each claim to compare its history. A search for an associated settlement can also flag a shared return. Choose **Compare linked claims** to inspect that conflict. Operations pauses settlement, reconciliation and return controls on affected claims. A bank instruction and its settlement can share a reference on the same claim.

If records change during review, the lookup withholds the amounts until the underlying run and overview agree again. A failed refresh also pauses the lookup. The search stays in place as records refresh. Recovery never submits a payment or records a settlement. Demo Bank uses its own scripted history.

### Record a local Finance review

In **Operations → Payments**, choose the run with the bank return. Compare both references and amounts against the simulated bank records. Check the confirmation box and choose **Record return review**. Finance and the local sandbox can record a review while the run grants payment approval access. A stale decision or mismatched reference requires another look at the current evidence.

The claim audit trail and register retain the review. Net paid stays zero, the full amount remains outstanding and the Finance worklist keeps the return open. The review preserves the original 835 and makes no bank request. Replacement payment and remittance correction require an approved policy.

## Show the review checks

Open [WM-10472](http://127.0.0.1:4311/demo/flow?claim=WM-10472) at its duplicate hold. Select **Review checks → Exception history**. The separate card identifies the matching member, provider and service date. Compare the two example visits at 9 AM and 3 PM, the submitted services and the billed amounts. Opening evidence leaves the decision with the reviewer.

After a restart, select **999 and 277CA**. The 837 is available immediately. Archiving precedes syntax validation, and claim intake follows file acceptance. Response buttons appear only for documents recorded in this run. For provider, eligibility and rate exceptions, compare the original record with the returned sample record and its effective dates. The comparison stays available after resolution.

In local claims, review the receipt and interchange controls, publication results, service lines, rate basis and dated roster checks. Missing or disputed acknowledgments require verification. The local evidence comes from the selected synthetic run.

Open [WM-10481](http://127.0.0.1:4311/demo/flow?claim=WM-10481) after pricing. Expand **Review checks** to show the current run's 999 and 277CA, pricing progress, exception history and reviewer approval. Escalate, resolve and return to review. The escalation stays visible while approval remains pending. After approval, reopen the checklist to show the recorded outcome. Restarting the walkthrough begins a new checklist while retaining earlier events in history.

The Demo shows recorded walkthrough actions. **Operations → Tests → Review readiness** evaluates generated claim evidence independently. Both views keep automatic finalization off.

## Compare a possible duplicate

Open [WM-10482](http://127.0.0.1:4311/demo/flow?claim=WM-10482) in Demo. If the walkthrough is complete, choose **Restart demo** to start a new run and retain prior history. Archive the claim and accept the interchange. Choose **Reject exact duplicate** to see a matching reference and a 277CA rejection. Choose **Close confirmed duplicate** when the rejection is correct. The claim stops at intake and the original 277CA remains visible. Use **Submit corrected 837** only to demonstrate a distinct corrected delivery in a new run.

Accept the corrected file and claim, verify eligibility and price the claim. **Compare submissions** shows a scripted prior submission alongside the current visit. The illustration uses the same services with a different reference. Escalate the review and verify the simulated separate visit before choosing **Confirm separate encounter**. The claim returns to review for separate approval. The earlier example exists only in the walkthrough and has no operational receipt.

### Rehearse a missing earlier submission

On the escalated WM-10482 duplicate, choose **Simulate missing 837**. Reopen the flagged claim from the Demo queue. **Restore earlier 837** brings back the scripted comparison and keeps the claim on hold. Confirming a separate visit returns the claim to review. Approval remains a separate action. The walkthrough records these actions in Demo history and never changes an archived file.

## Compare cost sharing before approval

Open WM-10481 after pricing and expand **Compare cost sharing** below the service lines. The fictional $1,060 allowance splits into $532 for the subscriber and $528 for the standard plan. In the high deductible example, the subscriber would owe the full $1,060. Choose **Dependent** to see the standard member share change to $772 because the family has $700 left toward its deductible.

With **Subscriber** and **Sample balances** selected, enter **50** in **Preview % of billed**. The two lines total $756.25 at half of billed charges. The standard example allocates $471.25 to the member and $285 to the plan. This illustrative percentage applies across all lines and rounds each service to cents. **Clear preview** restores the original view. No schedule version is saved or activated.

Choose **Unknown** under **Deductible progress** to see why the estimate needs a starting balance. Close the comparison and continue the walkthrough. The simulated bank and 835 still use the original $1,060. The same comparison is available on eligible, priced Local Claims under the service breakdown.

## Show a patient link escalation

Open WM-10481 in **Demo → Review queue**. Advance through pricing until **Approve claim** is available. Choose **Simulate patient mismatch**. Return to the queue and reopen the escalated row marked **Check patient link**. The proposed link relies on shared subscriber coverage.

Choose **Compare 837 and registry**. Compare the submitted details with the separate visit WM-10469 for the same fictional patient. Choose **Confirm original patient link** to discard the proposed link. The reviewer still needs to approve the claim before starting the payment run. Both actions are recorded in Demo history. The exercise leaves the Operations registry unchanged and makes no MPI or payer request.

## Show two visits for one patient

Search **Demo → Review queue** for `Sam Example` or `DEMO-PT-1002`. Open **Details** on WM-10481 and WM-10469. Compare the patient ID, the two claim IDs and the service dates. Open the claim flow, then **Review 837**. Once a simulated remittance has been sent, use **Review 835** in Payments or Outbound. The patient card is internal context from the walkthrough. The submitted payer comes from the simulated 837. Neither a bank transfer nor an 835 verifies patient identity or coverage.

Expand **Other claims for this patient** in the details, claim flow or Pipeline. Select the other service date to open that visit without taking an action on either claim.

For local submissions, administrators and sandbox users can choose **View patient history across runs** from **Claim evidence → Patient and coverage**, the 837 receipt or the 835 match panel. The registry shows the selected claim first, followed by the patient's other claims. **Review claim** returns to the corresponding run. A missing or ambiguous link leaves the profile closed. The link uses an opaque claim ID.

The 24 walkthrough claims represent two visits each for 12 fictional people. Their DEMO-PT identifiers belong only to the presentation. **Demo → File intake** uses those walkthrough claims. **Operations → Files** and **Operations → Patients** use the separate local receipt registry. To show dependents sharing subscriber coverage, open the synthetic family receipt and change **Claims for** between Avery and Riley. Patient IDs remain distinct.

For each reviewer-visible workflow change, update the relevant Demo screens and synthetic walkthrough together. Exercise the queue, claim actions, documents, and narrow-window layout in the isolated browser suite. Preserve saved walkthrough progress and keep simulated actions separate from Operations.

## Review an 837 or 835

From **Received claims**, use **Review 837** to see the professional or institutional claim, member and facility, claim reference, service date and submitted charges. After sending the remittance, choose **Review 835** on its **Outbound** row or the matching **Payments** row. Compare the payment trace, adjustments, payment total and 999 acknowledgment. The walkthrough also links directly to the documents for its run.

These views are read-only summaries from synthetic records. They contain no original X12 files. Closing the drawer returns to the current list without advancing the claim.

## Follow a claim

1. Open [WM-10481](http://127.0.0.1:4311/demo/flow?claim=WM-10481) for a standard claim. Archive the submission, accept the file to return a 999 and accept the claim to return a 277CA. Rejecting the interchange or an exact duplicate stops processing until a corrected submission arrives.
2. Verify the member and provider, then price the services. [WM-10480](http://127.0.0.1:4311/demo/flow?claim=WM-10480) pauses at coverage verification. **Request coverage history** displays the sample enrollment. Verify the member and dates before choosing **Confirm active coverage** to resume pricing. An escalation during manual review returns to review after resolution. Both paths require explicit claim approval.
3. Approve the claim and prepare a payment run. Compare the fictional provider or facility payee with the billing provider on the 837 that FinThrive dropped in S3. [Payments](http://127.0.0.1:4311/demo/pipeline?view=payments) shows the employer, payment trace and current state. Each run has its own fictional $5,000 account. **Simulate shortfall** leaves the account $50 short and blocks release. Replenish it and repeat the check.
4. Confirm funding and switch to the simulated approver role. **Approve & reserve funds** reduces the available balance. **Pay provider via Demo Bank** initiates the transfer from WakeMed’s funded account on behalf of the employer. The amount remains reserved until simulated settlement.
5. Send the 835 from Rezilient through S3 for FinThrive to pick up and inspect it in [Outbound](http://127.0.0.1:4311/demo/pipeline?view=outbound). Check the claim reference, billed lines, adjustments, payment total and shared trace. Match the incoming 999 to acknowledge delivery. The bank still owes the transfer.
6. Simulate settlement to move the reservation into **Paid to provider**. Reconcile the bank reference, trace and remittance amount to close the run. Restarting creates another run and retains earlier documents, reconciled payments and [Activity](http://127.0.0.1:4311/demo/activity). Complete any reserved payout before restarting.

[Review queue](http://127.0.0.1:4311/demo/queue) retains the original sample review statuses and filters. The walkthrough begins at receipt even for an existing queue example. Archiving starts the walkthrough and replaces the sample review status. Open the claim from the queue to continue.

## Limits

This single-process preview shares one local reviewer across sessions. The API validates actions and revisions and atomically replaces a local event file in the Docker `review_data` volume or host `.local/review` directory. Removing that volume clears history. The intake database is separate.

Amounts, evidence, bank balances and role changes are illustrative. The demo uses one claim per run and sends the remittance at initiation for illustration. [Q2](DECISIONS.md) remains open. No authenticated separation of duties, live eligibility, approved schedule, production audit, actual X12 exchange or bank connection is involved.

## Who performs each action

**Acting role** shows who takes the next step in the walkthrough. Open **View steps** on mobile to see the usual role at each stage. Escalation can change the current role. The audit trail and Activity show the role modeled for each action, including generated steps and AI-assisted referrals. These labels describe the simulation. They do not identify a signed-in employee or grant permission.

Automation handles routine checks and file processing. Reviewers approve claims, specialists investigate exceptions, and Finance prepares and approves payments in separate steps. The bank supplies settlement evidence. Finance reconciles the payment or investigates a return.

## Export one Demo payment

In **Audit trail**, select one run and choose **Export payment evidence**. The JSON covers claim approval through reconciliation, a resolved return or settlement with a reviewed 835 rejection. An outstanding correction remains labeled as pending. Search and sort only affect the on-screen timeline.

The download rechecks the latest Demo history. Incomplete runs, legacy payments without a recorded payee and conflicting evidence cannot be exported. Amounts are in USD cents. Roles describe the walkthrough and do not identify authenticated staff. The export excludes patient information, notes and raw files.
