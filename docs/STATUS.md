# Current work and conversation handoff

Updated: December 16, 2026 (America/Denver). Program status: **in_progress**. Implementation completion: **0/24** work packages.

Richard authorized starting the app/framework in this conversation on December 16, 2026. S3 access exists generally; claim-folder access is not established.

| Field | Current value |
| --- | --- |
| Previous item | A1.2 complete: PostgreSQL healthy; API/worker UID 1000; synthetic status verified |
| Current item | A1.3 — local adapter and CI verification |
| Current status | `in_progress` |
| Owner / contributor | Codex; AI implementation, Richard review |
| Branch / base | `feat/a1-foundations` / `a08bd82` |
| Scope / paths | Workspace manifests/config, apps, packages, scripts, Docker/Compose, CI, synthetic tests and documentation |
| Next concrete step | Finish web smoke check, documentation evidence and draft PR; verify hosted CI |
| Next item in phase | A2.1 after design questions Q1/Q3 are resolved |
| Next queued package | A2 after Q1/Q3 resolution; F3 requires guides, samples and schedule |
| Blockers | No A1 design blocker. AWS test SSO expired; claims bucket/prefix unconfirmed (does not block A1). A2 design questions Q1/Q3 remain open. |
| Verification | Build, 8 tests, synthetic smoke, PostgreSQL and non-root containers passed; [A1 evidence](A1_FOUNDATIONS_EVIDENCE.md); hosted CI pending |
| Risks / limits | Local synthetic framework only; no claims processing, production deployment or payment capability |

## Resume procedure

Read AGENTS.md, this file, PHASES.md and DECISIONS.md; inspect Git status and recent commits. Resume the recorded item. Do not repeat the resolved implementation-authorization question. Business decisions and missing guides still block their affected packages.

## Handoff history (append; do not replace)

### December 16, 2026 — PREP-01 — awaiting_review

- Previous: source review. Current: documentation framework ready for Richard’s verification.
- Created full handoff sections 0–18, preserved source deck/stack/standards, decomposed 24 packages into 72 tracked subtasks, and documented prerequisites and decisions.
- Created GitHub-rendered Mermaid architecture and shared Claude/agent tracking instructions. Directory READMEs reserve intended boundaries without implementing them.
- Next action: user verification; next implementation item A1.1, not started.
- Evidence: source comparison and local documentation checks; publication is recorded in Git history and the final repository link.

## Entry template for future work

Copy this template into a new dated history entry and update the current-value table, phase checklist and README together:

```text
Date / contributor / contribution mode:
Phase / package / exact item:
Previous item and evidence:
Current item / status:
Branch / base / relevant commits or PR:
Scope / assumptions / paths changed:
Verification commands, results and artifacts:
Decisions / blockers / owner needed:
Next concrete action:
Next item in this phase (or next phase with dependencies):
Required human approvals / outstanding risks:
```

### December 16, 2026 — A1.1/A1.2 complete; A1.3 verification in progress

- Authorization: Richard requested starting the app/framework; no further implementation-start confirmation is needed.
- Contributor: Codex, AI. Base `a08bd82`; branch `feat/a1-foundations`. Paths: apps/packages, workspace configuration, scripts, Docker/Compose, CI and tracking docs.
- Previous: A1.2; current: A1.3; next action: publish draft PR and verify hosted CI. Next Phase A item: A2.1, subject to Q1/Q3 resolution.
- Evidence: strict build and 8 tests passed; synthetic transport smoke passed; PostgreSQL healthy with SELECT 1; API/worker UID 1000; API direct/proxy status confirmed synthetic and processing disabled.
- S3: test SSO expired, exact claims prefix unknown; no real claim objects accessed.
- Remaining review: A1 implementation and state-design questions for A2. See A1_FOUNDATIONS_EVIDENCE.md for limits.
