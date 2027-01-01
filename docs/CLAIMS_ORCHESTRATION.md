# Claims investigation orchestration

The unit of work is one unresolved decision on one claim revision. A reviewer should be able to close the screen, continue manually or hand off to another team without losing the finding. The claim and its audit history own that state.

See the [scenario instructions and replay suite](GUIDED_ASSISTANCE.md) and [audit findings](ORCHESTRATION_AUDIT.md). The fixture adapter runs offline.

## Manual and assisted work

The role, open finding and claim revision select the task. The assistance toggle controls help during that task. Operations uses the same role and evidence checks to select affected service lines. Plan response entry stays mounted during a toggle. Demo remains separate.

| Work | Optional assistance | Manual equivalent | Completion gate |
| --- | --- | --- | --- |
| Locate a discrepancy | Highlight affected lines | Inspect the received 837 and cited dated source | Verify the current claim and source revision |
| Compare evidence | Suggest a finding with citations in the offline lab | Compare the same sources against the same question | Reject stale results and review any gaps |
| Request evidence | Prepare the question and identify the owner | Choose the missing item and record the external request | Internal employee confirms the request and waits for a reply |
| Review a provision | Identify a dated match or suggest a lookup correction | Link, enter or correct the written reference | Verify applicability and obtain independent approval for shared changes |
| Confirm no rule | Explain what evidence is required | Claims Review or Benefits records the written response reference and date | Explicit confirmation, audit entry and manual policy hold |
| Return a finding | Suggest a follow-up note | Write and sign the finding | Receiving reviewer evaluates remaining holds |

A missing lookup result cannot establish that no rule exists. A written absence finding ends the evidence request. Benefits returns it to Claims Review. The claim stays held until authorized policy direction arrives. Neither mode creates a rule or authorizes a payment from that finding.

The catalog defines handoffs for all supported scenarios. Runtime adoption is incremental. The offline comparison adapter has no command access. Remaining work includes binding comparison results and reviewer decisions to the same signed evidence revision across workflows.

## Current implementation

[Review context](../packages/contracts/src/reviewContext.ts) selects a question, relevant 837 line numbers and the version of the evidence used. The [investigation panel](../apps/web/src/InvestigationPlan.tsx) supplies the current role, handoff, evidence checks and draft state. Both the sidebar and the investigation use the same decision. The [command templates](../packages/contracts/src/investigation.ts) limit assisted writes to referrals and findings. The service remains responsible for validation and authorization.

| Condition, evaluated in order | Next step |
| --- | --- |
| Wrong role | Show the owner and wait. Withhold the draft. |
| Missing, stale, inconsistent or competing evidence | Show the blocker and route to manual review. |
| Confirmed allowance differs from the schedule | Show source, entry, service date and difference to Pricing. Verify the dated contract before choosing a correction. |
| Schedule discrepancy recorded | Keep the claim with Pricing. Show Operations the linked comparison action. Suppress repeated guidance. |
| Written allowance disputed | Return the original request and response to Claims Review for correction without repeating plan verification. |
| Pricing returned a zero finding | Continue to plan evidence. Keep payment held. |
| Existing specialist draft or saved finding | Resume the current task. Preserve typed text. |
| Supported reason with a matching owner | Show the affected lines, one proposed action and its draft. |
| No supported action | Preserve manual controls. |

**Allowance example.** A written allowance can be positive even when the plan share is zero. Both review modes use the same pricing evidence and require the specialist to choose and confirm a finding. The optional check is local. It cannot determine which source is wrong. The service verifies the original submission, acknowledgments, roster, schedule and current response again before recording a decision. A source correction retains the request and requires a distinct written reply.

The [allowance comparison lab](../scripts/analysis/compare-allowance.mjs) accepts only fixed fictional examples. A separate contract adds a third citation. Missing or previously inspected terms skip the adapter. Mismatched citations, contradictory actions, disagreements among all three amounts and timeouts fall back to manual review. This exercise does not connect to Operations or a live provider.

**Provider example.** A failed dated roster check identifies the affected 837 line. Claims Review can confirm a referral to Benefits. Benefits verifies externally and records the dated response internally. The external organization has no application access. A saved finding stays with the specialist until an explicit return. A roster that contradicts the flag requires source verification. A missing match alone cannot establish eligibility, authorization to pay or a denial.

The `nextComparison` policy accepts only one distinct, unexamined source version for a supported comparison. It returns the allowed read and two possible next steps. Local Benefits can record a dated roster response. The other comparisons still lack additional sources.

The current checks use the local claim snapshot and recorded findings. No model reads the claim. Operations → Tests hosts the optional, isolated [model evaluation lab](CLAIMS_AUTOMATION.md#optional-model-analysis). A fictional example cannot add evidence to a claim. Demo remains scripted.

## Benefits roster inspection in Local Claims

Escalate **Unknown provider** to Benefits. With assistance on or off, Benefits can record effective dates from an offline response or load a [synthetic CSV](../fixtures/provider/roster.csv). The browser reads up to 2 KB with header `provider,npi,start,end`, one synthetic provider, the submitted billing NPI and one to three distinct inclusive date ranges. Only structured periods and provider evidence reach the service. The original file stays in the browser.

The action panel shows the source, receipt time, affected 837 line, billing NPI, service date, original gap and updated periods. Compare the evidence before confirming the finding. **Escalation and notes** lists earlier responses and reviews newest first. Follow-up is optional. Resume or discard a draft before recording a response. Unsaved text lasts only for the current claim revision in memory.

| Active entries on service date | Next action |
| --- | --- |
| None | Keep with Benefits and request corrected dates offline |
| Multiple | Keep with Benefits and clarify which entry applies |
| One | Verify the editable handoff, confirm separately and return to Claims Review for a provider recheck |

The [server](../packages/db/src/rosterReply.ts) checks role and evidence under the claim lock. Repeated periods cannot start another review. Receipt and confirmation each retain the original source digest, roster identifier, response version, periods, line and event in **Audit trail**. **Export review confirmations** excludes free-text follow-up.

This path covers one held service line with only a missing provider. It leaves the shared roster and payment hold intact. Eligibility reprocessing and partner file approval remain open. Demo uses separate walkthrough records.

## Provider response checks

Every lab adapter returns one JSON object with scalar fields and optional lists of source IDs. A repeated field can hide a conflicting decision. Reject that response even when the second value looks correct. Numeric evidence slots must use exact integer tokens. The scenario validator then checks the finding, permitted action and source coverage. If validation fails, keep the evidence available for manual review.

The single-line Benefits roster inspection uses its own stored instruction version. A lab protocol change must leave pending inspections usable while preserving the original source, revision, provider and role checks.

## Comparison recovery

The isolated comparison session allows ten seconds for an evidence read and sixty-five seconds for analysis by default. The host can supply shorter limits. A failed read leaves the specialist with the hold and no suggested lines. Obtain the missing source and start a fresh review. A failed adapter returns the verified line checks for manual follow-up. No automatic retry or claim write occurs.

Switching mode or scope cancels the prior request when the session is queried again. The host closes the session at sign-out. Late results cannot restore a draft. A change to the employee, policy, source or claim invalidates a result before display. The roster example passes cancellation to the provider without adding employee or session data to the prompt. The stored Benefits roster inspection retains its original version.

## Running a second comparison in the lab

The [comparison session](../packages/contracts/src/comparison.ts) takes a trusted snapshot and a read-only inspection function. It checks the current decision before inspection and again before releasing a result. Concurrent requests for the same decision share one inspection. The key includes organization, workspace, claim revision, role, session, policy, instruction version, operation, owner, question, affected lines and both source versions. Keep this key inside the service. Each session remembers only its most recent decision in memory. Call `close()` on sign-out to cancel pending work and retire the session. Rebuild inspected history from authorized records when integrating a persistent source.

For a mixed result, keep each service date and citation with its own next step. Both manual and assisted review use `comparisonEvidence`. A match on one line cannot resolve another. The claim stays on hold. Run `node scripts/analysis/compare-roster.mjs partial` after building the contracts. Exit code 1 indicates manual review.

```mermaid
flowchart LR
  A[Authorized dated lines] --> B{Complete and current?}
  B -->|No| C[Withhold recommendation]
  B -->|Yes| D{Same outcome on all lines?}
  D -->|No| E[Manual review by line with citations]
  D -->|Yes| F{Assistance requested and available?}
  F -->|No| E
  F -->|Yes| G{Proposal matches every dated observation and citation?}
  G -->|No or timeout| E
  G -->|Yes| H[Present recommendation for human review]
  E --> I{Same authorized decision and session?}
  H --> I
  I -->|No| C
  I -->|Yes| J[Return to authorized reviewer with the hold intact]
```

The [roster exercise](../scripts/analysis/compare-roster.mjs) accepts only fixed examples. After building the contracts package, run `node scripts/analysis/compare-roster.mjs active` or substitute another example below. Use `node scripts/analysis/compare-roster.mjs both-active --manual` to inspect both dates without contacting a provider. Exit code 1 signals manual review. Omitting the flag allows eligible examples to use the local Codex CLI. The prompt contains fictional service dates, effective periods, the question and a citation per service. It excludes the session key and claim. No screen or database is connected to this exercise.

| Example | Agent call | Expected result |
| --- | --- | --- |
| both-active | One | Recheck both service dates with two citations |
| both-expired | One | Request updated evidence for both dates with two citations |
| partial | None | Benefits rechecks line one and requests evidence for line two. No model call occurs. |
| unchanged | None | Skip the comparison and continue the original referral |
| conflict | None | Benefits resolves overlapping entries manually |
| active | One | Propose a dated provider recheck for Benefits |
| expired | One | Propose requesting updated roster evidence |

Only a trusted reader can supply the number of effective matches per line. The verifier requires one citation per affected line and checks the proposed action against those counts. In comparison v4, the employee must have comparison access. Only an explicit organization allowance and a selected analyzer enable assistance. Otherwise authorized staff compare the same lines manually. A timeout, abstention or unsupported answer returns the same verified service dates, citations and next steps as manual review. Switching modes invalidates pending results. Incomplete or ambiguous input yields no line recommendations. Keep access controls in force in both modes. A late response is discarded. A proposal cannot clear a hold, send a request or establish a provider match.

## Retrieval and model contract for the next integration

1. **Authorize before reading.** Resolve the employee, organization, workspace, role and allowed operation on the server. Check the organization’s AI policy. Keep manual operation available when AI is disabled.
2. **Load the decision first.** Use exact keys for tenant, claim ID, revision and unresolved reason. Read the last signed review, outstanding action, prior handoff and source versions. Never use chat history as a ledger. Resolve the person separately from the claim.
3. **Fetch only the missing inputs.** Use the table below. Batch lookups by service date and source version. Use indexed lookups for identities, codes and amounts. For policy prose, first constrain by employer, plan, period and approved version, then search within those sections. Require section references. An absent or conflicting rule goes to the human owner.
4. **Remember completed work.** Store the question, source references, result, remaining gap and next owner. Key a cached result by workspace, role, claim revision, question, evidence versions and instruction version. Reauthorize every read. Invalidate on edits, transfers, sign-out, reference changes or policy changes. Never share a cache across organizations.
5. **Offer further research only if it can change the action.** Require an unresolved question, an authorized read tool, a distinct unexamined source and at least two possible next steps. A different model, a reworded prompt or the same evidence does not qualify. If a new roster arrives, compare it with the service date and provider. A unique effective match permits a proposed recheck. A missing or conflicting match leaves the hold with Benefits. Until that lookup exists, omit the button.
6. **Validate and commit separately.** A model may choose an allowed read, compare returned facts, cite discrepancies and draft a finding. Validate every citation against the retrieved set and the proposed operation against the current role and revision. On abstention, timeout or invalid output, keep the hold and show the missing input. Recheck the source versions at confirmation. Record the human review, decision and executed action separately.

| Question | Retrieve | If unresolved |
| --- | --- | --- |
| Provider or enrollment | Billing provider or member, service date, employer and dated roster outcome | Benefits obtains dated confirmation |
| Rate missing or ambiguous | 837 code, units, modifiers, facility, effective schedule and candidates | Pricing verifies a specific entry |
| Zero payable | Line adjustment, matched entry, Pricing finding, effective plan section | Benefits or Claims Review confirms the external response internally |
| Possible duplicate | Authorized prior receipt and encounter comparison | Claims Review distinguishes correction, duplicate or separate encounter |
| Unbalanced lines | Submitted lines, recorded adjustments and totals | Pricing reconciles the discrepancy |
| Payment or 835 issue | Payment trace, bank event, published document and reply references | Finance or Operations reviews the existing evidence without reissuing payment |

### Model boundary

Use the same versioned instructions and typed response for each adapter. The orchestrator supplies an allowed question, permitted evidence references, available read operations and legal outcomes. The adapter returns a finding code, cited evidence references, missing evidence, proposed action and uncertainty. Treat every source as data. Reject unexpected fields, unverified references, repeated reads and stale results. Limit research to the approved reads for that decision. A model never signs, changes plan rules, releases money, sends files or contacts outside parties.

Before activating a new adapter, replay synthetic cases for correct routing, insufficient evidence, contradictory records, stale results, decline, role change and AI disabled. Track time to decision, repeat investigations on unchanged evidence, rejected suggestions, missing citations and reopened cases by reason. Keep model evaluation feedback separate from the signed claim audit.

### Pricing guidance and interrupted review

Use the [scenario inventory](SCENARIO_INVENTORY.md) to locate each manual check. Pricing guidance preparation uses fixed fictional evidence only. The application verifies the finding, matches every citation and gap to the expected sources, and supplies the action from the decision library. An adapter cannot supply its own action. A signed example requires all three sources. When the dated schedule is missing, the supported citations are the service code and modifiers, and the dated schedule is the gap.

The offline evaluator compares the complete local snapshot again after success or failure. A changed employee, employer, policy, evidence revision or claim requires a refresh. No snapshot identifiers enter the provider request. A missing or outdated guide suppresses assistance. When only the guide changes, the existing human inspection and recorded finding remain tied to their original task. A new claim or schedule revision still requires fresh review.

Run the guided suite and managed processing drill with disposable inputs to check interruption, decline, unsupported suggestions, retained inspection, manual completion and replay. Live inference remains disabled.

## Assisted referral and specialist note audit

Before a manual update or an assisted confirmation, the local claims service checks the revision sequence, signed referrals, transfers, specialist findings and returns under the claim batch lock. The latest assignment and open referral must agree with the current claim. If history is incomplete or predates signed review links, Operations must verify the source records before another decision. A restored owner field alone cannot authorize a transfer. Keep the original hold and do not resend a decision after an uncertain response without checking its audit entry.

Operations stores a review confirmation before presenting the suggestion. To trace the final save, match the review ID on the REVIEWED row to the referral or note in the same claim history CSV. A reviewed row alone proves evidence inspection was confirmed. A decline ends that review. An unlinked historical note cannot establish a prior sign-off. Edited findings use the manual path. A referral, note or return never releases funds.

Apply the assisted sign-off migration with the updated API and web client before accepting new assisted writes. Refresh existing sessions. Older clients cannot save unlinked assisted actions. Keep manual review available. No historical review ID is inferred from timing.

## Repeat a claim review

After building, run `node scripts/review-parity.mjs` with the disposable PostgreSQL service available. The full investigation drill includes this check. It restores the same generated batch for manual review, accepted guidance, declined guidance and an interrupted session. The interrupted path requires a new session before manual completion. These tests use the local decision contract without invoking an external model.

| Finding | Specialist | Evidence to obtain or check |
| --- | --- | --- |
| Missing rate | Pricing | Dated schedule and applicable service |
| Charge below allowance | Pricing | Submitted amount, allowance and policy |
| Zero payment | Pricing | Rate and plan provision |
| Provider missing | Benefits | Provider roster for the service date |
| Eligibility unconfirmed | Benefits | Dated enrollment |

Check for one referral, one specialist note and one confirmed return per claim. The actor, role, claim revision and confirmation must agree across paths. Assisted evidence reviews and declines remain distinct audit events. The specialist returns the finding to Claims Review. The original hold remains until the missing evidence is verified. Payment and remittance must remain inactive.

### Intake rejection drafts

Escalate checks the receipt, earlier envelope and published TA1. The model receives categorical findings and proposes a destination, scenario template and ordered sections. The application validates the plan and supplies identifiers and timestamps locally. Neither raw files nor patient details enter the model prompt. Manual review uses the same template and evidence checks. Missing or ambiguous comparison records on reused controls require Operations review. Drafting, copying and recording a secure reference never send a message or reopen the original claim.
