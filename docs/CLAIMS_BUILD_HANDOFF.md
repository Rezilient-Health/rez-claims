Part 2: Project Build Handoff

WakeMed Claims Platform: Build Specification and Agent Handoff (v1.0, Dec 16, 2026). Working repo name: rez-claims.

0. How to use this document

This is the engineering authority for the build. If the deck and this document disagree, stop and flag it. If something is marked DECISION, use the stated default and keep it configurable.

Hard rules for every agent:

Money is integer cents. Never use floats. Convert to decimal strings only when serializing X12.
Claude never calculates or sets an amount. All dollar math is deterministic. Claude output is advisory and must pass validation.
Raw 837 bytes are never modified or deleted. Archive before parsing.
No PHI in logs, errors, prompts, fixtures or tests. Use opaque IDs and synthetic data only.
Every step is idempotent. A retry must never create a duplicate claim, payment, ledger entry, or outbound file.
Never invent X12 code values, rates, or contract terms. Use the implementation guides and signed fee schedule. If missing, stop and ask.
Humans own (agents prepare, humans approve): fee schedule sign-off, balancing rules, payment approval and release, PHI controls, and denial rules.
Follow rez-code conventions: read CLAIMS_PLATFORM_STACK_HANDOFF.md and rez-platform engineering-standards.md. Do not follow the stale CLAUDE.md.
1. Purpose and scope

Build an internal claims-processing pipeline that receives WakeMed 837 claims from FinThrive, prices them against one contracted fee schedule, pays them from employer-funded accounts, and returns acknowledgments and an 835 remittance. It is not a TPA adjudication engine. The price is fixed by contract.

In scope: 837P/837I intake, 999/TA1/277CA, duplicate checks, eligibility and provider validation, fee schedule pricing, Claude-assisted exception handling, review UI, 835 generation, payment runs with manual approval, and a ledger.

Out of scope: benefit rules, accumulators, NCCI/medical necessity, COB, appeals, multiple health systems, 837D, 276/277 inquiries, NACHA generation, member portal, and the RH App integration (phase 2, design only).

2. Business context
Flow: WakeMed sends an 837 to FinThrive, which delivers it to our S3 SFTP exchange. We acknowledge, price against the fee schedule, collect funds from the employer's FBO account, pay WakeMed, and return an 835.
Eligibility: Members must be engaged with Rezilient, Raleigh-based, and on an active employer.
Legal: McDermott advised no TPA license is needed because this is direct contracting with no adjudication. Keep denial logic narrow and get McDermott to review denial language.
Dates: testing starts Jan 19, 2027. Test claims arrive Jan 19–21 and in the weeks of Jan 18 and 25, with seven test patients. A manual test 835 is due about Dec 23. Go-live is Mar 1, 2027.
Volume: about 20 employees in the pilot, roughly 20 claims a month.
Fee schedule: The April copy is marked "proposed" and the amendment is unsigned. It uses code ranges and covers inpatient and outpatient CPT and revenue codes. WakeMed won't circulate it internally.
3. Architecture
text
FinThrive → [S3 exchange: inbound] → I1 poller → [S3 raw archive] + receipt
 → I3–I7 x12 parse/validate/map → 999/TA1 → [S3 exchange: outbound]
 → C1–C4 intake edits, duplicate check → 277CA → [S3 exchange: outbound]
 → PostgreSQL job queue
 → A1–A8 eligibility, provider, pricing, exceptions, disposition, adjustments, Claude check
      ├ finalize → result outbox
      └ hold → review UI → decision → result outbox
 → O1–O5 835 build, balancing gate, deliver, track acks
 → P1–P6 run, funding check, approval, ledger, reconcile

Deployables (one repo): worker (pipeline and schedulers), api (review and payment API), web (React review UI). One PostgreSQL database. Two S3 locations: the existing exchange bucket and a new raw archive.

Environments: dev (local folder adapter, Docker Postgres), test (S3 test prefixes, ISA15 = T), prod (ISA15 = P). DECISION: if ISA15 doesn't match the environment, reject with a TA1 and quarantine (confirm against the guide).

4. Stack and conventions
Area	Choice
Runtime	Node 24.22.1, npm 11.19.0, ESM
Language	TypeScript 5.7+, strict, NodeNext, ES2022, .js import specifiers
Database	PostgreSQL 16, Prisma 7 with the pg adapter, forward-only SQL migrations
Validation	Zod 4 at every boundary (files, API, AI output, config)
UI	React 18, Vite, MUI 5, TanStack Query, React Router 7
AI	@anthropic-ai/sdk, model claude-sonnet-5-5
AWS	S3 via SDK v3, SSE enabled, least-privilege IAM
Test	node:test, *.postgres.test.ts against an isolated database
CI	GitHub Actions, Docker (non-root node user)
Naming	snake_case tables and columns, UUID PKs, created_at, updated_at, *_cents for money

Code layering (adopt the Platform style): contracts (Zod DTOs) → domain services (decisions, own their ports) → adapters (Prisma, S3, Anthropic) → explicit composition roots. No frameworks beyond Node HTTP.

5. Repository layout
text
rez-claims/
├── packages/
│   ├── x12/            pure TS, no I/O: tokenizer, envelope, 837P/I, 999, TA1, 277CA, 835
│   ├── contracts/      Zod schemas: canonical claim, DTOs, config
│   ├── domain/         intake, eligibility, pricing, decisions, remittance, payments (ports)
│   ├── db/             Prisma schema, migrations, repositories
│   └── integrations/   s3, anthropic, clock, local-folder adapter
├── apps/{worker,api,web}/
├── fixtures/           synthetic 837/835 files and expected outputs
├── docs/
└── scripts/            test-835 generator, loaders
6. Data model (minimum)
Table	Key columns
inbound_files	receipt_id, s3_key, etag, size, sha256, archive_ref, received_at, status, duplicate_of
x12_interchanges, x12_groups, x12_transactions	control numbers (ISA13, GS06, ST02), version, usage_indicator, validity, errors, file link
claims	id, receipt_id, transaction_id, clm01, claim_type (P/I), billed_cents, member_ext_id, billing_npi, employer_ext_id, status, canonical JSONB, schedule_version_id
claim_lines	claim_id, line_no, code_system, code, modifiers, rev_code, units, billed_cents, dos, allowed_cents, paid_cents, co45_cents, schedule_entry_id, pricing_trace JSONB
claim_status_history	claim_id, from, to, reason_code, actor (system or user), at
claim_jobs, dead_letters	idempotency_key (unique), status, attempts, next_attempt_at, locked_by, locked_at, last_error (no PHI)
fee_schedules, fee_schedule_entries	version, status (PROPOSED, SIGNED, SUPERSEDED), effective range, signed_by, source_doc_ref. Entry: setting, code_system, code_start, code_end, modifier rules, basis (PER_UNIT, FLAT, PER_DIEM, PERCENT_OF_CHARGES, DRG), rate_cents or percent_bps
roster_members, employers, wakemed_providers	external ids, dob, names, engaged_status, raleigh flag, coverage dates, employer active dates, NPI, effective dates, loaded_from snapshot
ai_decision_log	claim_id, purpose, prompt_version, input_hash, output JSONB, tokens, latency, outcome
review_tasks, review_actions	claim_id, hold_reasons[], assignee, decision, reason, actor, at
outbound_files	kind (999, TA1, 277CA, 835), control numbers, s3_key, sha256, delivery_state, ack_state
control_number_sequences	scope, last_value (transactional increments)
payment_runs, ledger_entries, funding_accounts	run_id, employer, payee, net_cents, trn, state. Ledger is append-only: type, amount_cents, posting_key (unique), bank_ref
audit_events	actor, action, entity, entity_id, at (no PHI payloads)

Claim state machine:
RECEIVED → PARSED → ACCEPTED | REJECTED_INTAKE → QUEUED → PRICING → PENDED | FINALIZED → REMIT_READY → REMITTED → PAYMENT_APPROVED → PAYMENT_INITIATED → SETTLED | RETURNED. Zero-pay claims go FINALIZED → REMITTED. Denied claims go FINALIZED (denied) → REMITTED. Every transition writes claim_status_history and an audit event.

7. X12 module (packages/x12)

Pure functions, with no S3 or database calls.

Tokenizer: derive delimiters from the fixed-width ISA (element separator at position 4, repetition at ISA11, component at ISA16, segment terminator after ISA16). Do not hardcode *, :, ~.
Versions: 837P 005010X222A1, 837I 005010X223A2, 835 005010X221A1, 999 005010X231A1, 277CA 005010X214, plus TA1. Confirm each against the licensed implementation guides.
837 mapping (from samples): member ID in 2010BA NM109 (qualifier MI); billing NPI in 2010AA; payer in 2010BB; SBR09 = CI; CLM01 claim ID; CLM02 total charge; professional lines SV1 (code in SV101, units SV104); institutional lines SV2 (revenue code SV201, HCPCS in SV202, charge SV203, units SV205); line dates DTP*472; bill type in CLM05 for 837I.
Do not rely on equality between ISA06 and 1000A NM109. The samples differ, so use configured IDs from the Rezilient companion guide.
Inbound checks: ISA13 equals IEA02, GS06 equals GE02, ST02 equals SE02, SE01 equals the actual segment count, and counts match IEA01 and GE01.
835 builder: BPR, TRN, N1 PR/PE, LX, CLP, SVC, CAS, AMT*B6, SE counts, and unique ISA/GS/ST numbers from control_number_sequences. CLP01 returns CLM01. CLP07 is a generated payer claim control number.
Invariants (enforced in code):
per line: billed = paid + Σ CAS amounts
per claim: CLP04 = Σ line paid, and CLP03 = Σ line billed
per run: BPR02 = Σ CLP04 (adjusted for any PLB)
segment counts in SE are exact
Correction to my earlier note: duplicates are not CLP02 = 22 (that is a reversal). A duplicate denial is CLP02 = 4 with CARC 18.
Prerequisite: Rezilient must supply the 5010 implementation guides and code lists. Agents must not build code tables from memory.
8. Pipeline stages

S1 EDI Gateway (I1–I9)

I1 polls the inbound prefix on a schedule and records every object. A file is "stable" when its size is unchanged across two polls or it is older than 60 seconds. The app has read-only inbound access and never deletes.
I2 copies bytes to the archive, verifies SHA-256 after the copy, and stores archive_ref. If verification fails, stop and alert.
Identical content (same hash) is logged as a duplicate receipt and not reprocessed. Different content with a reused ISA13 gets a TA1 rejection. Confirm both rules against the guide.
Invalid transaction sets get a 999 (or TA1 for interchange failures) and are quarantined, never enqueued.
I8 enqueues one job per accepted claim, keyed by receipt, ST control number, and CLM01.

S2 Claim Intake (C1–C4): required-field edits, payer ID match, NPI check-digit validation, CLM02 equals Σ line charges, valid dates, CI filing indicator, supported claim types. Exact duplicate (same CLM01, NPI, member, dates) is rejected in the 277CA. A potential duplicate (different CLM01, same member, NPI, DOS, and codes) becomes a review hold in A5. 277CA statuses use the STC category and status codes from the guide.

S3 Pricing and Decisions (A1–A8): see sections 9 and 10. Hold reasons are MEMBER_NOT_FOUND, NOT_ELIGIBLE_ON_DOS, PROVIDER_NOT_ON_LIST, CODE_NOT_ON_SCHEDULE, AMBIGUOUS_CODE_MATCH, POTENTIAL_DUPLICATE, BILLED_LESS_THAN_ALLOWED, INPATIENT_METHOD_UNSET, SCHEDULE_NOT_SIGNED, UNSUPPORTED_BILL_TYPE, AI_DISAGREES, AI_LOW_CONFIDENCE, BALANCE_ERROR.

DECISION (denials): at launch, no automatic denials. Every non-clean claim holds. A reviewer may deny only with a reason from an approved list (CARC codes), which Jamie and McDermott must approve before use.

Job queue: PostgreSQL table with SELECT … FOR UPDATE SKIP LOCKED (raw SQL through Prisma), exponential backoff, N attempts, and then a dead-letter row plus alert. A reconciler job re-drives stuck locked_at jobs. Do not use the Platform's SQS async runtime.

9. Pricing specification

For each line, in order:

Setting: 837P → PROFESSIONAL. 837I bill type 11x → INPATIENT, 13x → OUTPATIENT. Anything else → hold UNSUPPORTED_BILL_TYPE.
Schedule: the SIGNED version effective on the line's date of service. In prod, PROPOSED schedules are unusable (SCHEDULE_NOT_SIGNED). In test, they are allowed behind a flag.
Candidates: entries whose code range, modifiers, and setting match.
Resolution: exact code beats range, and a narrower range beats a wider one. A tie or zero candidates means hold, with Claude optionally ranking candidates (section 10).
Allowed: PER_UNIT = rate_cents × units. PERCENT_OF_CHARGES uses integer basis-point math with half-up rounding. Inpatient bases (PER_DIEM, DRG) stay disabled until decision 4 is settled (INPATIENT_METHOD_UNSET).
Paid: if billed ≥ allowed, paid = allowed. If billed < allowed, apply ENFORCE_LESSER_OF. DECISION: until the signed contract answers it, the flag is unset and the line holds as BILLED_LESS_THAN_ALLOWED.
Adjustments: CO-45 = billed − paid. No PR adjustments unless cost-sharing is confirmed (decision 3).
Store the schedule version, entry ID, and full pricing trace on every line.
10. Claude integration
Use	Input	Output (Zod-validated)
Code mapping	Code, modifiers, setting, deterministic candidate entries	entry_id (from candidates only) or none, confidence (high, medium, low), reasoning
Cross-check	De-identified lines, priced result, schedule excerpt	agree, discrepancies[], confidence
Review notes	Hold reasons, trace	Short reviewer summary

Rules:

Claude may only choose among entries the deterministic code supplied. A chosen ID outside the candidate list is invalid.
Invalid or unparseable output counts as low confidence and the claim holds.
Auto-finalize requires: all rules pass, amounts balance, cross-check agrees with high confidence, and no hold reason.
Send minimum-necessary input: no names, member IDs, addresses, or claim identifiers (use opaque tokens), and omit or generalize dates when not needed. This reduces PHI exposure but does not replace BAA and retention approval.
Set effort low or medium, cap max_tokens, set timeouts and retries, and add a budget guard.
Log purpose, prompt version, input hash (not raw input), output, tokens, latency, and outcome in ai_decision_log.
Mode flag AI_ASSIST_MODE: off, synthetic_only, or live. In off, nothing auto-finalizes and every claim goes to one-click review. This is the default until the BAA is approved.
Sample a random slice of auto-finalized claims for weekly human review during the pilot.
11. Review UI (apps/web)

Queue with filters (status, hold reason, age, employer) and a detail view showing parsed claim data, pricing trace, eligibility evidence, Claude recommendation, and history. Actions: approve as priced, override a line (reason required), deny (approved reason list only), and resolve a duplicate. All actions write review_actions and audit_events. Roles: reviewer, payment approver, admin. DECISION: use simple internal authentication with a role table for phase 1, consistent with Platform's bearer-JWT patterns. Backend policy enforces roles. UI gating alone isn't enough. Reuse the Platform's table and list layout conventions.

12. Remittance and payment
Remittance trigger: configurable ON_APPROVAL, ON_INITIATION, or ON_SETTLEMENT. The default comes from decision 1.
Run: one run per payee, per employer funding account, per approval batch. DECISION: confirm with Alex. Each run gets a unique TRN, generated by us, that must be given to whoever issues the payment.
Funding: the run total must not exceed the available FBO balance. If it does, the run waits in AWAITING_FUNDS and an alert is sent. No partial release without Alex's approval.
Approval: a person who did not prepare the run must approve it (segregation of duties). Approval is manual at launch.
Ledger: append-only entries (FUNDING_RECEIVED, PAYMENT_RESERVED, PAYMENT_INITIATED, PAYMENT_SETTLED, PAYMENT_RETURNED, REVERSAL) with unique posting_key. Balances are derived, never stored. At launch the authorized user records bank references manually. NACHA generation is phase 2.
Zero-pay claims get an 835 only, pending WakeMed's confirmation. Held claims get neither. Only confirmed bank status advances settlement.
13. Security, PHI, operations
IAM: read-only on inbound, write-only (no delete) on outbound, write-once on the archive with Object Lock. SSE on all buckets. TLS with certificate verification to the database.
Logging: structured, opaque IDs only. Never log URLs with identifiers, raw error messages from parsers, or file contents.
Audit: every state change and human action. Add tamper evidence if feasible. Retention is a compliance decision and is not set here.
Alerts: file with no 999 sent, stuck jobs, dead-letter rows, acknowledgments missing or mismatched, claims aging past a threshold, funding shortfalls, reconciliation breaks.
Secrets: follow the Platform pattern (GitHub OIDC, SSM or equivalent). Never commit values.
14. Testing
Fixtures: the sample 837P, 837I and 835 are fictional references and a starting point. The sample 835 answers only the 837P, so build the 837I 835 case ourselves.
Golden tests: 837 → canonical claim, canonical claim → 835, 999, TA1 and 277CA outputs.
Property tests: money and balancing invariants across random claims.
Independent pricing: QA builds expected prices separately (script or spreadsheet) and compares to the engine.
Reliability tests: replay, kill-worker-mid-job, duplicate file delivery, retry idempotency, dead-letter path.
Scenario set for WakeMed testing: clean professional, clean facility, multi-line, multi-unit, modifier variant, code not on schedule, exact duplicate, potential duplicate, unknown NPI, ineligible member, billed less than allowed, zero-pay, bad ISA, and a reused control number.
Database tests: *.postgres.test.ts against an isolated test database.
15. Work packages (24) and schedule

Sizes match the deck's 160 person-days. Class: Y = agent-led, P = agent-assisted with human review, N = human-owned.

WP	Scope	Days	Class
A1	Repo, CI, tooling, docker-compose, local adapter	7	Y
A2	DB foundation, job queue, dead letters, audit, control sequences	8	P
B1	x12 core: tokenizer, envelope, control checks	4	Y
B2	837P/I parsers and canonical mapping	8	Y
B3	S3 intake, archive, receipts, stable-file detection	5	Y
B4	999, TA1 generation and X12 validation	4	Y
B5	Intake edits, duplicate check, 277CA	4	P
C1	Fee schedule model, loader, versioning	7	P
C2	Roster, employer and provider loaders	8	Y
D1	Eligibility and provider checks	6	P
D2	Pricing engine with range resolution	10	P
D3	Exception checks, disposition, adjustments	8	P
D4	Claude integration, decision log, mode flag	8	P
D5	Auto-finalize, result outbox, balancing gate	4	P
E1	Review API	4	P
E2	Review UI	6	Y
F1	835 builder and invariants	8	P
F2	Delivery to S3, response handler	6	Y
F3	Manual test 835 and facility test cases	4	P
G1	Payment runs, funding check, approval	8	N
G2	Ledger and posting rules	7	N
G3	Reconciliation and bank-reference handling	6	P
H1	End-to-end WakeMed test support, QA hardening	10	P
H2	Runbook, monitoring, pilot	10	P

Sprint plan:

Dec 16–23: A1, A2 start, F3 (manual test 835 script from the sample files and the fee schedule), companion guide draft, fee schedule structure (C1 start).
Dec 24–Jan 18: B1–B5, C1–C2, D1–D2, D5, F1–F2 on the happy path.
Jan 19–Feb 14: WakeMed test claims, D3–D4, E1–E2, exception paths, duplicate handling, G1 start.
Feb 15–Mar 1: G1–G3, H1–H2, employee pilot.
16. Open decisions and defaults
#	Decision	Default until resolved
1	ACH, check or both; 835 timing	Manual payment; 835 trigger configurable
2	Signed fee schedule; lesser-of rule	Production pricing blocked; billed < allowed holds
3	Patient cost-sharing	None; no PR adjustments
4	Inpatient pricing method	Inpatient lines hold
5	FinThrive IDs and companion guide	Configurable values; placeholders in test
6	Facility 835 case; zero-pay	Build our own; zero-pay 835 only if WakeMed agrees
7	Roster source	CSV snapshot for the pilot
8	BAA and retention	AI_ASSIST_MODE=off; synthetic data only
9	S3 layout and Object Lock	Separate archive bucket, confirm with infrastructure
10	Staffing	Confirm before committing dates
11	Payment run grouping; UI authentication	Defaults in sections 11 and 12
17. Blockers to clear this week
The 5010 implementation guides and code lists, in the team's hands.
S3 exchange layout, naming, and retention, and a new archive bucket (the infrastructure Terraform repo is external).
The signed fee schedule, or at least a structured working copy for testing.
FinThrive submitter ID, ISA05 qualifier, and payer ID.
Named owners for four engineering roles.
The BAA and retention answer from compliance.
18. Acceptance gates
Gate B/C: parse all fixtures, return 999 and 277CA, and hold a versioned, dated fee schedule.
Gate D/E: independent price comparison matches to the cent, and held claims reach the review UI with evidence.
Gate F: balanced 835 for professional and facility claims, delivered to the outbound prefix and accepted by WakeMed in test.
Gate G: approved payment, ledger entries, and reconciliation against bank references.
Gate H: WakeMed sign-off, pilot complete, runbook tested, Sam's go-live decision.
