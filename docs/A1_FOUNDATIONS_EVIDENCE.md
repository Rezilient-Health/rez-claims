# A1 foundations evidence

Date: December 16, 2026. Contribution mode: AI (Codex); review owner: Richard. Base: `a08bd82`; branch: `feat/a1-foundations`.

## Scope delivered

- Eight npm workspaces; pinned Node 24.22.1/npm 11.19.0; strict TypeScript/ESM with project references and `.js` imports; reproducible lockfile.
- Node HTTP API with liveness/status routes; worker lifecycle and local adapter composition; React 18/Vite/MUI status page with TanStack Query and React Router.
- Zod local configuration fails closed unless environment and synthetic/local modes are explicit. AI defaults off; live/S3 configurations are unsupported in this slice.
- Domain-owned transport port and local-folder adapter: read-only inbound methods, exact-byte reads, no-overwrite atomic output publication, hash verification, idempotent replay and opaque errors.
- Non-root Docker runtime, local PostgreSQL 16 Compose service, synthetic setup/smoke scripts and GitHub Actions checks.
- Updated agent instructions to record the user's build authorization and preserve phase handoffs. Added local run instructions and S3 readiness evidence.

## Verification

| Check | Result |
| --- | --- |
| Installed runtime | Node v24.22.1, npm 11.19.0 verified from the existing nvm installation |
| `npm run check` | Passed: strict build, web production build, 8 tests (2 configuration, 5 local adapter, 1 API) |
| `npm run local:setup` | Created ignored local synthetic environment; existing files preserved |
| `npm run local:smoke` | Passed: bytes preserved, archive replay idempotent, outbound publication succeeds |
| `docker compose config --quiet` | Passed |
| `docker compose --profile app build` | Passed, including clean `npm ci`, build and production dependency prune |
| `docker compose --profile app up -d --wait` | API and PostgreSQL healthy; worker running |
| PostgreSQL `SELECT 1` | Returned 1 in isolated local database |
| API/worker `id -u` | Both returned 1000 (non-root) |
| `/api/status`, direct and via Vite | Synthetic/local mode, AI off, claims processing false |
| Browser render | Passed: page rendered and displayed the successful real API connection state |
| GitHub CI | [Implementation run passed](https://github.com/Rezilient-Health/rez-claims/actions/runs/49923879631). Current-head checks are on [PR #1](https://github.com/Rezilient-Health/rez-claims/pull/1/checks). |
| Documentation links / `git diff --check` | Passed |

The first API test attempt was blocked by sandbox localhost-bind permissions; it passed when rerun with localhost access. No application fix was needed. Vite emits non-fatal dependency comment-annotation warnings; the production bundle builds. npm install reported zero known vulnerabilities at install time. Hosted CI passed; its deprecated action-runtime annotation prompted updating checkout/setup-node to official v7.0.1/v7.2.0 releases. Current-head checks verify those updates.

## Boundaries and outstanding work

No X12 parser or claim workflow, schema/migrations, queue, pricing, reviewer authentication/actions, payment logic, S3 adapter or cloud deployment exists yet. `packages/db` and `packages/x12` are deliberately empty exported boundaries. Liveness does not certify database or claims readiness. The worker does not poll inbound files.

The local adapter assumes developer-owned directories and does not provide immutable storage against the host owner, production retention or multi-host safety. Hard-link publication rejects overwrites and avoids partially published output, but does not replace S3 Object Lock. B3 still owns receipt and stable-file orchestration.

General S3 access is user-reported; test SSO was expired. The exact claims bucket/prefix and runtime-role access remain unverified. No claim files were listed or read. See S3_READINESS.md.

Next in Phase A: A2.1 after Q1/Q3 are resolved and A1 is reviewed. F3 remains blocked on licensed guides, synthetic X12 samples, structured schedule and partner test inputs. No approval for financial, PHI or production changes is implied by this foundation.
