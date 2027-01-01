# Decisions, blockers and source questions

**January 1 · Phase 9 · Local validation** · [Reconciliation, corrections and appeals](PHASE_09.md) covers the original 837, prior payment, dispute decisions and separate HB and PB posting evidence. WakeMed import and Cash Management evidence, adjustment authority and workflow approvals remain open.

[Finance settings #503](https://github.com/Rezilient-Health/rez-claims/pull/503) passed [main validation](https://github.com/Rezilient-Health/rez-claims/actions/runs/53206771917). The existing [transfer hold](PAYMENT_REHEARSAL.md#rejected-stripe-sandbox-transfer) still requires the original rejection log. Reporting and service deadlines follow Phase 9 verification.

[Phase 8 exchange evidence and open decisions](PHASE_08.md) · December 31, 2026

[Delivery lanes and ticket map](SCOPE_LANES.md) · Engineering work can proceed with isolated fixtures. Partner decisions and production authorization remain open.

Richard confirmed the local integration direction on December 16, 2026. The production decisions below remain open unless explicitly resolved. Source defaults are provisional requirements, not recorded approvals. Named people below come from the source; proposed technical owners are marked as such. Record the decision date, actual approver, evidence link, affected packages and changed requirements when resolving an entry.

See the [open risk register](RISK_REGISTER.md) and [scope review](SCOPE_REVIEW.md). Record formal decisions here with the relevant risk ID.

## December 30 · Eligibility review boundary

R10 and R15 remain open. Integration needs the partner response deadline and permitted codes. Benefits and Claims needs authoritative membership and group evidence. Hold uncertain matches. Preserve prior acceptance and use the agreed follow-up procedure for late discoveries. See the [proposed intake branch](workflows/claim-disposition.md).

## Finance and posting authority

December 28 · RP-1750 · Hosted Stripe testing remains on hold. Finance and Integrations should repeat the same approved professional and facility examples in the sandbox once the test recipient, destination, funding, return host and permissions are verified. Use each claim’s fee-schedule payable amount. A merchant application fee applies only to a separate checkout test. No test fee or production payment provider has been chosen. Contracting and Finance still need to confirm professional rounding and rate selection before those proposed values can drive pricing.

Open · Lane 5.10 · RP-1750, RP-1752 and RP-1803 · R01–R05, R07, R09, R11 and R12 · December 24, 2026

| Proposed owner | Evidence needed | Until confirmed |
| --- | --- | --- |
| Finance and provider contracting | Dated authorized payee and account mapping, enrollment change process and HB/PB grouping | Keep WakeMed funding separate from the provider receiving payment. Restrict comparisons to isolated test profiles. |
| Treasury and Finance | Bank method, independent release rights, return resolution and recovery controls | Use the local ledger. Refer differences for review under RP-1802 without moving funds. |
| Finance and Integrations | Written 835 trigger, delivery deadlines and repayment, denial and zero-payment conventions | Compare initiation and settlement fixtures separately. Suppress unapproved release and unsupported adjustment codes. |
| Benefits and Finance | Dated zero-payment policy, adjustment codes, responsibility and remittance handling | Distinguish an authorized zero from a missing rate. Keep unsupported zero-pay handling blocked. |
| Integrations and WakeMed Epic lead | Paired HB and PB reports with service identifiers, partial and unapplied amounts, reversal provenance and named sign-off | Keep posting separate from acknowledgment. Preserve the hold on any disputed line. |

Use the [offline packet](READINESS.md#check-controlled-record-references) to review HB and PB payees separately. Obtain separate Epic posting results for each stream. Confirm grouping, bank method, release authority, 835 timing, zero payment and recovery independently. Internal coordinators retain external replies and verify named authority in the controlled record. Recheck the affected workflow on every revision. Neither a matching reference nor an accepted 835 settles these decisions.

The [ledger drill](../scripts/ledger-drill.mjs) checks one local claim against its original lines, approved amount, bank settlement, local 835 and a separate synthetic report. The report uses ordinal services in the local format. The [batch comparison](EDI_EXCHANGE_DRAFT.md#epic-posting-crosswalk-for-rp-1803) uses explicit references. No interchange between formats is authorized. Finance sign-off is a proposed next action only. A production report adapter, review queue handoff and actual sign-off require approved sources and access.

## Identity and pilot boundaries

Open · Lane 4.11 · RP-1731 · R15 · December 21, 2026

Benefits or Claims Review records dated written confirmation internally. Keep the original 837, the source version, the employee confirmation and the comparison result together. Recheck only affected services when evidence changes.

| Proposed owner | Decision needed | Until confirmed |
| --- | --- | --- |
| Benefits and provider relations | Name the authoritative enrollment and provider files, update frequency, correction process, participation roles and applicable service dates. | Hold missing, conflicting, stale and out-of-period matches. |
| Privacy and identity leads | Decide which organization owns each patient relationship, what MPI may assert and how to correct a mistaken link. | Keep claims identities separate from coverage IDs, facility and clearinghouse. No live MPI link. |
| Benefits and contracting | Confirm employee and dependent populations, sites, HB and PB services, exclusions and schedule versions. | Require a single dated match for each service. A successful sibling cannot authorize another claim. |
| Benefits and Finance | Confirm liability, deductible ordering, copays, coinsurance, exceptions and remittance treatment. | Limit comparisons to fictional inputs. Do not assign a patient balance. |

[Mixed dependent proof](../scripts/mixed-dependent-proof.mjs) checks independent line amounts, unsupported and ambiguous rates and a conflicting employer assignment in one archived fixture. It establishes no release authority.

## Contract evidence

Open · Lane 3.9 · RP-1730 · R06, R07 and R09 · December 23, 2026

The initiative owner should obtain dated written answers from the contracting parties. Benefits or Claims Review records the response internally. Finance handles rate review through the Pricing role and independently reproduces the expected results. Keep each affected method disabled until its owner approves the exact scope, version and examples.

| Decision | Evidence needed | Interim handling |
| --- | --- | --- |
| Covered services and schedules | Signed HB inpatient, HB outpatient and PB schedules with group, facility, code, modifier, unit and date rules. Identify excluded settings. | Hold unsupported settings and ambiguous matches. |
| Effective dates | Specify service, admission or discharge date precedence, overlapping amendments and retroactivity. Supply boundary and spanning claims. | Compare exact unambiguous periods only. Preserve original decisions. |
| Inpatient reimbursement | Document case, day or other methodology, transfers, outliers and exceptions with independently priced examples. | No inpatient fallback to outpatient rates. |
| Rounding and lower charges | Supply fractional-unit and penny-boundary examples. Confirm line versus claim rounding and billed amounts below contract. | Hold uncertain amounts. Never infer a lesser-of rule. |
| Bundling and zero pay | Supply bundled and separately payable examples, valid modifier exceptions and required supporting records. Confirm member liability separately. | A written provision changes the evidence check only. |
| Publication and overrides | Name eligible authors, independent approvers and override limits. Supply an amendment, rollback and previously paid correction with documented authority. | Keep production publication and manual financial overrides disabled. Route settled differences to Finance. |

Record each signed answer with the responding authority, approver, employer, effective period, document section, revision, date and controlled evidence reference. Compare the expected cents for each line, adjustment and total with the calculated results. Revalidate affected cases and obtain independent approval for that exact scope and revision before release. A successful comparison alone cannot authorize pricing or payment.

## Financial authority and deadlines · RP-1802 · R09

Open · Lane 2.9 · G3 and F1 · December 21, 2026. Finance and the contract owner must document who may close disputes, authorize supplements or recoveries, approve a corrected remittance and release funds. Confirm limits, dispute windows, clock start and suspension rules, escalation ownership and evidence of downstream posting for each outcome.

Proposed interim split — Pricing verifies contract terms. Finance documents the difference and another authorized Finance employee reviews it. Require independent release authority and verified posting before closure. Keep all external actions disabled until written decisions and a reconciled partner example exist. The local authorization permits internal staging only. A test deadline does not establish service obligations.

## Coding ownership proposal · RP-1801 · December 21, 2026

**Open · 1.9 · R06–R08 and R13.** Claims Operations should obtain written agreement from the initiative owner, WakeMed Revenue Integrity and FinThrive for each row. The table proposes a division of work for testing. No external responsibility, denial policy, channel or service deadline is approved.

| Finding | Proposed source of clarification | Internal next action | Evidence required to proceed |
| --- | --- | --- | --- |
| Missing or invalid envelope, duplicate control | FinThrive exchange team | Operations compares control history and acknowledgment before replay | Agreed acknowledgment level and disposition for duplicate, changed and missing files |
| Questionable submitted modifier, code, units or revenue line | WakeMed Revenue Integrity checks Epic source billing | Pricing retains the archived line, records the dated reply and holds the claim | Written confirmation of original coding or a linked corrected 837 through FinThrive |
| Correct source code with missing, competing or incorrect rate mapping | Contract owner and Pricing | Pricing checks service date, site, modifiers and applicable schedule | Signed mapping or precedence, new comparison and human confirmation |
| Correct zero rate with unclear benefit handling | Plan authority through Benefits | Benefits or Claims records the provision and effective dates | Governing version, applicable exception and written zero-payment rule |
| Change after remittance or payment | Finance with WakeMed posting evidence | Check financial exposure before any replacement disposition | Original trace, posting, adjustment authority and remittance instructions |

Confirm for HB and PB separately which edits run in Epic, which FinThrive enforces, and which Rezilient may reject, hold or refer. Request sanitized accepted and rejected examples with expected responses, corrected claim identifiers, a named escalation destination and backup, reply windows and restart rules. Record the decision, owner, date and guide revision against each affected risk. Until approved, retain holds and keep automatic denials and outbound correction requests disabled.

## Prior claims and zero-payment review · proposal for review · December 18, 2026

The Operations replay picker selects a reusable fee schedule and roster. It does not decide whether two claims represent the same visit. E2.43 implements reviewer-confirmed comparisons for synthetic zero-payment and possible-duplicate holds. An earlier approved claim remains searchable. Each pair drops out of the comparison picker after confirmation and remains visible in History. A finding is evidence only. The separate resolution, production identity and AI policies below still need review.

- Keep active work separate from historical search. Close only the reviewed exception after an authorized decision and retain the reason, actor, timestamp, evidence versions and any outstanding work. A zero payable amount alone cannot close a claim. Confirm who may record a final zero-payment disposition and what response is required.
- Receive a repeat submission under its own receipt. Within authorized organization boundaries, look up prior claims including resolved ones. Compare verified patient identity, provider, service dates, service lines, amounts and original control references. A shared subscriber ID or a matching amount alone is insufficient. Distinguish a duplicate, a correction and a separate encounter.
- Show eligible actions for the current submission and keep prior outcomes available as evidence. Recheck permissions, current status and link consistency on the server before saving. Prevent self-links and repeated actions. Preserve both histories and prevent a second payment for a confirmed duplicate.
- AI may summarize matches, contradictions and missing evidence. Require a reviewer to confirm the relationship or route uncertain evidence to the responsible team. Record the suggestion and the human decision separately. Linking alone cannot reopen a claim, authorize payment or send an 835.

## Employer and clearinghouse roles · December 17, 2026

Richard clarified the WakeMed walkthrough in conversation for G1.17. WakeMed is the employer and funds the claims account. Rezilient administers payment on WakeMed’s behalf. FinThrive drops the 837 in inbound S3 and picks up Rezilient’s 835 from outbound S3. This supersedes the earlier demo labels showing WakeMed as the recipient.

The demo associates each synthetic billing provider and claim type with an illustrative payee. New payment runs record that selection. Older runs use the fixture for display and retain their original history. Production requires a verified pay-to directory and authorized banking instructions. Account structure, actual payees, file paths, 835 release timing and identity ownership remain open.

## Synthetic investigation guidance · December 17, 2026

Richard selected Codex CLI for the synthetic investigation demo. Display pre-generated, synthetic Codex CLI guides with a per-browser off switch. This leaves live AI, privacy approvals, automatic finalization and monetary authority unchanged.

## Local integration decisions · December 16, 2026

Richard agreed to archive and validate before queueing, with one pricing job only for each accepted claim (Q1). Claim lifecycle, payment and remittance are independent dimensions (Q3). Use an initiation trigger for synthetic remittance by default, keep the trigger configurable and leave the production selection open (Q2). Use explicitly synthetic schedules and keep AI off. Q4 still gates FLAT, fractional units and contract rules. The local rehearsal uses whole-unit synthetic examples only. No partner codes, live S3 credentials, real approvals or go-live authorization were provided.

## Employee and partner boundaries · December 17, 2026

Richard specified role-based escalation ownership and Rezilient-hosted SFTP drop and pickup as the only external organization access. Okta is the likely employee identity provider pending configuration and security review. See the [connector map](CONNECTOR_MAP.md). Partner access excludes the employee UI, APIs and S3. Proposed workbooks are staged privately. Signed terms and the scenario transcript are pending. These decisions leave the production storage, pricing and release gates open.

## Source decisions

| ID | Decision | Default until resolved | Owner / affected work |
| --- | --- | --- | --- |
| 1 | ACH, check or both; 835 release timing | Manual payment; configurable trigger; no production release event selected | Alex, Sam, WakeMed; F1/F2/G1 |
| 2 | Signed schedule and lesser-of rule | Production pricing blocked; billed below allowed holds | Contract owner (unassigned), Jamie review; C1/D2/F3 |
| 3 | Patient cost-sharing | None; no PR adjustments; reassess scope if required | Business/contract owner (unassigned); D2/D3/F1 |
| 4 | Inpatient pricing method | Inpatient lines hold; PER_DIEM and DRG disabled | Contract owner and Jamie (confirmation needed); D2/F3 |
| 5 | FinThrive IDs and companion guide | Configurable values; placeholders in test only | Partner coordination owner unassigned; B4/B5/F2/F3 |
| 6 | Facility 835 and zero-pay reporting | Build facility case; zero-pay 835 only if WakeMed agrees | WakeMed/FinThrive, Richard test delivery; F1/F3 |
| 7 | Roster source | CSV snapshot for pilot | Data owner unassigned; C2/D1 |
| 8 | BAA and retention | AI_ASSIST_MODE=off; synthetic data only | Compliance; D4/H2 |
| 9 | S3 layout, Object Lock, retention | Separate archive bucket; confirm with infrastructure | Infrastructure owner unassigned; B3/F2/H2 |
| 10 | Staffing | Confirm before committing dates | Richard/Jordyn coordination; all phases |
| 11 | Payment grouping and UI authentication | One run per payee/employer funding account/approval batch, confirm with Alex; internal auth with role table and Platform bearer-JWT patterns | Alex for grouping; technical/security owner unassigned for auth; E1/G1 |

Human approvals also remain outstanding for fee schedule sign-off, balancing rules, payment release, PHI controls, and denial rules (Jamie and McDermott). No automatic denials at launch. Coding-agent work cannot substitute for these approvals.

## Source questions requiring resolution before affected implementation

### Q1 — Queue placement and acceptance boundary

The handoff §3 places intake/277CA before the PostgreSQL queue; §8 puts enqueueing in S1/I8 while describing one job per accepted claim. Deck slide 3 places I8 in the gateway; slide 4 says only intake-accepted claims queue for pricing. Clarify whether an earlier parsing job exists or I8 is logically after S2. The README depicts the common requirement that pricing jobs contain only intake-accepted claims. That depiction does not resolve transaction boundaries. Local boundary resolved above. Confirm the production mapping with the guide.

### Q2 — Remittance release timing

Handoff §12 allows ON_APPROVAL, ON_INITIATION or ON_SETTLEMENT, but decision 1 selects no default. Deck slide 6 describes initiation or settlement only. Do not select ON_APPROVAL or infer a production default from a diagram. Alex/Sam/WakeMed must agree on allowed events and the initial configuration. Blocks production F2 release and affected G1 state transitions.

### Q3 — Claim and payment state ordering

Handoff §6 places REMITTED before PAYMENT_APPROVED/PAYMENT_INITIATED/SETTLED, while §12 permits 835 delivery at initiation or settlement. A single linear state chain cannot describe all these orders without clarification. Define separate remittance/payment state dimensions or approve another explicit state contract before A2/D5/E1/F1/G1 implement transitions. Zero-pay/denied branches must remain representable without payment. Independent dimensions were selected above. Production transition approvals are still required.

### Q4 — Pricing bases and exact units

Handoff §6 lists FLAT as a pricing basis, but §9 does not define its formula. §9 multiplies integer cents by units without defining supported unit precision or fractional-unit rounding. Define FLAT behavior and approved unit/rounding representation from the signed schedule and guides before D2 implementation. Also specify reviewed override balancing behavior; no invented rates or amount rules.

## S3 access readiness

General S3 access does not yet establish access to FinThrive claim prefixes. Test SSO was refreshed and a new isolated demo prefix passed a generated file round trip. No pre-existing objects were read. See [S3 readiness](S3_READINESS.md) for evidence and scoped verification steps. This does not block local A1 development.

## Inputs not supplied with this repository setup

- Licensed 5010 guides and code lists; referenced synthetic 837P, 837I and 835 files.
- Signed fee amendment, structured schedule, and approved independent expected prices.
- FinThrive identifiers, companion guide, acknowledgment deadlines and partner test procedures.
- Dated roster/provider snapshots and accountable source owners.
- S3 resources, archive policy, bank procedures, approved denial list and compliance evidence.

The supplied PowerPoint and build specification are preserved. Statements about legal advice, vendor versions, model availability and API costs are source assertions, not independently verified conclusions. Verify technical availability during A1/D4 and have responsible humans resolve legal/financial/compliance decisions.

## Resolution record template

```text
Decision/question ID:
Status: open | resolved | superseded
Approved outcome and configuration/default:
Approver and date:
Evidence link (no sensitive data):
Affected work items and acceptance changes:
Source conflict resolved / remaining constraints:
```

## Open decisions · December 17, 2026

- **Future MPI and payer resolution (C2.21, C2.9)**. MPI is a candidate authority for both identities. Keep the local claims patient ID stable across visits. Preserve the claim ID and submitted 837 payer on each encounter. A future person link needs an issuing namespace, external ID and matching evidence. Resolve payer separately for the relevant coverage and service date, allowing more than one payer over time. Keep the submitted value when a proposed match conflicts. Confirm identifier ownership, correction history, ambiguous-match review and authority for coverage before enabling any automatic match or routing. No MPI connection or payer verification is active.
- **Claims identity and organization ownership (C2.4)**. Richard explicitly deferred choosing between client/employer, treating system, payer or another owner. Confirm the authority for assigning membership, effective dates, onboarding roles, multi-organization history, dependent identifiers and MPI match, merge and correction policy. Neither the transport account nor the submitting facility establishes ownership. Keep organization and MPI unset. Restrict person reuse to the existing synthetic person identifier namespace. No production matching or registration until resolved.
- **Schedule interpretation (C1.5)**. Confirm versions and effective dates, rounding, anesthesia and ASP handling, missing methodologies, per-visit percentage formatting, overlapping DRG ranges and service ranking with the contract owner. Review only, no price activation.

## Employer and plan scenarios · December 17, 2026

[Jamie’s synthetic test matrix](EMPLOYER_SCENARIOS.md) records open decisions on identity sources, group and system routing, plan responsibility, accumulator ownership and report audiences. These are planning inputs. Existing ownership, pricing, access and data boundaries remain unchanged.

## Rate precision experiment · December 17, 2026

All numeric professional rate pairs in the staged proposals have sub-cent precision. C1.6 displays half-up comparisons at the unit and line level. The contract owner must determine precision, rounding order, units, service grouping, signed versions and effective dates before activation. Q4 remains open.

## Benefit scenarios · December 17, 2026

D2.5 provides isolated fictional PL-01 and PL-02 examples to explore the internal meeting scenarios. The launch exclusion for active benefit adjudication and accumulators remains in force. No contract, plan design, patient liability, HSA treatment or external balance authority is inferred. D2.4 remains open.

### E2.54b · Zero-payment disposition after Pricing returns a finding

A returned Pricing finding establishes what the recorded schedule calculated. It leaves the claim held. On a single verified zero-payment hold, Claims Review can request plan evidence from Benefits, dispute a rate with Pricing or document a missing record while retaining ownership. Each choice requires a reason and an explicit checkbox. The review action note records the confirmation. The specialist return CSV separately covers the original return.

Operations can test an alternate synthetic schedule and roster in a linked run. The correction picker previews the matching generated professional service using the existing pricing rules. A missing, ambiguous, expired or still-zero result cannot proceed from this picker. Replay preserves the original and runs the existing fixture set. A positive preview alone cannot authorize a payment.

Open for policy approval before implementing final disposition

- Which plan or contract evidence supports a valid zero, who approves it, and which adjustment and remittance response should be issued?
- For a correction, how should the replacement supersede the original and prevent duplicate payment?
- If exceptions outside the contract are permitted, define the authorized roles, independent approver, amount limits, supporting documentation and reporting. Until then, allow no direct override.

### E2.58 · Plan evidence ownership

Richard confirmed that Claims Review or Benefits contacts the external plan authority and records the outcome internally. No external interactive role is needed. [Plan-rule workflow and gaps](PLAN_RULES.md) documents the sample reference, source checks and exclusions. Authority to publish a shared rule, final zero-payment disposition and corresponding 835 treatment remain open.

## Reporting agreement · Lane 7.7 · R14 and R15

Open. Reporting, Finance and Privacy need to approve each recipient, employer scope, purpose, measures, delivery schedule, channel, retention, access audit and worked example. Keep external distribution off until those decisions are recorded for the applicable revision.

| Audience | Proposed evidence for review | Unresolved approval |
| --- | --- | --- |
| Employer | Aggregate utilization, plan liability, actual net paid, returns and savings against the same dated population | Attribution, suppression thresholds, exclusions and benchmark source |
| Carrier | Only the agreed claim fields for the approved group and reporting period | Minimum necessary detail, file specification and return treatment |
| Stop-loss | Per-person liability and net paid, excluding member share | Covered services, attachment points, aggregation and recovery policy |
| Yuzu | No claims report access or export | Purpose, identity mapping and field-level visibility |
| Finance audit | Employee, role, event time, source version, decision, correction and recovery references | Retention, authorized reviewers, secure storage and reconciliation sign-off |

Keep receipt date, service date and original payment date distinct. Reconcile ledger totals and reversals independently from 835 acknowledgment and Epic posting. A missing benchmark or posting record must remain unknown. Restricted synthetic test grants provide no evidence of business approval.

### RP-1756 · Reporting approval record

For each proposed recipient, retain the approver, decision date, report revision, employer, purpose, allowed fields, worked totals and written authority. Record the reporting period and time zone, correction cutoff, destination owner, secure delivery method, acknowledgment deadline and deletion evidence. A change to recipient, scope or fields needs a new decision. No recipients or deadlines have been authorized.

The internal preview uses service date or original payment date. Gross less returns equals net. Allowed less member share equals liability. Savings compare the complete benchmark with allowed cost. Incomplete coverage leaves savings unknown. Employer CSV groups by site and system. Carrier CSV includes claim and encounter detail. Stop-loss CSV includes person, claim count, liability and net. The test grant for stop-loss covers only SYN-A. Confirm suppression and aggregation across sites before sharing totals. Never sum site-level distinct patient counts as a count of unique people across the entire employer.

### RP-1752 · Posting history before Finance close

The internal test host must retain the original discrepancy, each subsequent report and any earlier service event needed to substantiate a reversal. A corrected total alone cannot clear missing reversal evidence. Finance can confirm service closure after all lines match and all reviewed reports remain in order. The CSV includes the verified reversal count for the case. Report retrieval remains a host responsibility. An unseen report cannot be detected from two snapshots alone. Epic report completeness, correction authority, recovery terms and independent settlement approval remain open. No external action or money movement follows closure.

#### Recipient decision worksheet

Prepare a separate record for each recipient and revision. Use **Operations → Reports → Audience preview → Reporting agreement** for sample evidence. Keep signed records and sensitive evidence in the approved restricted system. Reference them by ID only. All decisions remain open.

| Decision | Evidence required |
| --- | --- |
| Scope | Employer, sites, recipient identity, authorized purpose, report definition revision, review scope fingerprint and verified preview fingerprint |
| Data | Exact column list, definitions, cents convention, sample gross less returns, allowed less member share and reconciliation result |
| Audience | Employer suppression thresholds, carrier authority for claim detail or stop-loss authority for person totals and accumulation terms |
| Schedule | Period basis, timezone, cadence, correction cutoff and return treatment |
| Delivery | Destination owner, secure channel, acknowledgment deadline and missing response owner |
| Retention | Retention duration, access audit owner and deletion proof |
| Outcome | Pending, declined or approved, written authority reference, approver, decision date and conditions |

Increment the definition revision when calculation or cutoff semantics change. Reopen the decision on any recipient, purpose, field, scope or definition change. A completed worksheet does not activate delivery.
