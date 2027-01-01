# Claims correspondence · RP-1804

[Phase 8 exchange evidence and open decisions](PHASE_08.md) · December 31, 2026

## Revenue Integrity

Pricing records a disputed submitted code or modifier after inspecting the original service. Claims Review sees the signed question in its managed employer workspace. A missing rate alone stays with Pricing. No claim content, patient name, bank information or raw reply belongs in a draft.

1. Open the request template. Check the case, line, request revision and prior contact. Choose standard text, a request for a case reference or a request for a response date. Save a draft to resume later.
2. For prior secure contact, verify the recipient and record the existing secure reference. The reference confirms contact only. Without approved contact information, keep the case open and ask Integration to confirm the route.
3. In an isolated workspace only, the test outbox requires exactly one effective, approved contact matching the organization, group, Revenue Integrity and coding category. Review and confirm the test recipient before submission. An outbox entry never establishes delivery. The default configuration has no mailbox. No external driver is enabled.
4. Share dated evidence with Pricing through the approved secure channel. Pricing verifies the response independently and records the finding. A correction requires a separate 837. An incomplete reply keeps that request open. Closing a question leaves all payment and remittance controls in force.

## Checks and recovery

Run `node scripts/managed-processing.mjs` on a disposable lab database after building. Verify role restrictions, expiring or conflicting routes, changing evidence, concurrent confirmations and reuse after reload. The workflow is documented in [schedule controls](workflows/schedule-gates.md). A diagram revision requires new approval.

Removing the test mailbox configuration and restarting disables test submission while retaining secure reference entry and previously recorded history. Keep the append-only journal and its employee audit events. Do not resubmit on an uncertain response. Refresh the signed request first. External contacts, mailbox access, delivery deadlines, retention and acceptable content need business and Integration approval.

## Receipt boundary

The isolated adapter consumes one metadata envelope at a time. It advances its cursor only after storage succeeds. A lost acknowledgment can repeat a read. The local journal deduplicates the envelope and records conflicting event IDs separately. No connector is polled automatically.

Match the current assignment and sender, employer, mailbox, request, revision, message and thread. Reject future or earlier timestamps and unexpected receipt order. Malformed or mismatched metadata stays in Integration quarantine without a claim link. No reply body enters the ledger. An unknown status can advance to a confirmed delivery or bounce. A bounce stops the path for investigation. Only a delivered message accepts a reply. Review the reply reference independently and obtain the dated source through the secure channel. A reply reference never closes a coding request, acknowledges an 835 or authorizes funds.
