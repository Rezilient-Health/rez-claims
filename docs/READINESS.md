# Local readiness review · December 17, 2026

This review includes updated local evidence for signed synthetic sessions, audit history, payment separation, recovery and mobile workflows. Each row names the local evidence and what remains to close the [phase checklist](PHASES.md). See [verification history](STATUS.md) for measured results. All 24 acceptance gates remain open.

| Package | Local evidence | Remaining work or decision |
| --- | --- | --- |
| A1 | Workspace build, Compose, CI workflow and browser scripts | Review deployment and CI evidence for latest commits |
| A2 | JobStore and jobs.postgres.test cover leases, failure and retry | Check pending approval evidence across restarts. Review production schema and grants |
| B1 | packages/x12/src/index.ts and envelope tests | Validate implementation-guide versions and controls |
| B2 | Canonical claim contract and generated companion data in fixture.ts | Real 837P/I mappings and golden samples require licensed guides and approved examples |
| B3 | S3ExchangeAdapter, receipt tests and [isolated rehearsals](S3_READINESS.md) | Confirm partner folders, retention and immutable archive policy |
| B4 | DeliveryStore and delivery.postgres.test correlate simulated controls | Guide-backed TA1 and 999 generation and partner outcomes |
| B5 | intake.ts and the 14-case baseline distinguish exact and possible duplicates | Validate edits and 277CA against approved samples |
| C1 | ScheduleStore, stage-schedules.py and schedulePreview.ts | Private proposals staged. Confirm signed versions, effective dates, rate bases and rounding |
| C2 | RosterStore, employerHistory and routingPreview | Confirm identity ownership, field mappings, group identifiers and future MPI authority |
| D1 | eligibility.ts and roster tests | Compare eligibility-only matching with trusted individual and dependent identifiers |
| D2 | localPricing, schedulePreview and benefitLab | Confirm independent cent expectations, assignment of benefit responsibility and accumulator source |
| D3 | reviewGate and synthetic duplicate holds | The local hold console covers 13 reasons. Approved adjustments, denial evidence and reasons remain external |
| D4 | demo-investigation.mjs and advice tests | Codex CLI examples use fixed fictional issues. Live model use requires separate approval |
| D5 | reviewReadiness compares observed decisions. LocalClaims records approval and audit | The APPROVE event serves as the transactional result outbox. Verify consumption and replay. Keep automatic finalization disabled |
| E1 | [Signed employee drills](INTEGRATIONS.md) test role changes, revocation, mobile expiry, cache isolation and attribution | [Line proposals](OPERATIONS_WORKSPACE.md#propose-a-line-change) pause approval. Confirm override rules, denial list and employee directory policy |
| E2 | operations-browser and employee-browser exercise role-owned escalation, expiry and mobile recovery | [Coverage comparison](EMPLOYER_SCENARIOS.md#review-queue-coverage-comparison) uses recorded service dates. Confirm live group authority |
| F1 | balance.ts and synthetic document lifecycle | Guide-backed 835 with independently verified controls, denial and zero-pay cases |
| F2 | delivery.postgres.test and api-exchange-drill | Confirm release trigger, destination and partner acknowledgments |
| F3 | [Scenario inventory](LOCAL_EVIDENCE.md) and sample staging | [Synthetic review packet](REMITTANCE_REVIEW.md) covers both cases. Real 835 needs approved samples and pricing |
| G1 | [Funding simulation](EMPLOYER_SCENARIOS.md#funding-simulation) compares payees and account balances. The [employee audit drill](CONNECTOR_MAP.md#signed-payment-separation) checks separate employees and batch rollback. The [payment rehearsal](PAYMENT_REHEARSAL.md) uses a local bank or an optional Stripe test adapter | Stripe test account verification remains open. Finance approves grouping, trace and release policy |
| G2 | LocalClaims events and contention.mjs | Independent posting expectations and authorized reversal policy |
| G3 | SettlementReview, return handling and scoped site reports with period journal checks | Bank contract, reference format and finance reconciliation review |
| H1 | [14-case walkthrough](LOCAL_EVIDENCE.md#following-a-scenario-after-intake), scoped employer and carrier downloads, independent Demo | Verify partner scenarios separately from the 14 generated baseline cases |
| H2 | [Runbook](OPERATIONS.md), recovery.mjs and local-health.mjs | Confirm alert owners, employee pilot, security and launch sign-offs |

## Regression scope

Repeat the isolated scenario drill and the mobile Operations walkthrough after changes to approval, payment or delivery. Verify the two release settings separately. Check that a returned payment, disputed 835 or missing bank posting prevents a clean reconciliation result even when the original intake passed. The full Demo remains an independent presentation.

Local report checks include synthetic enrollment by service date, site totals, employer and carrier permissions, role changes during downloads, and offline expiry. Release evidence still requires verified external identities, production routing inputs, partner examples, human approvals and physical device testing.
