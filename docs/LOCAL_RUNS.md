# Local claims integration

Open the [Review queue](http://127.0.0.1:4311/). The queue and Operations → Claims use the same synthetic submissions. Select a claim ID to open its guided view. Select a review badge to see the reason and suggested next step. Activity shows the latest 100 local claim events and team updates. [Demo → Review queue](http://127.0.0.1:4311/demo/queue) retains the presentation samples.

After opening a claim from the main queue, use **Review queue** on the claim or in the main navigation to return to the same search, status, review reason, employer, escalation team, wait filter and page. The link survives a refresh in the same tab and employee workspace. Opening a copied claim link starts with the default queue. The queue uses current records, so a resolved escalation leaves the Escalated list. The underlying hold can still be active. If the last page is empty, the queue shows the last available page. Choose **Clear filters** to see all claims.

On a held claim, select **Use manual workflow** if guidance is showing, then **Review manually**. Select the responsible team and enter a synthetic note. Assignment and escalation require separate, explicit actions. A rejected submission shows correction guidance. Reprocessing remains available in Operations → Exceptions.

The action panel shows the next step for the responsible role. On narrow screens open **Claim actions**. **Claim evidence** stays on the claim. Open **Review checks** for the recorded outcome, **Patient and coverage** for the registry link and simulated employer enrollment, or **Eligibility and rates** for the 837 comparison and dated roster checks. The comparison is available with AI off. On a wider screen the selected card spans the row above the other two. On phones the cards stack. Select the open card again to collapse it.

The claim flow shows completed checks and the current step. Bank settlement and the 835 response can arrive in different orders. What happens next shows the available actions. Use Review team for assignment, notes and escalation. Expand Files and history for the original identifiers, acknowledgments, remittance and audit trail. The submissions picker includes the run filters. Run tools contains alerts, reference data, run setup, register and bank totals.

For S3 demo runs, follow the [host worker instructions](S3_READINESS.md#integrated-test-worker). The local start button creates a separate local run. Only the dedicated test command creates or resumes an S3 exchange.

## Compare two 837 submissions

Select **Possible duplicate** in a ready run. **Compare submissions** shows the two billed amounts, claim references, dated services, modifiers and units. Open either 837 to inspect its receipt. A different claim reference alone does not establish a separate encounter. If uncertain, leave the hold in place and escalate. To exercise the generated separate visit, check the confirmation and choose **Confirm separate encounter**. Approval is a separate reviewer action. **Exact duplicate** stays rejected at intake.

The synthetic workers admit the professional example before its duplicate scenarios. The server checks that earlier accepted claim within the same run against the generated controls, source digest, service details, patient links and intake acknowledgments. Resolution records the current receipt and reviewer. Subsequent approval, payment, reconciliation and 835 publication recheck the comparison and decision. A discrepancy requires investigation. No live cross-batch duplicate policy or denial reason is inferred. File redeliveries retain their separate receipt-level handling.

### When a comparison cannot be verified

Look for **Check duplicate evidence** on the claim and **Duplicate evidence mismatch** in Operations alerts. A pending first delivery on a newly held claim does not by itself indicate evidence loss. After a separate encounter decision, the original and current intake responses must both be verified.

A distinct encounter resolution requires one matching reviewer audit from the resolution through the next lifecycle event. The local simulation can omit both employee fields. A named employee requires the reviewer role. Missing, duplicate, misordered or conflicting evidence blocks the affected payment and lifecycle export.

The register retains the existing amounts with a verification warning. The worklist withholds the next payment or reconciliation action. An affected approved claim blocks registered employer totals, comparisons and CSV exports for the run until the decision can be verified. A separate run can still be reviewed. No one should edit records manually to clear an alert. The fault injection in `node scripts/duplicate-review-drill.mjs` is limited to a disposable synthetic database.

## Walkthrough

1. Open **Run tools**. Select when to publish a synthetic 835 summary. The starting selection is initiation. Choose settlement to test the alternate order. Click **Start local run** once. The worker needs at least two polls for new files.
2. Expect three intake rejections, six review holds and five submissions ready for manual review. The held and accepted cases entered pricing. The intake rejections have no pricing jobs. Select **Possible duplicate** and confirm a separate encounter to return it to manual review. Other unresolved evidence and zero-pay cases stay blocked.
3. Select **Professional**. The fixture bills $300.00. The synthetic schedule allows $125.00 and the adjustment is $175.00. Approve the result, reserve the funds and initiate the simulated transfer.
4. At initiation the default run makes its 835 summary available for publication. The alternate run waits until settlement. The worker publishes the local file, then the matching 999 action becomes available. Simulate settlement independently. Reconciliation requires both a matched remittance and a settled amount.
5. Refresh the page to see persisted history, the receipt and outbound references. The default opening balance is $5,000 in simulated funds. Reserving $125.00 leaves $4,875.00 available. Settlement moves the $125.00 reservation to paid without deducting it twice. Each claim is a separate simulated payment.

## Verify 835 delivery

The worker compares the queued 835 with the original claim and current approval immediately before transport. Confirmation checks the current document and digest again. A change between these checks can leave bytes at the destination without a recorded delivery. Verify the original document ID, destination copy and audit history before recovery. A failed test exchange requires an operator retry. A local folder retry reuses the original file name. Neither path authorizes a second payment or establishes Epic posting.

## Investigate a claim

Search by reference, receipt, trace or scenario. Filter by status, hold reason, elapsed age or employer. Each fixture uses SYN-E. The bank totals always include the full batch. Use **Older runs** and **Newer runs** to move between groups of ten. Review the decoded 837, service dates, rate basis, modifiers and eligibility checks. An invalid envelope has no parsed detail. Earlier runs can lack rate evidence and bank references. Start a fresh run to exercise all checks.

Approval repeats pricing against the pinned proposal and roster. A changed price blocks the command even if the arithmetic still balances. The approval event doubles as the pending result. Reserving consumes it once in the same transaction. A distinct encounter decision records the synthetic reviewer and original receipt.

After reservation, Finance needs the original positive approval amount, an earlier approval revision and a reservation for the same payable amount. If the approval amount is missing, the claim stays reserved and leaves the initiation queue. Check the approval audit and original records. Do not infer an amount from the reservation or create a second payment. After authorized recovery, refresh the queue and verify the original claim before proceeding.

## Rehearse exceptions

| Start with | Action | Expected result |
| --- | --- | --- |
| **$0 · test shortfall** | Approve Professional, then reserve | Awaiting funds. No partial reservation. Add simulated funds once and recheck the balance to reserve. |
| Initiated payment | **Simulate one cent short** | The approved amount stays reserved. The discrepancy appears in history. Choose **Confirm corrected settlement** to record a new reference. A settlement-triggered 835 waits for the correction. |
| Published 835 | Expand **Review 835** | Compare each amount, trace and claim with the approval and local bank history. The document ID identifies the response target. |
| A separate test claim | Reject with 999 or TA1 and confirm | Reconciliation stops. The rejection is permanent for this fixture. Keep the file for investigation. Health reports review until disposition. |
| Stopped run | Resolve the local storage problem and select **Retry run** | The worker reuses the original run and receipts. See [recovery](OPERATIONS.md). |

## Boundaries

- Only a user-requested fixture batch enters this path. The worker creates the synthetic **rehearsal** subfolder in its local volume. It archives generated inputs and checks the stored SHA-256 before inspection. Ordinary inbound objects remain receipt-only. The two paths share receipt storage.
- The fixture is JSON containing a structural test envelope and explicitly supplied companion fields. The parser takes controls, reference and billed cents from that envelope. No production X12 loop mapping is claimed. Local TA1, 999, 277CA and 835 files are JSON summaries. The incoming acknowledgment and bank confirmation are simulated actions.
- Only intake-accepted cases receive jobs. The intake outcome, job and acknowledgment intents share a database transaction. A leased worker prices exact codes, numeric suffix ranges, whole units and percentages from a dedicated proposal. The worker checks coverage against a synthetic roster and sends every priced claim to review. No AI requests, production pricing, automatic claim approvals or denials.
- The API accepts fixed synthetic actions and checks the expected revision. A batch lock protects reservations. Fixed test identities use batch-scoped reviewer and payment approver grants checked inside the transaction. Anyone with access to this local UI can play each role. No real authentication, reviewed ledger policy, payment integration or external exchange is enabled.
- The event history records the simulated monetary steps once per claim. Publication retries use the same local document key and bytes. Journal and audit rows persist in the claims database. The UI pages through ten runs at a time. Keep the stack local. Never put live data in this environment.

## Verification

After `npm run check` and the isolated database setup in [local evidence](LOCAL_EVIDENCE.md), run the following command. It uses an isolated database and temporary files.

```sh
DATABASE_URL=postgresql://claims_local:claims_local_only@127.0.0.1:54329/claims_integration_test node --test scripts/local-runs.postgres.mjs
```

Both trigger modes exercise 14 synthetic cases. The tests check calculated totals, intake errors, holds, accepted-only jobs, a competing review, restart during delivery, a one-time settlement and the published 835 amount and trace. They cannot establish partner acceptance. See [decisions](DECISIONS.md) and [S3 readiness](S3_READINESS.md).

## Tune a synthetic run

1. In **Reference data**, select a source version and download the CSV for each file you plan to change. Use synthetic data and the template provider number. Rate amounts use integer cents or basis points. Use an exact service code or an ascending range with the same prefix and digit count, such as `T01` through `T09`. The managed claim path still holds range pricing for review.
2. Import the edited files under a new `SYN-LAB-` version. For each failed import, correct and upload that file or explicitly keep its prior draft data. Editing dates, changing the version or importing another file cannot clear a failure. Review the date impact, pricing and changed records before saving. The library lists the latest 50 immutable imports. Choose **Built-in fixtures** to restore the standard choices.
3. Select **Start local run**. Check the version above the claims. Approval repeats pricing from that run's pinned schedule and roster. Reference imports have no effect on S3 tests, previously created runs or approved fee schedules.

**Overlapping rates** shows how many entries tie for the most specific match under the same setting and ordered modifiers. Each flagged row identifies an example code and a competing entry. A narrower rate can remove the tie for its own codes. Synthetic drafts can retain a conflict for testing. Affected services stay on hold.

A verified historical import with unsupported ranges is available for comparison only. Load it in the reference library, correct the rates and save a new version. The original stays available for comparison. New runs and replays check the saved version again before recording work.

## Review and payment controls

Open **Review team** on a pending or held claim. Choose Reviewer, Benefits or Pricing, type a synthetic internal note and assign the case. Notes are stored in the local database. Do not include real names, patient information or identifiers. Add notes after assignment, or choose Benefits or Pricing to escalate. An open escalation blocks approval and duplicate resolution. Returning to review requires a note and keeps underlying holds. The active escalation belongs to its assigned role. A Pricing or Benefits session can add findings and return only its own escalations. Reviewer approval is separate. The local sandbox can simulate all roles. Use the owner filter or the cross-run worklist to locate escalations.

From the main **Review queue**, select **Escalated**, then **Review escalation** for the assigned team. Read the request and any follow-up notes. Check the service lines and evidence, then enter a synthetic **Specialist note**. Choose **Add note and keep escalated** if you need more information. Choose **Resolve and return to review** to send the finding to the reviewer. The reviewer sees the response on the claim and must handle any remaining hold before approval.

Open **Run tools → Payment register** to see approved claims in the selected run. Choose **Returned** or search **Find payment** by case, claim trace, settlement reference or return reference. The bank reference column shows the settlement date followed by any return amount, reference and date. A return with inconsistent evidence also appears under **Needs verification**. Open the case to inspect its history.

Outstanding includes reserved funds and returned payments that need Finance follow-up. Net paid excludes full returns. A return does not authorize another payout. Unmatched is the settled amount still awaiting verified reconciliation. The register flags missing evidence, failed replies, discrepancies and negative responses. Choose a case to investigate. Totals and the CSV cover all approved rows in the run regardless of filters. The export uses integer cents and appends `returnReference` and `returnedAt`. Recovery manifest checks retain their original column set. This is a synthetic operational report. Finance must still supply posting and reversal rules.

A bank history conflict, an approval audit conflict or an unverified reservation group pauses the bank totals and full register CSV for that run. The register retains the recorded rows for investigation. Clear **Find payment**, choose **Needs verification** and compare the affected postings with the original statement and audit trail. The CSV endpoint checks the full run again even when the register search shows no rows.

When a settlement and a return on separate claims share a reference, both runs require review. Each affected claim’s payment audit download also stays unavailable. The claim audit trail remains readable. An 835 response dispute by itself still appears in the register as **Needs verification**, and prevents exporting that claim as a verified payment audit.

## Investigate a held claim

Open **Unlisted** in a generated run. Open **Claim actions** on smaller screens. If manual review is selected, choose **Back to guidance**. Choose **Escalate with AI** there. Choose **Show evidence**. Compare the submitted charge and code against the missing rate, then check the dated roster results and **Source references**. Read **How to decide**, the Pricing assignment and the exact draft note. **Decline suggestion** leaves the record unchanged. **Approve suggestion** prepares the referral. **Send escalation to Pricing** submits it under the current reviewer role. On the escalated claim, the assigned specialist can choose **Investigate with AI** and approve a suggested note. **Save specialist note** records the check to perform and leaves the case open. Expand **Review team** and open **Evidence at confirmation** for the recorded referral or note to see the 837 fingerprint and reference versions. Independently verify the schedule and record the finding before returning the case. An unresolved rate still blocks approval.

The local assistant combines prepared Codex guidance with checks of this synthetic claim only. No live inference or external action occurs. See [the decision boundaries](CLAIMS_AUTOMATION.md#work-through-an-escalation).

## Simulate employee access

In the unrestricted local workspace, open **Sandbox** in the top bar. Choose one employee role and **Simulate sign-in**. The API holds a 30-minute session in memory. Switching roles and signing out invalidate the previous session. Expired or unknown session cookies require a new selection. **Return to sandbox** explicitly restores the unrestricted local view. Demo presentations remain available when signed out. File intake requires workspace access.

This control is for synthetic training only. A fresh browser starts unrestricted. A fixed server role or an injected identity verifier disables role switching. Production sign-in still needs an approved issuer, employee group mapping, MFA, provisioning, session policy and identity audit.

## Scheduled test intake

Open **Operations → Pipeline → Scheduled test intake**. An admin can schedule one to ten synthetic batches with the first due after the chosen interval. Each run uses the saved funding and remittance defaults at dispatch. Stopping cancels future runs only. Scheduling starts disabled and does not approve claims or initiate payments.

A successful worker heartbeat is recorded at most every 15 seconds. Check the worker after 60 seconds without an update. A pending or stopped local batch defers the schedule. Address stopped runs with **Retry run** after fixing the underlying cause. A database lock protects dispatch and a missed interval resumes with one run. There is no burst of missed runs.

## Claim audit trail

Choose **Audit trail** on any selected Local Claims submission. Search the recorded actions and roles, then inspect the timestamps, review notes, ownership changes, evidence references and delivery outcomes. AI-assisted notes and referrals retain the evidence recorded at confirmation. Missing actors are left unattributed. Reprocessing creates a separate batch. Follow the link to the submission that initiated it. The original submission remains intact.

The timeline uses the claim events, review updates and document timestamps visible in the current workspace. Authorized sandbox, administrator and observer sessions can open the separate Operations audit search prefilled with the claim ID for signed and service records. Signed identity comes only from recorded employee evidence. The timeline cannot reconstruct historical delivery attempts that were never persisted or determine who used an anonymous Demo session.

## Escalation handoff

Select **Escalated** in the main queue. Choose **Total escalation time** for the full open request or **Current team wait** for the latest assignment. The chosen clock controls ordering and the hours filter. Missing times sort last and can be isolated with **Time unavailable**. Receipt dates never substitute for referrals. Notes leave both times unchanged. Returning to review closes both clocks. Pricing and Benefits sessions also have a shortcut to their role queue. Only the current specialist role can enter a reason and transfer the escalation to the other role. A transfer preserves the original request time and hold, updates ownership and adds a history entry. The new owner returns the claim to review.

## Reference data

In **Operations → Reference data**, choose a base version. Inspect rates or search the member, employer and provider rosters for a service date. Download the selected CSV to see the exact synthetic headers. Administrators can import replacement CSVs, inspect changes, choose effective dates and save a new SYN-LAB- version. Use **Run saved version** to generate 14 cases with the pinned version.

Rates use integer cents for per-unit amounts or basis points for percentages. The importer accepts simple unquoted synthetic CSV only. New source formats, contract interpretation, real identifiers and signed rates remain outside this local workflow.

## Synthetic settlement review

Open **Operations → Payments** and select a local batch. Initiate an approved and reserved test payment in the claim view. Generate a sample statement or upload a synthetic CSV using the exact header `trace,bankReference,amountCents`. Both references must be UUIDs. The trace is the claim ID. Use a separate reference from the bank statement. A claim trace from any local run cannot stand in for a settlement or return reference. If a trace was copied, correct the statement row and import it again. Finance must confirm the live bank identifier format. Enter positive integer cents. The preview rejects repeated, unknown, mismatched and previously posted instructions. Confirm an exact match to record settlement. Reconcile only after the 835 acknowledgment and settlement are present.

Use **Operations → Exceptions** to filter by responsible team, inspect the evidence or open linked replay runs. Returned funds require review. No reissue is automated.

### Verify a batch funding hold

Run `node scripts/batch-shortfall.mjs` in the isolated test environment. Two approved claims require $525. Recording the shortfall reserves nothing. Each hold keeps its original trace. Finance verifies both member decisions and the shared confirmation before relying on any balance. A missing, conflicting or repeated decision pauses the account. Investigate the original records before retrying. A deposit alone cannot clear the discrepancy. With verified evidence, a $5,000 test deposit and a separate reservation leave $4,475 available.
