# Claims and payment records

Finance and Operations administrators can open **Payment transactions**. Filter by the organization and employer group recorded for a payment, the posting stage and an inclusive UTC processing period. Open a row to review the claim and its audit trail. Export CSV rechecks the session and selected records. This is an internal report. An organization filter does not grant access or authorize a payment.

## Record relationships

```mermaid
erDiagram
  inbound_files ||--o| local_claims : "original run receipt"
  inbound_files ||--o{ local_mixed_claims : "mixed file segments"
  local_claim_people o|--o{ local_claims : "patient link"
  local_batches ||--o{ local_claims : "processing run"
  local_claims ||--o{ local_events : "ordered revisions"
  local_claims ||--o{ local_documents : "acknowledgments and 835"
  local_claims ||--o| local_bank_dispatch : "authorization and bank outcome"
  local_events o|--o| local_ledger_entries : "source event"
  local_batches ||--o{ local_ledger_entries : "account journal"
  local_ledger_entries ||--o| local_transaction_owners : "reservation snapshot"
  fee_schedules ||--o{ local_transaction_owners : "pricing version"
  sandbox_payer_accounts ||--o{ sandbox_payer_batches : "payer account allocation"
  sandbox_payer_accounts ||--o{ sandbox_payer_refresh : "funding requests"
  sandbox_payer_refresh ||--o{ sandbox_refresh_events : "funding observations"
```

| Question | Record and rule |
| --- | --- |
| What was submitted? | Preserve receipt ID, archive digest and original 837. Use the claim UUID for joins. A person may have many submissions. Keep the file, claim, patient, subscriber, employer and provider identifiers separate. |
| Which organization funded this claim? | At reservation, save the trusted route's organization, group, payer, adapter and connection with the receipt and fee schedule version in the posting transaction. A local comparison with no bound route can identify a group only when every service date has unique consistent coverage. Coverage alone cannot authorize a bank route. |
| What was approved? | Use claim revisions, review actions and audit events to verify the review, evidence and amount. Preserve the pricing calculation and service lines. A reservation has its own posting and may reference a payment batch. |
| What was processed? | One row per claim payment posting, identified by its source event UUID. Join to the reservation snapshot. Keep the event timestamp, actor, amount in cents and bank reference. The source timestamp is separate from date of service, receipt, approval, bank value date and acknowledgment. |
| What moved? | Track bank dispatch, transfer, connected payout and settlement separately. A local posting alone cannot prove provider receipt. Preserve payout evidence and external references under the selected connection. Only settlements increase net settled. Returns decrease it on their own dates. |
| How is it reported? | The overview counts claims. Transaction history counts posting events. One settled claim can produce three rows. The linked 835 ID is the current document link. It does not establish delivery, acceptance or Epic posting. |
| How is the payer account replenished? | Track requests and confirmed deposits separately from claim disbursements. Never count a request, opening balance or funding deposit as provider payment. This CSV excludes funding events. |

## Integrity and historical records

- The append-only journal enforces one posting per stage per claim in the current run model. Source events and booking context commit together. Reversals preserve original entries. Preserve the existing payment and 835 holds on any unresolved conflict.
- The historical migration requires a bound Stripe connection for the claim's batch, the selected route at reservation, matching source amount and time, matching Finance and operator audit evidence in the same database transaction and a consistent journal. Report this separately as historical-route. Never apply the current employer directory to old transactions.
- Legacy means the original snapshot is absent. Unknown means a new reservation lacked reliable attribution. Both appear under Organization unverified. A later enrollment correction must not rewrite history. A future correction workflow needs separately authorized, dated evidence and explicit supersession.
- A ledger discrepancy in a selected run pauses the net and export. Review flagged entries, open the claim and compare the original approval, reservation and bank evidence. Refresh after resolution. Do not repeat disbursements to clear reporting errors.
- Each flagged row carries evidence for its claim or shared funding run. A missing settlement reference calls for the original bank statement, payment trace and amount. A funding shortfall without an actor calls for the signed Finance decision. Operations must verify missing evidence. These findings do not imply every stage failed. Other discrepancies retain the general ledger review path. Never invent a reference or assign an actor retroactively.
- The internal CSV uses USD integer cents. Sum netSettledChangeCents for net movement. Never sum amountCents across payment stages. A return-only period can be negative.

## Analytics boundaries

Use distinct facts for receipts, service lines, reviews, cash postings, deposits, bank attempts, remittances and external posting evidence. Aggregate each before joining to avoid multiplying payment amounts by the number of lines or responses. Use separate service, receipt and processing periods. Preserve revision history and stable IDs across retries. External employer reporting requires its own audience authorization and aggregation controls.

Current coverage is the Operations claim journal. Mixed-file intake remains a separate model. Before supporting multiple disbursements per claim or consolidated remittances, introduce payment instruction IDs and explicit claim-to-payment and payment-to-remittance allocations with per-line conservation checks. Never infer those links from matching dates or amounts. Verify organization-scoped access, export audit, retention and partner approval before external distribution.

## Finance payment pipeline

Each card shows approved claim amounts at one current stage for the selected organization. Select a card to see the matching claims. The totals are a snapshot. Adding stages across dates would count the same claim more than once. Use Payment transactions for dated postings.

```mermaid
flowchart LR
  A[Approved claim linked to Stripe sandbox] --> B[Awaiting transfer]
  B -->|Confirmed transfer reference| C[Transferred]
  C -->|Connected payout confirmed paid| D[Paid out]
  D -->|Accepted dispatch and matching bank and ledger evidence| E[Settled]
  A -->|Missing or conflicting evidence at any stage, failure or return| F[Needs review]
  F -->|Verify original records before any retry| G[Finance investigation]
```

The Stripe view uses recorded connector events tied to the claim, run and funding connection. A transfer request alone goes to review. A pending connected payout stays under Transferred. A settled claim stays under Settled after reconciliation. Platform deposits, unrelated transfers and offline tests are excluded. Check the payer balance separately for cash availability. Viewing a stage cannot authorize a transaction.

**All claim records** includes local test runs. It groups ledger activity by approval, reservation, initiation and settlement, with disputed records in Needs review. Operations net settled includes recorded settlements pending audit. Finance shows the value of those exceptions separately beneath the cards.
