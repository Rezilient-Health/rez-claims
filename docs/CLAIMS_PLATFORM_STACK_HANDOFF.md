# Claims platform stack handoff

Prepared 2026-12-16 from the `rez-code` root checkout at commit `ffcb5ee4c67fb23a918ad46c69894ab9d7898b2b`, including the working-tree qualifications below. This is repository evidence, not verification of deployed systems. Recommendations describe proposed work, not existing capabilities.

**Citation notation:** paths are relative to the repository root. `P/` means `rez-platform/`; `S/` means `rez-scaffold/`. `Schema:<model>` means the named model in `rez-platform/packages/db/prisma/schema.prisma`. Directory citations identify the inspected implementation area; symbols identify specific contracts.

## 1. Repository overview

`rez-code` is a multi-project repository for the Rez Platform healthcare application, mobile client, architecture tooling, and internal tools. The principal application is an npm-workspaces monorepo inside `rez-platform`, not a single root npm package. Five independent npm roots are installed by setup: Platform, mobile, Scaffold, Explorer, and Tools. [Sources: `README.md`, `P/package.json`, `scripts/setup.sh`.]

Directory inventory, excluding dependencies, generated clients, build output, and data contents:

```text
rez-code/
├── .agents/skills/                  Local engineering workflows
├── .claude/commands/                Agent command instructions
├── .github/workflows/               Validation, deployment, mobile, review
├── docs/                           Cross-project operations documentation
├── rez-platform/
│   ├── apps/{api,web,workers,logger,rez-mpi}/
│   ├── packages/{core,contracts,backend-api,backend-domain,db}/
│   ├── packages/{backend-integrations,async-runtime,chat-runtime}/
│   ├── packages/{client-sdk,frontend-react,runtime-config}/
│   └── {docs,scripts,certs}/
├── rez-mobile/
│   └── {app,src,modules,tests,.maestro,.eas,assets,plugins,patches,vendor,scripts,firebase}/
├── rez-scaffold/
│   └── {src,blueprint,pattern-cards,docs,cutover,mobile-migration,
│        archive,source-sync,request-mappings,hardening-campaigns,ideas,scripts,visual-evidence}/
├── rez-scaffold-explorer/{src,tests,scripts}/
├── rez-tools/{apps,packages}/
├── rez-wearables/
│   └── {receiver,mapper,model,app,ios,viewer,config,docs,tools,synth}/
└── scripts/{ci,sql,archive-shared-db-cutover}/
```

`rez-platform` owns application runtime; `rez-mobile` is its Expo client; `rez-scaffold` owns architecture definitions, standards, decisions and historical evidence; Explorer presents that architecture and work evidence; Tools provides internal work/Jira tooling; Wearables is a separate proof using Python/FastAPI/SQLite and Kotlin/Swift clients. `docs/cicd_plan.md` covers delivery; root `scripts/` covers setup, validation and database operations. [Sources: each directory's `README.md`, `docs/cicd_plan.md`, directory inventory.]

Local-only areas also present: `.git/`, `.worktrees/`, `.data/`, and a `DB_SYNC_*` directory. Contents of worktrees and data directories were excluded. Existing changes affect `P/package-lock.json` and Wearables files; `P/apps/rez-mpi/` and `rez-wearables/synth/` are untracked. MPI was not treated as an established deployable. [Source: read-only `git status --short` and directory inventory at the commit above.]

Related systems:

| System | Verified connection |
| --- | --- |
| `rez-api` | Historical application; ordinary Platform development no longer requires it. Schema superset/source-copy obligations are superseded; Platform owns forward migrations. Some optional comparison tooling still references it. [`README.md`; `S/docs/decisions/2026-11-02-platform-owned-scaffold-authority.md`.] |
| Infrastructure repository | External Terraform owns queues, Lambda mappings, schedules and IAM. Exact repository identity/current deployed configuration: UNKNOWN from inspected sources. [`P/apps/workers/src/functions/sqsHandoff.ts`; `P/apps/workers/README.md`.] |
| `Rezilient-Health/rez-playwright` | Staging release deployment dispatches its `smoke-tests.yml` full suite. [`.github/workflows/deploy.yml`, `trigger-playwright-tests`.] |
| Mirth / warehouse | Warehouse identity columns exist, but runtime ownership/activation remains unresolved. No Mirth channel or application handoff was located in the bounded search. Do not infer connectivity from nearby repositories. [`S/docs/decisions/2026-11-02-warehouse-writeback-authority.md`; search scope in Verification.] |

## 2. Languages, runtimes, and tooling

| Area | Verified versions/tools |
| --- | --- |
| Platform runtime | Node **24.22.1**, npm **11.19.0**; ESM; npm workspaces and lockfile. [`.nvmrc`; `P/package.json`.] |
| Platform language/build | TypeScript `^5.7.3`, strict checking, `NodeNext` module/resolution, ES2022 target, composite project references/declarations; `tsc -b`; web Vite. [`P/package.json`; `P/tsconfig.base.json`; `P/apps/web/package.json`.] |
| Database | PostgreSQL 16 setup; CI pins PostgreSQL 16.11; Prisma/client/pg adapter **7.10.0**, `pg ^8.16.3`. [`README.md`; `.github/workflows/validate_build.yml`; `P/packages/db/package.json`.] |
| Web | React `^18.3.1`, MUI `^5.18.0`, Emotion, React Router `^7.18.3`, TanStack Query `^5.101.2`. [`P/apps/web/package.json`.] |
| Mobile | Expo `~58.0.23`, React Native `0.88.1`, React `19.3.0`; TypeScript `~6.0.3`; Expo Router, React Native Paper, Zustand. These differ from web. [`rez-mobile/package.json`.] |
| Other languages | Shell/SQL operational scripts; Python, Kotlin and Swift in the Wearables proof. Version compatibility for a new claims runtime should follow Platform, not that proof. [`scripts/`; `rez-wearables/README.md`.] |
| Lint/format | Platform root has no general `lint` or formatter script; structural/env/access-control checks and TypeScript are explicit gates. Mobile has `expo lint`. Do not invent a repo-wide Prettier/ESLint command. [`P/package.json`; `rez-mobile/package.json`.] |

Commands below are documented for future use, **not executed during this analysis**. Run from `rez-platform/` unless stated otherwise. [Source: `P/package.json`.]

| Purpose | Command |
| --- | --- |
| Local app/API/web | `npm run dev`, `npm run dev:api`, `npm run dev:web` (Make-backed) |
| Build | `npm run build`; narrower `build:api`, `build:web`, `build:lambdas` |
| Type checking | `npm run typecheck` (also builds packages) |
| Main gate | `npm run check:ci` |
| Structural checks | `npm run env:check`, `npm run definitions:check`, `npm run db:access-control:validate` |
| Database | `npm run db:generate`, `npm run db:validate`, `npm run db:migrate:status`, `npm run db:migrate:deploy` |

The local `CLAUDE.md` still names Node 24.20.0 and older setup/schema assumptions. Those conflict with current pins, runtime documentation and the accepted Platform authority decision; do not scaffold from that guide alone. [Sources: `CLAUDE.md`; `.nvmrc`; `P/docs/runtime-configuration.md`; authority decision above.]

## 3. Backend architecture

The API is **framework-light Node HTTP**, using `node:http.createServer`, a custom route dispatcher, typed controllers and explicit dependency composition. It is not an Express/Nest/tRPC application. REST-like JSON routes, streaming responses and Socket.IO realtime are present. [Sources: `P/apps/api/src/server.ts`; `P/packages/backend-api/src/app/createApiApp.ts`; `P/apps/api/src/realtime.ts`; `P/packages/backend-integrations/src/realtime/`.]

| Layer | Responsibility |
| --- | --- |
| `P/packages/contracts/src/api/` | DTOs, Zod schemas/parsers, route constants, operation identifiers |
| `P/packages/backend-api/src/` | Auth, authorization, validation, routes, controllers, HTTP response handling |
| `P/packages/backend-domain/src/` | Capability services, decisions, workflows and ports |
| `P/packages/db/src/repositories/` | Prisma queries, selections, predicates, persistence mappings |
| `P/packages/backend-integrations/src/` | AWS, Athena, Anthropic and other vendor adapters |
| `P/apps/api/src/composition.ts` and capability `composition.ts` files | Concrete process resources and constructor wiring |

[Sources: corresponding package READMEs and the example below.]

Zod 4 validates wire boundaries. `parseApiRequest` translates parser failures to invalid-request errors; `parseApiResponse` translates output failures to internal errors. Responses are capability DTOs, e.g. `{ count, organizations }`, not one universal success envelope. HTTP 500 bodies are masked as `{ error: { code: 'internal_error', message: 'Internal Server Error' } }`; other status translations must themselves be safe. [Sources: `P/packages/contracts/package.json`; `P/packages/backend-api/src/validation/ApiContractValidation.ts`; `P/packages/backend-api/src/app/apiErrorResponses.ts`; `P/packages/backend-api/README.md`.]

Representative end-to-end read, `GET /organizations`:

1. `P/packages/contracts/src/api/organizations/routes.ts` defines path/operation; sibling queries/parsers/responses define the wire contract.
2. `P/packages/backend-api/src/routes/organizationRoutes.ts#createOrganizationRoutes` requires authentication and `VIEW_ORGANIZATIONS`, parses query parameters and calls the controller.
3. `P/packages/backend-api/src/controllers/OrganizationController.ts#listOrganizations` validates input/output and calls the domain service.
4. `P/packages/backend-domain/src/organizations/OrganizationDirectoryService.ts#listOrganizations` delegates persistence and maps records to DTOs.
5. `P/packages/db/src/repositories/organizations/directory/PrismaOrganizationDirectoryRepository.ts#listOrganizations` builds filters/order, counts and reads in a Prisma transaction.
6. `P/apps/api/src/organizations/composition.ts#createPrismaOrganizationsVertical` wires them explicitly:

```ts
const organizations = new OrganizationDirectoryService(
  new PrismaOrganizationDirectoryRepository(prisma),
);

return {
  id: 'organizations',
  routes: createOrganizationRoutes(new OrganizationController(organizations)),
  summary: 'Organization directory reads.',
  title: 'Organizations',
};
```

Some existing domain repository interfaces are imported from `db`; the DB README identifies this as migration debt. For new claims code, follow capability-owned ports rather than spreading that dependency. [Sources: example service; `P/packages/db/README.md`, intended contract/known drift.]

Configuration has three owners: code defaults, database-managed non-secret settings, and deployment identity/credentials/resources. The API resolves managed settings before composition; reusable code receives typed configuration. [Sources: `P/apps/api/src/server.ts#startServer`; `P/packages/runtime-config/src/environment.ts`; `P/docs/runtime-configuration.md`.]

## 4. Data layer

Platform uses PostgreSQL through Prisma 7's `PrismaPg` adapter. Schema and SQL migration directories are selected by `P/prisma.config.ts`. The shared client validates PostgreSQL URLs, restricts non-local TLS modes, sets connection limits/timeouts and forces pooled sessions to UTC. [Sources: `P/packages/db/src/prisma/client.ts`; `P/prisma.config.ts`.]

Schema conventions: predominantly plural snake_case model/table names and snake_case columns; UUID primary keys using `gen_random_uuid()`; `created_at @default(now())`, `updated_at @updatedAt`; some dates use `@db.Date`. JSON fields use Prisma `Json`/PostgreSQL JSONB; attachments use storage keys rather than database bytes. Soft deletion is capability-specific (`archived`, `archived_at`, `active` or statuses), not a universal `deleted_at` policy. [Sources: `Schema:users`, `organizations`, `contracts`, `files`; `P/packages/db/prisma/migrations/`.]

All model citations in this inventory refer to `P/packages/db/prisma/schema.prisma`:

| Models | Relevant fields and relationships |
| --- | --- |
| `users` | Patient/staff/provider identity: UUID, role/status, `athena_id`, `npi`, affiliation IDs, `eligibility_id`. The actual eligibility relation also uses `eligibility.user_id`; do not assume every similarly named ID is a declared foreign key. |
| `organizations`, `tpas`, `health_plans`, `populations` | Employer/payer group hierarchy; organizations include `eligibility_group_id`, `payment_model`, service dates/type, restriction flags and population linkage. `payment_model` is metadata, not a ledger. |
| `eligibility` | Member/group/insurance identifiers, affiliation/source IDs, status, coverage dates, `user_id`, account-claim fields, possible-duplicate reference, upload/sync times. Warehouse additions: unique `eligibility_key`, `assigned_health_system`, `warehouse_generated_at`. |
| `eligibility_sources`, `eligibility_fields`, `eligibility_dependency_codes` | File/source mappings; folder/name pattern; external connector identity/directory/transfer time; employer/payer links. |
| `programs`, `contracts` | Program lifecycle/delivery/geography; contracts connect program and optional fallback program to employer/plan/TPA, effective dates, status, ZIP rules, `rate Float?`, archive metadata. Not a versioned service-line fee schedule. |
| `program_users`, `eligibility_programs` | Patient enrollment/status and eligibility-to-program association; eligibility/program pair has a unique constraint. |
| `user_engagements` | User FK, method, source-event type/UUID, engagement/rolloff dates; composite uniqueness plus optional unique `engagement_key` and generation timestamp. |
| `profiles`, `users`, `schedules` | Provider users have NPI; profiles link states/languages/specialties to users; schedules represent availability. No verified claims-provider credentialing/network roster. |
| `locations`, `regions`, `program_locations` | Address/city/state/ZIP/timezone, region linkage and program availability. Actual Raleigh membership/location configuration: UNKNOWN; no live rows were queried. |
| `patient_insurances`, `insurance_cards` | Member/group/plan data and patient links; insurance cards link file records. These do not establish claim adjudication eligibility. |
| `claims_sources`, `claims_fields` | Source configuration and column mappings linked to employer/payer and files. No canonical claim header/line, adjudication, remittance, payment or financial-ledger model was found in the schema inventory. |
| `files` | `storage_key`, `storage_status`, `sha256`, size/type, JSON/tags, archive flag, optional eligibility/claims source and clinical resource links. |

Scope is application-enforced through roles/grants, affiliations, restricted populations and `user_scopes`, rather than a verified universal tenant column or database RLS policy. Population precedence is organization, health plan, then TPA. A claims service must explicitly define employer and patient scopes. [Sources: `Schema:user_scopes`; `P/apps/api/src/persistence/PrismaPermissionAuthorizer.ts`; `P/packages/db/tests/shared/actorPopulationScope.postgres.test.ts`.]

Eligibility updates have concrete application code: external transfer; S3/SNS-triggered delimited-file ingestion; row commits/program enrollment; status/program reconciliation; Customer.io sync and notifications. The ingestion worker defaults disabled and also checks a repository-backed gate. Deployed activation/frequency is UNKNOWN. [Sources: `P/apps/workers/src/functions/eligibilityFileIngestion.ts`; sibling `eligibilityExternalSourceSync.ts`, `eligibilityStatusReconciliation.ts`, `eligibilityProgramReconciliation.ts`, `eligibilityCustomerIoSync.ts`; `P/packages/backend-domain/src/eligibility/ingestion/EligibilityFileIngestionService.ts`.]

Engagement storage and warehouse identity fields are verified, but an active writer/consumer was not located in the searched Platform source. The accepted warehouse decision explicitly leaves producer authentication, ownership, stale/duplicate delivery and privacy unresolved. It does **not** establish a working Mirth/S3 warehouse feed. [Sources: `S/docs/decisions/2026-11-02-warehouse-writeback-authority.md`; `P/packages/db/prisma/migrations/20260925215959_add_data_warehouse_writeback/migration.sql`; Verification search.]

Migration workflow: add reviewed forward SQL under `P/packages/db/prisma/migrations/<timestamp>_<description>/migration.sql` and update the schema. Existing migrations must remain immutable. There is no root `db:migrate:dev` script; migration creation automation is UNKNOWN. As a proposed developer workflow, Prisma's installed CLI can generate a create-only migration against an explicitly isolated development/shadow database, then the SQL must be reviewed. Verified application command is `npm run db:migrate:deploy`, which **applies access-control definitions before migrations**; test equivalent is `npm run db:migrate:test`. CI checks migration history and migration/schema parity. [Sources: `P/package.json`; `P/prisma.config.ts`; `scripts/check-migration-history.mjs`; `.github/workflows/validate_build.yml`; Platform authority decision.]

## 5. Async work, jobs, and queues

Production-style transport is AWS SQS with a Lambda handoff; local transport runs in-process without durable tracking. Action registry/composition lives in `P/packages/async-runtime/src/composition/registry.ts`; the codec serializes `{ action, data, execution_id }`. `async_action_executions` and `async_action_events` record queued/processing/succeeded/failed transitions and manual requeue. They are execution tracking, not a PostgreSQL job queue. [Sources: `P/packages/async-runtime/src/wire/asyncActionCodec.ts`; `execution/AsyncActionService.ts`; `publish/InProcessAsyncActionPublisher.ts`; `P/apps/workers/src/functions/sqsHandoff.ts`.]

Reliability limitations are material:

- `SqsAsyncActionPublisher` creates tracking before sending, may send without tracking if tracking creation fails, and reports/swallow send failures. It explicitly has **no outbox/reconciler**. [`P/packages/async-runtime/src/publish/SqsAsyncActionPublisher.ts`.]
- Ordinary per-record consumer failures are reported and acknowledged after failure tracking; automatic redelivery requires explicit retryable errors. Pending work supports partial batch failures only with the configured trigger. Do not assume all errors reach a DLQ. [`P/packages/async-runtime/src/dispatch/AsyncActionDispatcher.ts#dispatchSerializedAsyncActions`.]
- Manual replay only accepts FAILED executions; local in-process behavior does not prove durable recovery. [`P/packages/async-runtime/src/execution/AsyncActionService.ts#requeueForReplay`.]
- Queue retention, visibility timeout, retry count, DLQ wiring and alarms are UNKNOWN because infrastructure is external. Worker schedules are likewise infrastructure-owned. [`P/apps/workers/README.md`; `P/apps/workers/src/functions/sqsHandoff.ts`.]

Job examples include appointment reminders/completion, screening recomputation, eligibility operations and token refresh. The token-refresh runbook describes an intended 30-minute schedule/concurrency one requiring infrastructure provisioning; this is not proof of deployment. Execution list/detail/rerun UI is available. [Sources: `P/apps/workers/src/functions/`; `P/docs/token-refresh-cutover.md`; `P/apps/web/src/features/async-actions/`.]

**Recommendation:** retain typed action/handler boundaries, but design claims-specific transactional handoff, retry/reconciliation and business idempotency for intake, acknowledgments, pricing and ledger postings. Existing tracking alone does not prove exactly-once behavior.

## 6. File, SFTP, and storage handling

SFTP integration uses AWS Transfer Family's SDK, not a located `ssh2` client. `AwsEligibilityExternalSourceTransferAdapter.transferLatest` lists a remote directory through a connector, selects the newest matching file after the source timestamp, retrieves it into S3, and submits transfer to an internal connector. It polls for S3 objects; outbound success means a transfer ID was returned, not independently verified mailbox delivery. [Source: `P/packages/backend-integrations/src/aws/eligibility/AwsEligibilityExternalSourceTransferAdapter.ts`; matching tests.]

Eligibility parsing is custom delimited text/CSV. It can rewrite duplicate/invalid rows, rejects a greater-than-10% invalid ratio, and copies accepted input to a timestamped `parsed/` path before row processing. That behavior is inappropriate to copy unchanged for immutable raw 837 intake or all-file delivery accounting. [Sources: `P/packages/backend-domain/src/eligibility/ingestion/EligibilityFileIngestionService.ts`; `eligibilityDelimitedText.ts`.]

General files have local and S3 adapters. S3 upload uses SHA-256 over bytes and explicit AES256 server-side encryption; presigned upload/download paths exist. [Source: `P/packages/backend-integrations/src/files/S3FileStorageAdapter.ts#writeObject`, helper `sha256`; `P/packages/backend-domain/src/files/FileStoragePort.ts`; `Schema:files`.]

```ts
function sha256(content: Uint8Array): string {
  return createHash('sha256').update(content).digest('hex');
}
```

Source: `P/packages/backend-integrations/src/files/S3FileStorageAdapter.ts`.

Raw-claim object immutability, object-lock/versioning, lifecycle/retention, KMS policy and disaster recovery are UNKNOWN. Existing file deletion methods mean the generic file service is not evidence of a legally durable raw archive. [Sources: S3 adapter `deleteObject`; `P/packages/backend-domain/src/files/FileService.ts`.]

Bounded searches for `x12`, `edi`, `837`, `835`, `hl7`, `sftp`, `ssh2`, and `mirth` found no X12 parser/generator, 999/TA1/277CA/835 implementation or Mirth channels. Hits included an `x12` test string, `835` in a work register and `hl7` in insurance-package migration metadata; those do not establish protocol support. [Sources: `P/packages/core/tests/accountValidation.test.ts`; `S/source-sync/new-work-register.json`; `P/packages/db/prisma/migrations/20260127000000_add_insurance_packages/migration.sql`; Verification.]

## 7. AI / LLM integration

Anthropic is implemented via `@anthropic-ai/sdk ^0.72.1`. Adapters cover chat, patient-memory curation, insurance-card extraction and generated encounter notes. Provider-neutral interfaces separate model calls from domain services. No active OpenAI adapter was located in the inspected integration directory. [Sources: `P/packages/backend-integrations/package.json`; `P/packages/backend-integrations/src/anthropic/`; `P/packages/chat-runtime/src/model/ChatModelPort.ts`.]

The chat config's code fallback is `claude-opus-4-7`, 4,096 output tokens and three SDK retries; managed settings can override selected model/budget. These are repository constants, not a claim about vendor availability or the deployed choice. Runtime defaults bound a turn to eight rounds and 32 skill calls. No token-cost accounting or comprehensive provider rate limiter was verified. [Sources: `P/packages/backend-integrations/src/anthropic/AnthropicChatConfig.ts`; `P/packages/chat-runtime/src/runtime/ChatRuntime.ts`; `P/docs/runtime-configuration.md`.]

Prompts are code-owned TypeScript, including `P/apps/api/src/chat/persona.ts` and `P/packages/backend-integrations/src/anthropic/clinical-encounters/generatedEncounterNotePrompt.ts`. Sessions store model/persona and JSON messages/feed; tool calls store input/output/status and have unique `(session_id, model_call_id)`; AI audit events store typed event facts/payloads. These stores can contain sensitive content and are distinct from operational logs. Retention and claim-decision lineage are not established by their existence. [Sources: `Schema:ai_sessions`, `ai_tool_calls`, `ai_audit_events`; `P/packages/chat-runtime/src/model/ChatModelPort.ts`.]

**Existing chat data contract:**

- `ChatMemberContextPort.loadBaseContext` receives authenticated `patientId` plus optional session/turn/signal; `loadSkillContext` adds skill name/context kind. Outputs stay `unknown` until schema validation. Context-event logging is metadata-only. [`P/packages/chat-runtime/src/context/ChatPatientContextPort.ts`.]
- `ServiceBackedChatMemberContextPort` calls domain-backed context services and asserts returned member identity. Base and skill context are separated; memory is bounded/untrusted narrative, not authoritative eligibility. [`P/apps/api/src/chat/ServiceBackedChatMemberContextPort.ts`; `S/blueprint/engineering-standards.md`, model boundaries.]
- Tools implement the following interface and declare Zod input/output/context schemas, `kind`, review policy and side effects. The central executor validates both directions. [`P/packages/chat-runtime/src/skills/ChatSkill.ts`; `ChatSkillExecutor.ts`.]

```ts
export interface ChatSkill<
  TInput = ChatJsonValue,
  TOutput = ChatJsonValue,
> {
  execute(input: TInput, context: ChatSkillContext): Promise<TOutput>;
  manifest: ChatSkillManifest<TInput, TOutput>;
}
```

Composition registers capabilities explicitly in `P/apps/api/src/chat/composition.ts`; the Anthropic adapter translates validated tools/context to provider requests. This is a tool/service architecture, not a verified generic SQL or vector-retrieval endpoint. [Sources: composition; `P/packages/backend-integrations/src/anthropic/AnthropicChatModelAdapter.ts`.]

**Recommendation:** expose a narrow claims reader behind a domain port, adapt it as a `READ` skill with no side effects, derive patient scope from `ChatSkillContext`, and return bounded validated DTOs. A separate service needs an authenticated service contract not presently established here. Persist claims-assistance model/prompt/input-reference/output/reviewer decisions explicitly; do not assume conversational transcripts constitute adjudication audit evidence.

## 8. Security, PHI, and compliance patterns

| Concern | Verified pattern / limitation |
| --- | --- |
| Authentication | Bearer JWT authentication with Prisma-backed identity, bcrypt password hashing, refresh rotation, Redis-backed MFA infrastructure. Browser access tokens stay in memory; refresh uses HttpOnly cookie; mobile uses its separate token contract. [`P/apps/api/src/persistence/PrismaJwtAuthTokenService.ts`, `BcryptPasswordHasher.ts`, `PrismaPreTokenMfaService.ts`; `P/packages/backend-api/src/auth/RefreshTokenCookie.ts`; `S/blueprint/engineering-standards.md`.] |
| Authorization | Route grants plus database-backed role/resource/population scope, write-body policy and audits. Do not rely solely on UI roles or token hints. [`P/apps/api/src/persistence/PrismaPermissionAuthorizer.ts`; `P/packages/backend-api/src/authorization/`.] |
| Service identity | Trusted `x-rez-*` identity headers are a test seam, disabled by default and not enabled by deployable composition. A production claims-to-chat service-auth contract is UNKNOWN. [`P/packages/backend-api/src/auth/BearerAuthContextResolver.ts`.] |
| Audit | `user_action_audit_logs` records actor/grant/allow-deny/resource/population/subject; `logs` supports operational/domain actions; PHI attestations and effective-user sessions have dedicated models. No tamper-proof/WORM guarantee verified. [`Schema:user_action_audit_logs`, `logs`, `phi_access_attestations`, `effective_user_sessions`; `S/docs/decisions/2026-10-16-audit-log-recording-conventions.md`.] |
| Field protection | Eligibility identifier suffix protection uses bcrypt. Demographics remain ordinary schema fields; comprehensive field encryption was not verified. [`P/packages/backend-integrations/src/aws/eligibility/BcryptEligibilityIdentifierProtector.ts`; `Schema:users`, `eligibility`.] |
| Encryption | S3 upload requests AES256; remote PostgreSQL connections enforce explicit certificate-verifying TLS configuration. Actual DB volume encryption, HTTPS termination, key rotation and backup encryption: UNKNOWN. [`P/packages/backend-integrations/src/files/S3FileStorageAdapter.ts`; `P/packages/db/src/prisma/client.ts`.] |
| Secrets | Private ignored environment files for local use; GitHub Actions secrets, AWS OIDC roles, SSM parameter retrieval and runtime IAM credential chains appear in deployment/config patterns. No secret values were copied. [`P/docs/runtime-configuration.md`; `.github/workflows/deploy.yml`; `.gitignore`.] |
| PHI approval / BAA | Production insurance AI has an explicit PHI approval setting; this does not establish BAA coverage for claims or all LLM use. Vendor contracts and claims-specific approval: UNKNOWN. [`P/docs/runtime-configuration.md`, credentials/prerequisites.] |
| Retention | No unified verified retention/deletion policy for raw claims, AI transcripts, audit records or ledger evidence. Existing archive flags are not retention guarantees. [`Schema:files`, `ai_sessions`, `user_action_audit_logs`.] |

**Logging inconsistency:** the API README excludes query strings/raw sensitive data from ordinary logs, but `P/apps/api/src/requestLogging.ts#logRequestOnFinish` emits URL/path, actor ID, IP and user agent. `redactCredentialQueryValues` masks credential-like names, not arbitrary PHI search values. Async failure tracking also saves `error.message`. New claims code should use metadata allowlists and opaque references, and must not assume these generic log paths sanitize claim data. [Sources: `P/packages/backend-api/README.md`; request logger; `P/packages/async-runtime/src/execution/AsyncActionService.ts#toErrorDetails`.]

## 9. Frontend (if present)

The web app uses React/Vite/MUI/Emotion/React Router and TanStack Query. Features separate routes, pages, views/components and state. Shared primitives/theme live in `P/packages/frontend-react/src/`; application session and protected routing live in `P/apps/web/src/shared/session/` and `src/app/`. [Sources: `P/apps/web/package.json`; `P/apps/web/src/features/tasks/`; `P/packages/frontend-react/src/theme/theme.ts`; `P/apps/web/src/app/ProtectedAppRoutes.tsx`.]

API clients are typed SDK classes with injected `HttpTransport`, bearer auth and response parsers; web hooks obtain transport/token from session. [Sources: `P/packages/client-sdk/src/async-actions/AsyncActionExecutionsClient.ts`; `P/apps/web/src/features/async-actions/state/useAsyncActionExecutionsClient.ts`.]

Useful review-screen references:

| Existing surface | Reusable pattern |
| --- | --- |
| `P/apps/web/src/features/tasks/` | Board/list views, filters, assignment, priority and detail drawer |
| `P/apps/web/src/features/async-actions/` | Execution list/detail, statuses and confirmed rerun |
| `P/apps/web/src/features/eligibility/` | Sources, record detail, filters and account-claim actions; “claim” here means account claiming, not insurance adjudication |
| `P/packages/frontend-react/src/ui/table/` | Table cells, loading/empty states and pagination |

Role rules differ by surface: eligibility includes SUPER/ADMIN/OPERATOR; tasks include SUPER/ADMIN/PROVIDER/TELEPRESENTER; operator access to patient charts is denied. New claims-review roles require backend policy as well as UI gating. [Source: `P/apps/web/src/shared/session/roleAccess.ts`.]

Listing conventions put the title/action above a full-width table and use ten-row defaults with 10/25/50/100 page sizes; documented exceptions exist. Reuse shared primitives instead of copying a historical screen indiscriminately. [Sources: `S/docs/decisions/2026-10-08-staff-listing-page-layout.md`; `S/pattern-cards/shared-ui-primitives.md`.]

## 10. Testing

Platform tests compile TypeScript and run Node's built-in `node:test`/`node:assert`. Each workspace owns `tests/`, with test-only helpers/in-memory adapters under `tests/helpers/`. Real database suites use `*.postgres.test.ts`. [Sources: `P/package.json`; package manifests; `P/packages/backend-integrations/tests/aws/eligibility/AwsEligibilityExternalSourceTransferAdapter.test.ts`; `S/blueprint/engineering-standards.md`, Testing.]

| Suite | Command from `rez-platform/` |
| --- | --- |
| API composed flows | `npm run test:api` |
| Workers | `npm run test:lambdas` |
| Packages / package unit tests | `npm run test:packages`; `npm run test:unit --workspace @rez-platform/backend-domain` |
| PostgreSQL integration | `npm run db:migrate:test`, then `npm run test:database`, only against an isolated test DB |
| Web | `npm run test:web` |
| Complete Platform suite | `npm test` / `npm run check:ci` |
| Mobile, from `rez-mobile/` | `npm test` (Jest), `npm run test:e2e` (Maestro runner); `npm run verify` includes broader checks |

[Sources: `P/package.json`; `P/packages/db/package.json`; `rez-mobile/package.json`; `rez-mobile/.maestro/README.md`.]

DB test configuration requires a PostgreSQL database name matching `integration.*test`; integration suites run serially and the current script expects 32 compiled PostgreSQL files. Synthetic rows use random UUIDs and explicit cleanup. AWS adapters accept injected clients/wait functions so tests record calls without network access. A universal development seed workflow and numerical coverage threshold were not established; real persistence evidence is required for constraints, transactions and races. [Sources: `P/packages/db/package.json`; `P/packages/db/tests/shared/actorPopulationScope.postgres.test.ts`; AWS transfer test above; `S/blueprint/engineering-standards.md`.]

Browser end-to-end release testing lives in external `rez-playwright`; no local command for its suite is asserted. No tests/builds were run here because the request restricted execution and data/service access. [Source: `.github/workflows/deploy.yml#trigger-playwright-tests`.]

## 11. Environments, deployment, and operations

Local `.env` loading and shell override behavior are documented; local defaults select simulated booking, local files, in-process jobs and disabled optional live integrations. Explicit `REZ_PLATFORM_LOCAL_LIVE` opts into vendor families. Managed non-secret settings include chat/model budgets and delivery controls. An opt-in can enable vendor writes, not merely reads. [Source: `P/docs/runtime-configuration.md`; `P/packages/async-runtime/src/composition/platformEnvironment.ts`.]

CI uses GitHub Actions. `validate_build.yml` checks runtime pins, builds/tests API/packages/database/web, protects migrations and compares schema to migrations; mobile has separate verification/native-build workflows. [Sources: `.github/workflows/validate_build.yml`, `mobile-verify.yml`, `mobile-native-build.yml`.]

Deployment code builds API/migration Docker images, publishes through ECR/ECS, builds Lambda artifacts, and deploys static web assets to S3/CloudFront. Docker runtime uses the non-root `node` user; a separate migration entrypoint applies access-control definitions then migrations. Terraform resources themselves are external. [Sources: `P/Dockerfile`; `P/scripts/migrate-entrypoint.sh`; `.github/workflows/deploy.yml`; `P/apps/workers/README.md`.]

The workflow maps merged main PRs to test, prereleases to staging, and stable Latest releases to production; manual targets also include development/pilot/brian/test/staging. Production has no manual workflow route. These are configured pathways, not confirmed deployments. [Source: `.github/workflows/deploy.yml`, event/env/release-policy sections.]

Observability includes structured request/worker context, Bugsnag, an operational logger UI with AWS log/report support, and deployment Slack notifications. Actual alert thresholds, claims SLOs, DLQ alarms and backup recovery objectives are UNKNOWN. [Sources: `P/apps/api/src/requestLogging.ts`; `P/apps/workers/src/shared/logContext.ts`; `P/packages/backend-integrations/src/observability/BugsnagErrorReporter.ts`; `P/apps/logger/src/awsLogs.ts`; `.github/workflows/deploy.yml`.]

## 12. Conventions and guardrails

New work follows current Platform evidence, accepted architecture decisions, the active blueprint and workspace definitions. Archived parity material and old `rez-api` comments are historical evidence, not current authority. [Source: `S/docs/decisions/2026-11-02-platform-owned-scaffold-authority.md`.]

- Use capability folders and explicit composition; contracts own wire types, domain services own decisions, adapters own persistence/vendor protocols. Root barrels remain public facades. [`S/blueprint/engineering-standards.md`; `S/pattern-cards/backend-composition-roots.md`; package READMEs.]
- Follow observed TypeScript conventions: PascalCase services/classes, camelCase methods/DTOs, snake_case persistence mapped at the DB boundary, `.js` import specifiers under NodeNext. [`P/tsconfig.base.json`; organization example in section 3.]
- New ports should belong to the capability/runtime owner; avoid adding production dependencies on test doubles or transitional DB-owned domain interfaces. [`P/packages/db/README.md`; `S/blueprint/engineering-standards.md`.]
- Extend DTO/parser/SDK/UI together where affected; update canonical workspace metadata and generated documentation through definitions tooling. [`P/repository-workspaces.json`; `P/package.json`, `definitions:*`; package READMEs.]
- Preserve migration history and enforce backend authorization/audit for every new resource. Permission changes require the focused audit-policy review/checks described by the standards. [`scripts/check-migration-history.mjs`; `S/blueprint/engineering-standards.md`, Permissions.]
- Substantial implementation uses a durable work item and fresh ticket-specific branch, with scope, security impact, evidence and remaining risks in the PR. A mandatory exact branch-name grammar was not established. [`S/blueprint/work-contract.md`, New Work Intake and PR Evidence Packet.]

Documentation homes are root/package READMEs, `P/docs/`, `S/docs/decisions/`, `S/blueprint/`, `S/pattern-cards/`, `.agents/skills/` and `.claude/commands/`. The local `CLAUDE.md` contains known drift described above. No applicable `AGENTS.md` was found in the root checkout search. [Sources: directory inventory; cited guidance.]

## 13. Reuse opportunities and gaps for the claims platform

Recommendations below are design proposals grounded in inspected capabilities; they are not assertions that claims workflows already exist.

| Claims platform need | Existing capability in this repo (with path) | Gap or recommendation |
| --- | --- | --- |
| SFTP intake | AWS Transfer connector adapter: `P/packages/backend-integrations/src/aws/eligibility/AwsEligibilityExternalSourceTransferAdapter.ts` | Build all-file enumeration, stable-file detection, per-file receipt and restart-safe delivery state; do not use latest-file-only semantics. |
| Raw file archive | SHA-256/S3 storage: `P/packages/backend-integrations/src/files/S3FileStorageAdapter.ts`; `Schema:files` | Archive original bytes before parsing; define immutable keys, retention and encryption policy; make intake/hash identity explicit. |
| X12 parsing/acknowledgments | No implementation found; search scope in Verification | Select and validate 837P/I parsing and 999/TA1/277CA/835 generation, partner companion guides and certification fixtures separately. |
| Job queue | `P/packages/async-runtime/`; `P/apps/workers/src/functions/sqsHandoff.ts` | Add reliable transactional dispatch/reconciliation, explicit retry/DLQ handling and idempotency; current best-effort behavior is insufficient evidence for financial correctness. |
| Canonical claim storage | `Schema:claims_sources`, `claims_fields` only | Add claim/header/line, source envelope, revision, adjudication and lifecycle models with provenance and uniqueness rules. |
| Versioned reference data / fee schedule | `Schema:contracts` has dates and a Float rate; terminology exists in `Schema:terminology_codes` | Create immutable effective-dated schedule versions and line-level pricing provenance; use an explicit exact-money representation. Do not copy Float for financial postings. |
| Eligibility lookup | `P/packages/backend-domain/src/eligibility/EligibilityDirectoryService.ts`; `Schema:eligibility` | Define coverage-as-of-service-date, authoritative feed, freshness, identity matching and evidence snapshots; application enrollment alone is not a claims decision. |
| Provider validation | `Schema:users`, `profiles`; `P/packages/backend-api/src/routes/providerDirectoryRoutes.ts` | Define external provider/NPI/network/credentialing authority and date-sensitive matching. |
| Review queue UI | `P/apps/web/src/features/tasks/`, `async-actions/`; shared table primitives | Reuse presentation/assignment patterns; create claims-specific statuses, review permissions, concurrency and decision reasons. |
| Claude assistance with decision logging | `P/packages/backend-integrations/src/anthropic/`; `Schema:ai_tool_calls`, `ai_audit_events` | Create claims-specific prompt/version/input-reference/output/reviewer records, PHI approval and retention; keep deterministic adjudication authoritative. |
| Payment ledger | No financial-ledger model found in `P/packages/db/prisma/schema.prisma` | Model employer funding, balances, postings, reversals and reconciliation explicitly; prevent duplicate postings and use exact amounts. |
| Audit trail | `Schema:user_action_audit_logs`; `P/packages/backend-api/src/authorization/` | Preserve actor/resource scope and add immutable claim state/decision history; assess tamper evidence and retention. |
| Read-only data service for chat | `P/packages/chat-runtime/src/skills/ChatSkill.ts`; `P/apps/api/src/chat/composition.ts` | Add scoped READ skill over narrow DTOs; independently secure any network service. Never accept model-supplied patient identity as authority. |
| Notifications/alerts | `P/packages/backend-integrations/src/notifications/`; Bugsnag adapter; async execution UI | Reuse adapters with PHI-minimized messages; add aged-work, transfer-failure, acknowledgment-deadline, reconciliation and DLQ alerts. |

A stack-aligned phase 1 can use a separate deployable with the same TypeScript/Node, contracts/domain/adapters, PostgreSQL/Prisma and React/MUI conventions. **Recommendation, not an existing scaffold:** keep claims persistence/deployment boundaries explicit until ownership is decided, and integrate later through a narrow authenticated reader. Reusing the whole API composition would also pull in unrelated runtime dependencies. [Basis: `P/apps/api/src/composition.ts`; package boundaries in section 3.]

Avoid copying: latest-only transfer; best-effort SQS publishing/ordinary-error acknowledgment; raw URL/error logging; Float rates for ledger amounts; legacy schema-superset assumptions; unresolved warehouse consumers; proof-only Wearables/MPI as the application baseline. [Sources: sections 1, 4–8 and their cited implementations.]

## 14. Open questions

1. Where should claims run: new Platform deployable, separate npm root/repository, and separate database/schema or shared persistence? No claims module is defined in the inspected workspace inventory. [`P/repository-workspaces.json`; schema inventory.]
2. Who owns the authoritative eligibility/engagement feed, and is Mirth involved? What freshness and service-date coverage guarantees apply? Warehouse runtime adoption is explicitly unresolved. [`S/docs/decisions/2026-11-02-warehouse-writeback-authority.md`.]
3. Which trading partners, X12 versions/companion guides, acknowledgment deadlines and test-certification processes apply? No implemented X12 contract was located. [Verification search.]
4. Which employer funding/payment rules, provider network authority and fee-schedule sources apply? Existing affiliation/contracts/provider metadata does not answer those questions. [`Schema:organizations`, `contracts`, `users`, `profiles`.]
5. What are the approved retry/DLQ, duplicate/correction/reversal and outbound-delivery confirmation rules? Existing generic async and transfer behavior has the limitations above. [Sections 5–6.]
6. Which infrastructure repo/resources will provide queues, buckets, keys, schedules, network controls and alerts? Actual provisioning was not inspected. [`P/apps/workers/README.md`.]
7. What PHI/BAA approvals, retention/legal-hold, encryption/key-management, audit immutability and recovery objectives cover claims and Claude-assisted review? Existing insurance AI approval is not evidence for claims. [`P/docs/runtime-configuration.md`; section 8.]
8. Which staff roles may review or override claims, and how are employer/population scopes applied? Existing UI roles are capability-specific. [`P/apps/web/src/shared/session/roleAccess.ts`; `P/apps/api/src/persistence/PrismaPermissionAuthorizer.ts`.]
9. What authenticated service-to-service protocol will connect claims to chat, and which claims fields may leave that boundary for the model? Current chat ports are in-process abstractions. [`P/packages/chat-runtime/src/context/ChatPatientContextPort.ts`; `skills/ChatSkill.ts`.]
10. Which checkout should be the implementation baseline, and are local proof/MPI additions intended for adoption? This analysis used the root checkout, not the IDE's Junction worktree. [Recorded Git status and Verification.]

## Verification

Inspected read-only: Git HEAD/status and directory inventories; root `README.md`, `CLAUDE.md`, `.nvmrc`; Platform/root and selected app/package manifests, TypeScript/Prisma configuration; complete Prisma model-name inventory and selected model definitions; warehouse migration; organization route/controller/service/repository/composition; auth/permission and request/error-handling paths; async publisher/tracker/dispatcher/worker; eligibility ingestion/transfer and related repository/worker source areas; file storage/hash implementation; Anthropic config/adapter and chat model/context/skill/composition contracts; selected frontend task/async/role/SDK code; unit-test adapters and PostgreSQL fixture examples; validation/deployment Docker/workflow code; runtime documentation; accepted authority/warehouse decisions and relevant engineering/work-contract sections. Individual supporting paths are cited throughout.

Searched `x12`, `edi`, `837`, `835`, `hl7`, `sftp`, `ssh2`, `mirth` in bounded tracked Platform/Scaffold/script/workflow source/config/documentation. Excluded generated/dependency/vendor/archive/evidence directories, lockfiles and large files from that content scan. Also searched non-generated Platform TypeScript for warehouse identity/engagement writers and AI usage/cost/rate-limit evidence. Negative findings mean **not located within this scope**, not proof of absence from all branches, history or external systems.

Skipped: private `.env` files, database dumps, `.data/`, `DB_SYNC_*` contents, live databases, credentials, real patient/member data, generated Prisma clients, node_modules/build outputs, alternate `.worktrees/`, untracked MPI/synthetic-data contents, broad archived evidence, external repositories (including `rez-mirth`, infrastructure, warehouse and Playwright), browser/connected services and live deployments. No dependency installs, application startup, tests, migrations, external-service calls, commits or deployments were performed. The sole intended repository write is this handoff document.
