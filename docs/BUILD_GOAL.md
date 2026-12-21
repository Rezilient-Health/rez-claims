# Claims build goal

[RP-1718](https://rezilient.atlassian.net/browse/RP-1718) · December 19, 2026 · [Current evidence](STATUS.md) · [Acceptance checklist](PHASES.md) · [Decisions](DECISIONS.md)

Continue all achievable rez-claims work under RP-1718 using docs/BUILD_GOAL.md and the latest docs/STATUS.md handoff. Start PM3 with read-only impact for linked and unlinked claims, independent revision approval and safe reassessment, retrospective corrections and rollback. Finish mixed-batch routing, identity and MPI readiness, employer and plan onboarding, dated rosters and fees, cost share and accumulators, zero-pay decisions and exceptions. Deliver role-based manual workflows with optional evidence-scoped AI, internal Okta readiness, workflow diagrams and audit, partner-only file exchange, 837 acknowledgments, simulated employer-funded provider payments, 835, reconciliation, reporting, recovery and release checks. Keep Demo independent and verify desktop and mobile. Use generated fixtures, isolated tests and only new authorized rez-claims-demo S3 objects. Keep private data and workbooks out of Git and model prompts. No live AI, partner connections, unapproved pricing, assumed identifiers or real funds. Require human payment authorization. Track previous, current, status, next action and next item, test each slice, separate local proof from acceptance and continue around blockers until only external inputs or human decisions remain.

## Current sequencing · December 21

The master goal remains paused. The active work covers internal employee grants and session controls, authorized claim investigations, replacement claims, then bank and outbound 835 readiness. Keep live Okta integration last, after the broader build. External partners retain file access only.

## What changes from the paused goal

The old starting point was C2.7 at bf085d6. Retain that work as a regression target. PM1 added read-only version lookup and PM2 linked two held claims to a request at b89e51b. Those checks do not establish authority to publish rules. PM3 and PM4 now include a synthetic impact preview and held-line comparison findings. Continue from the latest handoff. Employee publication remains disabled by default.

| Previous commitment | Revised sequencing | Additional Jira coverage |
| --- | --- | --- |
| Employer routes, enrollment and fee versions | Resolve the applicable plan per service before using a benefit rule | RP-1787 under RP-1729, dated plan versions and request history |
| Benefits scenarios and held claims | Preview changes first, then approve, reassess and record corrections | RP-1788 under RP-1734, publication and reassessment |
| Optional Codex guidance | Keep manual decisions complete, add authorized evidence retrieval and adapters at each step | RP-1790 under RP-1734, orchestration across providers |
| Reviewer UX and audit | Require diagrams, revision-specific decisions and restricted access from the first slice | RP-1789 under RP-1741, workflow governance |
| Exchange, funds, reports, pilot and Demo | Preserve all existing owners, test continuously and gate external activation separately | Covered by the existing backlog |

## Execution order

Priority describes build order. Existing Jira priority, sprint and phase acceptance stay independent.

1. **PM3 impact preview.** Start with a failing fixture containing two linked holds, one unlinked eligible hold, a paid historical claim, a different employer and an out-of-range service. Resolve by employer, enrollment, plan version and service date. Show existing and proposed rule, amount difference, reason, missing inputs and excluded counts. List paid cases separately. Verify zero writes to decisions, balances, payment or outbox on preview and repeat. Restrict access by role and employer.
2. **PM3 approval and PM4 reassessment.** Benefits or Claims records dated external confirmation internally. Bind a second authorized person's decision to the exact revision and impact snapshot. Test stale evidence, self-approval, rejection and concurrent requests. Use comparison-only publication pending authority. Reassess eligible holds once per version, keep unrelated holds intact and route changed outcomes for review. For retroactive amendments and rollback create a new version and trace the original. Never silently reopen paid claims.
3. **Complete adjudication.** Reconcile mixed batches, ambiguous identity and group coverage against historical rosters and system-specific rates. Exercise family and individual deductibles, HSA cases, reversals, rollover and late claims. For zero pay distinguish valid policy, missing rule and incorrect rate. Route corrections to the appropriate owner, require documented authority for overrides and reprice before finalization. A saved specialist note alone cannot clear a hold.
4. **Complete exchange and financial recovery.** Test controlled 837P/I intake, acknowledgments, archive integrity and connector isolation. Match WakeMed funding to the verified provider payee, reserve and authorize in the sandbox, balance the 835 and return it to FinThrive. Verify duplicate, rejected, missing and late responses, returns and uncertain settlements. Correlate ledger, bank and remittance without issuing a second payment.
5. **Prove readiness.** Reconcile scoped employer totals, utilization and savings to the ledger. Test carrier and stop-loss detail separately, including Yuzu visibility boundaries. Exercise backup restoration, alert ownership, replays and end-to-end cases. Record external sign-offs separately from automated results.

Run independent work in parallel when a decision blocks a step. Begin authorization, workflow coverage, optional AI, regression and mobile checks with PM3. Continue through every phase even when a partner environment is unavailable.

## Original Jira ownership

| Phase task | Subtasks and responsibility |
| --- | --- |
| A RP-1719 | RP-1720 workspace and CI, RP-1721 durable jobs, audit and controls |
| B RP-1722 | RP-1723 envelopes, RP-1724 mapping, RP-1725 receipt and archive, RP-1726 TA1 and 999, RP-1727 edits and 277CA, RP-1728 S3, SFTP and API settings |
| C RP-1729 | RP-1730 dated fee import and comparison, RP-1731 rosters, RP-1732 patient and claim identifiers plus future MPI, RP-1733 employer onboarding and routes |
| D RP-1734 | RP-1735 eligibility and providers, RP-1736 rates, RP-1737 cost share, RP-1738 exceptions, RP-1739 optional guidance, RP-1740 finalization |
| E RP-1741 | RP-1742 authorized decisions, RP-1743 queue and timeline, RP-1744 Okta roles and partner isolation |
| F RP-1745 | RP-1746 835 balancing, RP-1747 delivery and responses, RP-1748 partner validation |
| G RP-1749 | RP-1750 funding and ACH, RP-1751 ledger and reversals, RP-1752 reconciliation |
| H RP-1753 | RP-1754 end-to-end scenarios, RP-1755 monitoring and recovery, RP-1756 reporting, RP-1757 independent Demo |

## Exit checks for every change

- Show only the current role's next decision, supporting evidence and return path. External partners exchange files only. Keep identity ownership open.
- Reuse the manual action and authorization checks for AI suggestions. Scope retrieval to permitted evidence, require citations, decline safely and offer another investigation only when additional evidence or a distinct path exists. Record human confirmation, actor, evidence version, time and result for export.
- Update the [catalog](workflows/catalog.json) and diagram for every changed flow. Record approval only for the exact authorized revision. Test restricted roles, desktop and mobile, AI off and on, and independent Demo data.
- Run relevant unit, database, browser and recovery checks. Keep a dated record of verified amounts, failed checks, outstanding decisions and next action. Preserve all 24 acceptance gates. Live rollout requires signed policy, confirmed partner paths and samples, authenticated roles and Finance authorization.
