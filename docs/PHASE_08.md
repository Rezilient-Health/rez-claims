# Phase 8 · Claims exchange and follow-up

December 31, 2026 · [Previous phase](https://github.com/Rezilient-Health/rez-claims/pull/501) · [Workflow index](WORKFLOW_INDEX.md) · [Interactive walkthrough](references/wakemed-claims-workflow.html) · [PDF](references/claims-workflow-catalog.pdf)

## What the checks establish

| Work item | Evidence | Boundary |
| --- | --- | --- |
| 4.2 · RP-1733 | [Mixed intake](../scripts/linked-intake.mjs) separates accepted, rejected, held and due items. Follow a rejected receipt from the batch or open an [urgent employer inquiry](workflows/employer-inquiry.md). | A callback keeps its own status. It cannot change batch membership or release a sibling. |
| 5.6 · RP-1747 | [Isolated S3](S3_READINESS.md) verified archived 837P/I, test responses, expected 835 inventory, pickup and 999 matching. Four runs each produced a $175 test remittance. The deferred run produced none. | The test sender and receiver used the same AWS identity. A simulated pickup cannot prove partner acceptance or bank settlement. |
| 6.2 · RP-1723 | [Partner controls](EDI_EXCHANGE_DRAFT.md) separate profiles, response settings and test routes. | No live directory is enabled. |
| 6.4 · RP-1725 | [Intake](workflows/intake.md) preserves the original and verifies a correction separately. Local tests cover missing, malformed, duplicate, late, mismatched and rejected responses. | Only independently verified evidence advances a status. The managed rejection report verifies control reuse at TA1 level. Other levels need their own published records. |
| 6.6 · RP-1724 | [File inspection](../scripts/analysis-browser.mjs) links original segments and service lines to review. | Unavailable or conflicting bytes require Integration investigation. |
| 6.7 and 6.8 · RP-1805 | [Certification checklist](workflows/certification.md) separates 837P, 837I and 835. | Written direction-specific sign-off and Epic posting remain open. |
| 8.1 and 8.2 · RP-1804 | [Correspondence](CORRESPONDENCE.md) separates secure manual references, isolated requests, delivery, replies and escalation. | A response never authorizes funds. No external mailbox or service deadline has been approved. |

## Review walkthrough

1. In the managed test workspace, inspect a reused control in the intake report. Compare original and replacement receipts. Confirm a callback can be prioritized without changing the rejection.
2. In Finance, check a linked prior payment awaiting settlement. Confirm the original trace and amount before preparing a bank request. A conflict requires internal investigation.
3. For a settled payment missing acknowledgment, open Integration and review the FinThrive request. Check the response window and previous contact. Use the isolated outbox or record a secure reference. Leave uncertain delivery with Integration.
4. Compare the ledger, payment trace, remittance and posting independently. Keep any missing signed approvals internal. Verify the evidence again before releasing the hold.

## External decisions and next work

- Integration and FinThrive need confirmed directories, naming, identifiers, guides, deadlines, retransmission rules and representative acceptance results. Keep production routes inactive until written cutover approval.
- Claims and WakeMed need to reconcile SCN-02 step 22.2 with SCN-05 on 835 authorship. The working design has Rezilient generate the 835 for FinThrive. Verify HB and PB posting separately with WakeMed.
- Operations needs approved recipients, contact authority, verified caller procedures, service clocks and sign-off on changed diagrams. Keep external delivery off and use internal handoffs.
- Finance needs independent settlement evidence for outstanding payments. No new Stripe transfer, deposit or payout was part of this exchange verification.

Phase 9 remains queued for reconciliation, replacements, disputes and recovery. Preserve original controls and payment history when resuming.
