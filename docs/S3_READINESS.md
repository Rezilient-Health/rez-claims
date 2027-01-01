# S3 readiness

## Verified isolated test exchange · December 16, 2026

Richard requested new directories and generated data only. The test profile was refreshed and the new prefix had zero keys before setup. The test bucket has public access blocking and versioning enabled. No bucket policies, existing files, notifications or partner resources were changed.

```text
s3://rezilient-mirth-connect-files-test/rez-claims-demo/
  exchange/inbound/     Generated test 837 drop
  exchange/outbound/    Transport receipt or generated response summaries
  processing/           Per-run working copy and receipt manifest
  archive/raw/          Original bytes named by SHA-256
```

The first exercise completed with run ID `f59e8910-5b4e-43ff-9513-6c8556536394`. The standalone command wrote and verified five versioned objects using a newly generated test envelope. It listed only its unique input key, ran the stable-file poller and verified the raw archive and working copy before structural parsing. The outbound JSON receipt confirms archive verification only.

The default Compose worker and API have no AWS credentials. This one-shot test uses one test identity to play both sides. It does not ingest arbitrary files or route claims to pricing. The 837 uses ISA15 T and FIXTURE version markers. It is unsuitable for partner exchange. No 999, 277CA, 835 or payment is issued by this command.

The December 18 transport rehearsal code now checks the generated test route and stores transaction positions in the internal processing manifest. The outbound receipt still contains only transport metadata. The updated path has been exercised with the fake S3 adapter. The December 16 remote results above apply to the earlier version.

### Repeat with new objects

After the workspace build, an authorized operator signed into the test account can run the following command. It creates five new objects per invocation. Normal builds and CI run offline simulations only.

```sh
aws sso login --profile test-sso
npm run s3:demo -- --create-synthetic
```

The command accepts no input path. It uses create-only encrypted writes, pinned versions, ETags and checksums. It stops on a collision, changed input, missing version or failed verification. Preserve partial runs for investigation. Running the command again starts a different exercise. No automatic deletion or overwrite occurs.

## Integrated test worker

Use the [local development setup](LOCAL_DEVELOPMENT.md) and run `npm run build` on the host. Rebuild the Compose stack with `docker compose --profile app up -d --build --wait`. The separate host worker uses the test SSO profile and connects to the loopback claims database. The UI cannot create an S3 batch or select a bucket. The standard local worker skips S3 batches.

Choose one command for a fresh run. Both commands write generated fixtures to the test bucket. Use the first for the four-case settlement flow with a funding shortfall. The second exercises all 14 scenarios at initiation, including intentional input errors.

```sh
npm run s3:worker -- --create-synthetic SETTLEMENT empty
npm run s3:worker -- --create-synthetic INITIATION funded --full
```

1. Keep the command running. It prints a new run UUID and processes just that run. The brief scenario set has professional, facility, possible duplicate and unlisted submissions. The full set adds ten more. The run remembers its scenario set across restarts.
2. Open [Local claims](http://127.0.0.1:4311/runs). Select the S3 demo by its six-character ID. Expand **Exchange evidence** to inspect paths, SHA-256 digests and verification state. The four-case run initially verifies 24 objects. The full set verifies 82. Each successful 835 and response round trip adds five.
3. Review and approve a clean claim, then reserve funds. For an empty account, add simulated funds and recheck. Initiate a simulated payment. In settlement mode, confirm settlement before looking for the 835. In initiation mode, try a matching 999 before settlement and confirm reconciliation stays unavailable until the bank amount matches.
4. After **Pickup verified**, choose a simulated response. The gateway request waits for a new inbound reply, raw archive and verified working copy. A rejection is final for that fixture. A verified matching reply and a matching settlement enable reconciliation. Follow [the exception walkthrough](LOCAL_RUNS.md) for additional scenarios.
5. Use Ctrl-C to stop polling. To resume, use the exact UUID printed on creation or in the exchange evidence panel. No credentials are needed to download a report of stored local evidence.

```sh
npm run s3:worker -- --resume RUN_UUID
npm run s3:evidence -- RUN_UUID
```

Replace the placeholder with the UUID. The evidence command only reads the loopback API. Exit 0 means recorded checks passed, 1 means unavailable and 2 indicates an issue or pending verification. Each row shows claim, payment and remittance state. Expected holds, intake rejections and unworked review items are visible and can coexist with passing checks. Reports omit raw envelopes, member identifiers, storage versions and credentials. A passing report addresses the recorded transaction evidence only.

### Recovery and safety limits

- Every input belongs to a freshly generated UUID. The worker checks exact keys, refuses replacement, and reads only versions recorded on its own successful writes. Intake requires verified archive bytes. A stored version can be rechecked after restart. A lost write response without a journal entry or a key collision cannot be assumed delivered. Stop and investigate. Do not adopt another object or clear the journal to bypass this.
- On blocked intake check SSO, bucket access and database status. Select **Retry run**, then resume the host worker if it exited. Failed pickup and response verification require **Retry pickup** or **Retry response verification** after investigation. These actions are audited. No automatic publication after a failed S3 attempt. Keep only one worker per UUID.
- Files are generated structural envelopes with test usage, FIXTURE versions, integer-cent fixture amounts and seeded companion fields. The 999, 277CA, TA1, 835 and inbound replies are JSON simulations. A single test identity plays both sides. These exercises do not establish partner conformance, separate IAM roles, retention, immutable storage or permission for live data. Never put outside files in these directories.

## Partner exchange remains unverified

General test access does not establish access to the eventual FinThrive exchange. The shared test bucket does not prove separate permissions, production retention or Object Lock. A separate archive bucket is still required for the intended deployment.

## Next verification

1. Infrastructure/partner owner identifies the AWS account, exchange bucket, region and exact test inbound/outbound prefixes. Confirm the separate raw archive bucket and its policy.
2. Refresh the appropriate SSO session (`aws sso login --profile test-sso` for the test account) and verify caller identity.
3. Once the exact test prefix is known, perform a scoped listing that returns only the count, not object names or contents:

```sh
aws s3api list-objects-v2 \
  --profile test-sso \
  --bucket '<confirmed-test-exchange-bucket>' \
  --prefix '<confirmed-test-inbound-prefix>/' \
  --max-keys 1 \
  --query KeyCount \
  --output text
```

A successful listing establishes only ListBucket access for that request. A zero count does not distinguish an empty prefix from the wrong prefix. It does not prove GetObject, KMS decryption, outbound PutObject, archive policy or the application's eventual runtime-role permissions.

4. Have infrastructure confirm the app role's prefix-scoped read-only inbound, no-delete outbound writes, archive write-once/Object Lock and encryption permissions. Verify content access using an explicitly identified **synthetic** fixture when available. B3 owns the S3 adapter and archive verification; F2 owns outbound delivery. Do not test writes against live partner folders.
5. Record approved paths and non-secret configuration in the appropriate environment configuration. Never commit credential values, real claim filenames, payloads or raw AWS error responses that might disclose sensitive identifiers.

Decision 9 remains open: layout, file naming, retention, archive provisioning and Object Lock. Access alone does not resolve those requirements.

## Offline adapter evidence

The default Compose worker constructs only the local exchange adapter. The S3 adapter requires an injected client, separate archive bucket, explicit distinct prefixes and a byte limit. Offline tests use synthetic SDK responses only. They verify pagination, conditional reads, archive readback, collision handling and write-only outbound delivery. A lost upload response or an existing outbound key is unconfirmed. Escalate for partner evidence before retrying an uncertain S3 send. Do not grant outbound read access for verification.

Before enabling real test traffic, confirm archive verification permissions, Object Lock and retention, encryption, folder layout, upload limits, checksum behavior and recovery rules with infrastructure and the partner. Only the two explicit host commands above use AWS.

## Separate sender and receiver

Run `npm run s3:worker -- --listen SETTLEMENT empty` to allocate a fresh four-case receiver. Add `--full` for the full matrix. Copy the printed UUID to a second terminal and run `npm run s3:worker -- --send RUN_UUID professional` to deliver a single case. Omit the scenario to finish sending the set. Use `--resume RUN_UUID` to restart the receiver.

The receiver lists only that UUID's inbound prefix. Both processes share the local database as an ownership registry. The sender records each created version. Unknown keys are never downloaded. Repeating a send before completion reuses recorded versions. Duplicate fixtures wait for the original. Review opens once the full set is priced. The original combined command remains available. The sender simulates a partner and cannot upload arbitrary input.

## Versioned 835 and 999 test exchange · RP-1747

The separate remittance drill uses generated X12 test files. Use the test SSO profile and an existing workspace build. The publishing command creates two fresh deliveries. Run it only for an authorized test. Retain each reported ID and manifest digest outside the bucket. Use the read-only command for subsequent verification.

```sh
npm run s3:remittance -- --isolated-test
npm run s3:remittance -- --verify RUN_UUID MANIFEST_SHA256
```

Each run archives a test 835, reads back the pinned version, then publishes the same bytes under the isolated outbound prefix. The simulated receiver has a pickup function for that file and a reply function for one inbound 999. It checks the destination and the expected two claims, three services, adjustments and $175.00 total against a fresh test allocation. A pickup without a reply stays pending. A rejection stays rejected. Stop on any ambiguous write, checksum failure, unexpected sender, conflicting status or control mismatch. Integration should inspect the original versions before considering a new delivery. No retry, overwrite, payment, settlement or Epic posting occurs.

The processing manifest records versions, digests, claim allocations, trace and pickup status. Verification reads only the four derived keys for that UUID, checks the retained manifest digest, reads the recorded file versions and independently verifies the expected allocation and response. Preserve partial runs if a manifest cannot be produced. The test profile echoes the original ISA control and uses fixed group and transaction identifiers scoped to a unique delivery. FinThrive must confirm the actual correlation rules, acknowledgment requirements and timing.

On December 31 both the professional and institutional batches passed publication and separate readback in the versioned S3 test bucket. These two generated batches use synthetic payment allocations and one test AWS identity. The receiver is simulated. This exercise does not establish partner connectivity, production acceptance or end-to-end linkage to an incoming claim file.

### Linked intake and claim decisions

Run `npm run s3:remittance -- --linked-test` only for a new authorized test. Use the same read-only verification command above to recheck a saved ID and digest. Three isolated runs exercise professional release at initiation, institutional deferral before settlement and institutional release at settlement. The latter two are separate test cases. No bank transaction or user authorization is created.

Each test sends four synthetic 837 transactions in one group. The receiver checks the original digest, route, controls, claim and service details against the fixed test profile, then publishes and reads back TA1, 999 and 277CA files. Claim A and B tie to a separate test allocation for $120 and $55. A missing rate stays held after intake acceptance. A missing identifier receives a test claim rejection. Neither enters the paid batch. When the configured test milestone is pending, none of the claims produce an 835. Verification compares the actual outbound key list for that run with the expected files and replays the archived evidence and decisions.

December 31 verification found exactly the expected files in the isolated test bucket for all three runs. The earlier standalone manifests also passed readback. These checks rely on fixed fixture identifiers, rates and synthetic milestones. Agreement on partner rules, actual pricing authorization and settlement remain separate.

### Delayed pickup and response history

The isolated simulator keeps one publication per delivery. Run `node --test scripts/synthetic-exchange.test.mjs` for offline professional and institutional examples. A test profile can pass `followUp835` the retained delivery reference and a simulated receiver. Keep the returned ordered list of receipt digests with the original ID and manifest digest. Every observation binds to that delivery, the previous digest, the published file and the interchange control. Raw replies use separate versioned inbound keys. No follow-up publishes an 835, repeats a payment or edits the original manifest.

For read-only verification use `npm run s3:remittance -- --verify ID MANIFEST_SHA256 [RECEIPT_SHA256 ...]` with the receipt digests in order. The verifier checks both the processing receipt inventory and inbound objects. A stale receipt list, partial write or unexpected object requires Integration review. Preserve all versions and recover the original retained evidence before continuing.

The [operational workflow](workflows/remit.md) governs delivery and escalation. This companion diagram shows the test receiver's evidence checks.

```mermaid
flowchart TD
  A[Verify archived and published 835] --> B{Pickup observed?}
  B -->|No| C[Track pickup against original publication]
  B -->|Yes| D{999 received?}
  D -->|No| E[Track original response deadline]
  C -->|Pickup recorded| D
  E -->|Reply arrives| F[Append receipt and replay history]
  D -->|Yes| F
  F --> G{All receipts and files accounted for?}
  G -->|No| H[Integration holds delivery for investigation]
  G -->|Yes| I{Response comparison}
  I -->|Identical repeat| J[Preserve decision and deadline]
  I -->|Conflicting decisions| H
  I -->|Malformed or unmatched| K[Retain and request correct evidence]
  K -->|New response| F
  I -->|Rejected| L[Review correction and authorization separately]
  I -->|Accepted| M[Record acknowledgment and check posting separately]
```

| Evidence | Integration action |
| --- | --- |
| Awaiting pickup | Verify delivery and obtain pickup evidence. Do not infer a rejection. |
| Awaiting 999 | Check the response window and request the original acknowledgment if overdue. |
| Malformed or unrelated reply | Retain the reply and request a correctly correlated response for the same file. |
| Rejection | Investigate the rejected delivery. A different acknowledgment cannot silently clear it. |
| Identical repeat | Retain the observation without changing the matched result. |
| Conflicting replies | Keep the hold and escalate to the Integration owner for source confirmation. |
| Matched acceptance | Continue independent settlement and posting checks. |

`verifyResponses` accepts a test window in milliseconds from publication. Only a response after the cutoff is late. A later duplicate does not restart the clock. The original immediate responses have no independently measured arrival time. Older publications without a timestamp cannot support timing checks. Production deadlines and response requirements still need partner agreement.

The delayed and conflicting response paths have offline test coverage. The five existing isolated S3 deliveries passed read-only inventory checks. No partner mailbox or production delivery was used.

### Corrected 837 after an identifier rejection

The isolated exchange test covers one identifier rejection in a mixed 837P or 837I. Integration retains the original manifest ID and digest outside the bucket. The test sender binds BHT03 to that run and sends only the rejected transaction under a fresh interchange control. This correlation convention is specific to the fixture. Integration needs FinThrive to confirm the actual correction identifiers, response requirements and retry policy.

```mermaid
flowchart TD
  A[Read original archive, claim decision and 277CA] --> B{One rejected identifier and matching correction?}
  B -->|No| H[Integration investigates and preserves original rejection]
  B -->|Yes| C[Archive only corrected transaction under new control]
  C --> D[Verify TA1, 999 and 277CA against corrected submission]
  D --> E{Original and corrected versions intact and no extra outbound file?}
  E -->|No| H
  E -->|Yes| F[Close identifier issue for this receipt and start eligibility verification]
```

Run `node --test scripts/synthetic-exchange.test.mjs` for offline verification. Retain the separate correction digest returned by `recordCorrection` and check it with `verifyCorrection`. A partial write requires inspection of the pinned versions before any recovery. Do not overwrite an existing attempt. The prior 277CA remains a rejection and existing remittances remain unchanged. Intake acceptance gives no payment authority. The simulator does not close an Operations task or prove actual partner acceptance.

### Reused control and corrected envelope

Integration compares the sender, control and archive digest before processing claim content. This isolated profile uses TA1 rejection 025 for different files sharing an interchange control. FinThrive must confirm the actual rejection code, control reuse window and resend convention. Identical bytes follow duplicate review.

```mermaid
flowchart TD
  A[Verify first mixed 837 and retained responses] --> B{Same sender and ISA13?}
  B -->|No| C[Normal intake]
  B -->|Yes| D{Same digest?}
  D -->|Yes| E[Duplicate review]
  D -->|No| F[Archive second file and issue rejection TA1 only]
  F --> G[Integration requests a fresh sender control]
  G --> H{Original rejection verified and only ISA13 and IEA02 changed?}
  H -->|No| I[Integration holds resend and investigates records with Operations]
  H -->|Yes| J[Verify new archive and TA1, 999 and 277CA]
  J -->|Accepted| K[Verify eligibility separately]
  J -->|Missing or inconsistent| I
```

Run `node --test scripts/synthetic-exchange.test.mjs` with the offline versioned store. Retain the original run ID and digest, the `recordCollision` rejection digest and the `recordResend` correction digest. `verifyResend` checks all three inventories. Preserve partial writes for investigation. The test sender reserves five controls immediately before the original for the negative TA1, corrected envelope and its three replies. Neither stage issues an 835, clears an Operations hold or authorizes payment. These tests do not contact FinThrive.

On December 31, the isolated versioned S3 exchange passed separate readback for both correction paths on one professional and one institutional mixed file. Each had a distinct second file rejected for control reuse, a control-only resend, and a separate correction to the original identifier rejection. All four corrected files reached eligibility verification. The professional run retained its previously accepted test 835 and the institutional run retained its deferred status. The sender and pickup agent were simulated under one AWS test identity. Production correlation and partner acceptance remain open.
