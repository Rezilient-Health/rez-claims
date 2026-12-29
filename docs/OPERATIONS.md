# Local operations and pilot escalation draft

This runbook covers synthetic local development. Pilot operators, retention, thresholds, access and escalation channels need approval before use with partner traffic. The Demo has independent history. Completing a Demo step cannot resolve an operational alert.

## Review history and recovery

On a local claim, open Audit trail → Export claim history as Admin, Observer or the local sandbox operator. Confirm the selected claim and download the CSV. Compare revisions, transfers, decisions and the signed return against the timeline. A note records follow-up. Only a confirmed return closes the escalation. The original hold can remain open.

The export excludes free text and raw transactions. Treat employee IDs as internal. Unverified rows lack a direct event link. Keep those gaps visible during audit. Refresh before retrying a stale selection. Stop and investigate a mismatched link. The audit log records PREPARE_REVIEW_HISTORY or PREPARE_CLAIM_HISTORY for the selected scope.

Choose **Review only** for the specialist record or **Claim history** for a single claim from receipt through recorded payment events. Claims without review activity open directly to claim history. Changing scope requires fresh confirmation. The full CSV records the action time and audit write time separately. Link each action by claim and unique action or by its explicit review event. The amount is the event amount in cents. Only rows with a ledger entry represent financial postings. A gateway acknowledgment does not prove Epic posting. Missing or conflicting audit, ledger and remittance evidence blocks this download. Investigate the discrepancy in Operations before retrying.

Run `npm run test:handoff` against the disposable database. Manifest 12 adds an independent digest of all review links in the fresh exercise. Operations → Tests shows “Review history verified” after a matching restore and restart. Manifest 13 adds **Pilot records matched**. Keep the original fingerprint separate from the dump. The recovery drill compares receipts, jobs, batches, claims, mixed-file identities, claim events, documents, ledger entries, bank dispatches, reservation groups, review actions and audit events in a consistent UTC snapshot. It checks the restored rows before replay and allows only the pending 835 publication and its exact related changes. The second restart must match the first, including generated IDs and timestamps. Earlier manifests report only the evidence they contain.

[Manifest 15](workflows/recovery.md) verifies employee sign-outs. The drill records two synthetic sign-outs and retains a separate fingerprint of the session digests, employees, roles and timestamps. It compares the restored sign-out ledger and checks the revocation lookup after migration and after each worker start. Stop on any mismatch. A snapshot cannot prove that later sign-outs survived. Before restoring access, reconcile later revocations or invalidate prior sessions and require fresh sign-in. An older manifest cannot verify this control.

[Manifest 14](workflows/recovery.md) adds a dedicated exhausted job and an outbound control sequence. Compare every dead letter and control counter before migration, after migration, after local publication and after restart. The probe allocates the next number inside a transaction and rolls it back. A missing failure, an unexpected acknowledgment or an added or changed counter blocks verification. Prior drill versions retain their original coverage. The recorded result is a local rehearsal only.

If comparison fails, keep processing stopped. Retain the original backup, fingerprint and archive. Compare the restored claim owner, status and evidence with the source and reconcile all financial effects before another attempt. Never edit a retained manifest to make the drill pass. The result covers the isolated synthetic rehearsal only.

## Read a workflow revision

As an Admin, open **Operations → Settings → Workflow diagrams**. Filter by approval status and select the workflow. Check the revision and approval record before using the diagram as a reference. **Read workflow steps** opens by default on phones. Use the selector to jump to a step or follow the named connections using touch or Enter. **Back** retraces your path, including loops. A dotted connection corresponds to a dotted line in the diagram. Changing workflows starts a new path.

The reader uses the same diagram revision as the SVG. It can show pending designs. Following a connection never updates a claim, grants permission or approves a revision.

## Managed intake recovery

Use one isolated local test root. Only inbound and outbound are exchange paths. The worker retains the original bytes in the private archive. Three additional private directories contain content-addressed milestone records with receipt ID, ordinal, configuration revision, digest and stage. They contain no source filenames, error text or claim payload. These records supplement the database audit. Never use the presence of a file as payment authority.

| Directory | Meaning | Operations response |
| --- | --- | --- |
| `work` | A comparison started or processed for a revision | Verify the database task and funding hold before proceeding. A start alone is incomplete. |
| `quarantine` | A source changed, a receipt repeated or an interchange control collided | Check the original digest and prior control. Preserve both receipts. Require a verified correction before another comparison. |
| `error` | A technical failure interrupted the worker | Restore the missing dependency and check the same receipt. A retry can coexist with a later success. |

A running worker skips quarantined assignments for the rest of that revision and keeps readiness degraded. Restart rechecks source evidence. Technical failures retry against the same receipt. A repeated milestone reuses its original file. Keep all private directories outside partner permissions. External object retention, workqueue ownership and partner acknowledgment timing remain open.

For local QA run `node scripts/acknowledgment-drill.mjs`, `node scripts/acknowledgment-restore.mjs` and `node scripts/mixed-receipt-drill.mjs` against the disposable test database. Check both 999 and 277CA independently and preserve TA1 for the envelope rejection examples. Partner responsibility and deadlines still require a written guide.

## Local readiness

1. Start Compose and build the workspace per [local development](LOCAL_DEVELOPMENT.md).
2. Run `npm run local:health`. The check reads Compose health, synthetic-only API configuration, review queue schema and response time, intake totals and database counts. It prints no file keys, claim data, URLs or identifiers.
3. Exit 0 means checks passed. Exit 1 names an unavailable check. Exit 2 flags blocked batches, failed publications, unconfirmed outbound files, rejected responses, unrecovered bank mismatches, funding waits or dead letters. Counts for running jobs and pending responses have no approved aging threshold yet. A healthy result does not establish external connectivity or prove every response is timely.
4. Inspect `docker compose --profile app ps` for an unhealthy service. The local worker writes an empty heartbeat after successful polls. Compose checks its age every five seconds against a 30-second local threshold with three retries. If a poll fails, investigate before restarting. The API and web checks test availability separately.
5. To stop polling during local investigation, run `docker compose --profile app stop worker`. Preserve volumes. After resolving a local cause, run `docker compose --profile app up -d --wait worker` and repeat the health check. Replaying unchanged bytes should preserve the original receipt. Use the [isolated test suite](LOCAL_EVIDENCE.md) to reproduce a failure without modifying the workspace history.

### Investigate payment evidence flags

The health check counts affected claims. A single claim can appear under several checks. Do not add the counts together. Open **Operations → Reports → Payment evidence** to find affected claims. Choose **Missing batch approval** or **Missing actor ID** to narrow the list. Counts reflect the selected source and receipt dates. Filtering evidence cannot change the totals or unlock a download.

Use **Check payment** for the exact claim and run. In **Finance review**, compare the approval and reservation timestamps, recorded amounts and actor ID availability with **Audit trail**. A recorded actor ID alone does not verify the approval. **View payment batch** opens the run for comparison with the original approval list. If the claim and run cannot be verified together, refresh before proceeding. Review stays required while approval, reservation or remittance evidence is disputed.

- **Batch approval list missing** means the reservation refers to a group with no matching approval list in its own run. Compare the original run, trace and group approval audit. An approval from a different run cannot substitute for that list.
- **Approval or reservation actor ID missing** means a posting lacks the recorded identity needed to verify who performed that step. Check the original approval and reservation history. Do not assign the current operator to an earlier posting.
- **Shared bank reference** means multiple claims use one bank reference. Select **Check payment** and compare the listed claim histories with the bank statement. Verify dispatch, settlement and return references before continuing. The daily report checks for overlaps across runs before applying receipt date and source filters. A filter can hide the other claim but cannot clear the hold. An accepted dispatch and settlement on the same claim may share a reference.
- **835 history** can reflect a failure to verify the underlying reservation even when an acknowledgment is recorded. Check the payment evidence before attempting another delivery.

In **Operations → Pipeline → Operational alerts**, select **Finance**. An approval audit conflict with missing posting identities names the affected step. A single alert covers both steps if both IDs are missing. Select the alert to open the payment for that claim and run. **Back to alerts** returns to the same team and page. Alerts opened from **Run tools** return to the run instead.

The alert carries only the names of the affected actions. The payment view reads current evidence. If the missing ID warning has cleared, review the updated status and audit history before proceeding. Other discrepancies can still block payment.

Keep the original history intact. Recover only from verified matching records. If they are unavailable, leave the hold in place.

Run `node scripts/local-review-smoke.mjs` after refreshing the local web app. Chromium allows only same-origin GET requests. For each missing approval or actor category present in the Finance report, the check compares every payment link with the current overview and opens one affected claim. It checks the evidence and page width at 320, 660 and 1440 pixels. For missing actor IDs it also checks every Finance alert against the report, opens the flagged postings and verifies return to the same team and page. It also requests the full payment register for each ready run flagged for missing batch approval, approval audit or bank history issues. Each request must return HTTP 409 without an attachment. The browser checks representative held registers for visible ledger rows and unavailable totals and exports. A count of zero skips navigation for that category. Use the [isolated alert drill](LOCAL_EVIDENCE.md) to exercise both cases on demand.

## Check the main review queue

For a held claim with an earlier comparison, choose **Claims reviewer** under **Filter by Team** and **Prior claim changed** under **Review reason**. Select **Review changes** to open History at the previous and current status. Choose **Reassess comparison**, inspect both submissions, select a finding and save. **Back to review queue** preserves the filters. The task clears after all changed comparisons are reassessed. The claim stays on hold until a separate resolution. If verification fails, Operations must review the original evidence.

Run `node scripts/local-refresh-smoke.mjs` against the local synthetic app to compare one queue and alert request pair, three simultaneous pairs and a final single pair. The script checks response status, schema and cache policy and prints elapsed milliseconds and counts. Aging alerts can change during this test. If the workspace includes disputed registers, it also requests two queue reads, one Finance alert page and four copies of the same blocked register concurrently for up to three runs. Every download must return HTTP 409 with no attachment.

The local API groups matching requests received within 20 milliseconds before opening a database snapshot. The role, employee, workspace and simulation session must match. Alert filters can share evidence as described below. A register and its claim audit can share the underlying batch read. The API verifies each request independently, checks access again after the read and builds each download separately. Once a read starts, later requests take a new snapshot. No response is cached.

For a queue or payment export read, a lost connection within the first five seconds permits one fresh read after rechecking access. An invalid result, a transaction timeout or a pool timeout never triggers this retry. The API logs the failure category and elapsed milliseconds without claim identifiers. Look for `review_queue_read_failed` or `payment_export_read_failed`. HTTP 503 indicates that the service could not complete the read. HTTP 409 means verification failed. If a payment export fails, keep the hold and inspect the evidence before proceeding. No write, payment or acknowledgment is retried by this path.

The home page reads the Operations overview at `/api/operations`. A successful `/healthz` response alone does not verify the queue. Check `queueClaims`, `queueRuns` and `queueMs` in the local health report. A failure at `review_queue_api_version` means the API is missing claim revisions. Verify migrations and Demo history before updating local services. Preserve the existing database and volumes.

A temporary connection or server failure shows the last recent queue with its refresh time. The queue retries automatically. Access errors, a changed role and invalid responses hide the records and dismiss the review reason. On return from a claim, the queue reads a new snapshot using the saved filters. An open review reason follows the current evidence for its claim. Run `node --test --test-timeout=45000 scripts/queue-navigation-browser.mjs` to rehearse cancellation, changed evidence and denied access in isolated browser fixtures. Claim actions still require fresh claim data and server-side checks. Demo has its own walkthrough records.

## Verify Demo history before a handoff

After building the current checkout, run `npm run demo:verify` with the local Compose app running. The command reads the synthetic API volume, replays the journal in memory and compares the full queue with the local web preview. It rereads the journal to detect concurrent updates. It does not create a missing journal, restart services or modify the volume.

A successful check reports claim and action counts, generated step counts and a SHA-256 fingerprint. Retain the fingerprint separately. Before resuming an unchanged session, run `npm run demo:verify -- <saved-sha256>` with the previous value. A fingerprint change can also reflect legitimate new actions. Check the audit trail before accepting a new baseline. The check cannot independently prove authorship or detect matching rollbacks without a trusted earlier fingerprint.

A failure exits 1 and names the failed check. For `journal_changed`, finish in-flight work and check again. For `journal_read`, check Docker access and whether a walkthrough action has ever been saved. For replay, fixture or queue mismatches, preserve the volume, confirm the running build and inspect the discrepancy before restarting. Do not replace a missing journal with an empty file.

### Rehearse Demo recovery

1. Run `npm run demo:verify` after the last walkthrough action. Keep the reported journal fingerprint.
2. Run `npm run demo:backup -- <journal-sha256>` with that fingerprint. The command verifies the running preview again and creates a private, unencrypted synthetic snapshot in the ignored `.local/demo-backups/` folder. It refuses to overwrite an existing snapshot. Store the returned **snapshot** fingerprint separately. This second fingerprint covers the journal, snapshot version and expected queue digest.
3. Run `npm run demo:restore-test -- <snapshot-sha256>` from a built checkout. This works offline. The command verifies the file, restores into a new temporary directory, compares the resulting claim histories and available decisions, and retries the last command for each claim with history to verify stale revisions are rejected. It checks that the journal stayed unchanged and removes the temporary copy. The retained snapshot stays in place.
4. If verification fails, preserve both the snapshot and its independent fingerprint. Confirm which build produced the snapshot. Changed fixtures or workflow projections can also cause a mismatch. The rehearsal never replaces the running API volume and does not restore Operations data.

Use `node --test scripts/demo-recovery.test.mjs` to exercise recovery and continuation through reviewer, Finance and 835 decisions. Use `node scripts/demo-handoff.mjs` for the desktop and phone scenario with a lost provider request response. Both use disposable synthetic data.

## Local archive verification on restart

Keep the worker stopped and pause operator actions while restoring a matching database and file snapshot. On startup the worker reads each linked local rehearsal archive, including intake rejections and partially linked runs. It checks the receipt, any parsed claim's source identifiers, the stored size and the SHA-256 of the actual bytes. The worker derives each filename from the digest. It never follows a database path. Unlinked inbox files and S3 runs are outside this check.

The event `local_archive_preflight_failed` means the worker stopped before polling, pricing or publishing. Keep the affected snapshot intact. Recover the matching originals from a verified backup, then restart the worker and check its heartbeat and pending publications. Never regenerate evidence from the claim preview or change a recorded digest to fit a file. The API runs separately and this startup check does not lock it. Confirm the receipt, payment and remittance audit history before resuming manual actions.

### Retained local outbound files

The local folder rehearsal retains published files. Startup compares each journaled document's payload digest with the recorded hash and the retained bytes. A pending document may have no file yet or an identical file from an interrupted delivery. A sent document must have a matching file and exactly one worker publication event. A pending document must have no success event. A prior success on a pending document blocks the retry before transport and again when committing the confirmation. Preserve conflicting audit history for investigation. The event `local_publication_preflight_failed` means processing stopped. Preserve the database and folders, compare their backup timestamps and restore a consistent snapshot. Do not reset the sent flag or generate a replacement payment. Run `node scripts/delivery-backlog.mjs` to reproduce the check with disposable fixtures.

This check only reads known document keys. It does not enumerate unrelated files or assume remote HTTP, SFTP or S3 destinations retain files after pickup.

## Alert routing for review

These are proposed responsibilities. No on-call assignment, notification delivery or release authority has been configured.

| Signal | Initial owner | Investigation and recovery |
| --- | --- | --- |
| Poll failed, archive mismatch or missing 999 for receipt | Engineering and exchange operator | Pause affected processing. Preserve original bytes and receipt evidence. Confirm source revision, archive checksum and prior acknowledgment history. Verify access and queue state before any replay. Live 999 aging requires the agreed partner deadline. |
| Stale lease or dead letter | Engineering | Check age, attempts, audit actions and prior effects. Use the tested lease recovery policy only after expiry. Never reset attempts, assign a fresh identity to bypass deduplication or repeat an uncertain external effect. Escalate exhausted jobs for explicit disposition. |
| Unconfirmed outbound or missing, rejected or mismatched response | Exchange operator and partner contact | Compare recorded controls and delivery status with authorized partner evidence. Do not resend on a timeout alone. A write-only bucket cannot confirm an existing object's contents. Resolve mismatches before clearing alerts. |
| Duplicate evidence mismatch | Operations | Compare both archived 837 submissions and intake acknowledgments with the recorded separate encounter decision. Pause release and investigate any missing or changed evidence. Refresh the claim, register and affected report after authorized recovery. A missing comparison cannot be cleared by approving the payment. |
| Patient link mismatch | Operations | Compare the original 837 receipt, individual token, submitted payer and patient registry entry. Keep approval and payment paused. A missing link can block history even from a different claim for that patient. A misassigned encounter can block both records. Check the entire history, including earlier pages. Never infer a patient from shared subscriber coverage. Escalate source discrepancies for authorized correction. Refresh and confirm the warning clears before resuming. |
| Follow-up history unavailable | Admin | Open the mixed-file hold on the original receipt. Compare each specialist request and response with its audit event, actor, service dates and revision. Preserve the hold and arrange verified recovery with Engineering. Never create a substitute response. Recheck the restored history before resuming. Other claims continue independently. |
| Aging claim or unresolved eligibility | Claims reviewer or current specialist | Review dated roster evidence, source version, duplicates and holds. Escalate missing inputs to the roster or contract owner. Disposition requires an authorized reviewer. |
| Funding shortfall or repeated payment request | Finance | Hold the whole run. Verify employer and payee scope, existing reservations and the authorized balance. Recheck after replenishment with a distinct approver. Do not partially release. |
| Reconciliation break or return | Finance and engineering | Compare bank confirmation, unique payment trace, settled amount and 835 total. Preserve ledger history. A technical acknowledgment cannot establish bank settlement. Escalate discrepancies for approved correction. |

Local health checks cover worker polls, readiness and journal counts. Operations also displays claim, exchange and payment alerts from synthetic runs. Live alert thresholds, scheduler, notification routing, authenticated corrections and runbook drills remain pending. Record times, opaque incident references and resolution evidence in approved systems. Keep patient and claim data out of logs and chat.

## Before partner testing

Follow [S3 readiness](S3_READINESS.md), [open decisions](DECISIONS.md) and [the 14-case inventory](LOCAL_EVIDENCE.md). Richard and infrastructure must confirm exact test resources and permissions. Confirm guides, test IDs and sample approval before exchanging files. Human sign-offs remain required for security, retention, fee schedules, balancing, denials, funds release, WakeMed acceptance and go-live.

### S3 demo recovery

See [the host worker recovery procedure](S3_READINESS.md#recovery-and-safety-limits). An offline demo worker leaves prior results readable. Check the run heartbeat if an action is waiting for S3. The local health check covers the Compose services, not the host worker. Response verification failures are counted separately and trigger review.

### Local claims recovery

The health summary includes blocked rehearsal batches, publication failures, claims on hold and pending synthetic responses. A blocked batch or publication failure sets exit code 2. A healthy heartbeat only establishes that the polling loop can run.

If a rehearsal input differs from the generated fixture, the worker stops that batch and records a failure. Preserve the input and archive. Check storage and permissions, then select **Retry run** after resolving the cause. A conflicting local output stays untouched. The same document ID retries until its expected bytes can be verified. An exhausted pricing lease creates a dead letter and a visible hold. Do not reset the attempt count. Other claims can still reach review.

Use [Local claims](LOCAL_RUNS.md) to find the affected run. Health counts include earlier pages. Check **Awaiting funds** for unresolved reservations, **Initiated** for bank discrepancies and **Rejected** for negative responses. A pending approval remains unconsumed until a successful reservation. Pending approvals, pending acknowledgments and normal review holds are informational until aging criteria are supplied. Correct the simulated funding or confirmation through the UI. A rejected response has no reset action. Preserve its history for disposition.

Choose **Open worklist · All runs** in Local claims to find stopped batches, publication failures, holds, approvals, payments and responses. Filter by issue and age since intake. These filters are investigative aids and do not define an SLA. One row can carry multiple flags. Opening a row selects the exact run and claim. The list refreshes every ten seconds while open.

## Test thresholds and alert ownership

Expand **Operational alerts** on the [Operations overview](http://127.0.0.1:4311/operations) or under Local claims to change the three limits for the current browser. The feed refreshes every 15 seconds. The CLI accepts the same limits through environment variables. Values are whole minutes from 1 through 999999. The synthetic defaults are 1440 minutes for reviews, 60 for delivery, reply and reconciliation, and 5 for overdue jobs and S3 demo inactivity. These are test settings only.

```sh
CLAIMS_REVIEW_MINUTES=30 CLAIMS_RESPONSE_MINUTES=15 CLAIMS_WORKER_MINUTES=2 npm run local:health
```

**Delivery overdue** lists the pending document types together for each claim. For TA1 or the 999 and 277CA, aging begins at claim receipt. Check each listed response against the original file and publication history. A missing or conflicting required acknowledgment can trigger **Acknowledgment mismatch** even without a pending document. For an 835, aging begins at the configured initiation or settlement event. Later settlement cannot restart an initiation clock. The time displayed is the oldest overdue trigger. Verify the existing document and destination, then confirm the alert clears after the worker records publication. Never create a second document to clear the alert.

Review age follows the initial claim event. If it is missing, the alert clock falls back to run start. Queue aging marks that estimate for audit. Overdue reviews belong to the assigned review team even while Operations verifies a separate acknowledgment. The ordinary queue includes both tasks. The overdue filter counts only the review owner. For a sent 835 without a matched reply, **Response overdue** measures time since publication. When the synthetic HTTP or SFTP exchange archives a verified reply, the worklist switches from **Response pending** to **Confirm 835 reply**. The missing-response alert clears. **835 confirmation overdue** uses the same configured response limit with a new clock starting at receipt. Operations compares the archived result to the sent document, then a signed administrator records the response. Missing or disputed evidence routes to **Remittance mismatch**. No repeat delivery or payout is needed for a pending confirmation. The worklist age filter continues to measure time since claim intake. Reconciliation age starts at the later of acceptance and settlement. A stopped S3 worker alerts only when work is waiting. Deliberate idle runs remain readable. A stopped run, failed publication or reply, negative response, bank mismatch, dead letter or funding wait triggers review immediately. CLI exit 2 includes overdue items. No external notification is sent.

Choose **Suggested team** to filter all matching alerts before pagination. Reviewer handles overdue reviews until escalation. An open escalation follows the responsible Benefits or Pricing team through transfers. A note leaves the alert with that team. Returning the claim to review restores the Reviewer alert. The original receipt clock continues throughout. Benefits also handles roster checks and Pricing handles rate checks. An exhausted pricing job keeps its immediate Engineering alert and every earlier intake hold. A worker that loses its lease leaves the replacement job alone and continues the batch. Confirm recovery before a linked replay. A possible duplicate still needs its own review after successful pricing. When the resulting technical hold ages, Operations gets the overdue review and can inspect the [linked recovery workflow](OPERATIONS_WORKSPACE.md). Finance reviews reservations, funding, settlement, returns and reconciliation. Engineering investigates stalled jobs and runs. Operations checks exchange documents and import versions. Each row suggests the next check. The timestamp is the supporting event time, which can precede discovery of a mismatch. Open the row for claim or run evidence. In Local claims, use **Alert scope** to narrow the list to a single run. These suggestions do not assign cases, grant access or send notifications.

Simultaneous team requests can share one database snapshot when the session, workspace, thresholds, run and page match. Each request still checks access. Later refreshes read new evidence. On a quiet local workspace, `node scripts/local-review-smoke.mjs` compares three rounds of concurrent team totals with the full count using a one-minute review threshold for those requests only. If totals change, check for new activity or a threshold crossing before investigating routing.

### Reprocessing paused

A new local replay saves the original claim, batch, receipt and SHA-256, scenario, both reference versions, audit event, timestamp and operator ID when available. PostgreSQL records this evidence in the start transaction and rejects changes or deletion. The worker compares it with the current records before intake. Operations suppresses claim links when those records disagree. The run ID still opens its audit history.

For a completed run, open **Operational alerts** and filter by **Operations**. **Replay evidence conflict** appears once per affected run and shows when the replay started. Check the listed differences in the source, receipt, reference versions, start event or operator. Authorized users can open **Review run audit**. The alert clears when the original evidence agrees again. Earlier runs without independent evidence stay unverified.

Older replay runs retain their claims and audit entries. They have no independent snapshot of the source at the time of the request, so their comparisons are unavailable. Do not backfill historical evidence from the current link. The database migration must precede the updated API and worker. This check protects local consistency and cannot authenticate an externally supplied backup.

In **Replay comparison**, choose **Inspect stopped run**. If the replay check failed, use **Review run audit** to search by run ID even when intake has not created any replacement receipts. Compare the original exception, the replay start and the intended reference version with the retained records. Confirm there is exactly one start from the local operator. An individually attributed start must belong to an administrator. Legacy sandbox starts can have no individual attribution.

Keep the run paused when records conflict or the original no longer qualifies. Preserve the original and recover the matching evidence in isolation. Do not construct a missing event or launch another replay as a workaround. Once the evidence is verified, an administrator can retry the same run. The worker checks it again before preparing any files. Repeating an identical start with the same run ID is idempotent. A new run ID requests a separate rehearsal.

## Isolated drills

With the local Compose database running, build the current workspace before using these commands. The scripts connect to the local test stack on loopback port 54329, create UUID-named drill databases and temporary file trees, and remove just those resources in cleanup. They do not restore over the working database. On interruption inspect the generated drill databases before cleanup.

- `node scripts/alert-browser.mjs` checks both 835 triggers, delayed intake acknowledgments, publication recovery, specialist transfers, mobile navigation and Finance evidence holds.
- `node scripts/pricing-job-browser.mjs` checks stale worker recovery, an exhausted job after restart, separate Engineering and Operations alerts, and a linked local replay.

- `node scripts/operations-drill.mjs` changes an employer assignment while a service decision waits on a database write. Twelve overlapping reads across two employers must show only their own committed history. The delayed action and its paired audit must roll back together. The mixed receipt browser drill also compares concurrent role views of the same submission.
- `npm run test:load -- 15` exercises 210 submissions. The argument selects 1–100 batches of 14. Each batch includes four competing commands for each of approval, reservation, initiation and settlement. Look for zero dead letters and one remittance per batch.
- `npm run test:restore` stops its generated workload after settlement, dumps PostgreSQL to memory and restores into a second database. It compares the corresponding file hashes and deliberately changes one fee entry, then one roster hash in the disposable restore. Each fault must flag 11 claims and prevent reservation and 835 publication without consuming an approval. The test restores each original value, verifies cleared alerts and unchanged claim records, then replays the confirmation and confirms exactly one 835 publishes. It does not create a retained backup of the shared environment.
- The restore suite includes `node scripts/replay-restore.mjs`. It restores a corrected envelope and a pending pricing exception. It checks that original records and archived bytes survive, that the same audit event links only the corresponding claims, and that missing or duplicate starts, wrong employee IDs or roles, changed receipt hashes, detached or substituted source claims and changed reference versions stop file preparation. The test changes only the disposable restore.
- The restore suite also runs `node scripts/dispatch-restore.mjs`. A separate loopback bank accepts a simulated $125 instruction while the claims service loses its reply. After restore, the reviewer cannot trigger a bank lookup. Finance can check the existing authorization. A missing result keeps funds reserved. Two simultaneous checks must produce one initiation, and settlement requires a confirmed bank record. The drill verifies one bank submission, one published 835 with a matching file hash and one reconciliation under each timing option.
- `node scripts/reference-drill.mjs` tests isolated proposal import, conflict handling and repricing with a new version.

Production retention, encryption, backup scheduling, alert routing, recovery time and recovery point targets require operational sign-off.

### Approval and reservation checks

In Operations → Payments select the run. **Ready for reservation** means a reviewer approved the claim and Finance has yet to reserve funds. **Waiting for funds** leaves the same approval pending. **Reservation matched** means one reservation agrees with the reviewed total and the approval was consumed. Check settlement and return status separately.

From [Finance alerts](http://127.0.0.1:4311/operations?alerts=0&alertTeam=Finance), open the claim and select **Review reservation details**. **Batch approval missing** means at least one reservation trace has no original approval list for that run. A missing list can occur on older runs or when an unrelated trace was recorded. **Reservation mismatch** flags a conflict involving a saved approval, the payment events or the audit record. In either case, keep the payment paused. Do not recreate the original approval from current claim totals. Ask Finance for the original evidence.

If the page flags approval or reservation evidence for review, open the claim history and compare approval, reservation and pricing evidence. Escalate discrepancies to Finance and engineering. Preserve the audit trail. Retrying with a different amount or generating a new payment can duplicate the obligation.

The local result outbox uses the unique APPROVE event and its consumed_at timestamp. The reservation transaction checks the pinned price, the approval and available funds before consuming that event. Rejected batches roll back together. No background worker initiates payment. Legacy local approvals may have a null recorded amount and still require fresh pricing validation.

### Find where a run stopped

Open the stopped run from the worklist. The detail page shows the number of linked submissions, the last failed step and a suggested check. The stage describes where processing stopped. It does not establish the root cause. Historical failures may have only the general message.

| Step | Check before retry |
| --- | --- |
| Input preparation, listing or reading | Confirm the generated fixture is unchanged and the worker can read its folder. |
| Archive write, verification or read | Check storage capacity, access and copy integrity. Preserve both copies if they differ. |
| Receipt storage | Check database availability after the archive was verified. |
| Claim linking | Check worker and database health. Partial runs retain committed receipt IDs. |
| Pricing | Check the pinned proposal, eligibility snapshot and pricing jobs. |
| Test exchange | Review transfer evidence and verified object versions. |

An administrator can retry the same run once the issue is corrected. The synthetic sandbox also permits retries. The active warning clears on retry. The STOPPED_AT_ event remains in the audit history. Only fixed stage names are stored. Check for another failure and confirm the expected count before continuing review.

Run `npm run test:restore` to rehearse both database restore and a worker interruption after two submissions. The second exercise introduces a temporary database constraint inside a new disposable database. It checks that a reviewer cannot retry, then verifies the administrator retry and unchanged original links.

### Restore with a payment exception

The third restore exercise captures a two-claim reservation with one deliberately detached trace, plus an independent settled claim. The restored worker must leave both affected 835s unpublished, report both claims under **Reservation mismatch** and continue the independent delivery. A restart must preserve the failure and avoid duplicate audit records. The test then reverses its own injected fault in the temporary database and checks all three original document IDs, file hashes and payment postings.

Outside this drill, preserve the approval, trace, bank records and original bytes. Ask Finance and engineering to investigate. Do not rewrite event history or issue a replacement payment. Preflight checks run before publishing, and the database verifies the 835 again before recording delivery. If evidence changes between those steps, a file may already exist. Compare its digest and partner receipt before retrying.

### Local outbound backlog

Each local worker poll reads up to 100 new documents and eight retries from one database snapshot. New files go first. Repeated failures move to the back of the retry queue, including across restarts. The first failure timestamp and its audit event remain stable until delivery succeeds. These page sizes are local tuning choices. S3 demo failures still require an explicit retry.

Run `node --throw-deprecation scripts/delivery-backlog.mjs` with the built workspace and local PostgreSQL. A simulated outage checks rotation and fresh work during recovery. A separate disposable run checks that a database snapshot behind the filesystem catches up across multiple pages without replacing existing files.

### Archive failures after startup

Immediately before each local acknowledgment or 835 publication, the worker verifies the original archived input again. If the linked file is missing, altered or inconsistent with the receipt, the response stays pending. Other claims can continue. **Pickup failed** can indicate an archive problem as well as an unavailable delivery destination. Check the receipt and backup before investigating the destination. The worker retries the existing document ID after recovery. Do not manually resend a second copy.

### Synthetic intake acknowledgments

A bad interchange or reused interchange control produces a TA1. Other synthetic submissions receive a 999 for syntax and a 277CA for the claim outcome. For example, an exact duplicate passes the syntax check and receives a rejected claim acknowledgment. A possible duplicate enters review. Neither response authorizes payment.

The worker checks the receipt, initial intake event and complete response set before delivery and again before confirming publication. A mismatch holds the affected pending responses. Check the original receipt and intake history, preserve conflicting records and recover matching evidence before retrying. Run `node scripts/acknowledgment-drill.mjs` to test these cases locally. These files are synthetic JSON. Licensed transaction maps and partner acceptance are still required.

A published acknowledgment also needs a matching payload digest, a sent timestamp and a single worker success event for that exchange. The service verifies this evidence before approval, simulated payment actions and 835 publication. Even if every visible response says sent, a missing member of the required pair blocks the decision. When the reviewer sees **The intake acknowledgments could not be verified**, ask Operations to compare the original 837 receipt, both responses and the publication history. Recovery does not approve or pay the claim.

### Closed 835 alerts after recovery

Run `node scripts/remittance-conflict-browser.mjs --restore` on the disposable local stack. This separate exercise covers the signed Operations response and Finance reconciliation follow-ups. It does not change the versioned recovery manifest or authorize deployment.

1. Stop writers. Preserve the service journal fingerprint, original calendar revision, 835, matching response, settlement and reconciliation records together. Restore to an isolated target with external delivery disabled.
2. With fresh grants, Operations verifies the original acceptance and Finance verifies the match. Compare both signed decisions and timestamps. A missing reconciliation audit blocks Finance. Missing acceptance evidence blocks both. Keep the affected workflow stopped until the evidence is recovered.
3. Confirm repeat closure is refused. Check the file inventory and pending deliveries before restart, after polling and after shutdown. Preserve the source and discard a failed copy. Never resend a payment or 835 to repair a missing audit record.
4. Record the tested builds, evidence checks and discrepancies separately. For rollback, require identical service history after every poll and shutdown on each build. Escalate unexpected changes to Engineering before retrying.

### Missing 835 after recovery

If Operations shows **835 response · Verification required**, preserve the original files and journal. Compare the payment event with the run's 835 timing. An initiated transfer requires a document when timing is initiation. Settlement requires one under either setting. A missing document can trigger this warning even when the remittance status and publication history are also absent. Verify the archive and restore the corresponding records together before resuming. Do not create a replacement payout or infer gateway acceptance from settlement.

Open **Review 835 evidence** on the claim. Finance compares missing approval and reservation identities with the original posting audit. Operations checks any missing 999 acceptance against the archived reply, timestamp and acceptance event. A claim can appear under both teams in the Review queue. Clearing one finding can expose another. A recorded event alone does not verify the full reply. Keep the original payment and 835 intact.

Run `node scripts/remittance-conflict-browser.mjs` against the isolated browser test database to exercise separate and simultaneous gaps, team filters, mobile review and restoration of the generated evidence.

A reconciled claim with disputed response history blocks the registered report for the run, even outside the selected period or after a bank return. A pending or rejected reply still needs follow-up and does not erase a recorded settlement.

### Employer history needs verification

When a local group revision, membership link or corresponding audit record fails verification, the employer directory and setup writes stop. Registered reports and their CSV downloads also stop, even for filtered periods. The whole directory is checked because a missing or reassigned member can affect attribution across employers. Claim review remains available. Roles that normally receive coverage labels see **Coverage needs verification** until the evidence is recovered.

Preserve the database and compare the original group history, revisions, dated route coverage and audit events with the retained backup. Restore the matching evidence together. Recheck the directory, coverage labels and report before using an export. Do not infer ineligibility or create replacement enrollments to clear the warning.

The local check validates structure and audit linkage. The current audit record does not contain a signed copy of the payload. A coordinated rewrite that leaves valid relationships, or loss of both a final revision and all its audit evidence, requires an independent backup or manifest to detect.

### Recovery across database time zones

Application PostgreSQL sessions use UTC, including on a host with a regional default time zone. This affects new sessions only. If work is missing from an age-filtered queue after a restore, compare database time with original event timestamps and the retained evidence before retrying. Do not adjust stored timestamps by a fixed offset. Earlier records require separate verification.

The default `npm run test:restore` uses the Compose PostgreSQL service. With local PostgreSQL 16 tools on the path, `CLAIMS_RESTORE_LOCAL_PORT` can point the drill at a disposable loopback cluster with the same synthetic test credentials. The drill creates randomly named databases, sets the first source database to the America/Denver time zone and verifies event visibility after restore. It never changes the cluster default.

The drill retains a separate SHA-256 digest of the quiescent synthetic membership directory, claim-to-person links, dated revisions and audit metadata in memory. It compares this evidence before starting the restored worker. A real deployment would need an independently protected manifest and an approved recovery procedure. No production backup service or automatic validation of arbitrary restores is enabled.

### Verify a synthetic recovery handoff

Start local PostgreSQL and build the workspace. Run `npm run recovery:prepare` from the repository root. It generates a fresh 14-submission drill, a two-year enrollment transfer and three additional synthetic family files in a disposable database. It never copies the running preview. The command retains a PostgreSQL dump and exchange files under `.local/recovery/<id>/` and a separate manifest under `.local/recovery-manifests/`. Both locations are ignored by Git.

Keep the printed `npm run recovery:verify -- <fingerprint>` command separately from those files. Run it from the same checkout in a fresh shell using the same PostgreSQL major version. The verifier checks the manifest against the retained SHA-256 fingerprint, validates the dump and every archived file, then restores a temporary copy. It verifies enrollment links and the original worker archive checks before closing the copy. Repeating verification leaves the saved backup intact.

Only verify locally generated synthetic handoffs whose original fingerprint you retained. A fingerprint supplied alongside an unknown dump cannot establish its origin. This is a local consistency exercise with no signing authority, retention service or production restore permissions. For a failed check preserve both directories, check the local PostgreSQL service and compare with the original retained command. Never generate a replacement fingerprint to bypass a mismatch.

Version 2 handoffs also stage one simulated $125 settlement with the 835 waiting for publication. Verification checks the original register, pending document ID and payload digest before starting work in the temporary copy. It runs the worker, closes it, starts a new worker and checks again. Both passes must show one settlement, one 835 file and one publication audit entry. No claim, ledger or payment in the running preview is changed. Version 1 handoffs retain their original archive and membership checks only.

Version 3 adds 12 indexed claims in three mixed files plus a duplicate delivery of the first file. The subscriber has one claim. The dependent has eleven claims across two history pages. Both share subscriber coverage. The backup records a digest of their original and duplicate receipt views and their separate histories. The verifier compares those views before resuming the pending 835 and after each worker pass. It checks all 12 identity links and confirms that the indexed encounters have no adjudication jobs. No family details appear in the status summary.

Version 4 adds an open Pricing escalation on a separate held claim. A synthetic reviewer confirms the referral and a specialist confirms a note. The verifier checks the team, hold, unpaid state, source 837 digest, roster, schedule and review history before resuming work and after both worker passes. It compares the persisted actions and audit records with the separately retained fingerprint. Version 4 and later show **Open escalation verified**. This result covers the generated example only.

Version 5 adds four simulated bank instructions. One awaits confirmation, one awaits settlement and two were rejected. Finance has reviewed one of the rejections. The verifier checks each claim before starting the restored worker and after both passes. It compares the original reservations, references, authorization times, claim events and employee audit records against a separate digest. All four claims must remain unpaid and have no 835. **Bank instructions verified** applies only to these synthetic records. If the check fails, retain the original handoff and compare its evidence in isolation before any further action. Do not resubmit a payout to recover a missing response.

Version 6 adds a provider mismatch assigned to Benefits. A specialist records an assisted finding and a manual follow-up. The claim moves to Pricing and back to Benefits. The verifier checks all five actions, the original 837, roster and schedule references, the audit records and the unpaid hold. In the disposable restore it tries to repeat the finding at the current claim version. Pricing must be denied because Benefits owns the escalation. Benefits must be blocked from repeating the existing finding. The verifier compares history before and after both attempts, then repeats the checks after each worker pass. **Specialist follow-up verified** appears for successful drills from version 6 onward.

Version 7 adds a signed comparison between a held possible duplicate and its earlier submission. The verifier looks up both claim IDs, checks that they return the same audit event and compares the reviewer finding, employee attribution, original evidence and saved claim pair against the retained fingerprint. It checks that the pair stays out of the picker and the duplicate remains unpaid and on hold before resuming the 835 and after each worker pass. **Prior claim comparison verified** appears only after these checks pass. Earlier versions make no claim about this evidence.

Version 8 records a reviewer finding before the earlier claim is paid and a linked reassessment after simulated settlement. The verifier checks both signed events from each claim, their employee attribution and the link between revisions before and after each worker pass. The held duplicate must remain unpaid. The recovery panel shows **Original finding and reassessment verified from both claims** for a successful version 8 or later drill.

Version 9 also verifies a corrected 835 and its historical service review. The synthetic rehearsal temporarily changes one service amount before publication, records an Operations finding and restores the original amount. It retains a separate fingerprint of the finding and audit attribution. Verification compares the restored history before resuming delivery and after each worker pass. Keep the manifest and its original fingerprint separately from the dump. If the check fails, preserve the original artifacts and investigate the missing evidence before resuming. Earlier versions cannot verify paired loss of this review and audit event.

Version 11 additionally compares an independent digest of the local payee history and its employee audit records before and after worker restart. A missing or changed version blocks verification. A version 10 result cannot verify enrollment.

The isolated Finance drill in `node scripts/operations-drill.mjs` prepares a dated enrollment against an approved synthetic directory row. A different Finance employee must confirm that revision. A new pending record invalidates the earlier funding comparison. A revoked revision cannot be reapproved or reused. Look up the current record again before comparing funding. A successful comparison does not reserve funds. The directory and scoped employees are supplied by the test host only. No account instructions, live directory or payment authorization are included.

Version 10 includes an open service transfer and its independent clock and employee audit fingerprint. Check the manifest before restarting and after each worker pass. Historical versions continue to verify only their declared evidence. Version 9 can verify 835 service review but has no queue ownership evidence.

If review evidence differs, preserve both copies and inspect the original hold, referral, specialist notes and transfer history in the isolated database. Keep the claim on hold. Never recreate a note, reassign the claim or release a payment to make the check pass.

If the check fails, keep the original handoff intact. Verify the retained fingerprint and matching application version, including the generated fixture definitions. Review the family index and archive in an isolated copy. Never repair a restore by creating replacement patients or assigning a subscriber's identity to a dependent.

### Recovery status in Operations

In the local sandbox, **Operations → Tests → Recovery drill** shows the last recorded verification time and outcome independently of the selected scenario run. **Refresh result** reads the summary again. It cannot start a restore. A failure replaces the previous success. A missing record shows an empty state, and an unreadable record shows a warning. The time matters if a process was interrupted before it could save a new result.

The verification command atomically replaces `.local/recovery-status/latest.json` containing only the outcome, completion time and successful drill version. The local API gets a read-only mount of that status directory. It has no mount for the retained backup or manifest. This summary is an unsigned local observation and does not constitute partner acceptance, independent verification of an external backup or funding approval.

On the Operations overview, **Back to alerts** restores the team filter and page after claim review. Refreshing the overview keeps both values. The same page can show different claims as alerts resolve. Close the panel to clear the alert parameters from the URL.

### Verify a bank reference across runs

In **Operations → Payments**, search by the full reference. An accepted bank instruction can appear before settlement. A rejected instruction also retains its reference. If the search shows **Missing local authorization**, use **Open original claim and history** to inspect the hold. This bank reference is investigation evidence and carries no settlement credit. Only the owning claim can post a settlement against an accepted instruction, after Finance verifies the bank confirmation. A return must use a separate reference.

An imported statement row marked **Authorization on hold** cannot be posted. Select **Inspect bank hold** to find the affected claim across runs. Other statement rows are checked independently.

If the same reference appears on multiple claims, pause both and compare the original bank records. An uncertain instruction stays reserved. Use **Check bank confirmation** to look up that instruction without submitting it again. Reusing a reference for a different settlement, mismatch or return is blocked even across runs.

Run `node scripts/dispatch-references.mjs` with the local lab database available to test these cases in an isolated database. The drill checks both sides of a restored conflict and waits for two transactions to contend for the same reference before releasing them.

### Test bank confirmation and rejection

In the signed loopback rehearsal, open **Finance** alerts and review the affected claim.

- **Bank instruction found without local authorization** means the test bank returned a matching claim and amount during the preflight check, but the local record has no authorization. This can happen when a restore predates the bank instruction. The claim stays reserved and is listed under **Bank history conflict** for Finance. Compare the bank reference in the claim audit with the original authorization and statement. No new instruction or 835 is created. A retry cannot clear the hold. Resolution requires independent evidence and an approved recovery procedure.
- **Bank confirmation pending** means authorization was recorded but the result is uncertain. Keep the funds reserved. **Check bank confirmation** requests a lookup only. It cannot create a new bank instruction. If the lookup stays empty, preserve the reference and escalate to Finance.
- **Bank payout rejected** keeps the reservation open for investigation. Compare the bank reference, rejection time and reserved amount with the original instruction in the audit trail. In **Claim actions**, a signed Finance reviewer can select **Record payout review** and confirm the comparison. The task changes to **Keep rejected payout on hold**. The review is recorded once against the rejected reference. The reservation stays in place pending an approved disposition. This step cannot retry a payout, release funds or generate an 835.
- After acceptance, use **Verify and record settlement**. This checks the original reference and amount with the bank. Acknowledgment of an 835 does not settle the payment. For a bank return, enter the bank’s return ID in Operations → Payments and verify the result.

In **Review queue → Payment**, filter by Finance. **Check bank confirmation** opens the existing instruction for lookup. **Review rejected payout** keeps the reservation visible. The same two filters are available in the Local Claims worklist. Neither case belongs in the new payout queue. Open **Audit trail** to compare the recorded authorization and rejection. Missing, duplicate or incorrectly attributed evidence routes the claim to bank history verification.

These statuses also appear as exceptions in the payment register while unresolved. The role-only sandbox continues to offer simulated settlements for claims without a connected bank instruction.

### Interrupted intake acknowledgments

A pending 999 or 277CA keeps approval on hold. If Operations shows **Acknowledgment mismatch**, inspect both responses for that receipt. A conflicting worker audit, delivery channel or digest on either response blocks publication of its counterpart. Preserve the files and compare the records with the trusted backup before restarting. Never clear a sent flag or fabricate a publication event to force a retry. After recovery, confirm one publication per document and the original receipt link before continuing review.

## Finance reporting and posting checks

In Operations → Reports, use the receipt dates and exchange source to select the population. Payment follow-up groups approved claims by outstanding action once each. Open Exception reasons for funding, ledger, bank, service or 835 failures. A returned claim with a rejected 835 appears under both reasons and counts once in the exception total. Resolve evidence conflicts before relying on reported totals. A bank return restores the amount outstanding. The review aging threshold applies only to claim review.

The local daily feed lacks independent Epic evidence. Finance sees **Evidence required** even after 835 acknowledgment. The separate internal `postingPosition` comparison requires a current, authorized Finance selection from one employee and one local run. It uses the local fixture assumption of no member liability, so its allowance equals the approved amount. It derives the adjustment from billed less allowed and compares independent posting at the service level.

A missing or unmatched line suppresses the aggregate posted balance and directional differences. In Finance service follow-up, expand **Compare payment and service lines**. Payments above and below allowance and adjustments above and below the 835 are totaled separately. Two opposite one-dollar differences still require review even when the net is zero. These amounts include reversals and do not authorize a second payment. An explicit zero remains measurable. Compare the bank outstanding amount with allowed less posted separately. A one-cent posting difference or an adjustment mismatch requires investigation even when the payment has settled. See the [posting workflow](workflows/posting.md). R09 and R11 remain open for actual posting sources, adjustment authority, mappings and sign-off. No live posting feed or new export is enabled.

## Reconstruct a staged correction

A Finance employee in the authorized schedule workspace opens the staged dispute under Reference data → Schedule review and selects **Download correction audit**. This requires a test policy permitting correction staging. Preserve a separate review export for independent specialist activity and the payment audit for settlement and recovery. The correction CSV covers one dispute and its linked remittances only.

1. Check receipt, ordinal and archive digest against the retained 837. Match the task revision, policy digest and schedule for each event.
2. Follow sequence order through dispute opening, proposal and independent authorization. Match the proposal and authorization to different employee IDs. Amounts are cents. Repeated decision amounts describe one dispute and must never be summed.
3. The three final rows describe one staging event. Compare the original, reversal and replacement document digests with the retained documents. Original plus reversal must equal zero. Compare the replacement against the independently authorized allowance.
4. Export preparation is audited separately from successful delivery to the browser. Recheck access after interruptions. Staging does not release funds or deliver the correction. Confirm bank settlement, delivery and posting independently.

### Service ownership pilot · RP-1804

The internal test host supplies a synthetic employer case, immutable source timestamp, calendar revision and an employee session resolver to `createServiceDesk`. No production target or automatic notification is configured. The browser's alert filters cannot assign work or change deadlines. Use `node scripts/operations-drill.mjs` with the disposable local PostgreSQL service for a concurrent handoff rehearsal.

Configure distinct primary and backup teams for Reviewer, Benefits, Pricing, Operations, Engineering, Finance, failed files, payment discrepancies and external follow-ups. The test host explicitly grants Operations or Engineering to an internal admin for this service only. Other teams require their matching employee role. Use ordered UTC working intervals converted from the approved calendar, excluding closures. Supply the deadline, advance reminder in working minutes and whether external waits suspend time. Missing future shifts require calendar review. Each initial decision pins the case and full policy. Replacing either under the same key fails.

The assigned employee acknowledges, records any external wait and resumes against a dated response reference. Transfer requests acknowledgment from the backup with elapsed time intact. A pending wait blocks closure. The reminder identifies the primary and overdue work identifies the backup. Closing records a service outcome only. Verify the underlying file, claim or settlement independently. Service targets, staffing authority, holiday coverage, approved evidence sources, delivery contacts and escalation procedures remain open.

### Monitor recovery · RP-1755

The pilot host can pass each validated Operations alert through `monitorAlert`. Missing feeds, overdue deliveries, failed pickups and failed responses use the failed file queue. Overdue responses and 835 confirmations use external follow-up. Finance alerts use payment discrepancy. Other alerts follow the verified team, including the current specialist on overdue reviews. The named queue selects a policy. Its primary owner may differ from the source team. Backup access requires the same employer grant and an explicit transfer before action. Posting evidence remains Finance-only.

For expected deliveries, call `monitorFeeds(employer, manifest, received, now)` inside the authorized monitor read. Use a single consistent snapshot of that employer’s expected sources, UTC due times and receipt assignments. Include assignments outside the visible date range and for other sources. The single-slot helper `missedFeed` needs the same complete receipt history. A partial query cannot detect reuse outside its input. Stop the read if the source cannot attest to completeness. Keep live calendars disabled until delivery scope is agreed.

The same receipt UUID cannot satisfy multiple sources or due times within one employer. An unverified assignment also blocks reuse. Equal file hashes alone do not prove two deliveries share a receipt. Compare the original files and manifest, correct the assignment in the source of record and refresh. Retain prior records. A stale confirmation fails and a conflicting closed case raises `RECOVERY_DISPUTED`. Follow the [queue workflow](workflows/service-clock.md) before closing with fresh evidence. The panel shows a short evidence reference and withholds raw receipt identifiers.

A trusted host may supply a complete calendar, UTC shifts, target minutes, reminder and wait policy per queue in `queueClocks`. Otherwise the employer calendar applies. A transfer keeps the originating queue clock. A policy change needs a separate revision. Existing signed cases retain their original policy. Confirm the wait behavior shown before saving.

For local publication failures the host pins the employer, batch, claim and first worker failure event for the affected response set. Pass that scope to `deliveryRecovery` on every monitor read, including after restart. Use this retained observation in place of the transient pickup alert. Keep intake responses and the 835 separate. The worker retries delivery independently. After publication, refresh and confirm closure only after the expected documents, digests and unique publication records agree. An 835 additionally requires remittance, bank and ledger evidence. Publication does not establish partner receipt, acceptance or Epic posting. Never resend a document from service follow-up.

For funding and pricing incidents, use `incidentRecovery` on the local store in place of a transient alert. The pilot host must bind the authorized employer, batch and claim, retain the failure identifier across restarts and recheck that assignment on every read and decision. The browser cannot choose a different case or replay. An unavailable or disputed source blocks closure. A different employee, including one with the same role, needs a separately bound session.

- **Funding wait** uses the original shortfall event ID. A deposit leaves the alert open. Finance checks the approval, independent reservation and matching ledger entry before confirming closure. A changed recovery status requires a fresh review. Closing does not submit a payout.
- **Dead letter** uses the original job ID. Engineering checks the exhausted attempts. Operations runs a separate linked replay. Supply that batch ID as `replay` after processing completes. The monitor verifies the same source claim, its new receipt and the completed pricing audit. The original hold remains. Claims review and financial decisions remain separate from technical closure.

Run `node scripts/batch-shortfall.mjs`, `node scripts/pricing-job-browser.mjs` and `node scripts/service-monitor-browser.mjs` against a built workspace to verify signed closure and identity checks with synthetic pilot grants. Production monitoring remains disabled until the responsible teams approve source bindings, grant configuration and recovery criteria.

Refresh after a source change. The signed action records a digest of the displayed alert source. A change in team, evidence or recovery status during confirmation blocks the action. Keep prior observations for a signed case, including verified resolution when the source clears. A missing alert on a paginated feed cannot close work. The host must reconcile ownership changes with the recorded case before rebinding. No production calendar, automatic assignment, external notification or payment authority is enabled.

With a managed service grant, Operations → Pipeline → Service follow-up groups assignments under **Your team**, **Backup only** and **Closed**. A backup follows up with the primary team when overdue. It can act only after a confirmed transfer. The receiving team must acknowledge before waiting, resuming or closing. An untouched alert that recovers disappears and rejects stale actions. An alert with history stays visible for review and closure. Open an assignment and compare its receipt or run reference, elapsed deadline and history. Record a synthetic evidence reference and explicitly confirm each action. Changing evidence clears confirmation. A delayed response may remain open while awaiting a reply. Transfer preserves the deadline. Record recovery at the source before closing. Review the retained history after closure.

For an expected feed, compare the matching and verified counts for the employer and delivery window. Zero matches requires partner follow-up. Verify a single unverified receipt against the manifest. Resolve duplicate deliveries before closure, even if one copy is verified. Changes to either count invalidate confirmation without resetting the original clock. The evidence summarizes counts only. A historical closure without recorded counts remains labeled separately.

The host supplies the employer-scoped manifest, policy and recovery evidence. Missing feeds require a unique expected delivery reference per window. Only one verified receipt in that employer can clear it. Monitor response delays, stalled or exhausted jobs, funding waits and bank or reconciliation exceptions from the full scoped source. Retain prior observations for reconciliation. Never infer success when an item disappears from a filtered page. A disputed closure requires source review. The current adapter uses the isolated test host only. Production scheduling, owner grants, notification delivery, automated recovery feeds and calendars remain unapproved. No application role is granted to a partner.

Run `node scripts/service-monitor-browser.mjs` against disposable PostgreSQL after building the workspace. Confirm that a missing delivery cannot close before the matching receipt, revocation blocks writes, and Demo makes no monitor request.

### Pilot incident and rollback · RP-1755

1. Operations records the affected scope, last known good release, open assignments, oldest wait, archive and database fingerprints and outstanding bank and file instructions. Stop new dispatch and processing for the affected scope. Keep original receipts and audit events intact.
2. Engineering restores a consistent database and file snapshot to an isolated target. Compare the original manifest, payment register, reference versions and service assignments. For outbound failures, compare the original worker failure event, signed owner history and deadline with the restored receipt and file hashes. Pending publications must still be pending. Closed cases require the corresponding published bytes. Run `node scripts/delivery-backlog.mjs` against the disposable Compose lab to rehearse both states. Stop on any gap. Finance independently checks payment exposure before retrying a bank lookup. Never resend an instruction to discover its status.
3. Rehearse an application rollback only with a reviewed build compatible with the restored schema. Run the following from the repository root with the separate prior build in the indicated location. This exercises generated records only.

```sh
node --input-type=module -e "import {localRuns} from './.local/prior/apps/worker/dist/localRuns.js'; import {rehearseRollback} from './scripts/worker-rollback.mjs'; await rehearseRollback(localRuns)"
```

4. Compare the exchange inventory and pilot records after every poll and shutdown. Check all 14 submissions and 12 mixed-file claims, including unpaid siblings. Allow only the pending publication and its matching worker events on the first poll. Every later snapshot must match that first result, including event IDs and timestamps. Stop on any unexplained change even if the ledger balances. Only the original pending 835 may be added. Match its ID, byte length and SHA-256 to the pending payload and verify one publication audit across both builds. Confirm one original settlement, one published 835, unchanged service history, retained failed jobs and unchanged control counters after two polls on each build. Stop on mismatched amounts, duplicate actions, missing evidence or incompatible migrations. Keep the source stopped and recover forward if an older binary cannot safely use the current schema. Do not downgrade the database to make a rehearsal pass.
5. Record elapsed recovery time, observed data loss, incident owner, evidence and unresolved effects. Operations and Finance must reconcile the actual partner and bank records separately before considering any live restart. Recovery objectives, escalation contacts and release authority remain unconfirmed.

For funding and pricing alerts, retain the signed service log fingerprint separately from the database dump. Restore the original scope and policy on an isolated target. Finance checks the reservation audit against the original approval. Engineering checks the linked replay against its roster, schedule and recalculated service lines. If a reference or total differs, stop recovery and retain the original hold. Restore the matching evidence before retrying. Do not sign a second closure.

Run `node scripts/batch-shortfall.mjs --restore` and `node scripts/pricing-job-browser.mjs --restore` in the disposable Compose lab. The drills challenge only a restored copy. Both reject a one-cent change and a duplicate closure. The Finance drill removes the reservation audit and the Engineering drill substitutes a schedule ID. Both must block even when the service history matches.

Run `node scripts/schedule-inbox-browser.mjs --restore` in the disposable recovery lab. Compare all Finance correction export receipts before requesting another export. A restored export must reproduce the same revision and file digest, add one receipt for the requesting employee and preserve every earlier receipt. If any comparison fails, stop and have Finance and Engineering reconcile the snapshot against the original audit record. A new export cannot replace missing history.

On December 27 the separately compiled worker from main `0145aa3d` and candidate `3d47880a` preserved employee sign-outs, failed jobs, controls, service clocks, one simulated $125 settlement and one 835 across rollback and redeployment.

The follow-up rollback exercise with worker 4bc391b and the candidate based on fea97c5 preserved one 835, the settlement, failed jobs, controls and deadlines. Production rollback approval remains open.

On December 22 the synthetic rollback used worker 685b483 against the candidate schema based on 5e0e126. The schema retained the newer plan attribution checks. The worker pair preserved the service records, pending failure, controls and one simulated $125 settlement with one 835. This exercise does not establish production rollback compatibility.

Local evidence on December 21 used prior worker 495a300 and candidate 8c00cee with an additive service log. The result covers this worker pair and the disposable database only.

### Registered employer and audience downloads

Use **Registered group payments** for the approved claims in a local run. Select the first service date range, employer and optional comparison run. Group and site downloads contain only matched plans for the current run. The comparison run is a reference. Unassigned claims, savings and individual identifiers stay out of both downloads. A changed file or report requires a fresh review of the selection before retrying.

**Audience preview** uses separate fictional data. Switching recipients clears earlier detail while the browser verifies the selection and session. Employer exports show site aggregates, carrier exports show scoped claims, and stop-loss exports show person totals for SYN-A only. One person may appear at multiple sites. Overall people and encounter counts must each fall between the largest site count and the sum across sites. No preview grants access to an external recipient or sends a report to Yuzu.

## Empty test account

In Operations → Payments, select a local batch with approved unpaid claims. Finance confirms **Record funding shortfall**. One disputed claim cancels the entire request. Each hold retains the shared audit reference. No approvals are consumed.

Finance can then add the simulated $5,000 once. Check the balance and approved amount before choosing **Approve and reserve batch**. A stale shortfall request cannot reserve funds after replenishment. This exercise uses the isolated local account and has no bank or production authority. Assistance cannot perform either confirmation.
