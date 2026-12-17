# api

GET /api/intake returns local PostgreSQL receipt metadata. The synthetic Demo uses a separate file store at /api/preview.

See [local development](../../docs/LOCAL_DEVELOPMENT.md) and the [phase plan](../../docs/PHASES.md).

GET /api/intake/{receiptId} returns the linked synthetic claim and digest-verified fixture text on demand. Duplicate receipts resolve through their original. Unlinked receipts return null. The API rejects digest or size mismatches and never reads archive paths or requests S3 objects.
