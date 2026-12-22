# Local development

## File intake and Demo

Open [Local claims](http://127.0.0.1:4311/runs) for the [integrated synthetic walkthrough](LOCAL_RUNS.md).

Use [local verification](LOCAL_EVIDENCE.md) for isolated database and recovery tests. Run `npm run local:health` after startup and consult [the runbook](OPERATIONS.md) for failures.

After refreshing the local app, run `node scripts/local-review-smoke.mjs` against the synthetic workspace on port 4311. It checks the Operations team filter, compares the two 835 report counts against the overview response and opens the Demo queue at phone, tablet and desktop widths. It blocks browser writes and external requests. Use `node scripts/demo-scenarios.mjs` for the complete walkthrough in temporary storage.

Start Docker Desktop and run `docker compose --profile app up -d --build --wait` from the repository root. This starts PostgreSQL, applies the local receipt migration, and starts the worker, API and web app. Docker keeps the services running after the terminal closes. All local files must be synthetic.

- [Review queue](http://127.0.0.1:4311/) and [Activity](http://127.0.0.1:4311/activity) share the same synthetic history as their Demo counterparts.
- [Demo → File intake](http://127.0.0.1:4311/demo/intake) shows the walkthrough 837 records.
- [Operations → File intake](http://127.0.0.1:4311/operations/intake) refreshes every ten seconds from `GET /api/intake`. It shows receipt IDs, arrival times, sizes and duplicate links. No filenames, hashes or claim contents reach the page.
- [Demo](http://127.0.0.1:4311/demo) opens Pipeline with Received claims, Payments and Outbound. It also includes the review queue and [Activity](http://127.0.0.1:4311/demo/activity). The claim walkthrough reads and writes only `/api/preview` using the existing review_data volume. It works without PostgreSQL when running the web and API alone.
- For a local intake exercise, after installing dependencies and building, run `node scripts/intake-smoke.mjs`. It writes two uniquely named synthetic text files with identical bytes to the worker volume. Both files and receipts remain available for inspection. Select **View original** on the duplicate to find the first receipt.

The worker polls every five seconds. A file qualifies after two observations with matching size, modification time and revision, or when it is older than 60 seconds. Without a revision, compare content digests on every poll, including after receipt. A missing, duplicate or malformed listing breaks the sequence. A short read reports READ_INPUT, interrupts stability for that file and prevents a healthy heartbeat on that pass. A transport failure allows a retry against the same verified revision on the next poll. Unversioned files still require matching content digests. Other valid receipts can still be recorded. Local intake checks the listed revision against the open file before and after reading and checks the path again before archiving. Changed files retry on a later poll. The worker verifies the archived bytes before committing a receipt and audit event. Reprocessing the same source and bytes adds no receipt. A different source with matching bytes points to the original. Failed files are retried. Ordinary intake stops before X12 parsing. Only generated rehearsal files enter the local workflow. S3, AI, reviewer authentication, pricing and payment release remain disconnected.

Use `docker compose --profile app logs --tail 30 worker` to diagnose a delayed local worker. The container checks the age of its last successful poll every five seconds. A poll older than 30 seconds fails the check. This is separate from the scheduler heartbeat in Operations.

| Worker event | What to check |
| --- | --- |
| `inbound_poll_failed` | Check inbound folder availability and listing access. |
| `receipt_write_or_transport_failed` | Check the first failed stage for an input read, archive write or receipt database failure. |
| `archive_verification_failed` | Compare the archived bytes and digest with the source. Preserve the original. |
| `local_processing_failed` | Check local run processing, database availability and outbound work. |
| `worker_heartbeat_failed` | Check write access to the local health file. |
| `worker_poll_recovered` | A subsequent poll completed processing and the health update. Check individual holds in Operations. |

The worker retries without logging file names or exception messages. An unsuccessful intake pass skips run processing and the health update. A processing failure also skips the health update.

If the page is unreachable, check Docker Desktop and `docker compose --profile app ps -a`. The one-time migration should exit successfully. Run the start command again to rebuild. Stop the container web, worker and API before switching to host processes.

## Start from a clean checkout

Use the repository pins (`Node 24.22.1`, `npm 11.19.0`):

```sh
nvm install
nvm use
npm --version
# If needed, under the selected Node installation:
npm install --global npm@11.19.0
npm ci
npm run local:setup
npm run check
npm run local:smoke
```

The database workspace pins Prisma CLI, client and PostgreSQL adapter to 7.10.1. The root package overrides Effect only under `@prisma/config@7.10.1` because that version pins Effect 3.20.0. The tested override is 3.22.6. On the next Prisma upgrade, check `npm ls effect`, `npm audit`, generation, migrations and the isolated restore suite before retiring the override.

`local:setup` creates `.env` only if absent and creates `.local/exchange/{inbound,archive,outbound}`. It adds a clearly labeled synthetic text file, **not an X12 claim**. Existing files are preserved. Both `.env` and `.local` are ignored by Git. Do not place real claims in this local environment.

For host intake, run `npm run db:up`, then `DATABASE_URL=postgresql://claims_local:claims_local_only@127.0.0.1:54329/claims_local npm run migrate -w @rez-claims/db`. Set the same DATABASE_URL in the ignored root .env. Without it the API reports intake unavailable, the worker stays idle and Demo remains usable.

Start the API, worker and web in separate terminals from the repository root.

```sh
npm run dev:api
npm run dev:worker
npm run dev:web
```

Open **http://127.0.0.1:4311**. The web dev server proxies `/api` to port 4310. The synthetic review queue uses `GET /api/preview` and `POST /api/preview`. See [review preview](REVIEW_PREVIEW.md). The API exposes `GET /healthz` (process liveness only) and `GET /api/status` (foundation capabilities); the local synthetic workflow uses GET and POST /api/local-runs. The host worker reads .local/exchange/inbound when configured. Ctrl-C stops each process.

`CLAIMS_ENV` must explicitly be `local`, `test` or `ci`; data mode must be `synthetic`, storage `local`, and AI `off`. Unsupported/missing settings fail startup with an opaque error. No cloud credentials are needed. The API binds loopback by default; Compose explicitly binds inside the container while exposing only host loopback.

## PostgreSQL and containers

Start Docker Desktop, then:

```sh
npm run db:up
docker compose exec -T postgres psql -U claims_local -d claims_local -c 'SELECT 1;'
```

PostgreSQL 16 listens on **127.0.0.1:54329**. The checked-in `claims_local_only` password is deliberately a local-only development value. The initial migration creates inbound_files and audit_events. [Database tests](../packages/db/README.md) use a separate claims_integration_test database. Named volume `rez-claims-local_postgres_data` preserves local data across restarts.

To run API and worker as non-root containers instead of host processes:

```sh
docker compose --profile app up -d --build --wait
curl --fail http://127.0.0.1:4310/api/status
docker compose exec -T api id -u
```

Stop the host API and web server first. Compose also starts the web preview on port 4311. The worker uses the isolated `rez-claims-local_exchange_data` volume, **not** the host `.local/exchange` folder. Local adapter tests and `local:smoke` use disposable temporary folders.

```sh
docker compose --profile app down
```

This stops the project's containers and preserves volumes. Add `--volumes` only when intentionally discarding local development data. CI uses disposable volumes and deletes them after checks.

## Tests and boundaries

- `npm run check`: strict TypeScript build, web production build, configuration, local storage and API tests.
- `npm test`: builds/runs each implemented workspace's tests with `node:test`.
- `npm run local:smoke`: independent synthetic read/archive/replay/outbound check in a temporary directory.
- `.github/workflows/validate.yml`: locked clean install, build/tests, synthetic smoke, PostgreSQL readiness, container build/start and non-root API check. No AWS secrets or deployments.

The local adapter uses flat opaque filenames, rejects traversal and symbolic links, never modifies inbound files, and publishes complete output files without overwriting existing keys. Same-key/same-content replay succeeds; different content fails. Archive hashes are computed from the persisted bytes after publication. S3 and partner-specific duplicate handling remain in B3.

This adapter assumes a developer-owned directory, with no untrusted process changing directories concurrently. Local files are not immutable against the host owner and do not substitute for S3 Object Lock. Do not use this adapter for production or multi-host processing.

## Synthetic SFTP integrity checks

Run `npm run test:exchange` after building with local PostgreSQL running on port 54329. The rehearsal creates disposable databases and uses generated loopback credentials. The test server records SHA-256 at publication in a private in-memory manifest. Readers reject incomplete listings, unpublished files and changed bytes, including equal-length replacements. This manifest exists only in the lab. Confirm the partner's integrity and publication mechanism before connecting a real SFTP endpoint.

## Concurrent worker recovery

Run `node scripts/concurrent-workers.mjs` after building with local PostgreSQL running. Two worker instances share one disposable database and fixture directory. Generated inputs appear only after the entire file has been written. The worker waits for committed receipts matching all expected source and content hashes before linking the batch. The drill interrupts 835 confirmation after publication, restarts both workers and verifies the original file, one successful publication audit and one simulated payment initiation.

## Synthetic replies to an 835

`npm run test:exchange` runs a fresh 14-claim batch for each combination of loopback HTTP or SFTP and an accepted 999, rejected 999 or rejected TA1. The lab uses generated JSON. The HTTP listener runs on loopback without TLS. Its checks do not establish partner connectivity or X12 compliance.

The receiver verifies the original receipt, archived bytes, response filename, claim trace, document ID and published 835 checksum. Repeating the same result leaves the claim unchanged. A conflicting result cannot replace the recorded response.

A rejection blocks reconciliation even when the bank confirms settlement. An administrator can record review against the original 835. The payment remains settled and the remittance remains rejected. Correcting and resending the 835 requires a separate decision. Never initiate a replacement payment solely because a response was rejected.

The isolated HTTP and SFTP runs record the inbound reply receipt on the claim's acknowledgment event. A missing or substituted receipt reference, conflicting file, incorrect digest or missing archive audit flags the response for review. An operator-entered acknowledgment has no exchange receipt. The S3 rehearsal uses its existing versioned object evidence.

When the lab worker restarts, it verifies the referenced reply bytes in the lab response archive. If the preflight fails, preserve the database and the original files. Restore the matching archived copy and receipt evidence before restarting. Sending a new payment or generating a new reply would not repair the original audit record.

### Recover a pending exchange reply

In the isolated HTTP and SFTP drills, the worker also checks replies archived before a crash interrupted acknowledgment. Calling `pendingReply(claimId)` verifies the original bytes against the receipt and the sent 835. It returns a proposed action for administrator review. Repeating the lookup has no side effects. Missing archive evidence or conflicting replies require investigation. Acknowledgment records the original receipt once and leaves bank settlement for Finance.

### Restore a recorded exchange reply

Run `npm run test:exchange -- --restore --browser` with the local Compose PostgreSQL service and a built app. Each case uses a generated database and directory. The first snapshot tests recovery before acknowledgment with the exchange disconnected. After settlement, the rehearsal restores a PostgreSQL dump and copies the matching fixture archives to an isolated target with exchange access disabled. It verifies the claim before and after removing individual audit records and substituting a same-length response. Only the disposable copy is changed.

If the lab worker rejects a restored reply, compare the claim event, administrator audit, receipt archive audit and original response bytes. Restore the matching evidence together. Keep reconciliation on hold if any part cannot be recovered. Recording a new response would obscure the missing history.

In Local claims, expand **Compare reply and sent 835** to inspect the matched receipt, document, trace and digest. Finance can inspect the result. A signed administrator sees one recording action for the archived disposition. The command must carry the receipt ID shown during review. A conflicting or stale receipt blocks recording. The separate manual simulator still offers sample responses when there is no exchange receipt.

Under **Run tools → Payment register**, choose **835 reply to confirm** to find sent remittances with a matched reply awaiting administrator confirmation. The ledger still shows the bank state. An accepted reply can leave the payment awaiting settlement. Rejections and evidence disputes appear under **Needs verification**.
