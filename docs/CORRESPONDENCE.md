# Claims correspondence

RP-1804 · Phase 8 · Local verification only

## Integration setup

In a managed workspace, open Settings → Communications. Integration can also open Communications from Connections setup. A restricted employee workspace shows the same controls with the employer policy. Check configuration reloads the server's current references. It does not contact a mail provider.

1. Verify the employer, group and policy revision. An Integration administrator needs a provisioned test mailbox and current contact approvals for this group. The server accepts synthetic references only. Keep manual handling if any route is missing or ambiguous.
2. Compare the approved recipient, partner, purpose and effective dates. Dates are inclusive UTC dates. Confirm and enable the test mailbox. This records the exact contact list and approval references. Each submission still requires confirmation.
3. Disable the test mailbox to suspend processing. Recorded drafts and cases remain available. Check the latest evidence before reenabling. Changed policy or route details require a new selection. Do not resend an uncertain request.

## Revenue Integrity

Claims Review opens the outstanding coding question, checks the service line and edits the request using approved wording. Save a draft or confirm submission to the isolated test outbox. If no approved route exists, contact the source through an approved secure channel and record its reference. Never enter patient, payment or bank details. A draft or outbox entry does not prove delivery.

Integration reviews communication exceptions. Match the receipt to the original source using the recorded reference. Leave unrelated receipts isolated. Record a verification request if the source remains unclear. An unknown delivery stays open until verified follow-up or a later matched event. A bounce requires checking the approved recipient and recording secure follow-up. Closing that check cannot deliver a message or release a claim.

Claims Review passes verified evidence to Pricing. Pricing checks the original request, dated source and current claim revision. A corrected 837 must arrive separately when needed. An email reply cannot replace an EDI acknowledgment, change the claim, authorize payment or prove posting.

## Provider participation

Benefits records the missing participation evidence, then asks the approved roster owner to verify all provider roles and service dates. The server rebuilds the comparison from the archived 837 and active roster before recording the request. A request for one employer cannot use another employer’s roster contact. If no approved test route exists, record a verified secure reference instead. Review the dated response before an administrator activates a revised roster. Recheck the full service period. Payment remains on hold during review.

## Signed schedule terms

Finance staff in the Pricing role inspect the archived service line and request evidence when a rate is missing or competing entries require a precedence rule. The schedule owner receives a request for signed terms and effective dates through the approved channel. The test outbox uses only the employer’s dated rate-owner contact. Claims Review cannot submit this request, and the Revenue Integrity contact cannot substitute for the schedule owner.

Before saving or confirming, the server checks the original 837 against the archived digest and service line, then checks the assignment, inspection, request and active policy again. If those records change, reopen the current task. A reply provides evidence for a separate schedule review. Payment stays on hold until an approved schedule version passes revalidation.

## Validation and release

Run the managed processing drill with a disposable local database and the built web client. Check [workflow coverage](workflows/schedule-gates.md) and [decision guidance](GUIDED_ASSISTANCE.md). The test inbox covers Revenue Integrity and schedule-owner requests. Other external routes require separate role and evidence checks. No production mailbox, partner address, delivery authority, retention policy or service deadline is configured. Integration and business owners must approve those details before external delivery.

### Identifying the rejected submission

Integration uses the 837 submitter claim reference (CLM01) alongside the interchange (ISA13), group (GS06), transaction set (ST02) and receipt time. CLM01 alone cannot establish uniqueness. Keep the internal claim and receipt IDs for audit. For reused ISA13, compare both receipt times and distinguish the files by fingerprint. Request a new control number for the rejected file only. For an unreadable ISA, identify the receipt and TA1 by time without guessing claim identifiers. Confirm the recipient and use an approved secure channel. Only synthetic references are supported in this workspace.

## Employer calls and batch reports

An employer can ask for faster investigation of one claim at any stage. This path is independent of the rejection report. The [managed priority review](workflows/employer-inquiry.md) covers assigned claims with verified archive access. Operations can also track an individual inquiry on a verified duplicate or reused control before task creation. Other rejection types, correction tracking and operational sign-off remain open. The diagram below shows the intended combined flow.

```mermaid
flowchart TD
  Call[Employer requests priority review] --> Verify{Caller and employer scope verified?}
  Verify -->|No| Hold[Operations verifies callback through approved directory. No disclosure]
  Hold --> Verify
  Verify -->|Yes| Find{One exact claim in that group?}
  Find -->|Missing or ambiguous| Trace[Operations requests receipt or other control evidence]
  Trace --> Find
  Find -->|Yes| Active{Open request on this claim?}
  Active -->|Yes| Link[Append follow-up to existing case]
  Active -->|No| Create[Record callback reference and priority reason]
  Link --> Owner
  Create --> Owner{Current action owner available?}
  Owner -->|Rejected at intake| Ops[Operations coordinates with Integration. Keep original rejected]
  Ops --> Close
  Owner -->|Yes| Team[Prioritize individual review in owning queue]
  Owner -->|No or overdue| Lead[Operations lead assigns coverage]
  Lead --> Team
  Team --> Result{Evidence supports resolution?}
  Result -->|No| Block[Keep hold. Request missing evidence and track owner]
  Block --> Team
  Result -->|Yes| Check[Revalidate current claim state and required approvals]
  Check --> Close[Record verified callback outcome. Close inquiry separately]
  Intake[Routine intake responses] --> Report[Group rejections by employer, partner, receipt, level and cause]
  Report --> Batch[Track affected claims and corrected submissions]
  Team -. Preserve report membership and avoid repeated outreach .-> Batch
```

For a reused interchange number, a caller can identify a time-sensitive claim within the rejected interchange. Integration tracks the needed correction at file level. The individual inquiry retains its own owner and callback evidence. No inquiry permits partial acceptance of an invalid interchange. A completed claim can receive a status inquiry without reopening payment. Unverified callers receive no claim details. Automatic acknowledgments follow the configured exchange agreement independently of reporting cadence.

## Rejection evidence and employer callbacks

**Current managed behavior · RP-1804.** Start with the [intake diagram](workflows/intake.md) for the file or the [employer inquiry diagram](workflows/employer-inquiry.md) for a call. Both routes can apply to the same receipt. An inquiry changes who follows up and when. It does not change any claim decision.

```mermaid
flowchart TD
  Input[Assigned 837 receipt] --> Check{Archive, employer, position and intake history agree?}
  Check -->|No| Hold[Operations verifies the source. Withhold details]
  Check -->|Yes| Cause{Managed quarantine reason}
  Cause -->|Exact resend| Duplicate[Integration traces first submission and prior response]
  Cause -->|Reused control| Conflict[Integration compares envelopes and requests a fresh control for a changed file]
  Duplicate --> Report[Retain rejection in report. No new claim]
  Conflict --> Proof{TA1 rejection and test publication verified?}
  Proof -->|No| Unknown[Integration checks source. Acknowledgment unverified]
  Proof -->|Yes| Pickup{Separate pickup evidence matched?}
  Pickup -->|No| Sent[Test publication only. Verify pickup before retry]
  Pickup -->|Yes| Collected[Test pickup verified]
  Unknown --> Report
  Sent --> Report
  Collected --> Report
  Caller[Verified employer call] --> Find{One assigned CLM01 and receipt?}
  Find -->|No| Hold
  Find -->|Yes| Case[Operations tracks a priority inquiry on the rejected claim position]
  Case -->|Blocked| Lead[Flag Operations lead]
  Lead --> Case
  Case -->|Verified callback| Close[Close inquiry only]
  Case -. Same receipt and position .-> Report
```

| Question | Evidence and boundary |
| --- | --- |
| Why did processing stop? | [Managed intake](../apps/worker/src/managedTick.ts) stops before task creation on a duplicate or conflicting registration. [Rejection reporting](../packages/db/src/intakeRejections.ts) verifies the assigned archive and receipt history independently. A report row alone cannot prove that a response exists. |
| Which response should be prepared? | The [isolated draft tool](../apps/worker/src/intakeDraft.ts) directs exact resends to the previous response. A reused control can produce a TA1 draft only under the applicable test profile. Unconfirmed rules stay with Integration. Drafting does not publish. |
| Was anything actually sent? | [Local claim evidence](../packages/db/src/acknowledgmentEvidence.ts) verifies stored documents and publication records in its own run. The [managed reader](../packages/db/src/intakeTransport.ts) can verify a test TA1 rejection for a reused control. A quarantine alone returns **UNVERIFIED**. Never borrow a local run's evidence, infer pickup from publication or count an employer callback as acknowledgment. |
| What closes the urgent case? | [Inquiry history](../packages/db/src/employerInquiries.ts) records the verified callback and outcome. The original file stays rejected. Check the new submission independently before claiming a correction succeeded. |

**Managed test evidence.** The trusted workspace can pin an optional `intakeEvidence` list. The [isolated transport drill](../scripts/managed-intake-proof.mjs) shows the record format. Each reference must identify one receipt, archive, active policy, unique reply control and response digest. Compare the archived TA1 to the original sender, receiver, ISA13, date and time and require rejection reason 025. Match the archived publication record to that response, employer, group, partner, position and timestamp. Pickup requires its own later or simultaneous record referencing the publication digest. A pickup mismatch preserves verified publication. A missing publication, wrong scope or ambiguous control keeps the response unverified. The drill exercises local files only. No partner acceptance is implied.

**Control-only retransmissions.** A trusted workspace can pair a rejected interchange with a later registered receipt in `intakeResends`. Require one unambiguous pair under the active employer policy. Verify assignment and archived content on both sides. Only ISA13 and the matching IEA02 may change. A missing or disputed link leaves the original rejection visible without exposing the candidate. Verify intake on the new receipt separately. Neither test pickup nor a verified control change accepts the claim, authorizes payment or closes a callback.

**Pending verification.** Exact resends need the original response history. Group, transaction and claim responses need their own evidence. Claim content corrections require separate clinical and billing checks. Confirm partner response rules and deadlines before enabling external delivery.

Regression checks cover [draft eligibility](../scripts/intake-response.test.mjs) and [receipt isolation, callbacks and unchanged report membership](../scripts/provider-review-browser.mjs).

## Prior payment evidence

For a linked replacement or void, check the original payment trace, amount and employer assignment first. A conflict stays internal. When the bank status is pending, Finance owns settlement follow-up. After settlement, Integration administrators own requests for missing FinThrive acknowledgment evidence.

Check the response window and existing outreach. If the deadline is unknown, confirm it with Operations before proceeding. Save a draft, confirm one isolated test submission or record an existing secure request reference. Recheck the original channel for uncertain delivery. The reply itself cannot settle a payment, replace an acknowledgment or authorize another transfer. Revalidate the original evidence before continuing.

See the [decision tree](workflows/schedule-gates.md) and [managed route checks](../scripts/managed-finance-contact.mjs).
