# S3 readiness

Status as of December 16, 2026: **claims-prefix access unverified**. Richard confirms general S3 access but is unsure about claims folders. A1 runs on local synthetic files and does not depend on this access.

## Evidence collected

- AWS CLI is installed and `test-sso`, `prod-sso` and `default` profiles are configured.
- `aws sts get-caller-identity --profile test-sso` failed because the SSO session is expired/invalid. This is an authentication limitation, **not evidence of an S3 permission denial**.
- A bounded search of local `rezilient-infrastructure` Terraform found WakeMed eligibility/report exchange references and a warehouse `claims_sftp` prefix. None establishes the FinThrive/WakeMed 837/835 exchange contract; no bucket/prefix was selected from those references.
- No claim objects were listed or downloaded. No S3 writes or permission changes were made.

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

Before enabling real test traffic, confirm archive verification permissions, Object Lock and retention, encryption, folder layout, upload limits, checksum behavior and recovery rules with infrastructure and the partner. No test or production connection is enabled by this work.
