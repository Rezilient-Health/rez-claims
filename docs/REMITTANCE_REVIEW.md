# Review a synthetic remittance

Run `npm run db:up`, `npm run build` and `npm run test:remittance` from the repo root. The drill creates two disposable databases and a fresh ignored `.local/remittance-review-*` folder. Open `review.html` at the printed path. It includes two separate runs of the same cases. One produces the response on simulated payment initiation and the other waits for matching settlement.

| Input | Synthetic service | Billed | Adjustment | Paid |
| --- | --- | ---: | ---: | ---: |
| Professional 837P | VISIT | $300 | $175 | $125 |
| Institutional 837I | SITE | $600 | $200 | $400 |
| Per run | | $900 | $375 | $525 |

1. Select **At initiation** or **At settlement**. Compare each submitted 837 with the 835, then expand **Payment and delivery evidence**. Use **Open 837** and **Open 835** to inspect the JSON files. Match the first CLM field to the output claim reference. Verify the service, units, billed amount, adjustment and paid amount. JSON money values are integer cents.
2. Use the manifest to compare the input receipt and hash, output document ID and hash, claim trace and simulated settlement reference. References are unique across the four examples.
3. Verify that no document appears before its configured trigger. The drill checks the stored outbound bytes, retries the worker, applies a synthetic accepted 999 and reconciles each payment. A deliberately altered service line must fail before publication and after acknowledgment. Only the disposable test changes and restores that data.
4. Keep these results separate from partner acceptance. The documents are synthetic JSON with fixture envelopes. Never send them to a trading partner. Actual X12 output requires the implementation guides, approved samples, control rules, payer and submitter information, signed pricing, release timing and independent expected amounts. Human reviewers must confirm both cases.

Run `npm run test:remittance -- --browser` with Playwright Chromium installed to exercise the offline review page at five widths from 320 through 1440 pixels. The drill reads no private workbooks or partner directories. It runs locally and in the validation workflow. No bank or S3 connection is needed.

## Follow the manual cases in Operations

Open **Operations → Tests** and select a built-in local run. **Manual 835 review** shows the professional and facility cases separately. Select **Review 837P** or **Review 837I** to inspect the claim. The intake score can reach 14 of 14 before either case has a payment.

Compare **Expected** with **Observed** in each card. The five rows show the received 837 charge, the pricing adjustment, the payable total, the original settlement event and the 835 summary amount. The last two can arrive in either order depending on the release setting. A return leaves the original settlement visible with a reversal warning. Use the payment register to check the net balance.

An observed zero appears as $0.00. Pending means the sample evidence is unavailable. Multiple records means the source has more than one candidate, so the comparison does not select one. The JSON download preserves each observed value in cents or uses `null` when there is no single value. Matching amounts alone cannot verify a claim.

- **Pending** shows the next outstanding step, such as approval or a matching 835 response.
- **Check evidence** identifies a discrepancy or a returned payment. Follow the claim history and compare the original files before continuing.
- **Verified locally** requires the fixed service and amounts above, a recorded approval, a matching settlement, a sent 835 with a matching accepted 999 and a reconciled register entry. The local check compares recorded publication time with the configured release event. The packet drill separately checks generation at the trigger.

The pilot JSON includes these results without copying patient details into the checklist. Expand **Partner acceptance pending** in Tests, the Demo 835 view or the offline page to review outstanding inputs. No local result grants release authority.

## Trace both intake responses

In version 3 and later, **Open intake 999** shows file syntax acceptance and **Open 277CA** shows claim intake acceptance. The drill copies the exact published bytes from the disposable worker directory. Compare each file’s receipt to the receipt on the case and each file digest to the manifest. The verifier requires both kinds, separate document IDs, accepted results and empty error lists for these clean examples.

The **Clearinghouse response to the 835** is a later simulated event. It does not refer to the intake 999. The drill records that response locally and does not obtain a partner file.

## Compare the 837 controls

Expand **Payment and delivery evidence**. For these fixed samples only, the professional interchange is `000000001` and the facility interchange is `000000002`. The two independent runs reuse these sample controls. Each has one group (`9`), one transaction (`01`), four segments from ST through SE inclusive, one claim and one service line. Check ISA13 against IEA02, GS06 against GE02 and ST02 against SE02. Compare the service line on each side and match the claim reference and trace to the manifest.

Version 2 adds these controls to the manifest. The drill compares intake records to the parsed envelope. The offline verifier independently checks the original envelope, companion line location, counts, service details and matching 835. Earlier unversioned packets still undergo source and output checks. The synthetic 835 is JSON and has no X12 envelope to certify.

## Review the payment sequence

Version 4 adds a seven-step timeline under **Payment and delivery evidence**. The drill records approval by the simulated reviewer, reservation by a separate approver and initiation by the local bank. In the initiation example, the worker publishes the 835 before settlement. In the settlement example, settlement comes first. Both examples end with a simulated accepted 999 and Finance reconciliation.

The verifier checks the recorded revisions, UTC event order, actors, amounts and settlement reference. The worker writes the document and audit event separately. The verifier checks the publication and response times against the surrounding workflow steps. These example sequences do not establish a production release policy.

## Compare independent amounts

Give the reviewer a copy of `worksheet.csv` before sharing the calculated results. A blank copy is also available through **Blank comparison worksheet** on the offline page. Enter the independently calculated billed amount, adjustment and payable amount in whole cents for each claim type. Preserve the original headers, claim types and manifest digests. Keep the completed CSV outside Git.

From the repository root, use the digest saved separately when the drill ran.

```sh
node scripts/compare-remittance.mjs <packet-folder> <saved-manifest-sha256> <completed.csv>
```

The command verifies the packet first and checks both release settings against the same independent values. An unbalanced row, blank field, repeated claim type, incorrect digest or mismatch exits with a nonzero status. A balanced discrepancy identifies the affected claim type, release setting and fields. A match confirms arithmetic agreement only. The tool does not authenticate reviewers or record signoff. Record WakeMed feedback and the FinThrive pickup result separately.

## Recheck a saved packet offline

Save the verification command printed by `npm run test:remittance` separately from the generated files. It includes the SHA-256 digest of the manifest. Run it from the repository root with Node 24. No database, network connection or installed packages are required for this check.

```sh
node scripts/verify-remittance.mjs <packet-folder> <saved-manifest-sha256>
```

The verifier checks the saved review page digest when present, both release settings, all four synthetic claims, unique identifiers, file digests, claim and service details, amounts and recorded outcomes. A mismatch exits with a nonzero status. Preserve the original packet and compare the flagged case with the generation log before relying on it. Without a separately saved digest, the verifier checks internal consistency only. It cannot independently attest to bank activity, partner acceptance or the accuracy of a contract rate.

## Investigate a rejected 835

In the [Operations queue](http://127.0.0.1:4311/?team=admin&stage=Remittance), open a rejected remittance and choose **Review 835 rejection**. The simulated admin and sandbox roles can record a review. Other roles can inspect the evidence.

1. Compare the original delivery, the recorded TA1 or 999 and the payment status. Expand **Delivery and payment references** to see the document ID, file digest, trace and any settlement reference. The synthetic reply only indicates rejection. A detailed partner error or correction rule must come from the clearinghouse.
2. For a TA1, request the interchange control details. For a 999, request the group and transaction details. Ask Finance to check any outstanding settlement separately.
3. After verifying the evidence, select the confirmation and choose **Record rejection review**. The service verifies the version, delivery, response and bank history under the run lock. The claim audit records the review against that document. Mismatched evidence pauses the review.
4. The rejection stays visible pending correction instructions. The review cannot change the response, resend the 835, reissue payment or reconcile the claim. A corrected delivery requires approved partner rules.

After review, the payment register still flags the exception. The pilot handoff shows **Await 835 correction instructions**. A missing or mismatched review cannot clear the investigation. The restore drill compares the original and restored register, verifies one recorded review per rejected delivery and rejects a second review.

## When the bank returns a payment and the 835 is rejected

A single claim can appear in two team filters. Each team records its own review. Neither review changes the original transfer, clears the other team's work or authorizes another payment.

1. In **Review queue → Operations**, open the claim and choose **Review 835 rejection**. Compare the rejected delivery with the reply. Record the review and keep the correction pending until FinThrive supplies instructions.
2. In **Review queue → Finance**, open the same claim and choose **View payments**. Compare the return reference and amount with the settlement. A full return leaves zero net paid and the original amount outstanding. Record the return review and keep Finance follow-up open.
3. Use **Review bank return** or **Review 835 rejection** to switch between the two records. Check **Operations → Tests** for the reply type, original amounts and both follow-ups. A matching dollar amount does not clear the rejection or the return.

In the independent Demo, a 999 for a different delivery can be replaced by a matching 999. Verify its delivery reference against the original 835. The history retains both replies. This resolves a matching problem only. A negative TA1 or 999 still requires separate correction instructions.

## When an archived reply arrives after a return

Open **Payment register** and filter by **Returned** or **835 reply to confirm**. Both filters include the same unpaid claim while its reply is pending. In Payments, choose **Review archived 835 reply**. Compare the receipt, document ID, claim trace and file digest with the original delivery. Finance can inspect the evidence. A signed administrator confirms the archived result.

- Confirming a 999 acceptance clears the reply task. The return stays open for Finance and reconciliation remains blocked.
- Confirming a 999 or TA1 rejection opens the rejection investigation alongside the return.
- If the delivery and receipt disagree, verify the history before recording any decision.

The local sandbox pilot JSON keeps the recorded settlement in `payment`. Use `returned` to identify a reversal and `replyToConfirm` to identify an archived response awaiting confirmation. The signed workspace does not offer this sandbox download.

Run `npm run test:exchange -- --browser --return-first --restore` with local PostgreSQL and Playwright installed to exercise all three replies over loopback HTTP and simulated SFTP. The test uses generated claims and a simulated bank.

The restore drill takes a backup before Operations confirms the reply and another after confirmation. Each backup runs in a separate offline database. Check that the original return reference and full unpaid balance survive, duplicate confirmations add no events and Finance cannot reconcile the returned payment. A missing return audit puts the register on hold. Missing reply evidence or changed archive bytes block worker startup. Restore the original evidence before retrying.

## Compare claims in one reservation

In **Operations → Tests → Scenario evidence**, select **Batch reservations**. The batch number is local to this report. Each member shows the same approved batch total alongside its own claim amount. Count the batch total once. If the membership or original approval is disputed, Finance must verify the reservation before relying on the total.

Read the 835 outcome on each claim separately. For example, a professional claim can reconcile while a facility claim in the same reservation needs a rejected 835 reviewed. A rejection alone does not reverse the bank settlement. Check for a separate bank return before treating a claim as unpaid.

The sandbox JSON includes all scenarios regardless of the filter. Each scenario has a nullable `reservation` with verification status and, when verified, the report number, member count and approved cents. The `reply` field identifies a recorded response. An archived response awaiting an operator decision appears in `replyToConfirm`.

## Open the next review

From **Operations → Tests → Scenario evidence**, use the team buttons on an approved claim. The buttons open the selected run and claim. Browser Back restores the evidence filter.

- **Operations · Compare archived reply** opens the claim actions panel. Compare the receipt with the sent 835. Recording the response requires a separate administrator decision.
- **Operations · 835 rejection** opens the original delivery, response and investigation. A recorded review remains visible while correction instructions are pending.
- **Finance · Bank return** opens the original settlement and return for comparison. The 835 review remains separate when both teams have work.
- **Finance · Reservation evidence** opens the affected claim’s approval and reservation history. Disputed payment or response history routes to **Payment evidence** or **835 evidence** for the responsible team.

Opening evidence does not record a review, release funds or resend a file.

## Record review feedback offline

Use **Download feedback sheet** in the generated review page. Save a working copy of `feedback.csv` outside Git. Each claim type appears under each release setting. The five existing review checks repeat for those four examples. A single ticket can cover multiple rows. Keep the original packet unchanged and record detailed feedback in the appropriate ticket. Never include member details, bank data or actual rates in this sheet.

| Task | Evidence in this packet | Still needed |
| --- | --- | --- |
| F3.1 | Two generated 837 examples, one professional and one facility, and a blank amounts worksheet | Approved samples and independently agreed amounts from WakeMed |
| F3.2 | Four JSON 835 examples, corresponding 837 inputs, intake 999 and 277CA files, payment histories and manifest | Licensed guides, partner identifiers, approved pricing and an agreed release point for a partner test |
| F3.3 | Local 837 envelope and control checks, service balances, settlement comparisons and a simulated response | Human review, actual 835 envelope and control validation, FinThrive delivery and pickup evidence, WakeMed and FinThrive feedback |

Edit only `status` and `evidenceRef`. Leave **Pending** rows blank in the reference column. Use **Follow-up** for an unresolved finding or **Reviewed** for feedback already reviewed. For either status, enter the relevant ticket key in the reference column. These statuses only track the review of these examples.

Run the following from the repository root, using the digest saved when generating the packet. The last argument is optional. Omit it until a reviewer has completed the independent amounts worksheet.

```sh
node scripts/remittance-feedback.mjs PACKET_FOLDER SAVED_DIGEST FEEDBACK_CSV AMOUNTS_CSV
```

The command verifies the original version 4 packet and reports pending and follow-up rows by reviewer and CSV row number. The optional comparison reports amount differences separately for each case. A malformed sheet, wrong packet, failed verification or amount mismatch returns a nonzero status. A successful run only means the supplied checks ran without errors. The tool cannot authenticate reviewers, verify ticket contents, confirm a real transfer or authorize a release.

## Review an X221A1 disposition draft

After building, run `node --test scripts/disposition-response.test.mjs`. This separate test worker takes a synthetic policy, scoped grants, Finance allocations and confirmed claim decisions from the test harness. The archive reader must return the original bytes. Neither an operator request nor an assistant output is an authority source. The fixture is a comparison exercise only. It has no partner outbox, payment instructions or production grants.

1. Compare each accepted claim against its archived ordinal, billing provider, group, reference and dated service lines. A prior or uncertain response, stale approval, hold, unsupported claim type or missing rate stops drafting. Preserve prior acknowledgments. Integration investigates duplicate delivery, Operations repairs evidence and Benefits and Claims investigates the disposition.
2. Require an explicit Claims decision. Benefits confirms member responsibility and exclusions. Each excluded service also requires independent designated policy and legal approvals over the same claim and policy revision, including partial claims. Retain the original named approval requirements in the restricted approval register. Test grants establish no business approval.
3. Compare billed, allowed, paid and member amounts in cents. The narrow profile represents a primary processed claim, including a reviewed exclusion. A missing rate cannot create a denial. A valid zero in these tests has a positive allowance consumed by member responsibility. The exclusion fixture uses CO 96 and N130 only for a documented plan restriction. Contract reductions use CO 45 and member amounts use PR 1, 2 or 3.
4. Match the trace, date, method, stage, payee, decision and amount for every allocation. Only a separately recorded synthetic check is supported for positive amounts. Zero totals use notification only. A mixed draft must reconcile every service and claim to the same trace. Remittance grouping never authorizes a payment batch.
5. Reparse the bytes and check each field and balance. Preserve the returned digest and decision evidence for comparison. No automated release follows. Partner profiles, approved code mappings, production grant verification, durable publication controls and independent receiver tests remain required.

References include [X12 claim status interpretation](https://x12.org/resources/requests-for-interpretation/rfi-1423-835-clp02-claim-status-code-4), [payment advice](https://ecommerce.x12.org/assets/tr3/x221-005010-PDF.pdf), [adjustment codes](https://x12.org/codes/claim-adjustment-reason-codes) and [remarks](https://x12.org/codes/remittance-advice-remark-codes).
