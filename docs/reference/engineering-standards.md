---
title: Engineering Standards
summary: The compact implementation and review rules governing current Rez Platform development and hardening.
order: 3
---

# Engineering Standards

These standards apply to new platform development, reviewed hardening,
refactors, and agent-generated code. Pattern cards provide the deeper review
lens and current evidence; migration material is archive provenance only.

## Execution

- State assumptions, selected scope, success criteria, and verification for
  non-trivial work.
- Select `ai`, `hybrid`, or `human` implementation mode when prepared work
  starts. Mode controls code-edit authority, never the applicable standards or
  review depth.
- Record AI, confirmed human, and mixed contributions at path/work-slice
  granularity. Do not infer line-level authorship from Git after overlapping or
  generated changes.
- Commit each cohesive contributor slice before another contributor edits or
  review begins. Use the Jira slug and explicit human, AI, or mixed authorship
  trailer, preserve prior contributor commits, and record parent/resulting SHAs
  in the ignored contribution ledger. Declare the active contributor, base, and
  expected paths before edits so dirty work can be attributed without guessing.
- Make the smallest evidence-backed change that satisfies the work item or
  approved campaign scope.
- Size hardening before implementation. Fast work runs in one pass, approved
  Standard batches run continuously, and Deep work pauses for review at each
  boundary.
- Match verification to semantic risk. Do not duplicate the same primitive
  invariant test at every mechanical call site or rerun the full final gate
  after every safe batch.
- Keep diffs surgical; record unrelated cleanup separately.
- Introduce shared abstractions only after concrete repetition proves one
  semantic invariant and a valid owner: normally three instances, or two with
  demonstrated correctness, security, or drift risk. Similar syntax with
  different policy stays local or follows a visible convention without sharing
  implementation.
- Use focused checks to diagnose while editing, then run the proportional final
  gate once and report only material results.

## Platform Authority And Database Evolution

Follow the [Platform authority decision](../docs/decisions/2026-11-02-platform-owned-scaffold-authority.md).
Current code and tests establish observed behavior; accepted standards and
scoped decisions govern intended design. New and materially changed code follows
those standards within the requested scope. Record unrelated drift separately,
and surface broader behavior, ownership, or scope changes.

- Platform owns its schema and reviewed forward migrations. There is no ongoing
  requirement to adopt legacy API schema changes or remain a source-copyable
  schema superset.
- Preserve existing data, migration history, supported consumer contracts, and
  security policy. Review destructive changes, backfills, and compatibility
  transitions explicitly; retirement of parity does not authorize them.
- Keep migration immutability, schema/migration consistency, and real database
  coverage. Schema changes do not activate deferred product behavior.
- Legacy API evidence answers explicit historical questions only. Mobile's
  unfinished migration retains its separate authority and shared tooling.

## Contracts And Architecture

- Contract packages use stable API language and never expose Prisma/source model
  props as the public DTO.
- Rules that decide which actions or options are valid — such as availability,
  eligibility, pricing, routing, or resource capacity — live in a backend domain
  capability when they must be shared by UI, agents, integrations, or multiple
  clients. Frontends consume the decision DTO and own presentation; they do not
  reconstruct the authoritative rule from raw resources.
- Shared helpers own mechanical parsing, query encoding, and normalization;
  verticals own filter vocabulary, allowed fields, joins, scopes, masks, and
  audit behavior.
- Shared core utilities own proven vocabulary-free mechanics such as nullable
  ISO serialization, calendar and wall-time validation, date-only arithmetic,
  and stable collection normalization.
- Treat a private helper as a core-extraction smell when its name, inputs, and
  output contain no vertical vocabulary and the same mechanic already appears
  across packages. Preserve its exact null, empty-value, timezone, and ordering
  semantics when promoting it; business constants and policy stay vertical-owned.
  Helper length and a generic-sounding name are not sufficient evidence by
  themselves. Prefer an existing shared primitive, or require concrete repeated
  behavior before adding one. Route framework- or layer-specific mechanics to
  their owning shared package (`frontend-react`, backend API authorization,
  contracts, and so on) rather than treating `core` as a miscellaneous drawer.
- Controllers do not import persistence adapters or rebuild response DTOs.
- Capability clients depend on runtime-neutral transport ports. Concrete HTTP
  adapters are named after their library, use its real types and error guards,
  and receive an app-configured client so base URL, credentials, interceptors,
  and timeouts have one composition owner.
- Axios remains the default for finite REST/OAuth requests. A browser protocol
  that requires incremental response delivery, such as POST with server-sent
  events, uses a separately typed streaming port and an explicitly named Fetch
  adapter; do not broaden the finite `HttpTransport` or switch unrelated calls.
- Finite platform API adapters preserve the safe error message, HTTP status,
  and machine-readable error code in a transport-neutral SDK error. Consumers
  choose retry, reset, or other recovery from the code, never from message copy
  or Axios-specific response objects.
- Backend handlers return transport-neutral response values, including
  `AsyncIterable` streams, and never receive the Node/Express response object.
  The HTTP adapter owns headers, backpressure, chunk writes, and disconnect
  cancellation; wire contracts own event encoding and validation.
- Model/agent runtimes expose provider-neutral transcript and stream events.
  Provider blocks stay inside integration adapters; model capability inputs use
  canonical, transform-free JSON contracts rather than reusing URL/query
  schemas whose coercion cannot be represented faithfully as JSON Schema.
- Model-provider adapters reduce raw streams to neutral text deltas and complete,
  validated capability calls. Thinking/reasoning, partial tool JSON, raw
  lifecycle blocks, credentials, and incomplete/refusal stop details never
  enter platform contracts or persisted transcripts.
- Provider strict-tool compilation is optional and must be proven against the
  complete composed tool set; provider schema subsets and complexity limits are
  not a safety boundary. The provider-neutral runtime parses the original full
  contract before execution or commit. Represent union-shaped terminal outputs
  with explicit object envelopes and validate their discriminator/envelope
  agreement rather than sending a top-level union to a provider.
- When a model runtime requires every round to select exactly one capability or
  terminal action, enforce that invariant with the provider's tool-choice and
  parallel-call controls. A system prompt documents the protocol but does not
  enforce it; plain model text must never bypass the committed terminal-action
  boundary.
- Model capabilities receive authenticated identity and resource scope from the
  runtime context, never from model-supplied input. Registries reject duplicate,
  malformed, unknown, and reserved capabilities before or during execution.
- Patient-facing model runtimes load a narrow authenticated context projection
  automatically rather than relying on the model to request basic identity,
  service state, patient type, timezone, or recent-visit facts. Authoritative
  records control routing and eligibility; generated patient memory is labeled
  as untrusted narrative data, bounded before provider submission, and used only
  for continuity or preferences. Provider payloads omit internal patient ids.
- A model does not iterate backend decision APIs one candidate at a time when a
  bounded aggregate use case is reusable. Put provider/location fan-out,
  eligibility-preserving fallback order, failure isolation, deduplication, and
  result limits behind a backend-domain service; the agent supplies intent and
  authenticated-derived preferences, then receives one JSON-safe result.
- Do not spend another model round copying a validated authoritative result into
  a terminal action when deterministic presentation policy can construct and
  validate that action directly. Automatic greetings and other fact-only copy
  should likewise use authoritative projections rather than asking a model to
  reinterpret past/future or identity fields. Keep result sets UI-sized before
  they cross the model boundary.
- Patient-only model surfaces authorize the concrete user actor and accepted
  patient roles before request parsing or model/runtime work. A service identity
  is not a patient even if it presents patient-like role metadata, and the
  patient id always comes from the authenticated session.
- Production composition has explicit collaborators; in-memory adapters and
  fixture authorization never hide behind production defaults.
- Each deployable backend has one composition root: bootstrap owns process
  lifecycle, the root resolves configuration and process-scoped resources once,
  and nested vertical factories receive those values explicitly rather than
  reading `process.env` or reacquiring global clients.
- Load dotenv files only in local executable tooling. Parse `process.env` once
  at each deployable boundary into typed app and capability configuration; do
  not retain a raw environment map or let reusable factories default back to
  global process state. Shared config libraries own reading mechanics and
  secret-safe errors, while semantic defaults stay with the owning capability.
- Runtime classification fails closed: a missing environment is `unknown`, not
  local. In-process transports, local storage, fixture adapters, and other
  local-only behavior require an explicit local, development, test, or CI
  classification. Typed boolean, numeric, and enum readers reject malformed
  configured values instead of interpreting arbitrary strings as enabled.
- Preserve stable public facades while splitting large internals into a small
  number of role-named modules.
- Migration rungs are delivery units, not permanent module boundaries. Once a
  capability is active, retire transitional facades and rung-era terminology
  so one supported workflow has one obvious domain entry point.
- Split a complex resource into sibling domain capabilities when its workflows
  have distinct decisions and lifecycles. Mirror that split in runtime
  composition when it improves navigation; do not mechanically force the same
  topology onto wire contracts or persistence adapters.
- Lay out a migrated vertical as one top-level folder with capability sub-folders
  (write workflow, reads, notifications) plus an explicit `shared/` for genuinely
  cross-capability ports; a file lives with the capability that uses it, and the
  persistence package mirrors equivalent capability ownership and naming rather
  than identical directory topology. Persistence may add adapter-specific
  sub-slices when schema, transaction, ingestion/reconciliation, vendor-fact, or
  independently testable persistence boundaries justify them.
- Prefer cohesive capability modules over migration-era micro-modules. A helper,
  policy, or vocabulary file earns an independent module when it has multiple
  meaningful sibling consumers, owns an independently testable policy, or
  defines an injected/public boundary implemented outside the capability.
  Field mapping is a distinct role: when a capability owns multiple
  representation changes or a field-heavy transformation, group them in a
  role-named mapper module even when an individual mapper has one caller. The
  service should read as orchestration rather than a mixture of workflow and
  record, command, persistence-input, or wire-DTO construction.
- Keep adapter-facing ports independently named even when their declarations are
  short; the filename makes dependency inversion and composition visible. Do not
  create one-function mapper/helper micro-modules for trivial local projections;
  keep those local or group related boundary mappings in one capability mapper.
- At the API edge, consolidate sibling one-route modules when they share one
  controller, permission shape, and composition lifecycle. Preserve explicit
  route factories for separately registered domain capabilities rather than
  preserving migration-rung files that differ only by path and audit action.
- The domain capability owns the repository port it consumes. Persistence
  packages implement that shape and own schema-specific records and mapping;
  domain services never import a repository contract from the database package.
- Name source files by module role. Use PascalCase when the filename names a
  primary exported class, interface, type, port, adapter, controller, service, or
  component (`AppointmentBookingService.ts`, `FileStoragePort.ts`). Use camelCase
  for functional or vocabulary collections such as workflows, policies, mappers,
  configuration, actions, and events (`bookingWorkflow.ts`,
  `schedulingPolicy.ts`, `appointmentAsyncActions.ts`). A secondary class
  inside a cohesive functional module does not change the module's role. Test
  filenames mirror the source module's casing. A role filename may rely on its
  containing capability or slice folder for subject context; qualify the subject
  when sibling files of the same role share one folder.
- Use `index.ts` for package, vertical, or capability facades that deliberately
  fan in multiple public modules or hide internals. Avoid one-symbol barrel
  chains, and do not export internal mapper helpers solely because a migration
  rung originally introduced them as separate files.
- Common platform errors use named factories that own the standard machine code
  and HTTP status pair (`invalidRequest`, `forbidden`, `notFound`, and so on).
  Vertical-specific codes remain visible as factory overrides; callers do not
  repeat raw code/message/status object literals throughout the platform.
- Repeated strings become an owned vocabulary, not automatically a core enum.
  Put truly platform-wide identity/protocol values in `core` (for example,
  `UserRole`); put wire and cross-consumer vertical values in `contracts`; put
  internal lifecycle states in the domain/runtime package that owns the state
  machine; and use generated persistence enums inside DB adapters when they are
  the authoritative schema vocabulary. Identical spellings do not imply one
  concept (`PRIMARY` care versus `PRIMARY` family account role, or `PROVIDER`
  user role versus schedule/resource type).
- Prefer an `as const` value object plus a derived union type over TypeScript
  `enum`. It supplies runtime values for comparisons, Zod schemas, and adapter
  inputs without emitted enum behavior. Consumers import the owning vocabulary
  rather than restating string unions or arrays; contextual subsets remain near
  their policy owner and are composed from the canonical values.
- Build boundary schemas from the owned value object; do not maintain a raw
  `z.enum([...])`, a separate string union, and comparison literals as parallel
  definitions of the same concept. When runtime and persistence vocabularies
  differ, the adapter maps explicitly to the generated schema enum instead of
  leaking persistence casing or names into the runtime owner.
- Constructing a domain/platform error is side-effect free. The error carries
  reportability intent, while the API, worker, or process catch boundary invokes
  an injected vendor-neutral reporter. Expected client errors are quiet by
  default; unexpected and server failures report unless explicitly overridden.
- Concrete reporting SDKs live in backend integrations and are initialized by
  the deployable composition boundary. Reporting metadata is deliberately
  bounded and never includes request bodies, query strings, credentials, raw
  vendor responses, or patient/member values.
- A serialized message that crosses a process boundary (queue, worker, wire) has
  one codec that owns encode/decode and validates on decode; producers and
  consumers never hand-roll the field mapping in two separate places.
- Timeline/list GETs remain side-effect free. Read acknowledgements and other
  client-visible state transitions use explicit command endpoints so caching,
  retries, prefetch, and background reads cannot silently mutate state.

## Authentication And Session Security

- Rez Platform authentication uses the Platform HS256 JWT
  service for browser, mobile, HTTP, and realtime. Send access JWTs through the
  standard Bearer header; do not introduce a server-side auth session, opaque
  platform session token, or custom identity header.
- Access and refresh tokens use separate required secrets and configured
  positive lifetimes. A refresh succeeds only when the presented JWT matches
  the exact `users.refresh_token` value, atomically rotates that value, and
  invalidates replay. Logout and deactivation revoke the persisted token.
- Web access JWTs live only in application memory. Web refresh JWTs are
  persisted only in the API-owned `refresh_token` HttpOnly session cookie.
  Neither JWT may be persisted in localStorage or sessionStorage; a
  response-level refresh token retained for mobile compatibility must be
  ignored by browser code.
- Production cookies use `Path=/`, `HttpOnly`, `Secure`, and
  `SameSite=Strict`. Local/test may omit `Secure` and use `SameSite=Lax`, but the
  page and API must keep the same hostname. Failed refresh and signout clear
  the cookie.
- Browser clients refresh once on boot, coalesce concurrent refresh attempts,
  and retry a qualifying authenticated 401 at most once. Mobile keeps the POST
  refresh-body contract and stores tokens only in native operating-system
  secure storage.
- The current Platform authentication contract uses a one-hour access JWT and a
  rotating 24-hour refresh JWT, making 24 hours the sliding inactivity limit.
  The browser refresh cookie is a session cookie. A different absolute or
  inactivity limit is a reviewed security-contract change, not a client
  preference.
- MFA for covered accounts binds `user_mfa` verification to a stable `device_id`. A browser
  may persist only the non-secret device identifier in localStorage; possession
  of that value conveys no authentication authority. Single-use MFA challenges
  live in Redis for 10 minutes, delivery uses SendGrid, and verified devices expire at
  the established 05:00 UTC boundary seven calendar days later.
- Protected web routes remain gated until required MFA succeeds, and every
  covered refresh re-checks the device record. This is the Platform enforcement
  boundary: do not claim that ordinary API authorization carries MFA assurance
  unless the backend is explicitly changed to enforce such assurance.
- Production starts only with the required JWT secrets/lifetimes and Redis plus
  SendGrid MFA infrastructure. Authentication configuration fails closed; logs
  and error metadata exclude passwords, JWTs, cookie values, MFA codes, and
  credential-bearing request data.

## Permissions, Roles, And Sensitive Data

- Route grants express intent; they do not replace the complete Platform
  permission policy.
- Preserve ordered grant fallbacks as one any-of policy, not multiple
  required policies. The first allowed grant owns the allow audit; when every
  candidate fails, the final fallback owns the deny audit and message.
- Resolve permission authority and row-scope actor context from authoritative
  Platform tables, not session hints.
- Keep operation grants, resource/subject scope, restricted-population scope,
  masks, write-body policy, audit, and post-write behavior distinct and tested.
- Follow the audit recording conventions in
  [`2026-10-16-audit-log-recording-conventions.md`](../docs/decisions/2026-10-16-audit-log-recording-conventions.md):
  record the accepted operation intent with Platform values.
- When adding or changing an endpoint, permission policy or handler audit
  enrichment, review its grant, effective action, patient attribution, subject
  and JSON against those conventions. Run the database-free audit-policy lint
  for route-policy changes; review handler enrichment separately because the
  lint inspects only static route metadata. Documentation-only edits do not
  require manual audit-row verification.
- Maintain affected audit exception matches, informational action references,
  rationale and citations together. Record new post-cutover review questions
  in the exception catalog, linked to the supporting decision, rather than
  leaving them only in private session notes. See the recording conventions'
  maintenance section for catalog fields and focused verification commands.
- An audit subject type always comes with a subject id; only a create may set
  the type first and backfill the id.
- Users are never audit subjects; other involved users go in json.
- Audit json does not repeat the subject id or `json.data`; `CREATE_` and
  `REGISTER_ID_CARDS` actions may retain the subject id as a best-effort fallback;
  meaningful before/after deltas remain, as defined in the recording conventions.
- Lists, options and searches have no audit subject by default. When an
  operation serves one specific existing record's workflow, it may identify
  that record as its subject, even when results come from a general catalog.
- Choose that contextual subject by the operation's purpose. Appointment care
  and documentation use the appointment; encounter-audit review uses the
  encounter under review; task collaboration and reminders use the task.
  These choices describe workflow context, not a requirement to select the
  highest ancestor in the data model.
- A URL parameter, filter, launching screen or available relationship alone
  does not establish a contextual subject. The operation must explicitly
  identify the context and validate its relevant associations through the
  normal authorization and application flow.
- Where records have multiple or evolving parent relationships, document the
  subject choice for the particular operation. Do not infer a universal parent
  rule from the current schema or an existing audit policy; keep unresolved
  choices explicit.
- Patient attribution remains separate in `resource_user_id`; users are never
  audit subjects. Selecting a contextual subject does not change permission
  checks, authorization ordering or denial-recording behavior.
- Use current capability and audit decisions to establish workflow intent.
  Inspect historical evidence only for an explicit question; record uncertainty
  where the accepted rationale is not established.
- A custom audit `action` describes the operation, not access; use a different
  grant when access differs. Action reuse across endpoints needs a documented
  exception for entry points closely related in function, such as the recording
  conventions' shared attachment-read and photo-ID registration actions. Their
  grants and audit context may differ.
- Pass `subjectId` to `auditLogs[i].update` only for a create's backfill (the
  row's action must start with `CREATE_`, or equal `REGISTER_ID_CARDS` with
  subject type `files`, and have no subject yet); set known ids with
  `subjectIdSource`. Other backfills drop the whole update.
- Resolve the stored patient when only a record ID is supplied. When a route
  asserts both patient and record IDs, authorize the asserted patient first,
  then prove the association before accessing or changing the requested data.
  Missing appointments may leave an audited row with no patient.
- Audit `allowed=true` records the initial permission result, not request
  completion. Flag proven later refusals with `scope_denied` or
  `ownership_denied`; patient association refusals also use
  `reason: 'patient_mismatch'`. Preserve responses and do not infer denial
  reasons from status codes; follow the recording conventions for each case.
- Skip an audit row only where the accepted audit policy permits it, with a
  citation to its controlling decision or documented exception.
- Do not encode vendor coverage or product eligibility as actor
  permission. Authorization answers who may act for a resource; backing-system
  support answers whether a backing system serves that resource. Enforce and test both
  without creating a second access-policy abstraction.
- Enforce PHI/PII field reduction in repository selects before mapping.
- Durable docs cite structural evidence and use synthetic examples; never copy
  real patient, member, user, or clinical values.
- Missing required shared security behavior becomes an explicit prerequisite
  and blocks completion of the affected work.
- HTTP and realtime clients authenticate with the same verified access JWT;
  the server derives current identity and every joined room. Clients never
  choose a user/resource room, and domain events declare an explicit authorized
  audience rather than falling back to a global broadcast.

## Frontend And UI

- The shell and route tree own role access, nav visibility, and home redirects;
  page-level hiding is not authorization.
- Routes/providers own loading, mutation, URL, session, and navigation state;
  pages/views own composition and rendering.
- When two surfaces in one app read the same capability, share app-owned query
  option builders for the query key and fetcher while each route/provider owns
  enablement, URL and selection state, and composition. Keep React Query out of
  runtime-neutral clients and headless packages.
- Share semantic presentation — labels, selectors, status treatment, detail
  bodies, and an interaction component proven identical across consumers —
  while preserving consumer-specific containers such as patient cards and staff
  tables. Split a page that mixes its shell with several resource views, but do
  not split cohesive components by line count or build one polymorphic component
  that absorbs materially different interactions.
- Multi-stage UI workflows centralize stage guards and dependent-selection
  resets in one pure, tested state model. Changing an upstream choice clears
  stale downstream choices rather than relying on coordinated component effects.
- Workflow implementation follows the approved interaction and result
  composition, not merely its step labels. If the approved workflow requires
  backend-derived result cards,
  define the smallest safe read-model widening before building the screen; do
  not replace the interaction with a generic wizard to fit a thinner contract.
- Map the intended composition to existing Platform primitive families before
  styling.
- Promote table, form, filter, state, action, and notification primitives as
  coherent families when reuse is proven.
- Show each write failure once, next to the input the user would fix or retry:
  inline in an open dialog, drawer, editor, or form, or as a toast after a
  one-shot action such as a button, toggle, menu item, or drag. Never show it
  both ways, and never not at all. See
  [Failure feedback placement](../docs/decisions/2026-10-01-failure-feedback-placement.md).
- Staff listing pages open with a header (title, description, and the rounded
  "Add <Resource>" action on the right), have no Refresh or Clear filters
  buttons in the filter bar unless a surface-specific decision restores them
  (Contracts does), and default to 10 rows per page. Embedded lists skip the header. See
  [Staff listing page layout](../docs/decisions/2026-10-08-staff-listing-page-layout.md).
- Unsupported controls are either absent or explicitly approved inert
  placeholders tied to tracked follow-up work. They never perform fake behavior.
- UI cleanup uses current Platform evidence and approved design decisions. Classify gaps before editing and do not
  widen backend contracts inside a visual cleanup slice.
- Realtime events refresh the same authoritative query keys used by initial
  reads; polling remains an explicit recovery strategy where delivery is not
  guaranteed. Mutation cache updates are idempotent and preserve pagination and
  timeline scroll invariants.
- Streamed UI state distinguishes optimistic user input and partial assistant
  preview from committed server history. After a terminal completion, rehydrate
  the canonical session before treating the feed as authoritative; cancellation
  and clear abort the active stream rather than racing a stale local append.
- Agent UIs render only terminal action variants owned by accepted contracts and
  backed capabilities. Historical or provider-suggested write cards stay absent
  until their review, idempotency, authorization, and audit boundaries exist.

## Writes And External Effects

- Write routes preserve accepted authorization, body policy, request audit, and
  post-write audit behavior.
- When an audit action depends on request data, declare that derivation as
  permission-policy data and resolve it before body-policy evaluation and audit
  creation. Do not create an incorrectly named audit row and try to repair its
  action from the controller after the write.
- External integrations separate the vendor-neutral domain lifecycle, reusable
  vendor client/adapter, concrete persistence adapters, and per-runtime
  composition. Multi-step vendor writes retain one facts snapshot through
  confirm or rollback; deployable apps never become capability libraries, and
  integration packages never hide concrete DB clients.
- Use the selected general-purpose HTTP client for ordinary REST/OAuth seams,
  while retaining vendor-specific transport ports and error policy. Do not
  replace official SDK/protocol clients such as SQS, SendGrid, Statsig, Redis,
  or Socket.IO with a generic HTTP wrapper.
- A read-side decision such as an available-slot response does not replace
  write-time enforcement. Mutations revalidate concurrency, authorization, and
  other critical invariants at the authoritative write boundary.
- Do not enable a state-transition control as a generic scalar update when the
  accepted transition also owns logs, audit enrichment, notifications, workflow
  advancement, durable work, or realtime publication. A read-only projection
  may land first; the write control waits for one domain lifecycle that commits
  the local transition and dispatches its required post-commit effects.
- Route handlers publish durable side-effect envelopes; dispatchers and adapters
  own external systems.
- A generic lifecycle event stays owned by the capability that emits it, while
  capability-specific interpretation belongs to the affected vertical. For example,
  Tasks emits task completion, but Appointments recognizes scheduling-task
  vocabulary and performs appointment booking. Compose the affected vertical's
  handler into the shared worker registry; do not move its vendor calls or
  business rules into the event-producing vertical.
- When one local business transition spans several related rows, commit those
  rows in one transaction before publishing durable or realtime effects. A
  post-commit effect may observe only committed state; it never repairs a
  partially applied local transition.
- When a cross-vertical transaction creates a linked resource, the workflow's
  domain owner keeps the business rules while its persistence adapter composes
  the linked capability's transaction-safe row/history writer. Do not copy that
  capability's create SQL or call a top-level service that opens a nested
  transaction; run its normal post-commit effects once, after the outer commit.
- A resource attachment composes over the shared file lifecycle: create and
  upload a private staged file through Files, then let the consuming capability
  atomically claim only READY, unassociated files whose creator/owner matches
  its policy. The resource capability owns association, row access, touch/log,
  and delete ownership; Files keeps storage state and binary retrieval. Nested
  content reads re-prove both resource access and exact file membership before
  delegating to Files, and generic user-file reads exclude claimed resources.
- A transition that emits once-only effects from an old/new state comparison
  must make the read, comparison, state write, and history write serializable.
  Map serialization conflicts to an explicit retryable domain conflict instead
  of allowing concurrent callers to both publish the same completion effect.
- Classify post-commit effects explicitly. Required durable envelopes remain
  visible failures; accepted best-effort notification, realtime, or workflow
  effects are reported with resource context without pretending the committed
  local transition rolled back.
- A streamed terminal action is not success until the session/proposal state is
  committed. Persist through an ownership-proving, concurrency-aware port before
  emitting the terminal action/completion events; a failed commit emits neither.
- Long-lived sessions shared across replicas enforce active-session uniqueness
  and optimistic concurrency in the database. Explicit session ids are scoped
  to the authenticated owner and active state, and a commit atomically compares
  owner + active state + expected version before incrementing it.
- Session hydration is side-effect free. Clearing an active session is
  owner-scoped and idempotent, and increments the concurrency version while
  ending the row so an already-running turn cannot commit after the clear.
- Vendor calls, retries, workers, and idempotency land as separate evidence-backed
  slices when the current slice does not require them.
- Interdependent runtime mode gates (for example a transport mode and its queue
  configuration) are cross-validated at process startup and fail loud there, not
  lazily on first use.
- A fire-and-forget in-process transport records no durable execution, so failure
  recovery such as requeue is a durable-transport-only capability; document that
  asymmetry at the seam and never infer recovery behavior from local runs.
- Shared audit or ledger tables preserve their exact persisted
  (action, type, status) values in one vocabulary module — mirror them including inconsistencies, never
  normalize a status a reader filters on, and re-export generated enums rather
  than hand-mirroring them.

## Testing

- Every workspace owns one `tests/` tree whose capability folders mirror `src`;
  reusable fixtures, builders, recorders, and in-memory adapters live under
  `tests/helpers/`, never a competing `testing/` tree.
- Production TypeScript projects, package barrels, and runtime composition do
  not include or export test doubles. Cross-package reuse is explicit through a
  test-only package subpath such as `@platform/db/test-helpers`.
- A test belongs to the highest boundary it exercises: utilities and contracts
  stay low, repository semantics stay with persistence, policies and workflows
  stay with domain, transport boundaries stay with backend API, and composed
  cross-package flows stay with the deployable app.
- Each package test command can compile and run its own suite; the root command
  remains the complete merge gate. Future affected-package CI must include
  reverse dependents, not only directly changed packages.
- In-memory tests prove deterministic policy and boundary behavior. Claims about
  database defaults, constraints, joins, transactions, rollback, isolation, or
  races require real persistence coverage.

## Completion Gate

A PR is not ready because it compiles. It must show the governing work item,
relevant product decisions and current Platform evidence, selected slice and non-scope,
security/role impact, focused verification, remaining risks, and follow-up. A
migration-dossier update is additionally required only for explicitly scoped
mobile migration work while that program remains active.
