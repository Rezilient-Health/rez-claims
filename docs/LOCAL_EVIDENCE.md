# Synthetic verification and remaining partner work

December 16, 2026. Local development only. [Phase plan](PHASES.md) and [open decisions](DECISIONS.md) govern acceptance.

## Original 837 verification

In an isolated browser database, `scripts/patient-link-browser.mjs` changes service details, checks the queue and original receipt viewer, and verifies that an approved claim with changed units cannot enter reservation or financial reports. Restoring the fixture restores the original claim without another approval. `scripts/remittance-packet.mjs` checks worklist suppression and command rejection through reconciliation for both payment triggers. These checks use generated sources only.

The prior-claim and duplicate drills independently change the recorded size of each receipt. A discrepancy on either side invalidates the comparison, suppresses the duplicate link and blocks a new decision. Restoring the test evidence makes the original comparison available again without rewriting the audit trail.

## What runs

The running API and web app serve the original review queue and Demo. The API checks fixture balances on approval and remittance. The local worker watches synthetic inbound files, verifies copies and records receipts. Ordinary inbound processing stops before parsing. [Local runs](LOCAL_RUNS.md) exercise the integrated synthetic path with separate generated files and no external effects.

## Reproduce the checks

Use the pinned Node and npm versions in [local development](LOCAL_DEVELOPMENT.md). Run `npm run check` and `npm run local:smoke`. The first builds all workspaces and tests contracts, domain policies, injected S3 behavior, envelopes, API and worker. The second verifies the archived copy before structural inspection, confirms an empty outbound folder and publishes a separate synthetic probe in a temporary directory.

The following isolated test database is reserved exclusively for this suite. Do not run multiple suites against it concurrently. Start the Compose PostgreSQL service with `npm run db:up`. On first use create the disposable database with `docker compose exec -T postgres createdb -U claims_local claims_integration_test`. Run the following after the workspace build.

```sh
DATABASE_URL=postgresql://claims_local:claims_local_only@127.0.0.1:54329/claims_integration_test npm run test:integration -w @rez-claims/db
```

The test guard restricts migration to the isolated local database. The database suite exercises the following paths.

- [Receipts](../packages/db/tests/receipt.postgres.test.ts) record each distinct delivery exactly once under contention.
- [Jobs](../packages/db/tests/jobs.postgres.test.ts) skip locked rows. A child exits during completion. A rolled-back increment, stale worker rejection, retry delays, dead letter and audit rows are checked.
- [Pricing restart drill](../scripts/pricing-job-browser.mjs) runs with `node scripts/pricing-job-browser.mjs` in a disposable database. A callback must carry the current job ID and lease. A mismatched receipt, transaction or claim key cannot post a pricing decision. Concurrent notification confirmations write one event. The notification leaves the original technical hold in place. Operations can compare an isolated replay and the original audit history.
- [Rates](../packages/db/tests/schedules.postgres.test.ts) retain source references, reject version collisions and exclude proposals. Only a disposable fixture simulates a signed row.
- [Rosters](../packages/db/tests/roster.postgres.test.ts) validate and replay a dated three-file bundle as one snapshot. No names or birth dates are needed in this test profile.
- [Delivery](../packages/db/tests/delivery.postgres.test.ts) interrupts publication before confirmation, retries from a fresh database connection and checks one local file, matching controls, missing responses and conflicting replies. The payload is plain synthetic text.

## Partner scenario inventory

These 14 cases are tracked against handoff §14. No row represents a completed partner test. Licensed guides, approved professional and institutional samples, the reference professional 835, an agreed facility example, configured partner identifiers and independent expected amounts remain outstanding. No source transaction files were present in fixtures.

| Scenario | Local evidence | Remaining acceptance evidence |
| --- | --- | --- |
| Clean professional | Canonical contract, preflight and review gate | Partner loop mapping, approved price and accepted 835 |
| Clean facility | Institutional contract with revenue code | Approved bill types, expected payment and facility 835 |
| Multi-line | Totals and generated balance checks | Independent per-line reference amounts |
| Multi-unit | Exact decimal text retained | Approved unit precision and rounding |
| Modifier variant | Schedule modifier validation | Approved precedence and expected selection |
| Unlisted code | Supplied hold survives review | Verified schedule lookup |
| Exact duplicate | Rejected before job creation | Guide-backed 277CA |
| Potential duplicate | Held until reviewer records separate encounter and evidence | Business validation of resolution |
| Unknown NPI | Provider roster hold | Partner provider roster approval |
| Ineligible member | Dated evidence and hold | Approved roster source and dates |
| Billed below allowed | Held on a rate above billed charges | Signed lesser-of rule and reference example |
| Zero-pay | Payment preflight excludes zero | WakeMed reporting decision and golden 835 |
| Bad ISA | Width and separator failures | Guide-backed quarantine and TA1 |
| Reused control | Byte replay distinguished from control reuse | Persistent correlation and agreed rejection response |

## Following a scenario after intake

Open [Operations → Tests](http://127.0.0.1:4311/operations?tab=Tests) and choose a baseline local run. **Run 14 scenarios** creates new synthetic submissions. Replays, S3 exercises and imported reference versions have different inputs and stay outside the baseline.

The initial pass count checks the worker decision, fixture price or hold reason and expected intake documents. Approval at the expected price preserves the baseline. A possible duplicate can move to review when its hold and distinct-encounter resolution are recorded against the same receipt. The check reconstructs evidence from the current run. It cannot independently attest to a partner rate.

| Filter | What to check | Remaining release evidence |
| --- | --- | --- |
| All scenarios | Compare the price or reason with the recorded result and the expected intake response. Select a scenario to open its claim in Operations. | Approved 837 samples, independent prices, denial decisions and partner response mappings |
| Approved claims | Trace each approval through reservation, initiation and settlement. Confirm the 835 appears at the configured trigger. | Finance authorization, bank connectivity and a release timing decision |
| Open payments | Follow the next action, including funding, receipt of the 835 response or reconciliation. Returned funds stay visible even after a previous reconciliation. | Approved bank statements, partner responses and operational ownership |
| Evidence issues | Investigate incorrect acknowledgments, missing postings, returns, altered remittance evidence and disputed responses. Expected holds alone do not indicate a failed scenario. | Independent QA review and resolution of discrepancies |

The two counters answer separate questions. A run can pass all 14 synthetic baseline checks with no approvals or payments. An 835 rejection can require follow-up even when the intake result was correct. The display does not authorize payment, certify a bank transaction or grant pilot acceptance.

Run `node scripts/pilot-evidence.mjs` after building, with local PostgreSQL available. It creates a disposable database per release setting, uses generated claims and simulated actors, and checks the scenario results through reconciliation. Its fault tests change copies of the returned data. The browser walkthrough also checks disputed response evidence and returns in an isolated database. The [readiness inventory](READINESS.md) and [decision register](DECISIONS.md) track broader release requirements.

### Release timing checks

The pilot drill uses the same 14 cases twice. Each exercise approves and pays the professional test case for $125, reconciles it and then records a full return. The return restores $125 outstanding. A second copy of the return instruction leaves one posting.

| Local setting | Professional payment | Facility payment |
| --- | --- | --- |
| Initiation | An 835 can be published before settlement. An accepted 999 leaves the payment awaiting settlement. Early reconciliation fails. | A TA1 rejection remains open for follow-up and blocks reconciliation. |
| Settlement | A worker poll after initiation produces no 835. Settlement makes it available for publication. A matching 999 permits reconciliation. | A 999 rejection remains open for follow-up and blocks reconciliation. |

The simulated administrator records the gateway response. Finance can reconcile but cannot author that response. A different document ID or a conflicting second response fails. Repeating a matching acknowledgment records one acceptance event. Both exercises use synthetic JSON. Neither selects a production release trigger.

**Release dependencies** include WakeMed and Finance agreement on timing and returned payments, approved 837 and 835 examples, partner control and acknowledgment mappings, independent expected prices, a confirmed bank statement format and validated partner exchange folders. See [open decisions](DECISIONS.md) for owners.

## Additional regression evidence

The isolated worker suite checks both 835 release settings. Each run exercises all 14 submissions. It also covers a corrupted input, conflicting output, an exhausted lease, concurrent approvals, revoked grants, a balanced pricing substitution, one-time reservation, bank discrepancies and duplicate references, and conflicting or rejected responses. The settlement case starts unfunded. The synthetic summaries cannot establish interchange compliance.

Offline advice tests use a stub. The decision store awaits the write of purpose, prompt version, usage, latency, outcome and digests. Raw output is excluded pending the retention decision. The weekly sampler takes an externally selected closed cohort of opaque IDs, count and independently generated seed. No pilot population, cadence job or live model is configured.

## S3 demo evidence · December 16, 2026

| Synthetic run | Trigger | Initial submissions | Verified objects | Reconciled |
| --- | --- | --- | --- | --- |
| `3fd8fb63-895b-4d92-b70e-84000237adcf` | Settlement | 4 | 34 | $525 across professional and facility |
| `67b27ec9-d67a-41ab-bda1-c6fdce9d1089` | Initiation | 14 | 97 | $550 across multi-line, multi-unit and modifier |

The four-case run started empty, recovered from a funding wait, corrected a one-cent discrepancy and resolved a possible duplicate back to review. The full run yielded three intake rejections, six holds and five reviews. Each run has remaining fixtures for further testing. Both reports had zero evidence issues. Chromium inspected the 390-pixel layout and the full run download. The legacy Demo data remained unchanged. Host workers stopped after the checks. [Resume instructions](S3_READINESS.md#integrated-test-worker).

CI also runs `node --test scripts/exchange.postgres.mjs` against the isolated integration database with the injected test client. It covers archive corruption, failed publication, lost pickup, retries, a forged confirmation attempt, reply corruption, conflicting responses and both negative reply types. No AWS credentials are needed for CI.

## Independent gates

- B1–B5 and F1–F3 need partner samples and guides. Live receive and send also need [S3 confirmation](S3_READINESS.md). The standalone [test exchange](S3_READINESS.md) verified generated objects in an isolated prefix only.
- A2, D5 and E1 now use the agreed local queue boundary and independent state dimensions. The queue primitives are independently testable. Token verification and role lookup are injected interfaces. They are disconnected from the synthetic Demo.
- D2 and D3 need Q4, approved schedules and denial rules. D4 accepts synthetic test adapters only. Runtime AI remains off. D5 always routes clean local examples to manual review.
- G1–G3 require finance authorization, explicit release timing, posting and reversal rules, and bank-reference procedures. A successful preflight grants no authority to transfer funds.
- H1–H2 require independent QA, approved security controls and human sign-off. No phase gate is marked accepted by these checks.

## Browser and operational checks

Run `npm ci`, `npm run build`, `docker compose --profile app up -d --build --wait`, `npx playwright install chromium` and `npm run test:browser`. Chromium uses loopback only. Each invocation adds a synthetic reference version and run. It checks Demo at desktop and phone widths, then exercises local assignment, notes, escalation, return, a funding alert, correction, reconciliation and CSV export. No AWS credentials are needed.

On December 16 the browser check passed locally. The reference drill preserved the original $125 result after importing a $99 rate. The isolated load run (`npm run test:load -- 72`) handled 1,008 claims, 792 priced claims and 72 settlements with 864 stale commands rejected and no dead letters. This measures one local exercise. The restore drill recovered 14 receipts and verified settlement replay and remittance recovery in disposable databases.

A separate AWS test used fresh generated keys for run `2c196edf-7c38-4328-94fa-2a9b532e7388`. The receiver discovered the first delivery, stopped and resumed after the remaining deliveries. Four claims and 24 objects verified with zero reported issues. The receiver was stopped afterward. See [S3 readiness](S3_READINESS.md) for the isolated exchange procedure.

## Inspect a receipt

Open Operations → Files → View all receipts. Click a row or focus the receipt ID and press Enter. Parsed claim shows the stored 837 fields, controls and service lines. File text reconstructs the synthetic input and checks its byte count and SHA-256 against the receipt. Local inputs contain JSON with an envelope and companion fields. S3 demo inputs contain only the envelope. The viewer requires no bucket permissions. A rejected envelope can have text without a parsed claim. A transport-only receipt can have neither. Close or press Escape to return to the filtered list.

## Review a mixed 837 receipt

In the local simulation, open [Operations → Files](http://127.0.0.1:4311/operations?tab=Files) and expand **Explore a mixed 837 file**. This is a replay of a generated archive drill, separate from the selected run. Claim B routes to its own employer and schedule. A and C share an employer but use different systems and locations.

1. Expand A to see why a family eligibility ID cannot identify an individual. Choose **Expired enrollment** or **Overlapping enrollments**. Neither permits confirmation. Compare the service date with the end date and individual match count. Choose **One effective enrollment** and **Confirm individual match**. The amount on hold falls from $900 to $600.
2. Expand C. The expired and overlapping contracts keep the claim with Pricing. Choose **One effective contract**, review the location and proposed route, then choose **Confirm location contract**. All three claims now have routes. The $1,250 total is billed charges. Nothing is priced or authorized for payment.
3. Choose **Restore hold** on either claim to compare the two outcomes independently. Leaving Files resets the example.

After building the workspaces, run `node scripts/mixed-receipt-drill.mjs` against the disposable local lab server. It creates its own database and folder, verifies archive bytes, exercises both holds together and independently, checks duplicate suppression and compares the generated projection with `apps/web/src/mixedReceipt.json`. Use `--write-example` only when intentionally refreshing the synthetic projection. The browser receives no raw archive, receipt identifier or member identifier from this drill.

### Conflicting evidence in a generated receipt

The generated 837 decoder rejects duplicate JSON keys even when a key uses Unicode escapes. Only the envelope supplies the claim reference, billed total and source controls. Companion records supply the synthetic claim details and cannot override those fields. Extra group or trailer fields outside the generated FIXTURE layout stop the entire batch.

Local JSON receipts include the companion in the archived bytes. For a simulated exchange that archives only the 837, the worker supplies the batch and scenario from its intake plan. The decoder compares the raw envelope with the archive and the complete JSON with a fresh copy of the generated fixture. The raw file digest remains the receipt identifier for content verification. The exchange test substitutes a different member twice, checks that the receipt has no patient, claim or job, then retries the original twice and verifies one of each. This check is specific to generated data.

Generated cents and line or segment positions must be written as unsigned integer digits. The decoder checks the original JSON tokens so fractional or exponent values cannot round to an accepted position or amount. Service units remain decimal strings.

The generated FIXTURE profile checks the fixed sender, receiver, clock, version and ISA flags. It requires numeric controls and rejects component or repetition separators within claim references. These restrictions apply only to the simulator.

The mixed receipt drill archives nine malformed examples in a disposable database. It previews each receipt and tries to index it twice, compares the retained bytes and metadata, then checks that the patient, mixed claim and job tables remain empty. A verified archive confirms what arrived. It does not establish that the contents can be processed. Partner-specific parsing and acknowledgment outcomes still require the approved examples and guides.

### Persist the local example

With a current build, both mixed migrations applied and the local Compose app running, use `docker compose exec -T worker node apps/worker/dist/loadMixedSample.js`. It creates only two named synthetic inbound files under the rehearsal directory. It checks the actual bytes on replay and stops on conflicting content. The output provides the original and duplicate receipt IDs. Use either ID in Operations → Files → View all receipts or open `/operations/intake?receipt=<receipt-id>`.

The worker verifies the archive, stores the three canonical claims and links individual synthetic tokens to the local person registry in one database transaction after decoding. A duplicate references the original. Startup checks the archive, stored claims, person links and receipt audit before resuming. The dialog displays a limited projection of known fixture variants after checking the generated content against the receipt and index. It omits the internal person token, raw bytes and job keys. The household example includes a fictional subscriber number.

Run `node scripts/mixed-receipt-drill.mjs --browser` with a built web app, Chromium and the lab server to verify both dialogs, replay, rollback, changed evidence and restart behavior. The example uses the internal FIXTURE format. Production parsing, ownership, MPI linkage, individual job release and partner acknowledgments remain open. The single-claim queue still rejects mixed input.

### Look up a patient across claims

Run `docker compose exec -T worker node apps/worker/dist/loadMixedSample.js --family` in the local synthetic stack. This adds one original and a duplicate of a generated family file. The six submissions represent $2,100 in billed charges before edits. No payment or pricing jobs are created.

Open [Operations → Patients](http://127.0.0.1:4311/operations?tab=Patients) as a sandbox or admin operator. Search for Riley Example, then Avery Example. Riley has five submissions and Avery has one. The two people share a subscriber ID. Open a receipt, filter by patient and expand a claim. Compare the second visit, the possible duplicate, the exact duplicate across transactions and the invalid NPI. Three claims pass the file-level intake checks, one needs review and two are rejected. Checks here compare claims within this original file only.

| Identifier | Meaning |
| --- | --- |
| Claims patient ID | Stable internal person key shared by that patient's submissions. Only the generated individual token is authoritative in this lab. |
| Claim ID | Internal key for one submitted claim, including a submission rejected at intake. Replaying the same file returns the same keys. |
| Claim reference | Sender's reference. It can repeat in different transactions. |
| Subscriber ID | Coverage identifier shared by this example family. It cannot identify a dependent by itself. |
| Receipt ID | One file delivery. Duplicate deliveries reference the same original claims. |

Names, birth dates, sex, addresses, relationship, payer and group are generated companion fields. These are not licensed X12 mappings. Other generated files without demographics retain their original bytes. The local registry shows dated enrollment only when recorded in verified employer history. It does not infer coverage, organization ownership or an MPI match. A direct history link resolves the exact opaque claim ID in a repeatable-read snapshot across individual and mixed submissions. The API returns one verified patient and that person's history, or an empty result for an unknown claim. Invalid filters, conflicting links and unrelated responses fail closed. Admin and sandbox users can still browse the synthetic directory separately. Operations uses `POST /api/patients/search` to keep search text out of URLs. An authorized search returns at most ten directory summaries, one selected profile with its enrollment history and ten claims. The previous admin and sandbox GET endpoint still returns the full synthetic directory for compatibility. Before production, confirm individual matching authority, data visibility, external identifier crosswalks, registry search scope and retirement of unbounded reads.

The isolated mixed receipt drill tests 19 generated individuals and 11 claims for one person. It checks distinct pages, an older pinned claim, stale selection, literal wildcard input, a damaged receipt outside the displayed page and separate dependent and subscriber results. Each request reads a repeatable snapshot. Subsequent pages carry a revision of the ordered matching people and visit IDs. The server rejects a changed revision before returning records. The drill indexes a twelfth visit while the history is open, checks that stale directory and history requests are rejected, and verifies that an independent search is unaffected. The mobile browser refreshes the selected claim and sees both visits on the second page. This check protects page ordering. It does not freeze claim statuses or enrollment changes across requests.

## December 17 operational rehearsal

The seven local additions after E1.5 are tracked in [PHASES](PHASES.md). Use the [Operations guide](OPERATIONS_WORKSPACE.md) for the UI and [connector map](CONNECTOR_MAP.md) for external ownership.

- `npm run check` passed 61 tests. The SFTP fixture now validates each generated key pair before starting the test server. A separate 150-probe loop succeeded after an intermittent key parsing failure.
- `node scripts/schedule-drill.mjs` verified that two concurrent scheduler attempts dispatch one batch, unfinished intake defers the next batch, the count stops at zero and cancellation persists.
- `node scripts/reference-drill.mjs` checked pinned rate versions, coverage holds and unchanged historical results. `node scripts/operations-drill.mjs` verified audit pagination and the effect of a returned payment on settlement totals. Prisma emitted a pg concurrent-query deprecation warning during the drill.
- `npm run test:exchange` checked specialist ownership changes, the original escalation clock and audit restrictions over loopback HTTP and SFTP. `npm run test:browser`, `node scripts/operations-browser.mjs` and `node scripts/employee-browser.mjs` covered the independent Demo, staff role simulation and operational views.
- Schedule creation is opt-in. Route checks use simulated recipients, statements are synthetic and reference inputs remain unsigned. No employee directory, real partner access, financial authorization or production acceptance is implied.

### Bank posting recovery · December 17

`npm run test:restore` restores a disposable PostgreSQL dump and verified local files for two reconciled synthetic claims. A $124.99 discrepancy was corrected to $125.00 with a separate reference. The $400.00 facility payment was returned after reconciliation. The restored register shows $525.00 approved, $125.00 paid, $400.00 outstanding and no unmatched settlement. The return is still in the worklist. Replaying the original postings and running the worker again preserves the CSV, event history, claim versions, two remittances and file hashes. Reused references from different postings are rejected. This exercise covers local recovery only.

### Pilot evidence after recovery · December 17

The local restore drill removes a settled claim's pending 835 and resets its status in a disposable copy. The queue, alerts, overview and pilot evidence must identify the problem. The worker must leave the document missing until the original evidence is restored. The drill also changes the recorded actor on each accepted 999 for a reconciled payment and a later return. Reports and reply replay must stop during the discrepancy. Restoring the original history must recover the pre-backup pilot results, register and files. This exercise uses generated claims and local archives only.

### Restoring mixed 835 timing · December 17

One disposable backup contains two generated runs. Each has a professional 835 awaiting a gateway reply and a rejected facility 835. The initiation run has a TA1 rejection and zero paid. The settlement run has a 999 rejection and $525 paid. After restore, the drill rejects cross-run matches, conflicting replies and premature reconciliation. Replaying each pending acceptance twice records one event without changing paid amounts or archived files.

### Concurrent enrollment saves · December 17

Run `node scripts/employer-history.mjs` with the built workspace and local PostgreSQL. Two distinct enrollment requests use the same employer revision while a third uses another group. One competing change and the independent change must succeed. A stale retry, overlapping member coverage and a term beyond the route must leave both history and audit records unchanged. Resubmitting the other enrollment with the current revision must produce a seventh linked audit event. This drill checks the simulated administrator role and does not validate real employee authentication.

### Enrollment verification faults · December 17

The disposable employer history drill changes an audit actor, removes a matching audit action, duplicates an audit entry, extends a term beyond its route and removes a final enrollment while leaving its audit record. Each fault must stop directory reads, setup changes, registered totals and CSV downloads. Claim review must remain available with the coverage warning. Restoring the original rows must recover the original labels, reports and seven audit links.

### Restored membership and timestamps · December 17

The first restore exercise registers a person with different employers in 2025 and 2026. It compares the source membership digest to the restored data and tests four changes inside transactions that roll back. Removing the last enrollment together with its audit record, changing the coverage start date, detaching the person from the claim and changing the audit timestamp each fail the comparison. The original six revisions, 2026 attribution and $125 net payment must survive. A non-UTC source database also checks that a restored missing 835 appears in the worklist on time.

### Fresh-process recovery · December 17

`npm run test:handoff` generates a synthetic handoff in a temporary directory, closes preparation, then starts a fresh verifier for each case. It verifies two clean restores and rejects an unknown or malformed fingerprint, altered manifest, changed dump, changed archive, unexpected file, missing file and symbolic link. Temporary test data is removed after the test. The standalone preparation command retains its own backup for later verification.

### Settlement and remittance handoff · December 17

The version 2 fresh-process drill records the register digest and pending 835 evidence separately from the database. It verifies payment event counts, the member and employer digest, the $125 register and ledger totals, the complete original file set plus one matching 835, and one publication audit record after each worker start. Three additional cases present an internally hashed manifest with mismatched register, pending document ID or content and require verification to fail.

Version 3 also records an independent family history digest. The synthetic source includes one six-claim 837, its duplicate delivery and two more three-claim files. The drill checks subscribers and dependents, held and rejected outcomes, 12 distinct claim IDs, three receipt links, two history pages and zero matching adjudication jobs. A changed family digest or a manifest claiming an older version while carrying the new evidence prevents verification. The status displays family checks for successful restores from version 3 onward.

Version 4 fingerprints a confirmed assisted escalation and assigned specialist note, including review revisions, actor IDs, original UTC timestamps, verified evidence references and audit records. The verifier checks the open Pricing hold before and after the 835 restart exercise. `npm run test:handoff` restores five independent temporary copies to test a changed team, missing evidence, changed note, missing audit event and shifted audit time. It also checks a mismatched review digest and a version 3 manifest without the new check. No review text or actor identifiers appear in the status summary.

Version 7 checks the signed reviewer comparison on a possible duplicate before and after restarting the worker. The separate manifest contains a digest of the record. The drill changes the saved comparison, audit employee and finding in separate restored copies and checks a mismatched digest. It also verifies that manifests for versions 3 through 6 do not claim the new evidence.

Version 8 verifies the historical comparison, its linked reassessment and the original hold after restoration and two worker passes. The drill alters each reviewer attribution separately and changes the original comparison and follow-up note in separate copies. Each change must fail verification. A version 7 backup generated with the previous writer also passed verification without claiming a reassessment.

Run `node scripts/isolated-operations.mjs --recovery-only` to exercise the mobile recovery panel in a temporary preview. The mobile recovery regression also runs with `node scripts/recovery-status-browser.mjs` against the local preview. It substitutes an isolated summary directory for status reads, checks empty, failed, invalid and successful results, and verifies session boundaries without touching the retained backup.

## Download the local scenario handoff

In [Operations → Tests](http://127.0.0.1:4311/operations?tab=Tests), select a baseline local run and choose **Download all scenarios (JSON)**. The report includes all 14 scenarios even when the view is filtered. Each row separates intake checks from current approval, payment, 835 and follow-up information. Amounts are integer cents. Pending and failed cases stay visible. The run UUID and export time identify the snapshot.

Each download refreshes the independent synthetic recovery result. A failed read marks recovery unavailable even if a previous drill passed. Losing sandbox access or leaving the selected run during the check cancels the download. It can be empty, unavailable, failed or verified. Check its timestamp and version before citing it. A version 1 result covers archive recovery only. Version 2 also verifies simulated settlement and 835 continuity. Version 3 includes the family history checks. Version 4 adds the open escalation checks. Later versions add the checks listed in the export, through worker recovery and employee sign-outs in version 15. The download is an unsigned reviewer aid. It grants no authority to release payments or accept a production gate.

The isolated Operations browser test downloads a settled $125 scenario while its 835 response is outstanding. A browser-only 999 rejection checks that the panel and download direct Operations to confirm the archived reply without exposing the receipt ID. The test also injects bank and response errors, verifies both follow-up actions, then checks that reloading restores the original evidence.

The pilot and manual review show an archived 999 acceptance, 999 rejection or TA1 rejection as pending confirmation. Finance still needs to confirm settlement when the 835 was released at initiation and settlement is outstanding. A disputed or mismatched reply requires verification. The exchange drill exercises archived synthetic replies over loopback HTTP and SFTP. No pilot action acknowledges the reply or releases funds.

Run `node scripts/alert-browser.mjs` after building the web app, with disposable PostgreSQL available. The drill starts its own preview, creates two fresh runs and checks 44 mixed alerts, suggested-team filters, paging, small-screen controls and the specific claim opened. It removes a simulated reservation actor ID and tests a reservation linked to another run’s approval. Both cases must lead from the filtered report to the correct Finance evidence while the daily export stays paused. The API receives read requests only from this browser.

## Synthetic ledger

After building, run `node scripts/ledger-drill.mjs` with the local PostgreSQL service available. The drill creates disposable databases, exercises the worker and Finance commands, restores a dump and upgrades an older synthetic database. The local run and exchange integration suites also use disposable databases so cleanup never requires deleting ledger entries.

Migration `20261218000200_local_ledger` captures funded openings and replenishment, reservation, initiation, settlement and return in the source transaction. The posting key combines the event kind with the claim ID, or with the run ID for funding. This matches the simulator’s single payment per claim and single funding per run. Existing source rows become reconstructed entries. They are useful for comparison but cannot independently substantiate an earlier balance. The migration leaves the original history intact. Updates, deletes and truncation of the posting table are rejected.

Migration `20261222000100_funding_evidence` verifies the empty account, earlier shortfall, replenishment posting and Finance audit together. Funded openings need no replenishment. The application withholds balances when the migration is missing. A discrepancy affecting the funding source holds every claim on that account. Verify the original evidence before retrying. Never add a second deposit to correct an audit mismatch. Exercise both conflicts in `node scripts/batch-shortfall.mjs`.

The database view `local_ledger_balances` derives integer cents from postings. `local_ledger_discrepancies` identifies source differences including amounts, actor, reservation and bank references. When those records disagree, the balance view returns null amounts. These comparisons supplement the existing approval audit, reservation group and bank checks.

| Synthetic checkpoint | Available | Reserved | In flight within reserved | Net paid | Returned |
| --- | ---: | ---: | ---: | ---: | ---: |
| Opening | $5,000 | $0 | $0 | $0 | $0 |
| Reserve both claims | $4,475 | $525 | $0 | $0 | $0 |
| Initiate both | $4,475 | $525 | $525 | $0 | $0 |
| Settle professional | $4,475 | $400 | $400 | $125 | $0 |
| Settle facility | $4,475 | $0 | $0 | $525 | $0 |
| Return professional | $4,475 | $0 | $0 | $400 | $125 |

The $125 return offsets the original settlement and remains separate from spendable funds in this simulator. A mismatched confirmation does not post a settlement. No new return disposition, general reversal rule, split payout or reissue is authorized. Finance must confirm the production posting model and provide independent acceptance examples.

### Run ledger in Operations → Payments

Select a run to compare synthetic postings with its approval and payment history. In-flight transfers are included in reserved funds. Returned funds remain separate from available funds. The posting count identifies entries reconstructed during migration.

A disagreement pauses totals and the payment register download for that run. Open the affected claim from the posting warning and compare its events with the archived evidence. If the ledger is unavailable, check the local migration. Refresh after restoring the source evidence in an isolated test database. Do not rewrite postings to clear a warning.

Payment commands recheck postings under the run lock. The 835 delivery check covers the claim, shared funding and its reservation group before transport and at publication. An unrelated claim with verified evidence can still deliver. Payment audit downloads require the published 835 and verified claim postings.

Registered reports check the full run and both sides of a comparison before applying service dates. A daily report with disputed postings pauses downloads for its selected rows. Restore evidence in the disposable lab and refresh before retrying. A successful local drill does not establish Finance acceptance.

When the ledger is disputed, an approved claim offers **Review run ledger** in Claim actions. For a reservation group conflict, choose **Review batch evidence**. Both open the selected run in Operations → Payments. Funding proposals and settlement totals pause during a ledger hold. If the overview and detail disagree, refresh Operations before reviewing the statement again. Refreshing does not submit a payment.

### Prior claim comparisons

Migration `20261218000300_prior_comparison` adds a nullable comparison snapshot and a unique index per ordered claim pair. Existing notes retain their original meaning. Apply the migration to the intended local database before starting the updated API. No shared database was upgraded during this exercise.

Run `node scripts/isolated-operations.mjs --prior-only` with the disposable browser test database after building. The drill checks a verified same-run intake link, historical approved records, wrong-patient and self-link rejection, role and revision checks, altered source evidence, mobile layouts, confirmation after reload and concurrent signed updates. Confirmed evidence remains separate from intake links and replay lineage. This lab has one synthetic patient namespace. Production requires verified tenant boundaries and access grants.

Migration `20261218000400_comparison_audit` stores the event ID, reviewer attribution and confirmed evidence in an append-only record. Older comparisons remain unverified. The prior-claim drill checks lookup from either claim, a changed reviewer, missing comparison details, a changed billing provider, rejection of assisted writes during the dispute and recovery of the original evidence. It also checks that a later approval leaves the original comparison visible as history.

## Archived 837 route checks

After the workspace build, run `npm run local:smoke` for a local transport check. With the local test PostgreSQL service running, run `node scripts/claim-archive-drill.mjs` for a disposable database exercise. Both use generated data. The second check removes the original test drop before the worker reads the archive.

The worker's read-only `preflight837` accepts a recorded receipt and an explicit inbound test route. It checks archive provenance, byte count, digest, interchange and application addresses, usage, versions, group and transaction controls and trailer counts. Each transaction in the returned index has a configured format and inclusive, one-based segment positions. The result contains no service lines or member fields. Keep the control numbers and digest inside the processing boundary.

A duplicate receipt must point to an original with the same archived bytes. It returns the original receipt ID without a second index. A mismatched group, invalid later transaction, corrupted archive or conflicting duplicate link stops the check. This drill verifies no jobs, claims or outbound files are created.

The test route labels are local examples. A structural index cannot establish guide compliance, validate service content or approve a trading partner. The production route, supported versions and mapping require reviewed inputs. The separate outbound 835 unit test exercises only routing with an opaque synthetic body.

### B2.21 · Interrupted pickup and same-size replacements

Run `node scripts/claim-archive-drill.mjs` against the local test database after building. The drill interrupts the receipt write after sending the commit, retries pickup and replaces the source with a file of equal length. A fresh worker reads the archived original by receipt, verifies both transactions and rejects the replacement's invalid second route. The drill checks that no jobs, claims or outbound files were created. Fresh files need matching size, modification time and revision across observations. The existing age threshold still applies to older files.

### B2.22 · Test interchange control registry

After building, run `node scripts/claim-archive-drill.mjs` against disposable PostgreSQL. The explicit worker operation `register837` verifies the recorded archive and route before registering the control. The read-only `preflight837` remains available for inspection. Identical resends keep their duplicate receipt links. Concurrent different files with the same ISA13 and interchange parties yield one registered receipt and a conflict pointing to it. Each original receives one audit entry even after replay. The test confirms that another sender or a different ISA13 can proceed independently.

The synthetic registry uses the first successful registration, regardless of arrival order. Its scope includes direction, test usage and both qualified interchange IDs. Partner ordering, control rollover, retention and rejection rules remain open. No live pickup, automatic TA1 rejection, claim mapping or payment runs here.

### B2.23 · File intake comparison

Run `node scripts/claim-archive-drill.mjs --browser` after the build and test browser installation. Operations → Files → View all receipts opens `/operations/intake`. Employee access applies to Operations receipts. Filter by Control conflicts, inspect the reason and original receipt metadata, then use Open original receipt. An identical resend instead appears under Duplicates. The test covers mobile and desktop widths and verifies that the comparison needs no raw file request. The list exposes only the related receipt ID for a conflict. It does not include the scope hash, control number or archive contents.

Apply the test registry migration before starting this version of the receipt service. Only registered test receipts produce comparison records. No approval, correction request or partner response is sent by the viewer.

### B2.24 · Restored control evidence

Run `node scripts/claim-archive-drill.mjs --browser --restore` with the local PostgreSQL test container and Chromium. The drill backs up a generated database, restores it into a new database, copies the synthetic archive into a fresh directory and starts the worker. The restored receipt IDs, duplicate links, conflict evidence and audit IDs must agree with the source. The worker reopens registered bytes from the intake archive and checks both generated test routes before processing queued work.

The isolated restore rejects a missing file, a changed file of the same size, an incorrect duplicate link, a different control owner with an otherwise valid foreign key, an altered audit actor, a missing expected action and an orphaned audit event. Restoring the evidence allows startup. No jobs, claims or outbound documents are created. The startup check cross-checks surviving records. Detecting coordinated loss of both a registration and its entire audit history requires an independent inventory.

### B2.25 · Automatic pickup of generated 837 examples

After building, run `npm run test:control-pickup` with the local PostgreSQL test container and Chromium. The rehearsal creates disposable storage, runs the receipt poller and removes its generated drops before worker processing. It verifies that altered intake audit evidence prevents registration, and that a missing archived file stops processing until the archive is repaired. Two workers resume from the recorded receipts. Repeated startup preserves the three registration decisions and the one duplicate link.

The local worker checks four generated examples by source name digest, content digest and byte count. Two distinct controls register, an identical resend keeps the original receipt link and a changed submission with a reused control links to the first registered receipt. An unexpected file using the same name remains archived only. Inspect both routes in the browser drill. No partner intake, claim creation, outbound response or payment is enabled by this change.

### B2.26 · Guided comparison

Open **Compare test submissions** in Operations → Files → View all receipts after the generated examples have arrived. Each example is identified by the recorded source digest, content digest and size. Only the example label is added to the receipt response. The sample control number and references come from the same fixed definitions used to generate the files. The displayed outcome comes from the receipt and its actual registration or duplicate link.

Run `npm run test:control-pickup` for both routes and the responsive layout. The browser checks that the changed facility reference, identical bytes and distinct control are distinguishable and that inspecting these examples makes no raw file requests. A different input under a reserved name is excluded. Run `node scripts/claim-archive-drill.mjs --browser --restore` to check that unrelated test receipts do not display the comparison.

### B2.27 · Request an intake example

Apply the local exercise migration and rebuild the worker, API and web app together. The API records a single request in PostgreSQL and accepts no user-supplied file content, name, destination or path. The local worker generates the four fixed examples, preserving any existing file with different bytes. A blocked request requires an explicit retry. Restaging checks the displayed attempt number and leaves recorded receipts in place. Staging and registration are separate, so a successful staging event alone does not indicate a claim was processed.

Run `npm run test:control-pickup` for the Operations button, blocked request, duplicate request, missing file, stale retry, audit count and browser comparison in disposable databases. The browser verifies reviewer denial and the API test covers fixed employee roles. Demo still displays recorded examples but cannot stage them. No shared database migration was run for this verification.

### B2.28 · Simulated intake responses

Run `npm run test:control-pickup` to check pending registration, the 999 structural preview, the TA1 rejection preview and duplicate suppression in both intake routes. The comparison and receipt dialog use the same result. The receipt query checks the generated example identity, archive metadata, control scope, linked original and expected system audit events in a single database snapshot. A mismatched duplicate link, changed control digest or incorrect audit actor withholds the affected result. Unrelated receipts retain their own outcomes.

This read uses recorded evidence. The worker checks actual archive bytes during registration and startup. No X12 acknowledgment is encoded or published by this preview. Confirm versions, rejection rules and response requirements with the trading partner before enabling a live workflow.

## December 18, 2026 — B2.30 partner settings

After building and migrating an isolated synthetic database, run `node scripts/edi-template-drill.mjs`. Chromium exercised mobile and desktop layouts, downloads, copied profiles, role restrictions, stale saves, restore and audit history. Invalid guide versions and unsupported input fields were rejected. Active settings stayed unchanged. The supplied examples were reviewed separately and were never loaded into the sandbox. See [sample coverage](EDI_EXCHANGE_DRAFT.md).

## December 18, 2026 — B2.31 synthetic profile comparison

Ran the workspace build, npm test, scripts/edi-template-drill.mjs, test:control-pickup, scripts/claim-archive-drill.mjs --browser --restore and scripts/demo-scenarios.mjs. Verified each ID independently, reversed 835 addressing, excluded formats, guide differences, phone widths, unsaved test comparisons, and test usage conflicts with production. No real IDs were used. Receipt hash checks still run in the archive indexer. A generated example is never archive evidence.

## December 18, 2026 — B2.32 sample remittance

npm run check passed. The EDI browser drill exercised a generated two-line institutional payment, patient share, one cent difference, claim mismatch and payment mismatch. Replaced a fixed-width article and reran the phone checks successfully. These tests apply to the constrained synthetic dialect only. The partner institutional response is still unconfirmed.

## December 18, 2026 — B2.33 field explorer and Settings sections

The isolated EDI browser drill exercised ISA padding, empty NM1 elements, payer fields, dependent identity, procedure components, adjustment translation, production indicator rejection and local synthetic file clearing. A unique test reference did not appear in the observed URLs or request bodies. Unsaved profile and template inputs survived switching Settings sections. Checked 320 through 1280 pixels, with a separate 320-pixel preview check for all three sections. The X12 field names cover common positions only. A test indicator is not a privacy check. No sample content was committed or sent to a model.

## December 18, 2026 — B2.34 batch comparison and local Settings refresh

The normal 4311 preview was still on the prior interface. Verified a local backup by restoring and migrating a disposable copy before refreshing the local app. Counts matched before and after for runs, claims, receipts and audit events. Verified one visible Settings section at a time at 320, 390, 430 and 1366 pixels. Removed inherited fixed mobile navigation height that interfered with button clicks. The isolated browser drill also clicks all three sections at 659 and 1280 pixels.

npm run check passed 275 tests. The Settings drill and all 24 Demo scenarios passed. Mixed batches preserve unrelated evidence across duplicate, missing and cross-payer mismatches. Both a one-cent payment discrepancy and an unbalanced line block the sample result. The generated comparison does not post payments or resolve claims.

## December 18, 2026 — B2.35 source positions

276 workspace tests and 24 Demo scenarios passed. The disposable PostgreSQL browser drill verified exact source positions in repeated references, header differences and service adjustments, including switching from CAS03 to SV203, keyboard dismissal and phone layouts. The standard 4311 preview opened the one-cent adjustment at the expected 835 position. After visual inspection the segment list also scrolls to the selected row. A repeat browser drill verified selection and return to the original position. These are generated documents only.

## December 18, 2026 — B2.36 payment record consistency

The disposable PostgreSQL bank-review browser drill changed just the overview 835 delivery state while leaving claim version and bank reference unchanged. The payment controls were withheld until the refreshed records agreed. Additional checks varied document identity, request state, duplicate counts, line charges, adjustments, dates, units and modifiers. Explicitly suppressed summaries remain unverified.

A first browser repeat timed out opening the approval alert. The next passed that step but raced the 15-second overview interval after an audit repair. The drill now explicitly refreshes after that repair and passed end to end, including the stale 835 case. A migrated disposable copy of the 82-run synthetic database had 60 available 835 summaries with zero line or overview mismatches. Three additional summaries remained withheld by existing evidence checks.

### B2.37 · Settings and Finance

The isolated EDI drill checked section routing, reload, Back, editing and role restrictions. The bank browser drill compared a $300.00 simulated charge, $175.00 adjustment and $125.00 payment with the generated 835. A stale delivery status removed the comparison. After a bank return the original $125.00 remained visible with $0.00 net paid. Conflicting bank references hid the direct payment link. The initial test expectation was corrected against the generated professional fixture. The independent Demo passed all 24 scenarios on a stable bundle after a timeout during a concurrent rebuild.

### B2.38 · Multi-line comparison

Run `node scripts/remittance-lines-browser.mjs` after building with a disposable PostgreSQL test service. The drill uses a generated two-service claim, reviewer approval, simulated Finance reservation and initiation, then settlement. It checks $350 billed, $200 adjusted and $150 reported, and verifies the original Operations receipt and payment links. It rejects missing, reversed, held or misnumbered lines and offsetting one-cent changes. Browser-only substitution and an altered disposable database document exercise separate safeguards. The server withholds suspect contents and the browser shows the recovery guidance. Restoring the fixture re-enables the comparison. No production X12 or bank interface is exercised.

### B2.39 · Disputed service diagnostics

The isolated multi-line browser drill changed both service payments and adjustments while preserving the total. Both positions were identified without exposing the disputed amounts. A separate change on line two checked code, units, date, modifiers, charge and pricing. Untrusted labels did not appear in the API output. A malformed service returned only a format finding. Changes to the document ID, trace, claim reference or line count suppressed positional findings. The original Operations receipt opened on the matching claim. Restoring the synthetic document removed the discrepancy panel. The drill changes only its disposable records.

### B2.40 · Operations service review

The migration adds an append-only service review table linked to the claim, document and audit event. A disposable copy of the local synthetic database migrated successfully. The scan found 82 runs, 60 linked 835 summaries, three withheld summaries and no mismatches among the linked summaries.

The isolated multi-line browser drill opens Exceptions from a disputed payment and records a correction need. It checks confirmation, role denials, revoked access, stale versions, altered evidence, duplicate submissions, concurrent admin commands, audit attribution and the immutable review record. A changed payload requires a fresh confirmation even if its service check names are unchanged. Restoring the original synthetic file leaves both historical records intact. The drill confirms the review itself leaves payment events, claim revision, original documents and the content hold unchanged.

### B2.41 · Role worklist and read recovery

The disposable service browser drill checked direct navigation and return to the filtered Operations team queue, the all-runs worklist on phone widths, and the transitions from unreviewed to pending correction, back to review after changed evidence, to audit verification for an invalid event and out of the queue after source restoration. The aggregate mismatch filter retained the affected claim throughout.

The local runs and worklist API tests simulate one lost connection, repeated disconnection, transaction failure, invalid snapshots and an access change. Only a quick connection loss is retried once. Simultaneous reads share a pending request only for the same authenticated workspace and cursor or filter. Reads arriving after the database operation starts require a fresh snapshot. Writes use their existing handlers.

### B2.42 · Service review recovery

Run `npm run test:restore` after building. The service review drill exports a generated PostgreSQL database twice and restores both copies into separate disposable databases with the corresponding synthetic files. One export omits service review rows while retaining the associated audit events. The worker rejects a disputed payload that differs from the published copy. The incomplete restore blocks a replacement review, the 999 acknowledgment and financial reporting even after the original payload is restored. The mobile browser test verifies that invalid role attribution opens the audit warning without a confirmation button.

The complete restore preserves two historical decisions and their attribution. A third payload requires a new decision. Restoring the original document permits worker startup, 999 acceptance and separate Finance reconciliation with one settlement and one 835 publication in history. These are local simulation tests. A database-only link check cannot detect simultaneous loss of both the review and its audit event. Independent recovery evidence remains necessary.

### B2.43 · Historical 835 service review

Run `npm run test:handoff` with the disposable PostgreSQL rehearsal. Version 10 adds a service transfer and independent clock digest. The version 9 manifest covers the historical line discrepancy, claim and document, review revision, evidence key, employee, role and audit timestamp. The test re-exports an isolated copy without the service review or its audit event and supplies the matching dump checksum while retaining the original review fingerprint. Verification must fail. A complete restore must publish one pending 835 across two worker passes and retain the original simulated $125 settlement. Only a verified version 9 result exposes the service review check on the recovery panel.

### B2.44 · Interrupted acknowledgment recovery

Run `npm run test:restore` for the PostgreSQL acknowledgment restore drill. A separate dump for each pending 999 and 277CA is restored with and without an existing outbound file. The test changes the other acknowledgment's publication actor after startup. Verification, confirmation and worker delivery must all stop, Operations must surface the discrepancy and a restart must fail until the audit is restored. With valid evidence, two worker passes must preserve existing file timestamps, restore the expected digests and leave one worker publication per document. Approval remains a separate reviewer action. These checks cover synthetic JSON acknowledgments and do not establish partner X12 conformance.

### B2.45 · Service fields in the template inspector

Run `npm test -w @rez-claims/x12` and the isolated `scripts/edi-template-drill.mjs` browser exercise. The professional and institutional examples cover submitted versus original units, different service dates and mismatched billed totals. The mixed batch isolates the affected claim even when the payment header balances. Tests check exact segment and element positions after file reordering, invalid dates, broken line sequencing, missing revenue codes and unsupported quantities. Paid quantity alone never supplies missing original units.

### B2.46 · Identity context for generated remittances

Run `npm test -w @rez-claims/x12` and the isolated `scripts/edi-template-drill.mjs` browser exercise. The examples use one synthetic subscriber across self and dependent claims. Test payer and reference uniqueness before comparing party IDs. Conflicting provider, subscriber or patient evidence must suppress line comparisons and point to the corresponding fields on each side. Reorder a mixed batch and confirm only the conflicting claim requires review. Missing IDs, malformed hierarchy, party role substitution and ambiguous dependent identity must fail closed. No external registry or provider lookup runs.

### B2.47 · Patient link holds

Run `node scripts/patient-link-browser.mjs` against the local test server. The drill creates a disposable database and exercises missing and conflicting registry links, member and payer substitution, receipt mismatch, duplicate intake and archive reference mismatch. Each fault must reach the worklist, hide patient and coverage links and block approval without changing the original version or claim events. Combined findings must appear on the same patient evidence card at desktop and phone widths. Assisted and manual guidance must agree. Restoring the original evidence clears the issue and leaves a separate reviewer approval.

### Inspect a received 837

Expand **Claim evidence → Review checks** and select **Analyze 837** or open a receipt in **File intake** and choose **Analyze 837** beside **Parsed claim** and **File text**. On a multi-claim receipt, expand the intended claim first. The viewer starts at its CLM01 position, even when the same reference occurs twice. Search by segment, field name, position or value. Select a field for its translation and use **Return to CLM01** to return to the original selection.

The local API reconstructs allowlisted synthetic inputs and checks the archive reference, byte length and SHA-256. Local JSON receipts expose the embedded interchange in the explorer. S3 demo receipts use the verified 837 text. The abbreviated fixtures encode CLM02 in cents and keep additional details in companion records. The explorer does not insert missing fields or load a template when verification fails. No live partner archive is read.

The Demo walkthrough and inbound Pipeline show illustrative CLM, LX and DTP fields from the selected scenario. These views are separate from verified receipt analysis. Inspecting fields has no effect on claim, payment or template state.

When a single receipt opens, the API reads the delivery, stored claim and registry findings in one database snapshot. It compares the stored claim to the parsed, verified example. For S3 tests, member, payer and service details come from the scenario companion. Only the 837 envelope is matched to the received digest. A difference hides patient history and leaves the original input available for comparison. A source receipt or archive conflict blocks the preview. These read checks cannot repair a link or change claim status.

**View line in 837** opens the selected service at LX01. For an abbreviated receipt, every service must match the sequence of LX segments immediately following its own CLM. A line copied from another claim fails this check even if both are numbered 1. Search or browse the rest of the file and select **Return to LX01** to restore the selected occurrence. In the Demo Pipeline, closing the illustrative line view leaves the incoming claim drawer open.

### Review one submitted service

In a local claim, expand **Eligibility and rates** or open the pricing comparison from the investigation. Choose **View line in 837** on the service. The selected line number opens at its original LX01. A comparison checks the recorded date, service code, revenue code, modifiers, units and charge against the generated companion. A disagreement shows the original and recorded values for each affected field. A match covers only that service. It does not confirm eligibility, approve the fee schedule or release a payment. Resolve any other claim-level warnings separately.

When the original receipt cannot be verified, line analysis stays unavailable. The independent Demo uses illustrative positions in both the service card and the investigation. Closing the viewer returns to the same review.

### Original submission required for financial decisions

In a disposable local run, increasing both billed charges and adjustments by one dollar left the payable amount unchanged. Repricing the changed copy could still reproduce that decision. The command handler now verifies the original synthetic submission independently. It checks the expected fixture or verified correction, receipt length and digest, control values, claim reference, charge, companion fields and line positions. It repeats the check before outbound 835 publication and at confirmation. Manual notes remain available for investigation.

The remittance packet drill changes both stored copies, verifies that each attempted decision fails and confirms the claim returns to the same state after the test restores the copies. The Operations drill checks corrected bad-ISA and reused-control examples. This is a local synthetic safeguard. Live exchanges still require an approved mapping and independently verified archive access.
