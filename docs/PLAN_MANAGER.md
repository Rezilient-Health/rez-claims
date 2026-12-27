# Version-controlled plan manager

Proposed workflow for the [plan evidence cases](PLAN_RULES.md) and [employer scenarios](EMPLOYER_SCENARIOS.md). The first milestone uses synthetic data and records what would have matched. Existing pricing, holds, payments and remittances stay unchanged.

## Current implementation

Open [Benefits → Plans](http://127.0.0.1:4311/operations?tab=Benefits&section=plans). Register a synthetic employer and dated plan route under Employers first. Add coverage for the test patient. Use the same registered plan ID, such as SYN-P, in the verified written reference. A missing or ambiguous enrollment blocks linking. When routes compete, expand **Compare routes** in the claim to review each matching site, schedule and date range. Benefits and Admin confirm the site before selecting a schedule. A single route shows the available schedule dates for comparison with the service date. No funding or payment action is available from this comparison. The current handoff supports a single zero-pay service line.

The comparison checks the publication against the original proposal as of the lookup time. Employer, plan, service, revision, document, section, provision type and dates must agree. An orphaned, backdated or contradictory publication holds the affected service on either side of a mismatch. No earlier rule is substituted. Benefits verifies the written source and Admin reconciles the decision history before another comparison. The original decision stays in history. Unrelated services remain available.

Benefits can propose a version for a registered group, plan and code. Claims Review or Benefits can create a request from a verified claim or explicitly link another claim with the same provision. Sandbox publication makes a version visible only to the comparison lookup. Replacing a period requires exactly matching dates. Rejected proposals remain in history. Overlapping periods are blocked.

When a change is pending, the assigned Claims reviewer or Benefits specialist sees its version and provision beside the recorded reply. Check the rule type, section, document version and dates. An exact match allows explicit linking. A different provision blocks shared submission and linking. Keep the finding on the individual claim if justified or return for clarification. Benefits reconciles the conflicting terms before a shared change. Linking never approves a request.

A claim-only finding stays on the claim until an internal reviewer explicitly submits or links it. When expanding a claim-only finding, confirm the employer and request revision separately. A changed employer, claim, base revision or pending target requires a fresh review. The impact sources and decision CSV retain the confirmed base. Earlier links have no recorded confirmation. Each link inherits the verified responding authority, reference and receipt date. For a standalone proposal, Benefits enters those fields and confirms the written evidence. Editing any field clears that confirmation. Older proposals without dated evidence require rejection and resubmission. The reviewed snapshot and CSV retain the sources used for the decision.

In Change requests, open **Preview impact**. Contributors can inspect the impact if authorized. Only independent reviewers see decision controls. Operations verifies incomplete attribution or a mismatched review session. The server repeats the check at decision time. Compare each service line with the dated proposal. Expand the held, historical, unresolved and excluded groups. For an unlinked single-line hold, a different verified provision appears in the preview and decision export. Benefits reconciles it before disposition. The comparison preserves the original response and hold. A provision changes which evidence is required. It supplies no price. Retain the recorded payable and leave any financial adjustment undetermined pending adjudication. Before and After comparison show recorded amounts only. A registry mismatch withholds patient-derived comparisons and blocks publication for a linked claim. Operations verifies the link against the original submission. Missing or mismatched pricing appears as Unknown. The next check reflects the proposed provision, exclusion or prior payment. Older snapshots retain only their original fields. Review the source and dates, then explicitly confirm the snapshot. Refresh clears confirmation. A changed snapshot requires a new review.

Preview also checks correspondence for unlinked holds. When a response cannot be verified, Benefits and Admin reconcile that history. The affected hold has no proposed amount or claim-specific finding. Other eligible claims remain visible. The prior preview cannot be approved after this change. Reassessment checks the same evidence again before writing or displaying a finding.

A saved comparison must match the published request, revision and complete provision. An inconsistent snapshot cannot supply claim history, a current comparison or an export. Preserve the original records and reconcile them before relying on a finding. An amendment or rollback requires a separate reviewed version.

Financial counts use distinct claims and omit excluded lines. Bank returns are counted separately from settled or reconciled payments. An acknowledged 835 can coexist with a bank return. Neither is proof of Epic posting. Finance reviews the original payment and 835 before any separately authorized correction. A return invalidates a pending preview. Historical decisions retain the financial evidence available when reviewed.

Sandbox decisions cover unsigned synthetic examples only. For attributed requests the server must explicitly allow a verified internal administrator for comparison review. The allowlist defaults to empty. The reviewer must be independent of the author and every contributor, even after a role change. For each linked claim, publication, rejection, change requests and decision export check who recorded the written draft or correction, verified it and linked it. Each check uses the evidence available at the linked claim revision. Production publication authority remains undecided. External contacts never sign in.

Each proposal, link and decision has one immutable audit record. Attribution checks compare the action, acting role and employee role. Employee ID capitalization does not change identity. The saved decision and CSV require the same independent review evidence. Missing or conflicting attribution blocks the action or export. New audit records share the event timestamp. Earlier timestamps remain as recorded. If duplicate audit records prevent migration, retain the originals and refer the discrepancy for review.

**Request changes** closes the reviewed version and saves the correction reason, reviewer and exact preview. Select a source, date or provision issue and confirm again. Benefits can open **Prepare corrected version** in Change requests. The form keeps the service and plan fixed and requires fresh evidence entry. The same provision with the same evidence cannot be resubmitted unchanged. A new version requires independent review. Ordinary rejection closes the request without assigning a correction.

Before relying on a held amount, compare the complete schedule and roster with the versions used by the original run. A change to another rate in that schedule also breaks the match. The preview withholds both amounts and blocks publication for a linked hold. Finance verifies the schedule and Benefits verifies the roster. Reopen the preview after restoring the evidence. The active queue omits stale findings until the evidence matches again. The original decision stays available in history.

Publication stores the reviewed snapshot and new findings in one transaction. A duplicate or incomplete write rolls back the entire decision. Before displaying or exporting a decision, match the original provision and every eligible claim, revision, line and finding against its snapshot. Rejections and requests for changes must have no rechecks. Each matching held line is rechecked once per decision and revision. Conflicting evidence aborts the transaction. Use **View reviewed impact** in version history to inspect the original comparison and follow-up evidence. No payment, enrollment, claim state or 835 changes. To reverse an amendment, submit the prior provision as a fresh version with its original dates and repeat the review. Earlier decisions remain readable. Historical claims require separate authorized correction review.

Operations → Benefits → Held claims lists current comparison findings for Claims Review and Benefits by assignment. Admin and sandbox views show all teams, including active Pricing escalations. Existing claim permissions govern the linked review. A new revision, changed enrollment, superseded rule, payment or remittance removes the stale comparison from this view. New findings also require the same service line, pricing, schedule, roster and eligibility result. A finding must still match the reviewed patient, submitted group and dated enrollment. Earlier snapshots without that evidence remain in claim history only. The hold stays in the original review queue. Reviewers can check the employer and enrollment period recorded at publication. Publication never removes other holds. The decision and original findings remain in version history.

In the claim action panel, expand **Claim plan history**. Verified references come from the claim review events. Choose a compared version to inspect the dated service, provision, prior version, prior reference and recorded amount at that recheck. The proposal source comes from that decision’s saved request. If absent it remains unavailable. Claim correspondence and replies on other linked claims cannot substitute for that source. Open its saved decision in version history. A comparison cannot establish which rate priced a claim. Use the original service and schedule evidence for that question. A later amendment or rollback leaves the earlier evidence intact.

AI may explain the current provision and suggest the next evidence check only from scoped sources. When the same evidence has already been reviewed, continue manually or collect the missing source. AI cannot confirm the preview, approve a request or authorize a payment.

## Where work happens

| Surface | Who uses it | What appears |
| --- | --- | --- |
| Claim actions | Claims Review or assigned Benefits specialist | Applicable provision, source, service date, reason for the result and one next action. Open prior evidence on demand. |
| Operations → Benefits → Plans | Benefits | Group and plan search, current and scheduled versions, effective dates, source documents and history. |
| Operations → Benefits → Change requests | Benefits and designated approver | Linked claims, missing evidence, proposed changes, comparison with the prior version, affected claims and decisions. |
| Review queue | Assigned internal team | Work awaiting that team, next action and age. Separate waiting for an external response from ready for internal review. |
| Claim audit | Authorized reviewer | Version used, source citation, decision, actor and time, plus later corrections and rechecks. |
| Demo | Presentation users | Independent scripted cases with the same steps and separate data and preferences. |

On a phone, show the current action in the claim drawer. Retain the claim and return position when opening a version comparison. Keep publication controls out of the claim drawer. External contacts supply evidence offline. They have no platform role.

## From a claim to a shared correction

```mermaid
flowchart TD
    A[Resolve enrollment for the service date] --> B{One enrolled plan and no submitted group conflict?}
    B -->|No| C[Benefits verifies enrollment]
    B -->|Yes| Y{Unique dated route compatible with claim type?}
    Y -->|Competing| SITES[Compare matching sites, schedules and effective dates]
    SITES --> Z[Benefits and Admin verify route before schedule lookup]
    Y -->|Missing or incompatible| Z
    Y -->|Compatible| AA[Check schedule signature and service dates]
    B -->|Yes| D{Unique latest published revision known at lookup time?}
    D -->|Yes| CURRENT{Prior approved claim link differs from the dated selection?}
    CURRENT -->|Yes| PRIOR[Keep prior link in claim history and open the current comparison]
    PRIOR --> E[Show dated provision and remaining evidence check]
    CURRENT -->|No| E
    D -->|Missing| F[Find or create a linked change request]
    D -->|Conflict| COMPARE[Compare the latest revisions for each applicable interval]
    COMPARE --> CLARIFY[Benefits requests written clarification and records the response. Keep payment on hold]
    CLARIFY --> RECHECK[Recheck the governing terms after authorized correction]
    RECHECK --> D
    F --> G{Written authority on file?}
    G -->|No| H[Internal owner requests evidence offline]
    H -->|Response recorded| I[Claims Review or Benefits records the written provision]
    G -->|Yes| I
    I --> SHARE{Shared review confirmed for this employer and revision?}
    SHARE -->|No| LOCAL[Keep evidence on the claim only]
    SHARE -->|Yes| REVIEWER{Independent reviewer with verified history and matching access?}
    REVIEWER -->|No| READONLY[Read-only comparison. Verify history or assign an independent reviewer]
    REVIEWER -->|Yes| J[Compare versions and preview affected claims]
    J --> BALANCE{All service lines agree with billed and payable totals?}
    BALANCE -->|Yes| P{Impact group}
    BALANCE -->|No| UNKNOWN[Withhold amounts and keep historical and excluded cases separate]
    UNKNOWN --> P
    P -->|Approved or paid| Q[Separate correction review]
    P -->|Bank return| QR[Finance compares original settlement and 835 without reissuing funds]
    P -->|Missing evidence or unbalanced pricing| R[Withhold unknown payable and resolve missing input before recheck]
    P -->|Excluded| S[Show reason and retain original]
    P -->|Linked and additional holds| PIN{Original fee schedule and roster still match?}
    PIN -->|No| DRIFT[Withhold amounts. Finance and Benefits verify the dated sources]
    DRIFT --> R
    PIN -->|Yes| T[Review proposed and current provision]
    T --> U{All pricing lines and confirmed snapshot still current?}
    N -->|Complete| V[Inspect saved findings and original linked revision]
    V --> LIVE{Patient, enrollment, schedule, roster and held line still match?}
    LIVE -->|No| OLD[Retain history and omit stale queue entry]
    LIVE -->|Yes| W{Additional evidence needed?}
    W -->|Yes| X[Benefits verifies related visit, exceptions or accumulators]
    W -->|No| O
    U -->|No| J
    U -->|Yes| AD{Reviewer independent of authors, evidence recorders, verifiers and linkers?}
    AD -->|No| AE[Stop and verify audit evidence or assign another reviewer]
    AD -->|Yes| K{Authorized human decision}
    K -->|Needs edits or rejection| CheckAccess{Session and decision grant still current?}
    CheckAccess -->|No| AF
    CheckAccess -->|Needs edits| I
    CheckAccess -->|Rejected| L[Keep hold and show reason to owner]
    K -->|Approved| M[Stage comparison and recheck each held line once]
    M --> N{All findings saved together with current session and decision grant?}
    N -->|No| AF[Roll back decision and linked findings. Retain holds]
    E --> O[Claims Review records the next disposition]
```

1. Resolve each service line using the claims patient ID, verified enrollment, employer group, plan and service date. Split a service period across amendments only with an approved rule. Otherwise flag the boundary for review. Never infer the plan from the billing provider, clearinghouse, fee schedule or a zero amount.
2. If a verified reference already exists on the claim, present it alongside the lookup. A claim reference can seed a draft. It cannot establish an active shared rule. Preserve the original note even if it conflicts with a published provision.
3. For a missing provision, find open requests for the same organization, group, plan, service scope, issue and applicable date range. Show candidate requests for explicit linking. Keep each claim's evidence separate. A prior closed request remains searchable history. Do not reopen it automatically.
4. Claims Review or Benefits obtains and records the written provision. Record the issuing authority, document version, section, received date, secure source reference and effective period. Ask again only for a specified gap. A reviewer can return a draft for internal edits without triggering another external request.
5. Benefits prepares a draft from the current version or an initial plan. Show changed fields and affected lines, conflicts, missing inputs and counts of held, paid and remitted claims. A rate error goes to Pricing through the separate fee schedule workflow.
6. A proposed independent internal approver reviews the exact version and impact preview. Edits invalidate the approval. Reject stale approvals and overlapping releases atomically. Until authority is confirmed, restrict publication to isolated synthetic tests.
7. Publication schedules a dated version. Recheck each eligible held claim once per version and original revision. Check for intervening edits before recording a result. Show the new finding to the owner. Prior paid or remitted claims enter a separate impact report for authorized correction review. Never replay a payment or 835 from publication.
8. Keep previous versions readable. A rollback creates a new approved version with a reason and impact review. Preserve both what was known at the original decision and what a retrospective review finds now.

## Shared records and lookup

| Record | Required information |
| --- | --- |
| Plan | Stable organization, employer group and plan identifiers, display name and enrollment mapping |
| Version | Immutable version ID, predecessor, revision, effective start and end, publication time, source, status, approval and replacement history |
| Provision | Stable rule ID, version, service scope, type, evidence requirements, section and any explicitly authorized location or network restrictions |
| Change request | Owner, origin, linked claims, evidence, draft, impact preview, decision history, due date and reason |
| Claim finding | Claim and line revision, enrollment, service date, lookup time, result, matched version and rule IDs, citations, remaining checks and prior finding |

For a given employer, plan, service and effective period, both the proposal and publication must be known at the lookup cutoff. If two publications share the highest revision, Benefits must clarify the conflict. Neither manual nor assisted review may select a winner by record order. A later unique correction for the same interval can resolve the conflict.

One read-only resolver serves the claim UI, manual review, automation, reporting and AI. Return a unique match, unresolved enrollment, missing version, missing provision, conflicting matches or insufficient evidence. Include the reason, eligible next actions and responsible role. Use inclusive service dates and a separate as-of timestamp for publication history. Never default to the newest version. Keep the contract version and funding route separate from the plan version.

AI can compare sources, identify missing facts and draft a cited change request. Require the same permissions and confirmation as manual entry. Suppress repeat investigation when the evidence and decision are unchanged. Preserve a complete manual path. A model cannot approve, publish, set liability or release funds.

## Zero-pay acceptance test

Use a synthetic single-line claim with a verified service date and zero scheduled rate. The reviewer finds no provision, records the response once and links a change request. Benefits proposes a bundled-service rule. Verify the prior sample comparison resumes at entry. After a synthetic approval and recheck, display **Verify related visit**. If visit evidence is absent, show **Request visit evidence** and keep the hold. Do not ask for the plan response again. For a coverage exclusion check applicability and exceptions. For cost share require authoritative accumulator evidence. None of the three classifications establishes a final zero by itself.

## Build order and return to the broader goal

- [x] **PM1 · Read-only lookup.** Add versioned records and a synthetic resolver. Test first and last day, future versions, gaps, conflicting matches, two groups sharing a service, changed enrollment, mixed batches and reproduction of an original decision. Prove pricing and payment records are untouched.
- [x] **PM2 · One complete held-claim path.** Link the existing zero-pay form to a change request. Test both internal roles, AI off and on, duplicate linking, reload, mobile navigation, a rejected draft and reuse of the written response.
- [x] **PM3 · Synthetic publication and recheck.** Test impact comparison, separate approval, stale drafts, concurrent publication, a retroactive correction, rollback, audit export and an idempotent held-claim recheck. Verify isolation from Demo.

Resume the broader goal after PM1 and PM2 establish the shared lookup and handoff. Carry PM3 into that goal. Continue independent connector and intake work without waiting for production policy. Defer active adjudication, accumulator writes and financial changes to explicit scope approval.

Open decisions are the authoritative plan and enrollment sources, who may publish and whether independent approval is mandatory, who owns accumulator balances, and the disposition and 835 treatment for a supported zero. See [open decisions](DECISIONS.md#e258--plan-evidence-ownership).

## Service-date routing · RP-1787

For a single-line plan lookup, Claims Review and Benefits see the enrolled group, plan and provision separately from the dated schedule evidence. A matched provision can coexist with an unavailable rate. The application uses the exact routed version and checks its current signature status and inclusive dates. A signed schedule still requires individual service and rate checks.

For conflicting provisions, open **Compare provisions** under Plan lookup. Compare the type, internal revision, document version, section and dates. Only the latest published revision for each applicable interval is shown. Two publications tied at the latest revision both require review. Earlier replaced revisions remain in history. Benefits obtains written clarification outside the platform. The assisted and manual paths show the same evidence. Neither selects a winner or links a shared change during a conflict. Recheck after an authorized correction. A signed schedule alone cannot resolve the competing provisions.

When the submitted group conflicts with enrollment, Benefits reconciles those records. Withhold the provision and schedule, prevent shared rule linking and route the discrepancy for enrollment clarification. A linked conflict blocks publication. An unlinked conflict stays unresolved and is excluded from reassessment. Preserve earlier decision history. Admin checks a missing employer route. If a route specifies claim types, compare the 837P or outpatient 837I against that scope before showing a schedule. Benefits and Admin investigate mismatches. A route covering both forms still excludes inpatient bills. Older routes without a claim type remain available for reference only. Multiple applicable routes require site evidence. Never infer a health system from the first route. Pricing obtains a missing, unsigned or out-of-period schedule. These checks do not publish plan changes or change payments. Historical signature state requires separate history.

## Lane 3 verification

Run `node scripts/plan-approval-drill.mjs` in the built local workspace with disposable PostgreSQL available. A synthetic reviewer records a missing provision and confirms the written source. A second employee reviews the exact preview. Self-approval, unsigned substitution, missing confirmation and replay must fail. The drill queues rejection and a request for changes during publication. Both receive conflicts. Each of the two linked holds receives one comparison. The browser drill also covers unlinked holds. The held queue and claim history use the review instruction recorded with that revision, including any conflicting verified terms. Claim, batch, ledger, bank, document and event fingerprints must stay unchanged.

In Claim plan history, a verified existing rule shows the linked revision and its publication date. A later amendment or rollback cannot replace the originally verified reference. Expand Request history to review recorded requests and responses, newest first. Each entry uses the team and revision saved on that claim. Withdrawal and clarification reasons remain visible after a new request. A draft or a withdrawn request does not verify a provision. The audit trail retains actor attribution. Viewing history never sends a request or releases a hold.

Run `node scripts/plan-manager-browser.mjs` for amendments, corrections, role visibility, history and rollback. The impact tests in `packages/db/tests/planImpact.postgres.test.ts` cover exclusions, missing inputs, overlap and prior payment. [Contract evidence](DECISIONS.md#contract-evidence) remains outstanding.
