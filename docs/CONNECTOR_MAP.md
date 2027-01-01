# Employee access and partner file exchange

FinThrive is the proposed file exchange partner for WakeMed. S3 folders, enrollment and access remain unverified. Employees review the evidence internally. Neither external organization needs an application login.

```mermaid
flowchart TD
  A[Admin verifies test profile and route revisions] --> B{History and environment match?}
  B -->|No| C[Hold and review settings with Admin]
  B -->|Yes| PATH{Separate paths on each host and port?}
  PATH -->|No| CONFLICT[Show both conflicting routes. Admin separates identical or nested paths before testing]
  CONFLICT --> A
  PATH -->|Yes| R[Run isolated test for the chosen direction]
  R -->|Signed webhook| W{Valid test signature, path, time and unique event?}
  W -->|Invalid or conflicting| C
  W -->|Identical retry| X[Keep one receipt]
  W -->|Verified| S
  X --> S
  R -->|Bank API without callback| BANK{Selected bank operation?}
  BANK -->|Balance| BAL[Read available funds only]
  BANK -->|Settlement or return| STATUS[Read one existing test payment through return]
  BANK -->|Payout| PAY[Check funds and reference. Submit once and recover lost reply by lookup]
  BAL --> CHECK{Only expected requests on the selected test path?}
  STATUS --> CHECK
  PAY --> CHECK
  CHECK -->|No| C
  CHECK -->|Yes| LOCAL[Record offline result only. Confirm bank authority separately]
  R -->|Other methods| S{Same profile and settings revisions, format, primary route, reply and archive?}
  S -->|No or edited| C
  S -->|Yes| D[Verify addresses, guide and each subscriber or 835 payer]
  D --> P{Any open checks in the saved certification plan?}
  P -->|Yes| F
  P -->|No| E{Both directions certified and release authorized?}
  E -->|No| F[Keep offline and request missing evidence]
  E -->|Yes| G[Planned FinThrive S3 exchange]
  G -->|837| H[Rezilient archives and checks original]
  H --> I[Internal claim review and exceptions]
  I --> J[Independent Finance approval]
  J --> K[Bank pays verified provider from WakeMed funds]
  J --> L[Release balanced 835 at approved milestone]
  L --> M[FinThrive picks up from outbound S3]
  M --> N[Verify acknowledgment and Epic posting separately]
  H -->|Disputed 837 or intake response| GAP[Integration checks the exact receipt and revision]
  N -->|Missing 999 evidence| GAP
  GAP -->|Flag| OPS[Operations locates original records]
  OPS -->|External evidence needed| INT[Integration checks delivery]
  INT -->|Request already sent| WAIT[Record secure reference and await FinThrive]
  WAIT -->|Response received| VERIFY[Record reply reference and verify source]
  VERIFY -->|Internal check| OPS
  OPS -->|No recovery path| LEAD[Operations lead reviews unresolved hold]
  LEAD -->|Internal| OPS
  LEAD -->|Partner evidence| INT
  OPS -->|Original records restored| RECHECK{Source check passes?}
  RECHECK -->|No| LEAD
  RECHECK -->|Yes| NEXT[Remove this referral and check remaining holds]
```

### Exchange evidence handoff

Use **Resolution paths** on the affected claim. Operations sees confirmed handoffs under **Flagged for Operations**. Integration owns partner follow-up and retains the claim while awaiting a verified response. Either team can escalate an unresolved check to the Operations lead. The local workspace uses the admin permission for both teams. A view change grants no additional access.

The referral records the receipt, claim revision, issue, specific 835 when identifiable and previous handoff. Only record correspondence references for exchanges already made through an approved channel. No message is sent. A reference cannot repair a record or clear a hold. Refresh after authorized recovery of the original evidence. Payment, posting and any other outstanding checks remain independent. A corrected source removes the active item and keeps its history in the claim audit.

For a rejected envelope, open **Review exception**. Once a reply has arrived through the approved channel, choose **Record response** and enter its secure reference. Integration checks the sender, organization and original request against the actual correspondence. Confirm a match to route the source check to Operations. Escalate a discrepancy to the Operations lead. The claim audit records the finding. The response reference does not prove that the corrected file arrived, establish 999 acceptance or permit payment. A corrected 837 requires separate intake.

Apply the additive exchange referrals migration before starting the new service. For rollback, restore the previous application and preserve the history table. Run `node scripts/exchange-referral-browser.mjs` against the disposable test harness. Partner delivery, access approval and operational acceptance remain pending.

For optional signed callbacks, Admin tests inbound receipts, 835 acknowledgments or settlement notices with a disposable key and a five-minute test window. The check rejects changed bytes, incorrect paths, missing signatures and stale or future events outside that window. Matching retries keep one receipt. Conflicting content for the same event ID cannot replace it. No bank instructions or file polling occur during this check. Partner signing conventions, durable replay storage and live access still require separate validation.

Offline route checks compare the saved settings revision before and after the probe. Admin must refresh after a conflicting save. Results apply only to the selected route, request and exact draft. The browser verifies the checksum of all ten routes because changing a sibling path can invalidate directory separation. They do not certify a partner or establish live credential access.

The isolated worker compares archived test bytes only. Each inspection keeps the original file digest separate from the configuration fingerprint. The fingerprint binds the format, guide, direction, test environment, partner profile, both revisions, request, reply and archive routes, and outbound release timing for an 835. Recheck the file after a settings save even if the values appear unchanged. A changed reply or archive path during inspection invalidates the result. It rereads the saved test profile and connection revision before returning a finding. An invalid audit chain, disabled form, conflicting partner alias, wrong direction or changed payer blocks a match. For generated 837P and 837I files, verify each subscriber’s NM1 PR with qualifier PI before the claims and dependent loops. A dependent inherits only that subscriber’s payer. For each generated 835, compare REF 2U within the N1 PR header. A matching value under the payee or a service cannot substitute. Hold ambiguous payer layouts for Admin review against the partner guide. The result grants no release rights. Use `node scripts/edi-template-drill.mjs` for the disposable PostgreSQL rehearsal.

An archived file can match while the saved exchange settings still need work. The inspection returns the same preparation checks as Settings → EDI templates → Certification. Admin verifies the selected direction, reply route and response rules. For an 835, Finance must confirm grouping and release timing. A timing mismatch stays visible even when the archived bytes match. Clearing the checklist does not certify the route or authorize delivery.

## Offline bank route checks

Admin selects one route under Operations → Settings → Integration routes. Only the selected path goes to a disposable loopback server. The server uses a temporary local credential. No configured host, port or credential alias is resolved. OAuth and mutual TLS selections are configuration checks only. Confirm actual authentication, permissions and endpoint health with the bank separately.

| Bank API route | Expected evidence |
| --- | --- |
| Account funding and balances | One balance read. Reject status reads and payout requests. |
| Settlement and returns | Read an existing fictional payment through acceptance, settlement and return. Require the same bank reference. Reject balance and payout requests. |
| ACH instructions | Use isolated balance and status records for the authorization checks. Submit one fictional dollar on the selected path. Recover the lost reply by reference and verify a retry does not submit again. |

A signed settlement callback uses the separate event checks above. Changing any route invalidates the displayed result. A failed check requires Admin review. No test grants Finance approval.

## Employee permissions

Use approved identity groups to grant application roles. Keep external organizations out of employee sign-in, the dashboard, APIs and storage credentials. The test issuer exercises one role per session. Okta integration, employee group IDs, MFA policy, session lifetime, role combinations, revocation and individual audit identity are open. An unknown role has no access. The unrestricted sandbox is for local demonstrations only.

| Employee role | Responsibility | Boundary |
| --- | --- | --- |
| Reviewer | Review, request specialist input, resolve supported duplicates and approve priced claims | Cannot close an active specialist escalation or release payment |
| Benefits | Investigate coverage, service dates and roster issues | Add findings and return only active Benefits escalations |
| Pricing | Investigate rates, service lines and adjustments | Add findings and return only active Pricing escalations |
| Finance | Reserve funds, initiate approved payouts, reconcile and handle returns | Cannot approve a claim or resolve a specialist escalation |
| Admin | Configure integrations, maintain test inputs, run batches and handle delivery exceptions | Cannot approve claims, return specialist work or release funds |
| Observer | Inspect records | No operational changes |

A role owns the escalation. Any authorized member of that role can work it. Record the request, assigned role, finding and return in history. Returning an escalation leaves other holds in place. The reviewer must approve separately. The [signed employee rehearsal](INTEGRATIONS.md) records a synthetic employee ID and acting role for each attributed event. Production directory mapping remains open. Synthetic batch review grants remain a prerequisite for both reviewer and specialist work.

### Signed payment separation

A reviewer prepares the payment by approving the priced claim. A different Finance employee must reserve and initiate payment. The synthetic verifier compares the directory fixture’s employee ID across sessions. Switching from Reviewer to Finance cannot authorize payment for a claim the same employee approved. A signed command needs a signed approval. An unsigned simulation cannot take over a signed approval. The independent Demo and role-only sandbox still use simulated actors.

The check runs under the batch lock. A conflict anywhere in a group rolls back the entire reservation, including its audit events. On **A different Finance employee must handle payment**, route the run to another Finance employee. On a missing signed record, verify the original approval and reservation history before taking further action. Do not substitute a new approval or generate a second payout.

Run `node scripts/employee-audit.mjs` against the local preview with disposable PostgreSQL to exercise same-person role changes, conflicting batches, rollback and independent reservation. The test does not authorize a bank transfer.

## Connector inventory

Paths are relative to one isolated partner and environment. SFTP is an alternate adapter tested on loopback. Folder names are proposals. The test harness uses generated paths under `rez-claims-demo/`. The worker has its own identity.

| Connector | Direction and access | Responsible role | Remaining input |
| --- | --- | --- | --- |
| 837P and 837I | Partner uploads to `inbound/claims/` | Admin monitors intake, Reviewer handles exceptions | Approved samples, guide, naming and cutoffs |
| Claim acknowledgments | Partner collects from `outbound/acknowledgments/` | Admin | Confirm required 999, TA1 and 277CA responses |
| 835 | Partner collects from `outbound/remittances/` | Finance | Trigger, balancing examples and delivery timing |
| Remittance response | Partner uploads to `inbound/responses/` | Admin | Expected response type, controls and deadline |
| Archive and working files | Worker to private storage, outside the partner root | Infrastructure | Retention, permissions and recovery |
| Fee schedule | Controlled internal import to versioned pricing data | Pricing reviews, Admin imports | Schedule, scenario transcript, effective dates and independently checked examples |
| Eligibility and provider roster | Approved feed to dated internal snapshots | Benefits | Source, schema, update cadence and stale-data policy |
| Bank | Dedicated bank service identity for balances, instructions, status and returns | Finance | Provider sandbox, release policy, settlement and return formats |

Use distinct keys and isolated roots per partner and environment. Allow inbound create and completion of a new upload only. Deny inbound listing, readback, replacement and deletion. Allow outbound listing and download only. Restrict access to the agreed exchange prefixes. Deny archive, working directories and other organizations. Disable shell and forwarding for SFTP. Confirm pickup evidence separately from a business acknowledgment.

## What is verified

Under Integration routes, Admin can test one route in isolation. Every inbound file check rejects a stale revision before reading the listed version. The 835 acknowledgment probe compares the document reference, trace and checksum. SFTP also tests the separate pickup and response directories with temporary partner and worker keys. S3 and HTTP use generated acknowledgment records in memory. The archive probe retries an identical write and verifies the saved bytes. Switching routes or editing the draft clears the result. These ephemeral checks cannot certify a connection or replace partner evidence.

`npm run test:exchange` uses distinct partner and worker keys on an in-memory loopback SFTP server. It tests new uploads, duplicate refusal, restricted directories, 835 pickup and a response upload. It also tests an internal HTTP simulator. Settings remain offline. No partner HTTP access is planned. A deployed SFTP service still needs per-organization isolation tests with multiple provisioned accounts, key rotation, monitoring and partner acceptance.

When the schedule and transcript arrive, map each scenario to source rows, dates, units, modifiers, expected allowed amounts, escalation role and expected resolution. Record ambiguous rules for review before activating pricing. Keep source documents and sensitive data outside Git.

### Test an employee mapping

Open Operations → Access → Preview employee access. Each example uses a fictional claims group. A partner example carries an administrator group to show that a group alone cannot grant employee access. The preview leaves the active session unchanged.

The disposable API drill signs employee type and group membership with an ephemeral key. It checks the mapped role against the session record after validating the token. Unknown groups, missing membership, conflicting roles, revoked sessions and mismatched subjects are denied. This strict single-role example applies only to simulated claims groups. The live directory contract and its handling of unrelated groups remain open.

### Funding batch and bank lookup · RP-1750

The trusted host supplies a complete employer batch, one current available balance per account and independent claim approval snapshots. `compareFundingBatch` verifies the payment approver, separate preparers, claim uniqueness, membership, amounts and current payee enrollment. Each claim approval pins its directory scope. All payees in one organization, group, contract, plan and location must reference the same directory revision across accounts. Finance must refresh conflicting snapshots before comparing balances. Finance checks organization, group, contract, plan, location and directory revision against independent enrollment evidence for the comparison date. A batch must use one organization, employer group and comparison date. Groups drawing on separate accounts for the same enrollment must agree on the recipient, directory revision and enrollment revision. A stale or conflicting snapshot requires a fresh lookup for the entire batch.

A directory mapping identifies enrollment evidence. Two mappings for the same recipient cannot create two runs in one employer account and approval batch. Hold both for Finance to verify grouping authority without automatically combining claims. A recipient may still appear on separate verified accounts. During local bank lookup, authorization and recording, keep the original claim, revision and Finance identity together. Recheck current authority before sending.

It sums the groups drawing on each account. If two providers require $12.50 and $11.00 from an account with $22.00, Finance sees a $1.50 shortfall even when another account has excess funds. No payee order or cross-account funding is inferred. The comparison cannot reserve funds. Production requires a current, locked ledger recheck and approved authority.

For the loopback bank, only a status lookup returning HTTP 404 with exactly `state=NOT_FOUND` and the requested client reference establishes absence. A generic error, wrong reference or contradictory record leaves the outcome unknown. Funding and payout replies must also match the exact sandbox fields. Reject repeated keys, including escaped spellings, before accepting a missing reference or status. The loopback protocol requires unsigned integer cent tokens. Decimal and exponent forms cannot establish the balance or amount even if they decode to an integer. Extra state or error fields can contradict a reported success. Reject the response before recording a payment, settlement or return. Pending authorizations can only look up the original reference. Never submit again on an uncertain result. Confirm actual bank semantics separately.

Use `node scripts/bank-dispatch-drill.mjs` to verify lost replies, restart and concurrency. Run the enrollment exercise in `scripts/operations-drill.mjs` for the funded case, stale revisions and revocation. Keep the test bank on loopback.

### Recover a receipt after interrupted intake

A managed receipt passes quarantine for one schedule revision only. If that revision changes before evaluation, retain the retry record and check quarantine under the new revision before creating a task. A hold on the new revision takes precedence.

For the [intake retry](workflows/intake.md), use the recorded receipt and its private archive digest. The isolated S3 adapter can now retrieve the original without listing the exchange or relying on the inbound file still being present. It validates length and digest before the worker checks route and control history. If the copy is absent or damaged, keep processing stopped for that receipt and investigate the archive. Never substitute a current drop with the same name.

Run `node scripts/claim-archive-drill.mjs --browser --restore` with disposable PostgreSQL. The S3 portion uses an in-memory client. It exercises a lost response after receipt commit, removal of the drop, blocked reads, restoration of the original and repeated registration of one mixed 837P and 837I interchange. This does not enable cloud intake or establish retention guarantees.
