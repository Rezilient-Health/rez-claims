# Local readiness review · December 18, 2026

[Draft exchange requirements and sample coverage](EDI_EXCHANGE_DRAFT.md) describe which decisions need FinThrive, WakeMed, plan administrator and Finance confirmation.

## Non-Demo build

**Local integration testing is underway. Partner acceptance and production release are pending.** The Review queue and Operations use a database, API and worker. They run independently of the presentation walkthrough under Demo.

| Capability | Working locally | Required before partner use |
| --- | --- | --- |
| Claim intake | Generated 837P and 837I envelopes, archive and receipt inspection, duplicate holds and [isolated S3 exchange](S3_READINESS.md) | Implement full X12 mappings and responses against licensed guides. Confirm FinThrive test folders and controls. |
| Identity and pricing | Provisional patient IDs distinct from claim IDs, enrollment history, eligibility checks, versioned pricing and benefit simulations | Confirm identity ownership and enrollment keys, approve rates and compare independent totals. MPI remains unlinked. |
| Review | Team queues, role-owned escalations, evidence, audited reassessments and assisted suggestions using synthetic data | Confirm employee access and decision authority. Automatic finalization and live AI remain off. |
| Settlement | Human approval, simulated employer-funded provider payouts, ledger, returns and reconciliation | Agree on bank instructions, settlement evidence and 835 release timing. No real funds move. |
| Remittance | [Professional and facility test cases](REMITTANCE_REVIEW.md), JSON response simulations, retry and reply checks | Produce standards-compliant 835 files, confirm the partner can accept them and record the response. |
| Operations | Employer and carrier reports, alerts, recovery and mobile tests | Validate data scope and access, rehearse with the partner and complete pilot sign-off. |

For the manual 835 milestone, start with **Operations → Tests → Manual 835 review**. The $125 professional and $400 facility payments use fixed sample rates. These examples exercise the workflow and provide no evidence of approved WakeMed pricing or FinThrive acceptance.

## Package evidence

This review includes updated local evidence for signed synthetic sessions, audit history, payment separation, recovery and mobile workflows. Each row names the local evidence and what remains to close the [phase checklist](PHASES.md). See [verification history](STATUS.md) for measured results. All 24 work packages still require acceptance review.

| Package | Local evidence | Remaining work or decision |
| --- | --- | --- |
| A1 | Workspace build, Compose, CI workflow and browser scripts | Review deployment and CI evidence for latest commits |
| A2 | Queue tests cover leases and retry. The restore drill consumed a pending facility approval once after recovery (D5.6) | Review production schema and grants |
| B1 | packages/x12/src/index.ts and envelope tests | Validate implementation-guide versions and controls |
| B2 | [Archive routing checks](LOCAL_EVIDENCE.md#archived-837-route-checks), canonical contract and generated companion fields | Real 837P/I mappings and golden samples require licensed guides and approved examples |
| B3 | S3ExchangeAdapter, receipt tests and [isolated rehearsals](S3_READINESS.md) | Confirm partner folders, retention and immutable archive policy |
| B4 | DeliveryStore and delivery.postgres.test correlate simulated controls | Guide-backed TA1 and 999 generation and partner outcomes |
| B5 | intake.ts and the 14-case baseline distinguish exact and possible duplicates | Validate edits and 277CA against approved samples |
| C1 | ScheduleStore, stage-schedules.py and schedulePreview.ts | Private proposals staged. Confirm signed versions, effective dates, rate bases and rounding |
| C2 | Dated enrollment, patient histories and read-only routing comparisons across plans and funding accounts (C2.10, C2.20–25) | Confirm identity ownership, field mappings, group identifiers and future MPI authority |
| D1 | eligibility.ts and roster tests | Compare eligibility-only matching with trusted individual and dependent identifiers |
| D2 | localPricing, schedulePreview and benefitLab | Confirm independent cent expectations, assignment of benefit responsibility and accumulator source |
| D3 | reviewGate and synthetic duplicate holds | The local hold console covers 13 reasons. Approved adjustments, denial evidence and reasons remain external |
| D4 | Synthetic investigation drafts, reviewer confirmation, preservation of manual notes and unresolved follow-up (E2.35) | Codex CLI examples use fixed fictional issues. Live model use requires separate approval |
| D5 | The unique APPROVE event records the result. D5.6 verified consumption after restore, replay protection and batch rollback on a one-cent discrepancy | Review finalization and balancing rules. Keep automatic finalization disabled |
| E1 | [Signed employee drills](INTEGRATIONS.md) test role changes, revocation, mobile expiry, cache isolation and attribution | [Line proposals](OPERATIONS_WORKSPACE.md#propose-a-line-change) pause approval. Confirm override rules, denial list and employee directory policy |
| E2 | operations-browser and employee-browser exercise role-owned escalation, expiry and mobile recovery | [Coverage comparison](EMPLOYER_SCENARIOS.md#review-queue-coverage-comparison) uses recorded service dates. Confirm live group authority |
| F1 | balance.ts and synthetic document lifecycle | Guide-backed 835 with independently verified controls, denial and zero-pay cases |
| F2 | Six loopback HTTP/SFTP drills cover archived 999 acceptance, 999 rejection and TA1 rejection. Pilot evidence separates Operations confirmation from Finance settlement (H2.39) | Confirm release trigger, destination and partner acknowledgments |
| F3 | [Scenario inventory](LOCAL_EVIDENCE.md) and sample staging | [Synthetic review packet](REMITTANCE_REVIEW.md) covers both cases. Real 835 needs approved samples and pricing |
| G1 | [Funding simulation](EMPLOYER_SCENARIOS.md#funding-simulation) compares payees and account balances. The [employee audit drill](CONNECTOR_MAP.md#signed-payment-separation) checks separate employees and batch rollback. The [payment rehearsal](PAYMENT_REHEARSAL.md) uses a local bank or an optional Stripe test adapter | Stripe test account verification remains open. Finance approves grouping, trace and release policy |
| G2 | LocalClaims events and contention.mjs | Independent posting expectations and authorized reversal policy |
| G3 | SettlementReview, return handling and scoped site reports with period journal checks | Bank contract, reference format and finance reconciliation review |
| H1 | [14-case walkthrough](LOCAL_EVIDENCE.md#following-a-scenario-after-intake), scoped employer and carrier downloads, independent Demo | Verify partner scenarios separately from the 14 generated baseline cases |
| H2 | [Runbook](OPERATIONS.md), recovery.mjs and local-health.mjs | Confirm alert owners, employee pilot, security and launch sign-offs |

## Pilot handoff

In Operations → Tests, expand **Pilot decisions** under Scenario evidence. The six reviews cover decisions 1–11 and launch gate H2.3. The JSON download includes the same list in `pilotReviews` even when the scenario list is filtered. Each entry names the reviewers or identifies an unassigned owner and lists the evidence to collect. Decision 11 appears in two reviews because payment grouping and employee authentication have different owners.

The checklist is a read-only snapshot of the decision register. Update `apps/web/src/PilotReviews.tsx` alongside changes to that register. A scenario passing, payment reconciling or recovery drill succeeding leaves the reviews pending.

Use the [decision register](DECISIONS.md) for ownership and the [14-case inventory](LOCAL_EVIDENCE.md#partner-scenario-inventory) for evidence by scenario. Collect references to approved test evidence in the controlled system. Keep claim files, private workbooks and credentials out of Git.

| Review | Evidence still required to proceed |
| --- | --- |
| Partner exchange | FinThrive identifiers, licensed guides, companion rules and approved test samples. Infrastructure must verify the actual inbound, archive and outbound locations, retention and pickup. The isolated S3 rehearsal used generated objects only. |
| Eligibility and pricing | Confirm identity ownership, individual and dependent matching, roster authority and service-date routing. Obtain approved schedules, plan responsibility and independent line totals before comparing the professional and facility cases. |
| Remittance and funds | Alex and Finance review the funding account, payee, trace, grouping, release trigger, returns and reconciliation evidence. Record WakeMed and FinThrive test feedback for both 835s, including the zero-pay decision. |
| Employee pilot | Confirm named operators, directory roles, security and retention controls. Exercise the [runbook](OPERATIONS.md) on approved devices with the assigned teams. Record unresolved defects and retest results. |
| Launch | Record WakeMed acceptance, Alex’s funding and reconciliation review and Sam’s go-live decision against H2.3. A successful synthetic run cannot close these gates. |

## Regression scope

Repeat the isolated scenario drill and the mobile Operations walkthrough after changes to approval, payment or delivery. Verify the two release settings separately. Check that a returned payment, disputed 835 or missing bank posting prevents a clean reconciliation result even when the original intake passed. The full Demo remains an independent presentation.

Local report checks include synthetic enrollment by service date, site totals, employer and carrier permissions, role changes during downloads, and offline expiry. Release evidence still requires verified external identities, production routing inputs, partner examples, human approvals and physical device testing.
