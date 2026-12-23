# Connection and payment integration plan

[Operations → Settings](http://127.0.0.1:4311/operations?tab=Settings) stores a versioned synthetic profile. Choose a route, edit the connection and inspect its preview before saving. A change affects the preview only. The running local worker and dedicated S3 demonstration keep their existing destinations. No production credentials belong in this form.

See the [connector and role map](CONNECTOR_MAP.md) for employee permissions, SFTP boundaries and pending inputs.

## Data flow

| Route | Source → destination | Candidate transport | Verification before activation |
| --- | --- | --- | --- |
| Inbound 837P and 837I | FinThrive → intake | Rezilient SFTP | Sender, environment, filenames, stability, control numbers, duplicates and partner test samples |
| Original file archive | Intake → separate archive | S3 | Digest and immutable version verified before parsing, retention and restore reviewed |
| 999, TA1 and 277CA | Claims → FinThrive | Rezilient SFTP | Correlation to original controls, acceptance and rejection examples, pickup evidence |
| 835 | Claims → FinThrive | Rezilient SFTP | Approved release trigger, balanced totals, trace and both professional and facility acceptance |
| Remittance responses | FinThrive → claims | Rezilient SFTP | Correlate response to the outbound document, handle negative, missing and duplicate acknowledgments |
| Member, employer and provider rosters | Approved source → eligibility | S3, SFTP or HTTPS | Snapshot owner, schema, effective dates and stale-feed alerts |
| Fee schedule | Contract owner → pricing | S3, SFTP or HTTPS | Human sign-off, version, dates and independent price comparisons |
| Funding | Bank → payment preparation | Bank API or SFTP report | Employer account mapping, balance freshness, currency and reservation rules |
| ACH instruction | Approved payment run → bank | Bank API or bank-supported file delivery | Independent manual release, single submission key per run, bank acknowledgment and status lookup |
| Settlement and returns | Bank → reconciliation | Bank API, signed notification or SFTP report | Bank reference, amount, duplicate/out-of-order handling, exceptions and finance sign-off |

The flow directions describe who supplies the data. An inbound file may be pulled by our worker. Rezilient hosts partner SFTP. S3 and HTTP remain internal storage or simulation options. A bank transfer and an 835 have different recipients and independent states.

## Implementation checklist

- [x] **E2.6** — Configure independent offline profiles. Older synthetic directories carry forward. Use only synthetic aliases, placeholder hosts under `.invalid` and unique paths within `rez-claims-demo/`. The server validates route and authentication combinations. No network requests are made to these destinations.
- [ ] **B3 / F2** — Obtain partner-approved test locations and service identities. Confirm polling, cutoffs, timezone, archive policy, naming, temporary upload conventions and acknowledgment deadlines. Keep exchange and archive permissions separate. Test with newly generated keys only.
- [ ] **A2 / E1** — Bind settings changes to authenticated staff identities, require approval for activation and audit profile revisions. Resolve credential references only inside the worker. Keep server secrets out of browser responses, logs and configuration exports. Plan key rotation, revocation and recovery.
- [ ] **B3 / F2** — Implement adapters behind the existing exchange boundary. For S3 use scoped roles. For SFTP confirm SSH identity, pinned server key and partner directories. For APIs confirm OAuth client, scopes, mutual TLS and notification verification as applicable. Validate connectivity against an approved sandbox before enabling workers. Capture transfer results and reconcile uncertain outcomes before retry.
- [ ] **G1 / G2** — Select a bank and sandbox. Define the bank connector for balance lookup, submission, lookup by client reference and receipt of status or return events. Confirm whether manual release remains necessary. ACH is the payment rail. A provider API or bank-supported SFTP interface supplies the transport. Direct NACHA generation remains outside phase one.
- [ ] **G3** — Test shortfalls, duplicate submission attempts, timeouts after bank acceptance, partial failures, wrong amounts, rejection, delayed settlement and returns after reconciliation. A timeout leaves the payment unresolved until a lookup confirms the outcome. Bank acceptance alone does not settle a claim. Preserve original postings and require finance review before reissue.
- [ ] **H1 / H2** — Verify failover, duplicate protection, monitoring, access removal and rollback with partner and finance owners. Obtain separate approval for production endpoints and traffic.

## Remaining decisions

FinThrive and infrastructure confirm approved directories, test identifiers and authentication details. Finance supplies the bank, funding model, signers, settlement evidence and return rules. Security approves identity, secrets, retention and audit requirements. The UI options are candidates for these decisions. The synthetic profile cannot enable live ACH, authorize a payment, issue credentials or activate a production route.

## Local API rehearsal

After the workspace build and local Postgres startup, run `npm run test:exchange`. This creates a fresh database, temporary archive, random bearer token and loopback HTTP service. It uses the synthetic route templates, independent of saved settings. The worker polls 14 generated JSON fixtures, verifies each archive before parsing, prices and publishes responses. The test drives simulated review and payment commands for a professional claim. After restart, the receiver drops the connection after saving the 835. The worker reads back the stored bytes before confirming publication. A separate inbound route supplies the synthetic 999, which is archived before acknowledgment. The test checks settlement and reconciliation and removes its own database and files.

This exercises the synthetic API contract only. Partner TLS, OAuth, SFTP, licensed X12 and live routes remain open.

The same rehearsal runs a second loopback service for a fictional USD bank account. A reserved claim supplies the client reference and amount. The simulated bank accepts one instruction and drops the response. The connector looks up the reference and validates the currency, amount and status. An unknown outcome stops the operation. The test drives settlement separately, reconciles the bank reference and replays a post-settlement return. The payment register must show the original amount outstanding again. This mock keeps state only for the test and cannot submit ACH.

The rehearsal repeats over SFTP using a fresh Ed25519 host and client key pair per run. The test verifies the server fingerprint and client signature, rejects incorrect keys and uses an in-memory server restricted to the generated exchange directories. Outbound files upload to temporary names, then rename and verify by readback. The test rejects conflicting content and accepts an identical replay. This test requires no system SSH daemon, existing files or user keys.

### Operator identity during the rehearsal

Each disposable exchange uses a temporary JWT issuer and an in-memory session registry. The server verifies the signature, issuer, audience, token age, expiration and active session. The session supplies the role. Header overrides and the unrestricted sandbox role cannot grant access. The drill checks invalid, expired and revoked sessions, then exercises the following actions through the API.

| Operator | Actions |
| --- | --- |
| Admin | Start the batch and record the archived acknowledgment |
| Reviewer | Escalate and approve the claim after the escalation closes |
| Pricing and Benefits | Add findings and return only escalations owned by their role |
| Finance | Reserve, initiate, settle, reconcile and record the return |
| Observer | Cannot start a batch |

The synthetic verifier in `apps/api/src/employeeAccess.ts` accepts only the disposable lab issuer and audience. Each signed employee session has an independent random workspace key and a maximum five-minute lifetime. The session response contains the role, expiration, mode and workspace key. The key separates cached views and cannot authenticate a request. The server checks the signed credential against the registry on every protected request. It rejects missing, expired or malformed session metadata. The lab lifetime and group names apply only to generated fixtures.

The operator rehearsal leaves the default browser sandbox and Demo unchanged. For signed test commands, the server records the directory fixture’s opaque employee ID and role on the same audit event as the action. The browser cannot provide the ID in a command. The workspace key, token ID and subject are separate from the employee ID. Operations → Audit permits admin and observer searches by full employee ID. Unsigned simulations, prior history and workers remain without individual attribution. The signed drill runs with isolated data. Employee sign-in, directory lifecycle, retention and production audit controls still require review.

Run `node scripts/employee-audit.mjs` with the preview and disposable PostgreSQL available to verify permissions, concurrent approvals, failed reservations and mobile audit search. Restoring an older local handoff now applies migrations only to its disposable copy before starting the worker.

### Changing employees during a claim decision

The browser sends the displayed role and workspace key in `X-Claims-Workspace` for protected claim and report reads, claim decisions, Operations changes, reference imports, connector tests and payment rehearsals. Named simulated sessions also receive a random key when they sign in. The default sandbox and fixed-role previews have no individual session key. The header serves only to catch stale screens. Direct API clients can omit it. Each request still uses the server's session and role checks.

A mismatch returns 401 before dispatch. The browser closes the old workspace, checks access again and displays a notice. Verify the current claim status and evidence before making another decision. A late response from an earlier workspace cannot close the new review. If a request already reached the store, check the audit and payment history before retrying.

Run `node scripts/workspace-action-browser.mjs` with the built web app and disposable PostgreSQL to test a reviewer replacement, a Finance handoff and a delayed rejection. The drill verifies the original claim stays unchanged until a fresh approval and checks the recorded employee.

The signed mobile drill (`node scripts/signed-employee-browser.mjs`) uses a temporary database and a loopback gateway that supplies signed test credentials outside the browser. Two sessions share a role and expiry. The drill verifies that the second session clears the first reviewer’s search and dialog, that revocation removes the workspace on the next check, and that offline expiry removes access. This does not exercise Okta sign-in.

### Receiving evidence after a session change

The browser checks the active session after receiving an 837 detail or a CSV and before showing the file or starting the download. If verification fails, the contents stay hidden. If the session changes, reopen the record or request the export again in the current workspace. A previously downloaded file stays on the device.

Run `node scripts/workspace-evidence-browser.mjs` with the built web app and disposable PostgreSQL. It holds a valid receipt and payment register in transit, replaces the session, tests unavailable verification, and verifies recovery on a phone-sized screen. The test uses the local session endpoint and generated data only.

## Test an unsaved route

An admin or local sandbox operator can open **Operations → Settings**, select a route and choose **Test synthetic route**. The API validates the full profile and runs one isolated check using the selected path and transport. SFTP uses ephemeral keys and a loopback server. The bank uses a fictional account and a local API. The S3 and HTTP adapters use in-memory receivers. The check does not resolve the configured host, access credentials, save the draft, activate a destination or verify partner readiness. The UI clears the result when the draft changes.

### Finance test transfer

The separate $1 rehearsal carries no claim details. The sandbox adapter rejects repeated response keys and non-integer numeric tokens before interpreting test account, balance or transfer data. This intentionally narrow test format requires partner validation before any expansion. A verified receipt stays pinned in the running rehearsal. If a later response changes the amount, client reference or receipt, Finance checks the original transfer again. After an API restart the exclusive attempt marker prevents another submission, and the provider lookup must establish acceptance again. The marker stores no receipt.

### Signed claim dispatch to the loopback bank

The HTTP and SFTP exchange rehearsals pass a loopback bank into the claim store. The signed Finance initiation command checks the original reviewer, reservation, version, fresh pricing, intake evidence and available balance. The API records one authorization per claim before submitting anything. It never holds the batch lock across the bank call. Only the request that commits that authorization may submit. A later request for the same pending claim can only look up its original reference.

A matched acceptance records initiation and permits the configured remittance trigger. An unavailable result leaves the claim reserved. A confirmed rejection keeps the reservation paused for Finance. Preserve the original authorization and investigate the original reference. Never delete an attempt to force another submission. The simulated bank is separate from the standalone Stripe test. Neither the default preview nor the independent Demo connects to an external bank.

Run `node scripts/bank-dispatch-drill.mjs` to exercise an interrupted submission with disposable PostgreSQL. A child process exits after the parent’s test bank accepts the transfer. The next process tests unavailable, absent and mismatched replies before recovering the original payment. The drill also races two signed initiation requests and tests a funding shortfall. All three accepted payments must have one submission, one authorization and one remittance each.

For a connected rehearsal, manual settlement and reconciliation require a fresh settled result for the original claim, exact amount and bank reference. A return requires a returned result with its own matching return reference. The API checks the Finance grant before lookup and again in the posting transaction. Repeating an identical recorded settlement or return does not create a second posting. A pending, unreachable or mismatched bank result leaves the register unchanged. Separate role-only simulations without a connected dispatch retain their manual demo controls.
