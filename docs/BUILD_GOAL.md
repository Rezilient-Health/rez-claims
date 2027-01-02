# Claims build goal

**January 1 · Phase 10 · Local validation** · [Reporting, deadlines and audit](PHASE_10.md) covers group and period filters, daily CSV and PDF evidence, high-dollar inbox rules and payment timing. Finance and Operations still need to approve report definitions, recipients, calendars and deadlines. Verify the merge on main before the Phase 11 pilot exercises.

[Phase 9 #504](https://github.com/Rezilient-Health/rez-claims/pull/504) passed [main validation](https://github.com/Rezilient-Health/rez-claims/actions/runs/53215643412). [Reconciliation, corrections and appeals](PHASE_09.md) covers the original 837, prior payment, dispute decisions and separate HB and PB posting evidence. WakeMed import and Cash Management evidence, adjustment authority and workflow approvals remain open.

[Finance settings #503](https://github.com/Rezilient-Health/rez-claims/pull/503) passed [main validation](https://github.com/Rezilient-Health/rez-claims/actions/runs/53206771917). The existing [transfer hold](PAYMENT_REHEARSAL.md#rejected-stripe-sandbox-transfer) still requires the original rejection log.

[Phase 8 exchange evidence and open decisions](PHASE_08.md) · December 31, 2026

[Platform readiness and acceptance evidence](PLATFORM_READINESS.md)

[Scenario inventory](SCENARIO_INVENTORY.md) · 1.2 local coverage includes synthetic comparisons and manual alternatives. Approval remains open.

[Detailed work items by lane](SCOPE_LANES.md)

[RP-1718](https://rezilient.atlassian.net/browse/RP-1718) · December 19, 2026 · [Current evidence](STATUS.md) · [Acceptance checklist](PHASES.md) · [Decisions](DECISIONS.md)

Continue from the [current handoff](STATUS.md) and preserve [all acceptance packages](PHASES.md). Apply the [eight delivery requirements](../agent-ref.md#claims-workflow-and-delivery-requirements) throughout. Use isolated synthetic tests and only newly created authorized objects under rez-claims-demo. Keep private data and workbooks out of Git and model prompts. No live inference, partner activation, real funds, unapproved pricing or implicit authority. Require human payment authorization.

## Delivery order

Keep all [77 work items](SCOPE_LANES.md) and [24 acceptance packages](PHASES.md). The sequence below governs delivery. Original lane numbers remain stable for traceability.

| Phase | Deliverable | Evidence required |
| --- | --- | --- |
| 0 | Reconcile existing work | Reproduce holds, verify routing, preserve financial history and inventory test gaps |
| 1 | Employee access | Disabled Okta connector, role and group boundaries, logout and recovery. Target January 4–8, 2027 for authorized tenant tests |
| 2 | Partner acceptance tests | Eight scenarios across nine worksheets, independent expectations and explicit gaps |
| 3 | Enrollment and routing | Dated eligibility, engagement, patient and dependent identity and component routing |
| 4 | Rates and benefits | Independent professional and institutional calculations against versioned terms |
| 5 | Investigation and disposition | Manual and assisted review, intake decisions, approved codes and balanced responses |
| 6 | Employer funding | Isolated allocations, verified destinations, cleared funds and shortfall requests |
| 7 | Finance payments | Authorized provider payout, bank evidence, failure recovery and ledger balance |
| 8 | Exchange | Independent test pickup, acknowledgments, retry and per-claim remittance evidence |
| 9 | Financial recovery | Posting, replacement, reversal and dispute reconciliation |
| 10 | Reporting | Audience controls, audit exports, deadlines and escalation |
| 11 | Pilot | Recovery, accessibility, training and end-to-end tests with and without assistance |
| 12 | Launch review | Recheck employee access against final roles, approvals and rollback. Live cutover requires separate authorization |

## Payment integrations

**RP-1750 · Lane 5.3 · Local checks passed, hosted testing deferred**

[Payment integrations and Operations navigation](https://github.com/Rezilient-Health/rez-claims/pull/482) merged at [`a4ef1863`](https://github.com/Rezilient-Health/rez-claims/commit/a4ef18637967964042194b37fef3a351f6f2a79c). [PR checks](https://github.com/Rezilient-Health/rez-claims/actions/runs/52422919995) and [main checks](https://github.com/Rezilient-Health/rez-claims/actions/runs/52427137185) passed on the same tree. See the [current evidence and remaining decisions](PLATFORM_READINESS.md#5-funding-through-posting).

Stripe is the first sandbox adapter. Production payment provider selection remains open. QuickBooks is a candidate for evaluation. No vendor, payment rail, fee or production authority is approved by this priority change.

1. **Finish Stripe setup first.** Verify the existing seller adapter, staged test credentials, split listeners and Finance guidance before extending them. Establish a secure HTTPS onboarding return path, confirm a synthetic fee and test seller, then verify hosted onboarding, bank readiness, purchase, decline, refund, dispute and both Stripe-generated event formats. Record separate evidence for each result. Never expose the local role simulator publicly.
2. **Provide one Payment integrations settings area.** Integration administrators select a connector, environment and authorized organization, connect through hosted authorization where supported, test access, see missing permissions and reconnect or disable it. Finance verifies the funding source, payee and payout readiness independently. Show only supported actions and masked destinations. Scope credential references to each connection. Keep secrets and banking details outside chat, prompts, logs and client configuration.
3. **Separate provider capabilities.** Define a common interface for setup, authorization, health, payment submission, lookup, returns, events and reconciliation. Declare capabilities independently for merchant charges, employer-funded disbursements, bank settlement, accounting sync and reporting. Unsupported operations stay disabled. Evaluate QuickBooks against documented capabilities and available sandbox access before promising a payout path. Prove portability with a fake second adapter and contract tests. Switching providers must leave existing orders and unresolved payments bound to their original connector and references.
4. **Guide each role.** A human or authorized assistant can inspect redacted readiness and explain the next action. Keep the complete manual path. Require explicit human confirmation for connection changes, consent and money movement. Preserve independent preparation and release, audit history and role-based access. Never let an assistant approve its own action or silently change providers.
5. **Prove the claims flow separately.** Test the WakeMed-funded, fee-schedule-priced claim through verified payee, reservation, approval, payout, status, return and reconciliation. Track the 835 to FinThrive and Epic posting independently. A direct merchant charge cannot satisfy a disbursement or settlement gate. Validate timeouts, duplicate events, retries, lost replies, insufficient funds, access revocation and provider outages. Preserve Operations and Demo separation, workflow diagrams, revision approvals and desktop/mobile QA.

Apply these requirements within 5.1–5.3 and 5.10, retaining the original acceptance tests. When vendor access or policy is pending, continue independent adapter, manual workflow and contract-test work. Document gaps for Finance and Integration review before production selection.

## Engineering scope additions · December 21

[Current scope and acceptance tests](SCOPE_REVIEW.md) and [risk register](RISK_REGISTER.md) extend the existing packages. Local evidence is under review across all lanes. [Contract decisions](DECISIONS.md#contract-evidence) remain open. Lane 1 coding ownership remains open. See the item-level ticket and acceptance package map in [Scope lanes](SCOPE_LANES.md). Collect partner prerequisites early. Use the delivery order above. Keep live Okta last.

- Steps 1–4 · RP-1801 · Revenue Integrity, coding exceptions and source correction tracking.
- Steps 2, 5 and 7 · RP-1802 · Disputes, underpayments and financial recovery.
- Steps 5–8 · RP-1803 · Epic posting evidence and HB/PB reconciliation.
- Steps 1, 7 and 8 · RP-1804 · Operational ownership, response times and escalation.
- Steps 5, 6 and 8 · RP-1805 · FinThrive enrollment, exchange certification and directional acceptance.

## Original scope lanes · December 21

1. **Investigation and manual resolution** · RP-1790, RP-1739, RP-1742–1744, RP-1789. Verify the missing-rate baseline and inventory all scenarios. Trace the assigned archived line, dated evidence, inspection, recommendation, explicit decision, finding, follow-up and recheck. Compare assisted and manual results across the scenario catalog.
2. **Corrections and recovery** · RP-1724, RP-1746, RP-1751–1752. Preserve unpaid comparison. Verify F8 links, mixed lines, financial exposure, concurrent resubmissions and duplicate protection. Finance owns paid corrections.
3. **Plan and schedule versions** · RP-1787–1788, RP-1730, RP-1737–1738. Check remaining PM3 and PM4 gaps against merged previews. Include dated replies, independent approval, impact, reassessment and rollback.
4. **Adjudication and identity** · RP-1731–1740. Cover mixed files, enrollment, identity, eligibility, rate routing, zero pay and accumulators. Keep MPI ownership open.
5. **Bank and outbound 835** · RP-1746–1748, RP-1750–1752. Exercise provider payment, authorization, settlement, balancing, returns and recovery in isolation.
6. **Onboarding and exchange** · RP-1723–1728, RP-1733. Complete scoped partner profiles, templates, directories, credential references, archival and replay. Bring prerequisites forward as needed.
7. **Reports and audit** · RP-1721, RP-1756. Reconcile employer metrics and carrier detail against the ledger. Verify access boundaries and evidence exports.
8. **Operational readiness** · RP-1720–1721, RP-1754–1755, RP-1757. Verify full flows, load, recovery, mobile accessibility, monitoring, rollback and launch gates.
9. **Live Okta last** · RP-1744. Defer until all other achievable work and separate authorization. Keep internal grants and session checks active. External partners exchange files only.

## Existing scope and ownership

The old starting point was C2.7 at bf085d6. Retain that work as a regression target. PM1 added read-only version lookup and PM2 linked two held claims to a request at b89e51b. Those checks do not establish authority to publish rules. PM3 and PM4 now include a synthetic impact preview and held-line comparison findings. Continue from the latest handoff. Employee publication remains disabled by default.

| Previous commitment | Revised sequencing | Additional Jira coverage |
| --- | --- | --- |
| Employer routes, enrollment and fee versions | Resolve the applicable plan per service before using a benefit rule | RP-1787 under RP-1729, dated plan versions and request history |
| Benefits scenarios and held claims | Preview changes first, then approve, reassess and record corrections | RP-1788 under RP-1734, publication and reassessment |
| Optional Codex guidance | Keep manual decisions complete, add authorized evidence retrieval and adapters at each step | RP-1790 under RP-1734, orchestration across providers |
| Reviewer UX and audit | Require diagrams, revision-specific decisions and restricted access from the first slice | RP-1789 under RP-1741, workflow governance |
| Exchange, funds, reports, pilot and Demo | Preserve all existing owners, test continuously and gate external activation separately | Covered by the existing backlog |

## Acceptance details by area

Priority describes build order. Existing Jira priority, sprint and phase acceptance stay independent.

1. **PM3 impact preview.** Start with a failing fixture containing two linked holds, one unlinked eligible hold, a paid historical claim, a different employer and an out-of-range service. Resolve by employer, enrollment, plan version and service date. Show existing and proposed rule, amount difference, reason, missing inputs and excluded counts. List paid cases separately. Verify zero writes to decisions, balances, payment or outbox on preview and repeat. Restrict access by role and employer.
2. **PM3 approval and PM4 reassessment.** Benefits or Claims records dated external confirmation internally. Bind a second authorized person's decision to the exact revision and impact snapshot. Test stale evidence, self-approval, rejection and concurrent requests. Use comparison-only publication pending authority. Reassess eligible holds once per version, keep unrelated holds intact and route changed outcomes for review. For retroactive amendments and rollback create a new version and trace the original. Never silently reopen paid claims.
3. **Complete adjudication.** Reconcile mixed batches, ambiguous identity and group coverage against historical rosters and system-specific rates. Exercise family and individual deductibles, HSA cases, reversals, rollover and late claims. For zero pay distinguish valid policy, missing rule and incorrect rate. Route corrections to the appropriate owner, require documented authority for overrides and reprice before finalization. A saved specialist note alone cannot clear a hold.
4. **Complete exchange and financial recovery.** Test controlled 837P/I intake, acknowledgments, archive integrity and connector isolation. Match WakeMed funding to the verified provider payee, reserve and authorize in the sandbox, balance the 835 and return it to FinThrive. Verify duplicate, rejected, missing and late responses, returns and uncertain settlements. Correlate ledger, bank and remittance without issuing a second payment.
5. **Prove readiness.** Reconcile scoped employer totals, utilization and savings to the ledger. Test carrier and stop-loss detail separately, including Yuzu visibility boundaries. Exercise backup restoration, alert ownership, replays and end-to-end cases. Record external sign-offs separately from automated results.

Run independent work in parallel when a decision blocks a step. Apply authorization, workflow coverage, optional AI, regression and mobile checks throughout. Continue through every phase even when a partner environment is unavailable.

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
