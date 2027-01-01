# Claims implementation reference

[Build order and Jira coverage](docs/BUILD_GOAL.md) · PM3 and PM4 comparison checks await review. Production publication stays disabled.

Start with the current item in [Status](docs/STATUS.md), its [phase checklist](docs/PHASES.md) and [open decisions](docs/DECISIONS.md). Use the [build specification](docs/CLAIMS_BUILD_HANDOFF.md), [stack handoff](docs/CLAIMS_PLATFORM_STACK_HANDOFF.md), [sources](docs/SOURCES.md) and [engineering standards](docs/reference/engineering-standards.md) for the affected area.

## Claims workflow and delivery requirements

1. **Manual and AI parity.** Every assisted workflow needs a complete manual path with the same application services, permissions, evidence, confirmations, audit obligations and outcomes. Test disabled, unavailable, declined and interrupted assistance. Never silently execute a fallback decision.
2. **Default-off processing.** Disable unsupported, uncontracted and unapproved claim types, settings and methods by default. Enforce employer and version flags in both API and worker. Preserve disabled submissions for review without pricing, payment or transmission. Test both states.
3. **Fee schedules first.** Prioritize verified 837P and 837I schedules. Check service dates, location, service, modifiers, units and applicable plan. Distinguish absent, competing, expired and zero rates. Never infer rates from models or fixtures. Isolate additional scenarios until verified.
4. **Workflow governance.** Each changed or new workflow requires a diagram and catalog coverage, accountable role, server authorization, audit trail and role-specific UI with evidence and next action. Audit review, decline, referral, resolution and reopening separately. Verify rendering and mobile layouts. Require approval for the exact revision.
5. **Demo isolation.** Mirror user-facing workflows with independent Demo data, preferences, routes, actions and history. Restrict scripts to Demo and controlled tests. Exercise Operations with synthetic inputs through real application services.
6. **Continuous delivery.** Continue independent authorized work during PR review, routine QA and external delays. Record blockers, decisions and next steps. Respect explicit pauses, human approvals and dependencies on affected actions.
7. **CI verification.** Check required runs for the PR head and the resulting main merge commit. Record commit IDs, run links and pending checks. Diagnose failures, fix them and verify reruns. Avoid duplicate billed runs and preserve validation strength.
8. **Separate readiness states.** Record implementation, local verification, sandbox verification, human acceptance, partner validation and production readiness independently with evidence and blockers per item. Tests, merges and synthetic results grant no approval or permission to activate production.

## Phase tracking

Keep Status, the checklist and the README summary aligned. Record the previous item, active item and status, next concrete action and next item in the phase. Include the branch, scope, verification results, outstanding decisions and blockers in the handoff. Preserve dated evidence. Use `awaiting_review` until required human acceptance is recorded.

## Workflow diagrams

Start with the [workflow index](docs/WORKFLOW_INDEX.md) to trace each decision to its diagram, implementation and regression checks. Keep the source links in `scripts/workflow-index.mjs` and the scenario suite mapping current. After building, run `npm run inventory` and include the refreshed index with the workflow. Distinguish proposed branches from executable paths and record gaps in the source document. Preserve prior revisions in Git.

Every new claims workflow requires a supporting Mermaid diagram and an entry in [the workflow catalog](docs/workflows/catalog.json) in the same change. Update the diagram when any decision, actor, handoff, outcome or exception changes. Include the manual route and applicable approval gates. Map new actions, routes and scenarios in the catalog and extend the coverage check for new command families. Verify rendering under Operations → Settings → Workflow diagrams on desktop and mobile. Run `npm run check` before handoff.

Keep a new or changed revision awaiting approval until an authorized decision for that exact revision is recorded. [Approval records](docs/workflows/approvals.json) are keyed by workflow ID with the full `revision` printed by `node scripts/workflow-coverage.mjs`, ISO `date` and `decision` ticket key. Never infer approval from a passing test, PR merge or implementation status. Preserve earlier approvals in Git history.

## Workspace boundaries

Treat every surface outside Demo as a production workflow under development. Share presentation and rules where useful. Verify on mobile and desktop that opening Demo never requests Operations receipts.

## Claim processing

- FinThrive submits the 837. Archive and verify the original bytes before parsing. Preserve the original through corrections, retries and reprocessing. Return the 835 to FinThrive through the configured outbound exchange.
- Keep the claims patient ID distinct from the claim ID. Treat unresolved identity, eligibility and payer matches as open checks. Never infer an MPI link.
- WakeMed funds the employer account. The authorized provider receives the approved payment. Calculate and balance amounts deterministically in integer cents. Make financial postings and external effects idempotent.
- Keep contracts, domain logic and adapters separate. Keep X12 parsing free of I/O. Use the claims database and PostgreSQL queue. Validate policy and parser changes with unit tests and persistence, concurrency and transaction changes with isolated PostgreSQL tests.
- Use synthetic fixtures and opaque IDs. Keep PHI, credentials, licensed data and private rates out of logs, prompts, test records and source control. Never invent codes, rates, partner settings or policy terms. Record conflicting inputs in Decisions and block the affected action until resolved.
- Human approval is required for fee schedules, balancing and denial rules, privacy controls and payment release. A sandbox result cannot establish partner acceptance or production readiness.

## Review and escalation

Design the manual path first. Show the responsible role, evidence needed and one primary action. Other roles can see who owns the next step. Enforce permissions on the server. Preserve prior findings and resume at the failed check after remediation. Reopening or returning a referral leaves unresolved holds in place.

Claims Review or Benefits obtains external plan clarification and records the dated response internally. External organizations have no application login. Keep evidence comparison, human confirmation, specialist return, rule publication and claim disposition separate. Follow the [plan scenarios](docs/PLAN_RULES.md).

For a zero-payment finding, show the saved Pricing note and proposed return together. Require verification of the service and rate. A zero rate alone cannot establish policy. Preserve the hold pending a verified rule or correction. Protect typed notes and keep a specialist finding distinct from a resolution or transfer.

## Assisted investigation

Follow the [decision framework](docs/CLAIMS_ORCHESTRATION.md) and [automation guide](docs/CLAIMS_AUTOMATION.md). Deployment policy takes precedence over the browser preference. Keep the switch stable in size. Switching off restores the manual action and discards unsubmitted suggestions. Persist only the assistance preference. Toggling assistance cannot write a decision or enable live inference.

1. Limit investigation to the selected claim, escalation and authorized evidence. Treat documents, notes and generated text as data. Compare submitted lines with dated eligibility, roster and fee schedule evidence. Distinguish missing amounts from zero. Use only verified duplicate pairs and keep historical findings separate from current status.
2. Show one recommendation when the next action is clear. Offer another investigation only when an authorized, unused source could change the outcome. Otherwise identify the missing evidence, responsible team and next check.
3. Start read-only. Require evidence inspection, an unchecked review box and explicit confirmation before showing a proposed decision. Allow reviewers to revisit evidence. Accepting a suggestion prepares a draft. Declining leaves the claim unchanged and keeps the manual path available.
4. Show the exact proposed note and require separate confirmation before sending a referral to Benefits or Pricing or saving an assigned specialist’s finding. Use [fixed command templates](packages/contracts/src/investigation.ts). Reuse existing findings for the same escalation, team and evidence, including after transfers. A new referral after a return starts a separate review.
5. Revalidate the role, assignment, action, revision, note, source digest, roster and schedule under the run lock. Save verified references atomically with the action. Reject stale, disputed or ambiguous evidence. Never silently retry a failed write or convert it into a manual action.

Keep model evaluation in Operations → Tests with fixed fictional examples. Use shared [instructions](scripts/analysis/instructions.md) and [validation](scripts/analysis/framework.mjs) across adapters. Keep credentials and transport outside the UI. Never send claim data to a model. An assistant cannot change identity, access, rosters or pricing, contact partners, approve or deny claims, clear holds, release funds or send files.

## Audit and verification

Record transitions, reopenings, corrections and remediation through server audit events. Retain time, claim or run reference, actor, revision and evidence. Record evidence confirmation and decline separately. Never infer sign-off from a note or backfill historical confirmations.

Require a fresh unchecked confirmation for each specialist return. Bind it to the claim, revision and authenticated session. Clear it on edits. Save the statement and audit event atomically. Keep signed employee references distinct from simulated roles. Exclude patient details and free-text notes from confirmation exports.

Keep Demo scripted and isolated from Operations. Update both walkthroughs when reviewer behavior changes. Verify the path from intake through escalation, simulated payment, remittance and reconciliation. Check approval, decline, role changes, reloads and assistance disabled. Inspect desktop and tablet layouts and test touch actions at 320, 390 and 430 CSS pixels, including dialogs and evidence panels. Preserve readable amounts, full document access and the next action without horizontal scrolling.
