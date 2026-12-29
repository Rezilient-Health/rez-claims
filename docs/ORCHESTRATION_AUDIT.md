# Guided assistance for claims · orchestration audit

## December 29 · Role and scenario review

The [scenario inventory](SCENARIO_INVENTORY.md) covers 323 decision keys across 22 detailed workflows and one platform overview. Of these, 155 require a human decision, 114 specify checks and 54 describe comparisons. The 52 Demo keys are included in those totals. These counts measure mapped decisions, not unique claims, live model calls or approved workflows. All 23 diagram revisions still require sign-off.

The synthetic inventory contains 26 professional, 17 institutional and one dental input. The gated comparison profile holds 40 and routes four to review. Separate suites exercise 18 intake cases and 42 remittance cases. Two balanced remittance cases reach review and 40 negative cases stop. The 14 Operations walkthrough scenarios are a smaller, separate exercise.

| Decision | Who acts | Evidence and stopping point |
| --- | --- | --- |
| Intake, controls and duplicates | Integration and Claims Review | Match envelope, submission and prior claim. Separate file replay from encounter review. Keep an ambiguous replacement or void held. |
| Member and provider | Benefits | Compare identity, enrollment and dated roster to each service. Obtain missing records externally and record the response internally. Recheck before returning. |
| Rate and modifier exceptions | Finance · Pricing | Compare service, setting, dates and modifier order to the approved schedule. Hold missing or ambiguous rates for correction. |
| Zero payment or missing rule | Claims Review and Benefits | Identify rate versus plan cause. Request dated authority when missing. A returned specialist note alone cannot lift a hold. |
| Complete pricing | Claims Review | Compare evidence and totals. Approve explicitly or refer through Review team. Skip generic investigations. |
| Payer connection | Integration then Finance | Resolve missing routing or setup before reservation. Distinguish verified from active. Never copy an unrelated payer connection. |
| Reservation and payout | Finance | Inspect account, available funds, payee and destination. Check an uncertain dispatch against the original trace before retrying. |
| 835 publication and response | Integration | Check the document and reply controls independently of bank settlement. Investigate a rejection without resending funds. |
| Settlement and recovery | Finance | Compare the trace, amount, ledger and remittance. Preserve original history when recording returns. Epic posting needs separate evidence. |

### What still needs explicit coverage

* The funding diagram covers reservation and authorization. The direct-test keys cover merchant testing. Neither proves the full organization onboarding and claim connector lifecycle. Add dedicated decision keys and reviewed diagrams for missing payer mapping, verification, activation, revocation and reassignment with outstanding reservations. Exercise wrong-organization, stale enrollment and simultaneous activation cases before rollout.
* Integration is a queue view over admin tasks. Pricing is a Finance specialty. The decision library still uses legacy role names. Validate effective grants separately before treating a visible role as authority.
* The recorded guidance and role checklists run locally. A comparison needs authorized current evidence before a model can add value. Keep approvals manual and require partner evidence for FinThrive acknowledgments and Epic posting. An unsupported format, missing contractual rule or unverified destination must remain blocked.

### Verification

Run `npm run test:guided` and `node scripts/workflow-coverage.mjs` for inventory and diagram checks. Run `node --test scripts/ledger-queue.test.mjs` for task ownership and concurrent remittance and settlement. Against a disposable browser database run `scripts/manual-roles-browser.mjs` and `scripts/isolated-operations.mjs` with Node. Check that switching review paths preserves the claim revision, only the responsible role receives guidance and a clean claim opens without an investigation prompt.

## Historical findings


**RP-1790 / RP-1738 · 20 December 2026 · revision 8c4a5ca · findings for review**

The most valuable result of an investigation may be a precise explanation of why the claim cannot proceed. The reviewer needs the evidence checked, the missing fact, the responsible team and a way to resume when the fact arrives. A recorded checklist is useful for instructions. It cannot establish a contractual fact.

**Follow-up on this branch** — The affected-line selector now includes failed engagement, location, employer and invalid balance checks. Unsupported line proposals return to manual review. The [scenario guide](GUIDED_ASSISTANCE.md) and synthetic adapter exercise the proposed instructions offline. The original findings below describe revision 8c4a5ca.

**December 21 · RP-1721 / RP-1790** — New assisted referrals and specialist notes require the signed investigation ID. Under the batch lock, the server checks the employee or simulation, team, claim revision and exact source, roster and schedule. It recalculates the hold and validates the submitted action, destination and note against the current proposal. A decline invalidates that review. The final save consumes the ID and records the link in the review history CSV. Older actions remain unlinked. A manual decision can proceed separately. A preview is local UI state. Model-backed execution stays disabled.

## December 24 · Synthetic schedule comparison

The offline D4 evaluator accepts fictional entries from a caller responsible for selecting the dated schedule. Each entry carries its setting, ordered modifiers and code interval. The adapter receives only the unique most specific eligible entry. An exact match takes precedence over a range. Among compatible ranges the narrowest wins. Equal widths, a missing match, duplicate entry IDs or an unsupported inpatient setting leave the decision with the reviewer. An adapter returning a different ID cannot replace the selected entry. A proposed check must also match the submitted service.

The [parity tests](../packages/domain/tests/advice.test.ts) compare this selection to local pricing. This check does not verify contract authority, enrollment or the schedule signature. Those checks remain upstream. No amount, payment, live inference or approval is enabled by this evaluation.

## What ran at the audited revision

| Layer | Evidence in the repository | Finding |
| --- | --- | --- |
| Claim screen | [LocalRunPage](../apps/web/src/LocalRunPage.tsx), [LocalGuidance](../apps/web/src/LocalGuidance.tsx), [ZeroPayment](../apps/web/src/ZeroPayment.tsx) | The zero-pay route switches the general investigation off when policy work begins. The switch can still show On. The replacement guidance is fixed text and disappears during some waits. A separate control handles the response. |
| Decision and draft | [reviewContext](../packages/contracts/src/reviewContext.ts), [investigation](../packages/contracts/src/investigation.ts) | Seven single issues can produce a preset referral or specialist finding. Multiple primary issues fall back to manual review. The decision takes one snapshot. It has no plan lookup input. |
| Evidence | [planLookup](../packages/domain/src/planLookup.ts), [PlanRuleReview](../apps/web/src/PlanRuleReview.tsx) | The application already computes six plan outcomes. The reviewer must choose the link path to see the lookup result in the response form. The recommendation does not select a path from that result. |
| Further research | [comparison](../packages/contracts/src/comparison.ts), [rosterReply](../packages/db/src/rosterReply.ts) | Version, role, session and source checks exist. Benefits uses a deterministic single-line provider comparison. Enrollment, schedule and ledger reads in the comparison catalog do not establish an integrated research service. |
| Model evaluation | [synthetic advisor](../packages/domain/src/advice.ts), [review lab](../apps/web/src/ReviewAnalysis.tsx), [adapter](../scripts/analysis/framework.mjs), [plan examples](../scripts/analysis/compare-plan.mjs) | Bounded adapters, vocabulary checks, fictional comparisons and timeout handling exist. The lab evaluates eight fixed topics. It does not analyze the selected claim. Demo has separate recorded examples. |
| Decision records | [InvestigationPlan](../apps/web/src/InvestigationPlan.tsx), [commands](../packages/contracts/src/localRun.ts), [LocalClaims](../packages/db/src/LocalClaims.ts) | The UI requires evidence inspection and confirmation for guided actions. The service checks roles, revision, source, roster, schedule and recalculates holds. Decline binds to a signed review. Approval changes UI state first. Saving a referral or note records an action with source references, without a review ID. |

## Findings in priority order

1. **Bind an assisted action to its signed review before enabling model-backed actions.** A synthetic contract probe accepted an assisted referral without a review ID and rejected the added ID. The server checks a prior review for decline, but the assisted update has no equivalent join. This is an audit linkage gap. No unauthorized payment or claim approval was demonstrated. Require the same employee, team, claim revision, evidence digest and proposal, with one successful use. Record edits, declines and execution outcomes separately. Leave manual commands independent. Call a preview “Review draft” and the final action “Send to Benefits” or “Save finding” so there is no apparent second approval.
2. **Require supporting evidence for every factual suggestion.** Active membership with failed engagement, location or employer checks produced an eligibility proposal with zero cited lines. Expired membership correctly cited line 1. A synthetic rate multiplication outside safe bounds produced the same empty citation for a balance issue. [Eligibility](../packages/domain/src/eligibility.ts) tests more than coverage, while the selector uses coverage alone. [Pricing](../packages/domain/src/localPricing.ts) can leave paid and adjustment empty, while the balance selector requires both. Cite the failed condition or an explicit claim-level discrepancy. Otherwise return insufficient evidence and a manual task. These are decision-function observations, not proof that every case reaches the browser.
3. **Connect the existing lookup to the active task.** An unavailable search, a missing document and a verified rule require different actions. An empty form cannot distinguish them. Offer one evidence-specific next action in the sidebar with an expandable comparison. Never infer a plan provision from a zero fee.
4. **Make waiting a tracked outcome.** [Mixed requests](../packages/db/src/mixedRequests.ts) can assign a request using a source fingerprint. This revision has no corresponding mixed-request reply command. Other flows already have specialized response records. Reuse those records, preserve ownership and add missing response paths before automating requests. Avoid repeating a referral on an unchanged claim.
5. **Separate instructions, findings and proposals.** Use “Review instructions” for recorded content, “Evidence comparison” for computed results and “AI analysis” only for validated inference. A browser preference controls display. Require server-side organization and role policy before any future model read. Manual users need the same evidence, routing and decisions.

## Missing-rule decision table

For a zero payment, first verify that the service, units, setting, modifiers and effective fee schedule support the calculated rate. A missing rate goes to Pricing. A verified zero amount opens the policy question. Neither determines the final disposition.

| Observed result | Primary reviewer action | Who owns the next step and when to resume |
| --- | --- | --- |
| Lookup unavailable or stale | Refresh evidence | Operations restores access or integrity. Preserve the draft. Do not create a rule from a failed lookup. |
| Missing enrollment | Request dated enrollment | Benefits confirms the employer, plan and service date before rule selection. |
| Ambiguous enrollment | Resolve coverage overlap | Benefits obtains authoritative coverage dates. Never choose the newest enrollment by default. |
| Missing version | Request governing document | Claims Review or Benefits obtains the applicable version and effective dates externally and records the response internally. |
| Missing provision | Request written provision | If a written response is already on file, compare it first. Draft only fields supported by the source. If no governing provision exists, record that response and retain the hold for an authorized policy decision. |
| Conflicting provisions | Request clarification | Present both sections, dates and contradictions. Benefits records which provision governs and why. |
| Matched | Review existing rule | Compare group, plan, service, dates, section and publication revision. Confirm before linking. A pending draft is not a published rule. |
| Written response conflicts with a matched rule | Review correction | Preserve the original. Draft the difference and refer a shared change for independent Admin review. Recheck affected claims against the approved revision. |
| Incomplete, inconclusive or unanswered request | Record follow-up | Keep the named internal owner, outstanding question and last attempt. Escalate under an approved follow-up policy. No automatic closure or guessed deadline. |

After verification, request related encounter evidence for bundling, applicability and exceptions for an exclusion, or dated balances and member responsibility for cost sharing. These are the three currently modeled rule types. An unsupported provision goes to manual policy review. A claim-only finding, a shared plan change, adjudication and payment authorization are separate decisions.

**Example sidebar when the document is missing**

> **Waiting on Benefits**
> Pricing verified the zero rate. The available plan version has no provision for this service on the date of care.
> **Needed** — A written section covering the service, including the version and effective dates, or confirmation that no provision exists.
> **Prepare request** · View evidence

Once recorded, replace the request action with **Record response** for the owner. Show **View request** to others. Do not imply that an external message was sent. External organizations have no internal login.

## Workflow inventory and proposed division of work

The catalog covers 14 diagrams and 135 actions, routes and cases. All diagram revisions were pending approval. Coverage checks verify catalog membership, not investigation quality. This table groups the [catalog](workflows/catalog.json) by decision. Owners below are proposed operating responsibilities subject to existing permissions.

| Workflow | Deterministic work | Where guided investigation adds value | Stop condition and internal owner |
| --- | --- | --- | --- |
| Plans | Filter published revisions, scope and dates | Compare written terms, surface changed text and draft a cited difference | Benefits or Claims Review obtains authority. Admin independently reviews shared changes. |
| Claims | Validate ordinary professional and facility claims, status and totals | Explain an unexpected discrepancy across records | Claims Review confirms disposition. Routine passes need no investigation. |
| Exchange | Validate transport, sequence and receipts | Correlate missing acknowledgments and conflicting delivery events | Operations obtains delivery evidence before any authorized retry. |
| Platform | Apply permissions and deployment policy | Explain the required role using approved labels | Admin resolves access. Never infer or grant authority. |
| Intake | Validate 837, ISA, controls and archive integrity | Compare mixed sites, routes, employer funding and missing references | Operations verifies sources, Benefits confirms site or policy, Finance verifies funding. Preserve original receipt. |
| Duplicates | Identify exact repeats and candidate prior submissions | Compare distinct encounters, corrections and prior decisions | Claims Review confirms the relationship. Missing prior evidence keeps the flag open. |
| Enrollment | Look up patient, employer, coverage and dated eligibility | Isolate failed dates and conflicting employer, region or engagement evidence | Benefits obtains dated evidence. Missing patient or uncertain MPI identity requires internal verification. |
| Provider | Compare billing provider against the effective roster | Explain conflicting entries and compare a new authoritative response | Benefits obtains the updated roster. Only a supported match permits a recheck. |
| Pricing | Recompute units, modifiers, charges and amounts | Compare competing entries, lower-charge terms, amended schedules and contract language | Pricing obtains the applicable signed schedule. Unsupported billing methods, expired schedules and unreconciled totals remain held. |
| Zero payment | Identify matched zero lines and the responsible adjustment | Compare policy, written responses, related visits, exceptions and accumulators | Claims Review or Benefits owns policy. Pricing owns rate disputes. No inferred liability or override. |
| Review | Check owner, revision, sign-off and existing work | Summarize distinct blockers and propose a nonduplicative handoff | Preserve typed text. Route unresolved findings individually. Only the owner can act. |
| Funding | Check reservation, balance, authorization and payee | Explain differences between approved amount and bank events | Finance confirms the employer-funded provider payout. No model authorization. |
| Remittance | Match 835, 999 or TA1, trace and outbound evidence | Explain conflicts across the published document, reply and audit | Operations investigates exchange defects. Finance investigates payment discrepancies. No automatic resend. |
| Settlement | Reconcile bank amounts, returns and ledger entries | Summarize the first divergent event and supporting references | Finance confirms disposition. Preserve the original 835 and return history. Never automatically reissue funds. |

The seven preset topics are provider, eligibility, missing rate, ambiguous rate, below-allowance billing, zero pay and balance. The probe examined 13 documented holds plus zero pay, schedule effectiveness, unsupported rates or units, and the derived pricing flag. This inventory is not a target for 17 AI calls. Missing members, unsupported bill types, unapproved schedules, low model confidence and model disagreement require explicit fallback. A derived pricing flag should not create a second task.

## Proposed investigation contract

1. **Identify the question.** Bind organization, workspace, claim revision, service line or claim-level scope, assigned role, employee session and current unresolved issue. Restore the last signed decision and open request before proposing another task.
2. **Read only permitted evidence.** Select the smallest dated set from the 837, enrollment, roster, fee schedule, plan section, prior claim or financial record. Keep each source version and a pointer to the exact line or section. Keep identifiers, free text and source documents outside model prompts under current restrictions.
3. **Choose the method.** A unique structured match uses deterministic comparison. Missing authoritative evidence creates a human request. Use a model only when authorized evidence exists and interpretation could change the next action, for example reconciling contradictory written terms. If the model is disabled or fails, present the same comparison and manual decision.
4. **Validate the result.** Require a finding, supporting citations, missing facts, a permitted next action, owner and condition for resuming. Accept insufficient evidence as a valid result. Reject unknown citations, unsupported conclusions and actions outside role. Show one primary action. Additional investigation requires a new authorized source version and a genuinely different possible outcome.
5. **Preserve human control.** Record the sign-off, suggestion, accepted or edited text, decline and executed command as distinct linked events. Recheck permissions and versions at commit. Invalidate on changes. Keep automatic execution limited to permitted reads and preparation. No autonomous external contact, rule publication, denial, override or payment.
6. **Resume only the affected decision.** Capture the request ID, issue, owner, source, dates, response, outstanding evidence and next review trigger. An inconclusive response keeps the task open. A correction reruns the failed check. A resolved referral does not clear unrelated holds.

## Verification and next steps

- Passed 47 contract tests, 90 domain tests and 13 isolated analysis and Demo tests with test doubles. The workflow coverage check passed. The [local diagnostic](../scripts/orchestration-audit.mjs) prints decision and schema observations after building the domain and contracts packages. It does not submit a command.
- This is a source and synthetic contract audit. No live model, partner exchange, real funds, full end-to-end browser replay or production authorization test was performed. Passing suites leave the gaps above open.
- **First release gate** — prove a declined, missing, wrong-user, stale or reused confirmation cannot commit an assisted action. Require citations for every affected condition and compare the exact evidence reviewed to the saved action in audit exports.
- **First workflow slice** — exercise all six plan results, unavailable lookup, unsigned evidence and an explicit no-rule response with assistance on and off. Confirm the internal owner can leave, resume and record a response without restarting intake. Test at phone, tablet and desktop widths.
- **Next** — apply the same request lifecycle to schedules, mixed receipts and enrollment. Evaluate interpretation on synthetic contradictions with withheld evidence, role changes, timeout and fabricated citations. Track false resolutions, correct abstentions, repeated requests, edits and time until the responsible team receives the task.
- **Open decisions** — who can make a final exception when the governing authority confirms there is no rule, what documentary proof is acceptable, and how overdue requests are escalated. Until decided, keep the claim held with its internal owner. No bypass is assumed.
