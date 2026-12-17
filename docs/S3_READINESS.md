# S3 readiness

## Verified isolated test exchange · December 16, 2026

Richard requested new directories and generated data only. The test profile was refreshed and the new prefix had zero keys before setup. The test bucket has public access blocking and versioning enabled. No bucket policies, existing files, notifications or partner resources were changed.

```text
s3://rezilient-mirth-connect-files-test/rez-claims-demo/
  exchange/inbound/     Generated test 837 drop
  exchange/outbound/    Transport receipt for simulated pickup
  processing/           Per-run working copy and receipt manifest
  archive/raw/          Original bytes named by SHA-256
```

The first exercise completed with run ID `f59e8910-5b4e-43ff-9513-6c8556536394`. The standalone command wrote and verified five versioned objects using a newly generated test envelope. It listed only its unique input key, ran the stable-file poller and verified the raw archive and working copy before structural parsing. The outbound JSON receipt confirms archive verification only.

The worker and web app remain local. This one-shot test uses one test identity to play both sides. It does not ingest arbitrary files or route claims to pricing. The 837 uses ISA15 T and FIXTURE version markers. It is unsuitable for partner exchange. No 999, 277CA, 835 or payment is issued by this command.

### Repeat with new objects

After the workspace build, an authorized operator signed into the test account can run the following command. It creates five new objects per invocation. Normal builds and CI run offline simulations only.

```sh
aws sso login --profile test-sso
npm run s3:demo -- --create-synthetic
```

The command accepts no input path. It uses create-only encrypted writes, pinned versions, ETags and checksums. It stops on a collision, changed input, missing version or failed verification. Preserve partial runs for investigation. Running the command again starts a different exercise. No automatic deletion or overwrite occurs.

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

The worker still constructs only the local exchange adapter. The S3 adapter requires an injected client, separate archive bucket, explicit distinct prefixes and a byte limit. Offline tests use synthetic SDK responses only. They verify pagination, conditional reads, archive readback, collision handling and write-only outbound delivery. A lost upload response or an existing outbound key is unconfirmed. Escalate for partner evidence before retrying an uncertain S3 send. Do not grant outbound read access for verification.

Before enabling real test traffic, confirm archive verification permissions, Object Lock and retention, encryption, folder layout, upload limits, checksum behavior and recovery rules with infrastructure and the partner. The standalone exercise above is the only AWS path enabled for this test.
