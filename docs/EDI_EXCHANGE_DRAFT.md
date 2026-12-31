# WakeMed and FinThrive exchange requirements

[Delivery lanes and ticket map](SCOPE_LANES.md) · Engineering work can proceed with isolated fixtures. Partner decisions and production authorization remain open.

**Working draft for partner review.** No production identifiers, approved payer designation or partner sign-off are recorded here.

## Member checks before acceptance

Confirm [wrong-payer handling](RISK_REGISTER.md#wrong-payer-decision) separately for 837P and 837I. Establish whether manual review can finish within the response window, who issues the 277CA, and the permitted codes. Test a mixed transaction with independent claim outcomes. Keep the proposed rejection disabled until agreed. A file-level acknowledgment alone does not establish claim acceptance.

## Receipt history on restart

Apply the receipt history and control lineage migrations before starting the updated workers. They add read-only comparisons and indexes without relabeling old receipts. A successful archive write alone cannot prove a safe retry.

- Integrations compares the archived bytes, receipt ID, size and digest. Each original needs one system archive event at or after receipt. A duplicate needs one duplicate event and a matching verified original. Never promote an orphaned copy.
- When a control exists, verify its registration or reuse event after archiving and check the original owner on a conflict. An employee identity on a system event or a second contradictory event blocks reuse. Archive lookup and recovery withhold the changed receipt and its copies if the original owner cannot be verified.
- Operations investigates missing records against the original backup. Preserve the held file and existing evidence. During polling, independent deliveries can continue. During recovery, keep the affected worker stopped until the preflight passes.
- Treat a disputed acknowledgment as unresolved. Confirm the original 835 reference and reply evidence before resuming. Do not resend a payment or manufacture an acknowledgment to clear the discrepancy.

## Partner revision history

In Operations → Settings → EDI templates, Admin saves a correction as a new revision for that partner, employer and environment. Review the earlier version before copying its settings. Verify the identifiers and routes again. A Test result stays with its original profile, settings revision and direction. Start a new plan after a revision change. Production drafts cannot authorize a connection.

Apply the application and partner revision migration together with writes paused. Earlier saves can have different profile and event timestamps. Preserve both. New saves share one timestamp. If a duplicate audit event prevents migration, retain both records and refer the discrepancy to Operations for investigation. For missing revision evidence, stop using the affected history until Operations can verify it against the original backup. Never recreate sign-off from a draft.

## Who sets the format?

[CMS lists the adopted X12 Version 5010 transactions](https://www.cms.gov/priorities/key-initiatives/burden-reduction/administrative-simplification/hipaa/adopted-standards-operating-rules). The applicable X12 implementation guides define the transaction structure and usage rules. A companion guide adds partner-specific details within those constraints. [CMS explains the distinction in its companion guide overview](https://www.cms.gov/medicare/coding-billing/electronic-billing/medicare-fee-for-service-compainion-guides). Medicare-specific settings do not govern this project.

The following division of responsibilities is proposed for review.

| Party | Decision or deliverable |
| --- | --- |
| Rezilient integration team | Draft the inbound 837 requirements and outbound 835 mapping. Document validation, acknowledgments, monitoring and recovery. Maintain separate test and production configuration. |
| FinThrive EDI team | Supply applicable companion guides, enrollment and testing steps, identifiers, routing requirements, supported content and evidence that the 835 can be picked up and posted correctly. |
| WakeMed and the designated plan administrator | Confirm the legal payer and identifiers, eligible groups, plan rules, fee schedule, payment authority and escalation owners. The employer funding the account does not establish the payer ID to transmit. |
| Finance and the bank | Confirm provider payee validation, funding, payment authorization, release timing and reconciliation of the payment trace to the remittance. |
| Both integration teams | Agree on an interface specification and validate representative exchanges in both directions before production. |

## Reference examples reviewed December 18, 2026

All three supplied files carried the test usage indicator. Each contained one transaction. Paired interchange, group and transaction controls matched, and the transaction trailer counts and billed line totals balanced. These are limited checks, not full implementation-guide validation or evidence of partner acceptance.

| Direction | Transaction | Guide observed | Reference coverage |
| --- | --- | --- | --- |
| FinThrive → Rezilient | 837P professional claim | 005010X222A1 | Three service lines |
| FinThrive → Rezilient | 837I institutional claim | 005010X223A2 | Two service lines |
| Rezilient → FinThrive | 835 remittance | 005010X221A1 | Matches the professional claim reference, total billed amount and three line charges |

Both 837s identify the subscriber as the patient. Request a dependent example with separate patient and subscriber identities. In the professional pair, patient, payer and provider identifiers align, as do procedure codes and service dates. Each billed line balances against its payment and adjustments. Line payments sum to the claim payment, the payment header agrees, and patient responsibility matches the corresponding adjustments. A payment trace is present. These checks do not establish actual bank settlement or correct fee schedule application.

The institutional example needs a corresponding expected 835. No source files, identifiers, patient details or amounts are included here. Keep the supplied examples outside Git. The local exercises use generated fixtures.

## Billing provider and payee evidence

December 21 · Local inspection of the supplied test files. Identifier values are intentionally omitted.

| Evidence | 837I hospital billing | 837P professional billing |
| --- | --- | --- |
| Billing provider NPI | NM1*85, NM108 = XX, ten digits in NM109 | Same fields, different value |
| Billing tax ID | REF*EI, nine digits in REF02 within the billing provider block | Same fields, different value |
| Other provider | Attending NPI differs from billing NPI | Rendering NPI differs from billing NPI |
| Pay-to address | No NM1*87 observed | No NM1*87 observed |
| Corresponding 835 | Expected institutional example outstanding | N1*PE with XX in N103 and payee NPI in N104 matching the 837P billing NPI |

See X12's [institutional](https://x12.org/examples/005010x223/example-1a-institutional-claim) and [professional](https://x12.org/examples/005010x222/example-6-chiropractic) examples for field context. Validate against the agreed partner guide before activation. The professional pair confirms an NPI match only. It does not validate tax ID matching on the 835 or authorize payment routing. Keep [R01–R05](RISK_REGISTER.md#payee-and-routing-decisions) open.

In the test profile a billing-level NM1*87 places the claim on hold with Finance even when the NPI and EIN match. Only the presence of this segment is passed to the comparison. Finance needs confirmation of the intended recipient and an approved handling rule before this case can proceed. The address never supplies bank instructions.

## Partner review checklist

- [ ] Confirm the production guides and versions for 837P, 837I and 835. Request representative de-identified test pairs, including a multi-claim batch, an institutional payment, a denial, zero payment and a corrected claim.
- [ ] Confirm ISA and GS addresses, submitter, receiver and payer IDs, provider and payee identifiers, and separate test and production enrollment. Verify how the member, dependent and employer group are identified. Do not infer these values from sample envelopes.
- [ ] Confirm FinThrive inbound 837 delivery and outbound 835 pickup through the designated S3 exchange, file naming, encryption, completion signals, deadlines, retention, retries and support contacts.
- [ ] Agree which TA1, 999 and 277CA responses are expected, who issues each, where they go, their deadlines and how duplicates, reused controls and resubmissions are handled.
- [ ] Confirm 835 aggregation, adjustment and remark codes, claim and service-line references, payment trace matching, rejection handling and whether release depends on initiation or settlement. See [CMS payment and remittance operating rules](https://www.cms.gov/priorities/key-initiatives/burden-reduction/administrative-simplification/operating-rules/eft-remittance-advice).
- [ ] Retain test results for pickup, validation, posting, reconciliation and replay. Record who accepted each direction and which version of the requirements they approved.

### Review equal totals with conflicting fields

In **Settings → EDI templates → Compare 835**, use a Test profile and choose a professional claim, institutional claim or mixed batch. Select **Inspect 835 discrepancy** to open the source segment and field. Closing the viewer preserves the selected scenario.

| Test scenario | Evidence | Review owner and next action |
| --- | --- | --- |
| Debit instead of credit | BPR03 differs for the whole transaction | Finance checks direction, handling and method against the payment record. |
| Reversal with positive payment | CLP02 differs for one claim | Finance locates the original remittance and checks the reversal before posting. |
| Adjustment reason differs | CAS02 differs for one service | Finance compares the reported contractual adjustment with the approved allocation. |
| Zero payment reason differs in a mixed batch | The patient share stays at $100 while the reported reason changes from PR/1 to PR/3 | Benefits verifies the responsibility against the applicable plan before Finance reconciles it. |

The examples have fixed expected codes. A zero dollar difference cannot clear a conflicting field. These read-only checks illustrate the [remittance review](workflows/remit.md) and do not supply partner mappings or authorize any posting.

### Comparing a draft grouping with an 835

In Settings → EDI templates → Delivery, choose a grouping and open Compare 835 → Mixed batch. Check the grouping result separately from the financial balance. The fixed sample includes three claims, one payment trace and one payee. A zero payment still counts as a claim.

For this synthetic comparison only, the boundary is one interchange. **One claim** expects exactly one CLP. **By payment** expects one payment trace. **By payee** allows distinct payments for the same qualified payee ID. Each transaction requires a payment header, a unique trace, a payee and at least one claim. **Confirm** leaves grouping unresolved. No result permits delivery.

Finance and Integrations must confirm the actual grouping boundary, trace conventions, payee identifiers and treatment of zero payments with FinThrive. If the archive conflicts with the draft, preserve the original file and verify the saved version before retesting.

### Generated 837 and 835 examples

Before comparing amounts, require nonblank payer, claim, payment trace and service references without surrounding whitespace. Never trim identifiers to force a match. Within each claim the service references must be unique. Compare up to four distinct modifiers in submitted order. Stop on malformed input even when totals agree. A valid reference mismatch requires manual investigation. These abbreviated examples cannot establish Epic posting or authorize payment.

### Isolated remittance batch comparison

[Generated 835 checks](../packages/x12/tests/testRemittance.test.ts) use a fixed test envelope and informational BPR. Each batch contains either professional or institutional services for one fictional payee. The test profile pins the control, payment trace and amount. Claim and line references identify each service. Benefits supplies a separate copay record for the approved revision, payee, claim form, claim reference, control and service line. Compare date, procedure, ordered modifiers, revenue code, units, billed amount, contractual adjustment, payment and copay. A corrected service requires a new Benefits decision even when the amount is unchanged. Finance holds generation until the records agree. CO 45 and PR 3 are fixture conventions only. A failed comparison produces no document.

Keep this abbreviated format isolated from transport. Require approved companion examples, signed adjustment and responsibility policy, identity loops, identifiers, controls and posting evidence before partner use. No zero-payment, denial, recovery or alternate adjustment policy is implied.

### Epic posting crosswalk for RP-1803

Finance compares the original archived test 835 with an independently confirmed, dated posting report. The isolated worker accepts one employer per test directory. The trusted host supplies Finance identity, employer, revision and archive digest. A new report requires a new source ID. The archived observation preserves the reviewer, report, exceptions and line comparison. A 999 or pickup event supplies no posting amounts.

| Synthetic source | Comparison |
| --- | --- |
| 837I or 837P profile | Separate HB or PB report |
| ISA13, TRN02 and payee | Interchange, payment trace and recipient |
| CLP01, CLP07 and REF 6R | Claim reference, processing control and service line together |
| SVC and CAS | Charge, payment, contractual adjustment and approved responsibility in cents |

A missing row leaves the posted balance unknown. Zero means Epic reported no posted funds against an expected positive payment. Reversals require a workqueue and original event reference and remain unresolved. A full amount with an open workqueue still needs investigation. A variance on one service blocks a batch match even if another service offsets it.

Run the [worker cases](../apps/worker/tests/posting.test.ts) with both forms and review the [Finance diagram](workflows/posting.md). R11 remains open pending signed mappings, Epic workqueue ownership, actual paired results and confirmation of reversal references. No Epic connection or authority to close balances is configured.

## Certification by direction

Admin opens Operations → Settings → EDI templates → Review template → Certification on a saved Test version. Record synthetic references to enrollment, partner contact, internal test owner, guide, paired files and agreed criteria. Keep actual contacts and documents in the authorized evidence system. The agreed test date starts the evidence window. A revised plan restarts all seven checks while preserving earlier entries.

Open **Compare test plans** to compare enabled directions without changing the selected form. Each card uses the current Test profile and settings revision. Check the agreed date, enrollment, owner, partner contact, companion guide, file pair and criteria against authorized records. Review configuration gaps even after a written acceptance. On a scheduled plan, reload on the agreed date (UTC) to enter results. If the date changed, record a revised plan.

Use a separate synthetic evidence ID for each test result and each written reply across all directions and revisions of one partner, employer and environment. An ID already used on an inbound test cannot certify an outbound result. If earlier records conflict, retain the original history and start a new plan for each affected direction. A new plan cannot reuse old result IDs. Enrollment, contact and guide references can remain shared.

Each direction displays its own plan, test or reply status. The form suggests a failed scenario before a pending one. When retesting after a written reply, choose the scenario from the partner evidence. Changing it clears the confirmation.

Open **Saved configuration** for the selected direction. Check payer, interchange and application identifiers, the saved transport and alias, test environment, response rules, and the file and reply directories. For the outbound 835, also reconcile grouping and release timing with Finance. The checklist compares saved values only. A field match does not verify folder access or external approval. A written test result can remain in history with unresolved configuration work.

For a **Correction** pass, compare the original and corrected claims for 837P or 837I, or both payment traces and adjustments for 835. Enter distinct synthetic aliases for the two records and a separate result ID. These aliases identify the records compared in the test. They do not prescribe partner control numbers or verify external documents. If a correction never arrives, record a failure with the result ID alone. Review both aliases under **Results and history**. A historical pass without a pair stays in history and requires a retest and new written reply for current acceptance.

After an accepted response, use **Start a retest** to record new evidence. Canceling leaves the prior record unchanged. Saving a test result clears the current written status but preserves it in history. A new plan restarts all seven cases. A decline for one direction leaves both other directions unchanged.

Follow the [certification workflow](workflows/certification.md) separately for inbound 837P, inbound 837I and outbound 835. Retest each failure with a new reference. A written response requires its own reference and date. The internal confirmation records what the administrator reviewed. It cannot verify the external document, authorize live exchange or establish Epic posting. No partner access is granted.

R10 and R11 remain open. Obtain the agreed environment and identifiers, enrollment, schedule, guide, paired examples, TA1/999/277CA responsibility and timing, pickup and replay conventions and written results by direction. Confirm posting separately with the responsible HB and PB owners. Run `node scripts/edi-template-drill.mjs` in the isolated lab to verify the controls.

### Repeated bank evidence and 835 publication

In the isolated local rehearsal, Finance can acknowledge a previously recorded settlement or return only while the source submission, reservation group and ledger still agree. An exact retry adds no posting. An inconsistent reference stays on hold.

The test publisher binds one payment trace to one interchange control in the private archive. It checks both the approval receipts and trace records against the original archived 835. Each remaining test outbound file must have matching archived bytes and a surviving Finance release record. Missing authorization or incompatible timing blocks publication. A disputed receipt cannot establish acknowledgment. Finance verifies the original decision and Operations checks pickup before any retry. After pickup, either surviving record blocks reuse of its control or trace with a different counterpart. Matching indexes alone cannot establish that the archived bytes are intact. Repeated keys or conflicting index evidence stop release. Concurrent releases cannot create two outbound files for one trace. After pickup, a missing file or incomplete approval requires investigation. Preserve the archive and verify delivery history before any recovery. No automatic reissue is allowed. A corrected remittance requires a separately approved correction flow.

This is a local test safeguard. Confirm trace uniqueness, partner control scope, corrections and redelivery procedures with Finance and FinThrive before enabling any external exchange.

### Synthetic posting crosswalk · RP-1746 and RP-1803

| Check | Archived 835 | Independent report |
| --- | --- | --- |
| Interchange and payment | ISA13, TRN02 and approved payee | Match the control, trace, recipient, employer and revision. |
| Claim | CLP01 and CLP07 | Match submitter reference and control within the HB or PB report. |
| Service | REF with qualifier 6R, SVC01, SVC04, SVC05 and DTM with qualifier 472 | Match line reference, procedure, ordered modifiers, HB revenue code, units and service date. |
| Dollars | SVC02, SVC03, CO 45 and approved PR 3 | Compare posted cents and both adjustments separately. |

The test worker reports each difference in cents as the posted amount minus the 835 amount. A positive amount is above the 835. Finance checks payment, CO 45 and PR 3 separately. A zero payment difference cannot clear a copay discrepancy. The comparison sums excesses and shortfalls separately for each category. If any service is missing, disputed, reversed or unlinked, withhold aggregate variances. Preserve unmatched observations and workqueue references for follow-up. These comparisons are derived from the archived report and never authorize recovery.

For local financial close, verify that the 835 follows the configured milestone. Initiation allows release before settlement. Settlement timing requires settlement first. Both paths require a recorded acceptance after publication and reconciliation after settlement and acceptance. Use claim revisions for ordering. Reject reused settlement references or 835 documents across the run, even if only one claim is selected. Show the verified remitted total separately from the bank position and pending Epic posting. Route conflicts to Finance for dispute review under RP-1802. This check cannot approve payment.

Finance can inspect the observed payment and adjustment for an open workqueue entry. Withhold the applied total and variance for the selection until the issue clears. A reversal with zero reported cents does not establish an unpaid balance or a bank return. A confirmed zero without a workqueue entry or reversal still counts as zero applied. Verify the original posting and corrected report before closing. Record any bank return independently.

Compare UTC timestamps at the supplied precision. The local observation must fall between 835 publication and Finance review, inclusive. A correction or linked reversal must be strictly later than its predecessor. Trailing fractional zeros do not create a new observation. Keep the exact source timestamps in the audit record.

One local report can cover multiple claims with the same observation time. A workqueue reference can recur across claims but cannot identify a report, posting or reversal. Check earlier reports as well as the latest correction. Request independent evidence before closing any conflict. Keep its source identifier separate from every posting and reversal event across the selection. Reject claim, bank and document identifiers from the same batch as posting evidence.

If service evidence is missing or disputed, Finance retains the observation and workqueue reference but leaves posted and outstanding amounts unassigned for that line. Pricing compares the submitted modifiers against the approved service before any correction. Confirm the available report fields and normalization rules with WakeMed before accepting an Epic result.

### Independent posting references · RP-1803

For both HB and PB, Finance compares the archived 835 with a separately confirmed posting report. In the synthetic worker, report IDs and service events must be distinct from each other and from employer, revision, payee, trace, claim, control and line references. Check both reports on a linked reversal, including the original event. An unchanged service observation may keep its event. A correction needs a new event.

On a conflict, request independent evidence and keep the original archive. Do not infer posting from pickup or acknowledgment. Confirm the actual Epic ID namespaces and crosswalk with the posting owner before enabling partner data.

### Reversal evidence for Epic posting · RP-1803

Finance may supply a trusted `originalReport` reference containing the earlier source ID and SHA-256 of its complete archived posting record. The current report supplies the reversing event, original event, workqueue and service identifiers. Compare the two reports separately from the bank and the 835 acknowledgment.

- Without a prior grant, retain the reported reversal as unresolved. No verified original amount is inferred.
- With a grant, require an earlier confirmed report for the same employer, revision, billing type, remittance digest, payee, trace and interchange. The original posting must be positive and unique for the same claim, control and service line. The new reversal event cannot reuse a prior event ID.
- Preserve both records and expose the original event, source and posted cents in the comparison. A reversal still needs Finance investigation. It cannot authorize a recovery or close a discrepancy. To supply missing evidence later, retain the first observation and submit an amended report with a new source reference.

The test adapter assumes one authorized prior report for the reversals in each comparison. Confirm the Epic reference format and multi-report requirements with the posting owner.

### Mixed-file response review · RP-1726 and RP-1724

In Operations → File intake, expand an indexed claim in a generated mixed file. The response preview separates the fixture transaction syntax check (999) from the claim intake decision (277CA). Held claims await human review. A repeated file points back to the original receipt. The preview cannot issue responses or clear a hold.

Opening a local test file clears the example results. While reading or after a file fails the test input checks, the explorer withholds segment values and comparisons. Choose another file or explicitly select an example. A delayed read cannot replace a later selection.

In the 837 and 835 explorer, Tab moves between the segment list, segment values and field descriptions. Use Up or Down to find a segment and Enter to open it. Use Left or Right for its values and Up or Down for descriptions. Home and End go to the first and last items in the focused group. Missing fields appear only in the descriptions. Escape closes the analysis dialog.

The shared field explorer compares envelope counts and paired controls. On a mismatch the file remains inspectable with a warning and no inferred navigation links. For a supported structure, the transaction, claim and service buttons jump to the owning segment by position. These checks do not validate partner coding or establish acceptance.

Search a field ID such as SV205 to inspect a required position even if the submitted segment ended before it. An empty position (∅) has a separator in the original segment. An omitted position appears only in the field list as **Not present**. Neither view fills in a value. The raw view retains the original positions and masks protected fields.

Demo uses a separate projection of the claim and payment. Its transaction, claim and service links navigate the displayed fields only. It has no interchange to validate and cannot serve as certification evidence.

Use **Analyze 837** and the transaction shortcut to inspect ST02, then return to the selected CLM01 or LX01. Trace repeated claim references by interchange, group, transaction and segment. The worker compares the verified index with the original archive. The UI uses the server's verified fixture reconstruction. No partner implementation guide has been certified.

In Settings → EDI templates → Responses, Admin records each proposed issuer and response window from the written agreement. A blank per-response window uses the shared default. When both are blank the window remains open. Older drafts without an issuer require review. Copy template clears the shared deadline, individual windows, issuers, identifiers and route alias. Confirm terms for the new partner independently. Download guide includes only selected transaction types and their applicable rules. Restoring a prior revision within the same profile retains its deadlines. Selecting Not requested clears the issuer and override. Review each saved test direction under Certification. A partner-issued response is outside Rezilient’s outbound queue. No selection triggers a send, grants a login or records acceptance.

Under Responses, open **Preview 837 responses** on a valid Test draft. Choose the intake outcome and enter whole minutes elapsed since the proposed start. The preview assumes no response has arrived. It stops at the failed interchange or syntax check. A rejected claim still allows a successful file acknowledgment. An identical resend requires original receipt review or suppression. A reused control requires an explicit rejection rule or Operations review. Missing terms never produce an overdue result. Integration verifies the delivery journal before follow-up. This exercise neither starts a live clock nor sends a file.

Before sending anything, confirm who issues TA1 for envelope errors, who sends functional and claim acknowledgments, how held claims are reported, and each deadline and retry policy. The local comparison covers valid mixed test envelopes only. It does not assign external duties or deadlines.

### Rehearse both billing types locally

Run `npm run test:exchange -- --browser --restore` for the professional claim and repeat with `--facility` for the institutional claim. Both runs receive all 14 generated scenarios. The selected claim goes through independent reviewer and Finance actions, bank submission, response recovery and restart on loopback HTTP and SFTP. Compare the selected 837 type and test allowance against the reserved amount, the single outbound remittance and the returned balance. The fixture allowances are $125 for VISIT and $400 for SITE. They have no contractual authority.

The rehearsal uses a synthetic envelope and JSON remittance. Passing it verifies application behavior only. Retain separate evidence for X12 conformance, FinThrive S3 connectivity and independent HB and PB posting in Epic.

### Reviewing fields before certification

In Settings, open EDI templates and choose Explore format. Compare the selected field with the saved or edited draft. ISA sender and receiver comparisons ignore trailing fixed-width padding. Missing positions are reported against the selected segment, including absent trailing values. An envelope can balance with missing service data.

Required and optional labels describe the local test envelope and paired-file comparison only. Follow the applicable guide for unclassified fields. Before scheduling a test, confirm the file and reply transports in Certification. Record any agreed split in the test criteria. A separate reply path applies only when Rezilient sends or receives that response. These checks never certify the partner, submit a file or establish Epic posting.

For each direction, Admin compares the scenario evidence with the saved plan criteria. Switching scenarios requires a fresh result, evidence ID, date and confirmation. Partner pickup, acknowledgment and Epic posting require separate evidence.

## Intake response verification

The isolated worker can draft X12 bytes for a restricted synthetic profile. It reads the original 837, a versioned test profile and separately supplied review records. It verifies each draft against the input evidence through a second reader. A draft cannot be transmitted. **No FinThrive response profile is approved.** Partner testing must still establish the issuer, codes, time window, test identifiers, transport, certification and recovery path for each form.

| Stage | Evidence and action | What remains open |
| --- | --- | --- |
| Interchange | Compare the original ISA control, date and time with the trailer. The TA1 test covers acceptance, a mismatched trailer and configured duplicate control rejection. Link repeated bytes to the original. | A matching control does not accept transactions. Unreadable headers need Integration review. |
| Transaction | Match the 999 to the functional group and each transaction. The missing CLM02 exercise locates the segment and element, rejects that transaction and counts accepted siblings separately. | A successful 999 leaves claim acceptance undecided. Hold unsupported structures for review. This is a test subset of the guide. |
| Claim | A 277CA draft needs a current, confirmed decision for each included claim. Compare the submitted reference, service dates, provider and charge. Reconcile accepted and rejected counts and amounts by receiver and provider. | The test profile handles one transaction per claim reply. Additional groups, corrections and uncertain identity require separate handling. |
| Disposition | Preserve prior responses. Keep eligibility uncertainty, missing rates and incomplete policy evidence on hold with the responsible team. | A pre-acceptance rejection creates no payable and no 835. A later discrepancy requires the agreed correction or disposition process. |

For [R10 and R15](RISK_REGISTER.md#wrong-payer-decision), the restricted test catalog uses A3 with status 116 only for a confirmed incorrect payer before acceptance. Status 28 retired in 2008. The missing subscriber identifier example uses A6 with 755 and entity IL. These are internal test choices. Neither a roster lookup failure nor an expired response window permits a wrong-payer rejection.

Run `node --test scripts/intake-response.test.mjs` after building. Check altered amounts, controls, sender, status, hierarchy and response deadlines. Compare against the [X12 status list](https://x12.org/codes/claim-status-codes), [status categories](https://x12.org/codes/claim-status-category-codes), [TA1 examples](https://dam.assets.ohio.gov/image/upload/medicaid.ohio.gov/Providers/MITS/HIPAA%205010%20Implementation/CompanionGuide/TA1-Interchange-Acknowledgment.pdf), [X12 999 guide](https://ecommerce.x12.org/assets/tr3/x231-005010-PDF.pdf) and [Palmetto 999 and 277CA examples](https://dominoapps.palmettogba.com/palmetto/providers.nsf/files/edi_999_277ca_examples.pdf/%24file/edi_999_277ca_examples.pdf). Those references do not supply partner authorization.
