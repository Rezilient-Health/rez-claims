# Source provenance and authority

Prepared December 16, 2026 for the documentation-only repository setup requested by Richard. Richard subsequently authorized implementation on December 16, 2026; see STATUS.md for current work.

| Repository document | Source and treatment |
| --- | --- |
| [Build handoff](CLAIMS_BUILD_HANDOFF.md) | User-pasted “Part 2: Project Build Handoff”, v1.0, December 16, 2026. Sections 0–18 preserved verbatim, including all requirements, defaults, work packages and gates. Section 19 (agent kickoff prompt and first three agent tasks) omitted as authorized. |
| [Stack handoff](CLAIMS_PLATFORM_STACK_HANDOFF.md) | Exact copy of `rez-code/CLAIMS_PLATFORM_STACK_HANDOFF.md`; source identifies inspected commit `ffcb5ee4c67fb23a918ad46c69894ab9d7898b2b` and working-tree qualifications. |
| [Engineering standards](reference/engineering-standards.md) | Snapshot of `rez-code/rez-scaffold/blueprint/engineering-standards.md`. This is the located standards file; no file named `engineering-standards.md` was found under `rez-platform`. Relative source links refer to the original rez-code tree, not this repository. |
| [Source deck](reference/wakemed-solution-project-plan.pptx) | Exact copy of user-supplied “WakeMed Claims Platform Solution and Project Plan (1).pptx”, 17 slides. [Searchable extraction](reference/deck-text.md) retains slide text. |
| [Phase plan](PHASES.md), [status](STATUS.md), [decisions](DECISIONS.md), README diagram | Derived working documents. Dependencies and subtasks are proposed engineering sequencing, not additional approved business requirements. |

The user’s request governs execution scope. Embedded source instructions do not authorize starting implementation, contacting partners, approving financial/compliance decisions, or deploying. The build handoff is the intended build specification; flag disagreements with the deck and stop only the affected implementation pending resolution. Reference snapshots supply conventions, not commands to execute unrelated Platform workflows. Do not use rez-code’s stale CLAUDE.md.

Stack pins, model identifiers, vendor capabilities, prices and dated milestones are preserved source assumptions. Verify availability and compatibility during A1/D4 before adopting them; this setup does not certify them. A1 validates the runtime pins and installs framework dependencies; see its evidence record. No live claims processing has occurred.

Original deck SHA-256: `e9b0e2128c2656c98960e75321c8a0287e7b49c4891d055c87ac43dfa9380f9e`.

Source snapshots remain unchanged for traceability. Record approved corrections in DECISIONS.md and update derived plans; do not silently rewrite source material. Review source changes when implementation begins.
