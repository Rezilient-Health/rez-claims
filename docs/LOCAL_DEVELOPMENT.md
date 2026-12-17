# Local development

A1 provides workspace tooling and process shells. It does not yet parse claims, price lines, authenticate reviewers, migrate a claims schema or release payments. All development data must be synthetic. S3 and Claude are not connected.

## Open the preview

Start Docker Desktop and run `docker compose --profile app up -d --build --wait web` in the repository root. Open [the local preview](http://127.0.0.1:4311/) on this Mac. Compose starts the API and serves the compiled app through Vite preview on loopback. Both services run independently of the terminal and restart with Docker unless explicitly stopped. The preview requires no AWS login or database.

If the page is unreachable, check Docker Desktop and `docker compose --profile app ps`, then repeat the startup command. Use `docker compose --profile app stop web api` before switching to host development.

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

`local:setup` creates `.env` only if absent and creates `.local/exchange/{inbound,archive,outbound}`. It adds a clearly labeled synthetic text file, **not an X12 claim**. Existing files are preserved. Both `.env` and `.local` are ignored by Git. Do not place real claims in this local environment.

Start the API, worker and web in separate terminals, from the repository root:

```sh
npm run dev:api
npm run dev:worker
npm run dev:web
```

Open **http://127.0.0.1:4311**. The web dev server proxies `/api` to port 4310. The synthetic review queue uses `GET /api/preview` and `POST /api/preview`. See [review preview](REVIEW_PREVIEW.md). The API exposes `GET /healthz` (process liveness only) and `GET /api/status` (foundation capabilities); all claim/payment routes return 404. The worker initializes its local adapter and waits for shutdown; polling is deliberately not implemented until B3. Ctrl-C stops each process.

`CLAIMS_ENV` must explicitly be `local`, `test` or `ci`; data mode must be `synthetic`, storage `local`, and AI `off`. Unsupported/missing settings fail startup with an opaque error. No cloud credentials are needed. The API binds loopback by default; Compose explicitly binds inside the container while exposing only host loopback.

## PostgreSQL and containers

Start Docker Desktop, then:

```sh
npm run db:up
docker compose exec -T postgres psql -U claims_local -d claims_local -c 'SELECT 1;'
```

PostgreSQL 16 listens on **127.0.0.1:54329**. The checked-in `claims_local_only` password is deliberately a local-only development value. The database is empty: schema, Prisma wiring, migrations and persistence tests belong to A2. API/worker do not yet depend on it. Named volume `rez-claims-local_postgres_data` preserves local data across restarts.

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

The local adapter uses flat opaque filenames, rejects traversal and symbolic links, never modifies inbound files, and publishes complete output files without overwriting existing keys. Same-key/same-content replay succeeds; different content fails. Archive hashes are computed from the persisted bytes after publication. Only transport mechanics are implemented; receipt deduplication, stable-file policy and archive-before-parse orchestration remain B3.

This adapter assumes a developer-owned directory, with no untrusted process changing directories concurrently. Local files are not immutable against the host owner and do not substitute for S3 Object Lock. Do not use this adapter for production or multi-host processing.
