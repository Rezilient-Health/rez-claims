# rez-claims working instructions

## Current authorization

Richard authorized starting the app/framework on December 16, 2026. Begin with A1 foundations and proceed one work package at a time within the documented scope. Local synthetic development, tooling, dependencies, tests and CI are authorized. S3 claim-prefix access remains unverified; live data processing, infrastructure provisioning and financial/compliance decisions are not implied by this authorization.

## Read at every new conversation

1. `docs/STATUS.md`: previous item, current item, next action, next queued item and handoff history.
2. `docs/PHASES.md`: active work package, checklist, dependencies and gate.
3. `docs/DECISIONS.md`: unresolved decisions and affected blockers.
4. `docs/CLAIMS_BUILD_HANDOFF.md` in full; then `docs/CLAIMS_PLATFORM_STACK_HANDOFF.md`, `docs/SOURCES.md`, and relevant engineering standards in `docs/reference/engineering-standards.md`.
5. Inspect branch, Git status and recent commits. Preserve existing work; confirm tracked state matches files before resuming.

## Mandatory phase tracking — every work session

`docs/STATUS.md` is the canonical conversation handoff. `docs/PHASES.md` owns work-package/checklist completion. README shows the summary. Keep all three consistent in the same change.

- Before work: record the phase, work-package and exact checklist ID, current status, owner/contributor, branch/base commit, scope, assumptions, expected paths, next concrete action, blockers, previous item and next queued item. Set only the active item to `in_progress`. Work one package at a time on its own branch once authorized.
- During work: update status when the active item, next step, blocker or decision changes. Do not rely on chat memory.
- Before ending a turn, committing a work slice, switching tasks, or handing off: save changed files, verification commands/results, unresolved risks, and the exact next action. Preserve the previous item and append a dated history entry; never erase prior completion evidence.
- On completion: check off the exact subtask, record evidence and approvals, move it to **previous item**, identify the next checklist item **within the same phase**, and update current/next pointers. If the phase is complete, identify the next phase/package and why its dependencies are satisfied. An identified next item remains `not_started` until work actually begins.
- If blocked: mark `blocked`, name the blocker and who can clear it, record the resumption action, and keep the blocked item visible even if an independent authorized task becomes current.
- A package is `done` only when all checklist items, required tests, acceptance evidence and human approvals are recorded. Code written is not gate acceptance. `awaiting_review` is not `done`.
- Status vocabulary: `not_started`, `in_progress`, `blocked`, `awaiting_review`, `done`. The program may be `awaiting_user_verification` without marking all future packages blocked.

Use explicit item IDs such as `A1.1`; do not confuse phase work packages (`WP A1`) with pipeline steps (`S3/A1`). No fabricated test results, owners, approvals, or dates. Do not auto-start implementation merely because a next item exists.

## Build guardrails

- Integer cents only; deterministic pricing and balancing. Claude never calculates or sets money and its output is advisory and validated.
- Archive and verify original 837 bytes before parsing; never modify or delete raw bytes. Every external effect and financial posting must be idempotent.
- No PHI in logs, errors, prompts, fixtures or tests. Opaque IDs and synthetic data only; AI defaults off pending required approvals.
- Never invent X12 codes, partner identifiers, rates or contract terms. Missing licensed guides or approved business inputs block the affected work.
- Humans approve fee schedules, balancing rules, denial rules, PHI controls and payment release. N-class work remains human-owned; agents may prepare reviewable material, not grant approval.
- Flag source contradictions in DECISIONS.md and stop affected implementation. Explicit defaults remain configurable; unresolved decisions without a default stay unresolved.
- Contracts → domain-owned ports → adapters → explicit composition. Pure x12 has no I/O. PostgreSQL queue, not Platform SQS. Three deployables and an independent claims database.
- Apply scoped current Platform standards; source-relative references must be inspected in rez-code before relying on them. Do not copy unrelated Platform infrastructure or stale CLAUDE.md instructions.
- Verify at the boundary affected: node:test for policy and parsers; isolated PostgreSQL tests for persistence, concurrency and transactions; independent pricing expectations and partner acceptance where required.

## Keep Demo current

When a reviewer-facing workflow changes, update the corresponding synthetic Demo views and walkthrough in the same work package. Preserve the end-to-end presentation from queue through escalation, payment and remittance. Keep Demo actions isolated from operational claims and live integrations. Exercise affected screens while shrinking and expanding the browser, including intermediate tablet widths. Record any remaining differences in the handoff.

## Mobile usability

Design every reviewer and Demo workflow for touch and narrow screens as well as desktop. Keep decisions, amounts, reasons and next actions visible. Check changed screens at 320, 390 and 430 CSS pixels, including nested panels and dialogs. Exercise the primary action and verify readable labels, accessible controls and no sideways scrolling for routine tasks. Preserve access to the full original document in file viewers.

## Change evidence

Record scope, source sections, contribution mode, security/role impact, relevant checks, remaining risks and follow-up in each work handoff/PR. Never mark a payment or deployment approved based on an agent-authored status entry. Keep secrets, real claims and licensed source data outside Git. Update the README diagram if accepted architecture changes.
