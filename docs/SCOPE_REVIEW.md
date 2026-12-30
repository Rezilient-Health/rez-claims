# WakeMed and FinThrive scope review

[Detailed work items by lane](SCOPE_LANES.md)

December 23, 2026 · **Engineering scope active. Business decisions remain open.** [Risk register](RISK_REGISTER.md) · [Build order](BUILD_GOAL.md) · [Phase criteria](PHASES.md)

## Acceptance coverage

Use the [delivery order](BUILD_GOAL.md#delivery-order). Include a wrong-payer case distinct from a non-engaged member and a missing enrollment feed. Keep office and imaging encounters separate. Confirm outpatient pricing methodology, newborn routing and remittance authorship. Rehabilitation still needs partner steps and expected results.

## Decision requested

Confirm the service boundary, owners and partner acceptance tests below. All five additions have local implementation or rehearsal evidence. The scope lanes link each item to its review. Their inclusion does not authorize deployment, business policy or new operational commitments. Ticket links identify related scope only.

## Current pilot proposal

WakeMed funds the claims account. FinThrive delivers the 837 to Rezilient. Rezilient verifies the archive, validates the claim, checks eligibility and provider records, applies approved contract rates and routes exceptions to employees. Finance authorizes payment to a verified provider. Rezilient returns the 835 through FinThrive for WakeMed to post in Epic. WakeMed and FinThrive have no internal platform login.

- **Tested internally** — Synthetic 837P and 837I intake, selected professional and outpatient fee comparisons, exception review, unpaid replacement comparison, simulated payment and remittance, limited void recovery and isolated exchange. Missing-rate inspection and manual follow-up are locally verified through b4cbfdd. No partner sign-off is implied.
- **Pilot boundary to confirm** — Start with contractual reimbursement for agreed services. Confirm HB and PB inclusion separately. Hold unsupported inpatient methods, uncertain rates and eligibility issues. No automatic denials. A signed clinical, contractual or operational decision cannot be inferred from a sample.
- **Broader build** — Retain all 24 acceptance packages, including configurable plan versions, cost share and accumulator tests, identity and future MPI readiness, connectors, financial recovery, reports, access and operational readiness. These capabilities require separate launch decisions. Clinical coding adjudication, medical necessity, NCCI edits, formal appeals and direct Epic changes remain outside the assumed pilot. Live Okta stays last.

## Five additions to the current build

| Addition and related tickets | Required behavior and acceptance evidence | Open risks |
| --- | --- | --- |
| **Revenue Integrity and coding exceptions** · [RP-1801](https://rezilient.atlassian.net/browse/RP-1801), RP-1727, RP-1736, RP-1738, RP-1743 | Distinguish an invalid submitted modifier from an incorrect internal rate mapping. Route source corrections to WakeMed through the approved channel. Route configuration issues to Pricing. Track response, aging, corrected reference, recheck and closure without editing the original 837. Test both paths and a missing reply. | R06–R08, R13 |
| **Disputes and underpayment recovery** · [RP-1802](https://rezilient.atlassian.net/browse/RP-1802), RP-1738, RP-1742, RP-1751, RP-1752 | Compare billed, contracted, paid, remitted and posted amounts. Assign an evidence-backed case, document contract review, require a separate financial decision and link any recovery or corrected remittance. Test underpayment, overpayment, disputed rate, no-change resolution and duplicate recovery prevention. | R01–R05, R07, R09, R12 |
| **Epic posting and reconciliation** · [RP-1803](https://rezilient.atlassian.net/browse/RP-1803), RP-1746–1748, RP-1752, RP-1754 | Define HB and PB claim, line, trace and adjustment crosswalks. Validate full, partial, zero, unmatched and reversed payments. Preserve separate evidence of delivery, acknowledgment, Epic posting and reconciliation. Require WakeMed's posting result or documented workqueue exception for each test. | R04, R10–R12 |
| **Operational ownership and service levels** · [RP-1804](https://rezilient.atlassian.net/browse/RP-1804), RP-1743, RP-1755, RP-1756 | Define accountable roles, backups, waiting states, due dates, external follow-up and escalation thresholds. Test handoffs, clock suspension and restart, overdue notifications and closure. Reconcile aging, outstanding balances and payment accuracy to source records. No invented deadlines. | R08–R09, R13–R15 |
| **FinThrive certification** · [RP-1805](https://rezilient.atlassian.net/browse/RP-1805), RP-1723–1728, RP-1747–1748, RP-1754 | Track enrollment, guides, identifiers, environments and directories. Verify inbound 837I/P, agreed acknowledgments, duplicate and missing files, corrections, outbound 835 pickup, rejected delivery and safe replay. Record test version, results and sign-off by direction. Keep production connectivity disabled. | R03–R05, R10–R12 |

## Review order

1. Confirm direct-contract versus payer-level responsibilities, covered HB and PB services and the signed reimbursement rules.
2. Obtain the authorized payee matrix, payment grouping, funding and remittance timing. Use the sample evidence to ask what is authoritative in production.
3. Agree who owns source edits, disputes, financial approval, service levels and reporting. Identify the WakeMed Epic and FinThrive test owners and obtain the missing institutional 835.
4. Reconfirm testing dates and the evidence required for acceptance. Continue RP-1790, bring certification prerequisites forward and follow the nine-step build order. Keep internal work independent of external access.

The manual route, optional assistance, role checks, audit trail, diagrams, mobile verification and separate Demo remain required for every applicable addition.
