# Receipt persistence

This first portion of [A2](../../docs/PHASES.md) stores inbound receipt metadata and audit events in PostgreSQL. The synthetic Demo uses its own file store.

Run `npm run generate -w @rez-claims/db` before the first TypeScript build. The generated Prisma 7 client stays out of Git. Apply reviewed SQL migrations to the local database with `npm run migrate -w @rez-claims/db` and an explicit `DATABASE_URL`.

For integration tests, start the local Compose PostgreSQL service. Create its dedicated test database once and run the suite from the repository root.

```sh
docker compose exec -T postgres createdb -U claims_local claims_integration_test
DATABASE_URL=postgresql://claims_local:claims_local_only@127.0.0.1:54329/claims_integration_test npm run test:integration -w @rez-claims/db
```

The test script checks the destination before applying migrations. It creates random synthetic records and removes only their receipts and audit events.

The worker must verify the archive before calling `record`. Inputs include a hashed source identity, SHA-256 of the bytes, byte length and content-addressed archive reference. A transaction locks the digest, identifies the original and commits the receipt with an audit event. Repeated delivery of the same source and content has no additional effect. A new source with identical content links to the first receipt. Queue and claim disposition rules remain separate.
