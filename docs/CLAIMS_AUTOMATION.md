# From a received claim to a paid claim

**Current status** · Local synthetic processing only. Demo offers prepared CLI guidance on request. Production inference is off. Local sandbox analysis is optional. Every accepted claim needs human review. The [private workbook viewer](OPERATIONS_WORKSPACE.md#proposed-schedule-review) reads a staged file in the browser. The worker cannot use that file for pricing. The presentation Demo remains separate.

## Claim evidence and role handoffs

In Demo and Local Claims, **Audit trail** sits beside the claim ID. Expand **Claim evidence → Review checks** and select **Analyze 837** to inspect the submission. A withheld or unverified local receipt has no analysis action. Demo labels its synthetic projection.

In Operations, the assigned reviewer or specialist sees recorded guidance in Claim actions for supported exceptions. Clean claims go directly to human review. After a zero-payment handoff, the recommendation appears beside the current decision. Choose **Use manual workflow** for the same decision without assistance. **Back to guidance** restores suggestions. This browser remembers the choice. A specialist return closes that referral and preserves the hold. A reviewer still needs the applicable plan rule or corrected rate. Neither the toggle nor a recommendation signs a review or moves money.

For employee roles, the team’s task appears first. Claims Review selects a referral, assignment or note. The assigned specialist selects a return, note or transfer. Changing the outcome clears the return confirmation. Finance checks the bank and ledger. Operations matches a reply to the published 835. A pending archived reply fixes the response type. The sandbox retains additional simulation controls.

## Optional model analysis

The lab is off by default. The presentation Demo stays scripted and works without the lab. To run the sandbox with an authenticated local Codex CLI, build the web client with `VITE_CLAIMS_AI_LAB=on docker compose --profile app build web`, refresh it with `docker compose --profile app up -d --no-deps web`, then run `npm run ai:lab` from the repository on the host. Stop the lab with Ctrl+C. Never mount CLI credentials into the app. A deployment with `VITE_CLAIMS_ASSISTANCE=off` hides the entire assistance path.

1. Use the sandbox role and open **Operations → Tests → AI review lab**. Choose a fictional scenario. This lab is separate from [claim decisions](CLAIMS_ORCHESTRATION.md).
2. Inspect the example and select **Run AI analysis**. The adapter receives a fixed example and controlled choices. No claim, employee notes, identifiers, rates or approval history are sent.
3. Expand **Example and process feedback** and rate the suggested check within thirty minutes. A failed analysis has no effect on the claim.
4. Run `npm run ai:report` for local counts by adapter, example and proposed check. Unrated runs and unavailable results are separate. The local file `.local/ai-review/events.jsonl` records time, analysis ID, contract version, provider, scenario, validated codes, elapsed time and optional rating. It is separate from the claim audit and does not establish who approved a claim. Keep test feedback out of production metrics.

### Adding another AI module

The [shared instruction](../scripts/analysis/instructions.md) and [framework](../scripts/analysis/framework.mjs) own the claims scope, schema and checks. The model selects an evidence gap, next comparison and process improvement from a controlled vocabulary. Unsupported topics, extra fields, out-of-scope combinations, abstentions and timeouts return to human review. The platform supplies the labels and approved command templates. No model text becomes a command.

An adapter supplies a short `name` and `complete({ instructions, evidence, schema, version, signal })` returning a promise for raw JSON text. Honor cancellation, disable tools and use only the supplied instructions and fictional evidence. Pass the adapter instance to `reviewLab(provider)` at startup. Credentials, transport and provider-specific configuration stay in the adapter. The browser cannot select arbitrary providers or submit prompts. Run `node --test scripts/analysis.test.mjs` and the synthetic browser drill before enabling another adapter. The loopback lab is for a trusted development machine only and has no production authentication.

## Work without AI

A new Review queue opens on the active employee’s team. Sandbox and observer sessions start with all teams. Select **All teams** to broaden a search. Team selection filters the list. The API checks the employee’s permissions independently.

On an isolated zero-payment hold, Claims Review can read the submitted service and dated schedule, then select the missing decision. Claims Review can [record plan evidence directly](PLAN_RULES.md) or ask Benefits to own the external follow-up. Both routes require internal confirmation. Schedule disputes go to Pricing. If evidence is missing, document it and keep the hold. The assigned specialist sees the latest request and chooses whether to keep the work, transfer it, or return a finding. Returning requires explicit confirmation. Operations can compare a corrected schedule in a linked test run. Other roles see the owner and status. The full history stays in **Audit trail**. None of those steps requires a model.

For a dedicated manual-only deployment, set `VITE_CLAIMS_ASSISTANCE=off` when building the web app. For Compose, run `VITE_CLAIMS_ASSISTANCE=off docker compose --profile app build web` and redeploy the web service. Both Demo and Local Claims hide guidance controls even if the browser saved an enabled preference. Existing audited actions remain visible. The synthetic preview defaults to guidance on. This build setting covers the whole web deployment. A shared deployment serving organizations with different policies still needs a trusted organization identifier and server-enforced policy before live inference is enabled.

## Restarting a walkthrough

**Restart demo** creates a fresh run and keeps the AI switch at its current setting. With guidance enabled, intake starts with a scripted recommendation to archive the new 837. The card follows the current run and stage. A specific investigation or referral becomes available at a supported review or hold. With guidance disabled, manual actions remain available. Prior decisions stay in the audit trail. Neither mode calls a live model or authorizes a payment.

## Find claim actions

On desktop, the sidebar holds the active recommendation or manual workflow beside the evidence in Demo and Local Claims. On narrower screens, use **Claim actions** in either workspace. The drawer closes after a successful submission. Select a **Review checks** row to open read-only details underneath the current guidance. Rearranging the evidence cards changes only the display order. Opening a recommendation never submits a command. For a [rejected Demo 835](REVIEW_PREVIEW.md#investigate-a-rejected-835), Operations must explicitly confirm the comparison. The reply cannot authorize a payment or release a reconciliation hold.

## Show investigation guidance

Open [Demo → Review queue](http://127.0.0.1:4311/demo/queue) and select **Details** on a synthetic escalation. The **AI assistance** switch appears at the top of the claim in Demo only. It defaults on and remembers the preference in this browser. In **Details**, choose **Investigate with AI** to preview the guide. Open the claim to work on it. On a supported review or hold, turning the switch on immediately replaces **What happens next** with **AI recommendation**, including the proposed step and action button. Turning it off restores the manual instructions. Choose **Escalate with AI** to review a possible referral or **Investigate with AI** to check an existing escalation or blocked case. Closing the panel saves nothing. An accepted specialist draft stays in the claim sidebar for confirmation. Manual controls remain available. A saved preference never authorizes a claim action.

Codex CLI drafted nine guides from fixed fictional scenarios. The app selects by review reason. Claims with the same issue receive the same guide. These prompts identify evidence to check and illustrative reasons to escalate. They cannot establish facts about a claim. Recorded guides require no runtime inference. The optional lab uses a separate explicit request.

To refresh the examples locally with an authenticated Codex CLI, run `node scripts/demo-investigation.mjs`. The script runs a fresh read-only Codex session with shell commands disabled in a temporary directory. It uses the CLI login and a fixed topic list. Leave `CLAIMS_CLI_MODEL` unset for the Codex default or set it to a supported Codex model. It validates the full output before replacing the JSON. Inspect the diff for accuracy, run `node --test scripts/demo-investigation.test.mjs` and rebuild the web client. Keep real records, credentials and private contract material out of prompts. The CLI is unnecessary during presentation or CI.

The offline refresh makes one attempt with a two-minute timeout and accepts at most 16 KiB of guide JSON. Each topic needs a short question, an evidence check and a conditional escalation. Validation helps catch unsafe wording. Human review is still required. The console reports a fixed purpose, prompt version, hashes, elapsed milliseconds and outcome. It omits model output, command diagnostics and source text. A failed refresh keeps the existing examples.

These are local execution and file limits. They do not impose a provider token or spending cap. This authoring script does not write clinical decision records. Runtime inference, live budgets and production logging remain separate decisions.

## Compare evidence before deciding

Choose **Show evidence** in the investigation. Compare each parsed 837 line with its recorded service date, code, modifiers, units, billed amount, schedule rate, adjustment and calculated amount. Check the dated coverage, provider, employer, engagement and Raleigh results. **Source references** identifies the receipt, 837 digest, roster and fee schedule. A missing rate leaves the payable pending. A zero calculation is a separate finding. A calculated amount alone cannot establish coverage.

**How to decide** explains when the proposed step fits and what would contradict it. Verify the original source when records disagree. Decline a suggestion that conflicts with the evidence and continue manual review. Opening or closing the comparison authorizes nothing. Demo uses scripted amounts and only displays pricing after that walkthrough step. The local analysis uses the recorded synthetic checks and deterministic comparisons. The offline CLI guide is separate.

## Review confirmed actions

In Local Claims, expand **Review team** and choose **Evidence at confirmation** on a new AI-assisted referral or note. Operations history shows the same entry. It records the review revision, acting role, 837 fingerprint, roster ID and schedule ID checked at confirmation. The references identify the inputs used at that moment. They do not prove coverage or establish a payable rate. Older entries without these references stay unlabeled. A declined suggestion has a separate audit entry. A closed draft creates no referral or specialist note.

In Demo, **AI-assisted referral** marks a confirmed scripted escalation in the walkthrough and history. It has no operational evidence record.

## Work through an escalation

The investigation panel combines a prepared claims guide with checks of the current screen's synthetic data. It shows the evidence, gaps and suggested action. The app makes no live model call. Switching off removes the assisted action.

| Decision | Demo | Local Claims |
| --- | --- | --- |
| Confirm review and continue | Open the evidence and check the box to unlock the scripted recommendation | Record the sign-off before displaying the recommendation. Use **Review confirmed** to revisit evidence without signing twice |
| Approve suggestion | Show the current confirmation in the investigation panel without saving a change | Preview the specific role and note when authorized |
| Decline suggestion | Keep the current stage and offer the permitted human alternative in the panel, or keep an existing hold with its owner | Log the decline against the signed review and keep the claim and assignment unchanged. Offer manual controls |
| Confirm a referral | **Send demo escalation** moves a review to the sample hold | A reviewer sends the displayed request to Benefits or Pricing when one team applies |
| Work an open escalation | Compare the scripted finding and confirm the specialist action in the panel | The assigned specialist can save a proposed note. The escalation stays open |
| Resolve | Use the separate resolution step and return to review or pricing | The specialist records their own findings and returns the claim for independent review |

Use **Reconsider** before submitting an accepted suggestion. Local Claims retains sign-offs and declines even if the drawer closes. In **Audit trail**, inspect **Reviewed evidence** for the 837 fingerprint, roster and schedule. Export review confirmations for this claim or the full run. A sign-off records a reviewer’s declaration. It cannot establish how thoroughly the reviewer inspected the evidence. Changing the record or turning assistance off discards the draft. Only confirmed actions appear in history. For a missing or disputed source, verify the underlying evidence manually. No suggestion can authorize a price, decide a claim, transmit a file or move money.

### Work an unresolved escalation

In **Local Claims**, open an escalation as the assigned specialist. Select **Investigate with AI** and compare **Show evidence** with the read-only **Specialist note draft**. The acceptance wording appears only after **Approve suggestion**. If the evidence is incomplete, follow the check shown in the drawer. Open **Review exception** for a held claim. For claims already in payment, use the separate Operations payment and 835 checks. The finding should identify what is missing and who needs to verify it. For example, a provider mismatch needs a dated roster from Benefits. A missing rate needs a schedule entry from Pricing. No request leaves the application.

1. **Approve suggestion** fills **Specialist note** with the proposed wording. Close the investigation to inspect the same draft in the claim sidebar. No write occurs at this point.
2. Choose **Save specialist note** in either place to record the finding and evidence references. The claim remains escalated. Reopening the claim shows the saved note. Choose **Write follow-up** for an independent update, transfer or return.
3. **Decline suggestion**, **Reconsider** or **Discard draft and write my own** removes the proposed note. Existing manual text is preserved. An assisted note cannot be used to submit a resolution.
4. If evidence is incomplete or ownership is ambiguous, review the flagged checks. **Review exception** opens the selected held claim in Operations. **Open specialist review** takes the assigned specialist directly to the note field. **Continue specialist note** preserves an unfinished entry. After a saved finding, **Write specialist follow-up** opens a separate blank note. Opening the form leaves ownership and claim history unchanged. Verify the missing information before a transfer or resolution.

A saved assisted finding stays visible after a manual follow-up or a transfer back to the original team. The sidebar dates the finding and lists subsequent updates above it. For the same team, submission, roster and schedule, the API rejects a second assisted finding during that escalation. Specialists can still record new manual evidence. A return followed by a new referral starts another review and preserves the earlier history.

In **Demo**, use the scripted request, comparison and confirmation actions for the sample issue. Inconclusive evidence stays with the assigned team. No Demo action writes an Operations note.

### What the server verifies

Demo uses its own scripted transitions. In Local Claims, the Codex guide helps the reviewer interpret the issue. The proposed referral or specialist note comes from a fixed claims template. The server independently derives the allowed action, team and wording. It checks the employee role, claim version and owner, verifies the submitted source digest and pinned roster and schedule, and repeats the synthetic eligibility and pricing checks under the run lock. A referral can describe the existing hold only when the recorded checks still agree with it.

If the evidence changes, reopen the current claim and review the discrepancy. Missing service dates, conflicting records and ambiguous assignments require manual investigation. An unsuccessful assisted action leaves the history unchanged. The original manual review controls remain available to authorized roles. The rehearsal in `scripts/investigation-drill.mjs` exercises competing confirmations and role, source and template changes with a disposable database.

## Where the schedule fits

The 837 tells us what the provider billed. The contract establishes how to calculate the allowed amount. The eligibility roster and provider list establish whether the claim can proceed. A price alone never authorizes a payment.

```mermaid
flowchart TD
  W[Proposed workbooks] --> V[Validate rules and compare independent test cases]
  V --> S[Human signs off on dated contract version]
  A[FinThrive drops 837] --> B[Archive, verify, parse and check duplicates]
  B -->|Invalid| J[Record rejection and issue applicable response]
  B -->|Accepted| C[Identify person and check coverage and provider]
  C -->|Verified| D[Select rule by service date, setting and codes]
  S --> D
  D --> E[Price and balance lines and claim]
  C -->|Unresolved| H[Role queue with reason and evidence]
  D -->|Missing or ambiguous rule| H
  E -->|Exception| H
  H -->|Correction recorded| C
  E -->|Clean| F[Reviewer today or approved automatic path later]
  F -->|Approved positive amount| P[Prepare payment batch and check funds]
  P --> G[Human approval and release]
  G --> K[Bank initiation and settlement tracking]
  K -->|At approved milestone| R[Generate and verify 835 for pickup]
  F -->|Approved zero pay or denial| R
  K --> L[Reconcile ledger and bank statement]
  L -->|Return or mismatch| M[Finance investigation]
```

The diagram describes the target. Technical acknowledgments and claim acceptance are distinct from approval to pay. Generate applicable TA1, 999 and 277CA responses according to the agreed partner profile. A rejected intake does not enter pricing. Keep payment, remittance and claim status separate so a bank return is visible even after delivery of an 835.

## Turn proposed terms into executable rules

1. Preserve workbook provenance and version history. Resolve effective dates, covered providers, contract scope, setting and rate units. Never infer effective dates from filenames or choose the latest upload by default.
2. **Professional (837P)**. Match the procedure, modifiers and approved place-of-service mapping to the facility or non-facility column. An 837P can require a facility rate. Define separate handling for anesthesia conversion factors and drug pricing. Never read a text placeholder as a dollar rate.
3. **Institutional (837I)**. Distinguish outpatient 13x and inpatient 11x under this project profile. Map revenue and procedure codes, case groups, service priority and exceptions. A per-visit or per-case amount must not be multiplied by the number of lines. Define the grouping and allocation rule first. Percentage of Medicare also needs an approved benchmark. Inpatient pricing stays on hold until its methodology is confirmed.
4. Validate overlaps, Excel errors, missing methods, percentage formats, sub-cent precision, rounding order, fractional units, billed-below-allowed handling and any patient responsibility. Compare with independently prepared expected results before human approval. Test proposed terms in isolation with generated claims. Never fall back to synthetic rates for real claims.
5. At runtime select the signed version effective on the service date. Within the approved rule set, prefer an exact match over a range, then the narrowest applicable range. Hold on a tie, missing rule or unsupported method. Save the version, source entry, match reason, inputs, calculation and adjustment for reviewer inspection. Retain the original decision when repricing.

**Illustrative synthetic case.** Two units at $60 each against $200 billed yield $120 allowed and an $80 adjustment under a simple per-unit rule with no cost sharing. The $120 is a proposed payable amount until approval. If the provider billed $100 instead, the current engine holds for contract clarification. If coverage fails, the amount cannot proceed even with a perfect code match.

## Automation map

These are proposed responsibilities for production. The role descriptions indicate who should resolve an exception, subject to final permission mapping.

| Stage | Rules and background jobs | Optional AI assistance | Human checkpoint |
| --- | --- | --- | --- |
| Reference data | Validate imports, compare versions, identify missing or overlapping rules and run regression cases | Summarize changes and identify text requiring interpretation | Contract owner approves interpretations, dates, versions and activation |
| File intake | Poll, archive, verify, detect repeated files, validate envelopes, issue agreed responses and retry safely | None needed | Operations investigates persistent failures or unexpected formats |
| Person and eligibility | Link unambiguous person identifiers under approved rules, check roster dates and provider identifiers | Summarize missing evidence | Eligibility team resolves conflicts. Organization ownership, onboarding and MPI rules remain open |
| Duplicates | Detect exact repeats and flag possible duplicates | Explain differences between candidates | Reviewer determines correction versus duplicate when uncertain |
| Pricing | Select the rule, compute amounts, record evidence and check balances | Rank only candidates supplied by rules and flag discrepancies | Pricing specialist resolves unclear terms. Never allow an AI-suggested candidate to clear a hold |
| Review and escalation | Route by reason and role, track age, notify, record actions and rerun checks after correction | Draft a concise explanation and suggested next step | Assigned reviewer records resolution, reasoned override or approved denial |
| Clean claim completion | Evaluate every gate and record the decision once | Optional independent check of supplied evidence under the approved policy | Review all today. Pilot automation requires human policy approval and sampled review |
| Payment | Group eligible claims, check available funds, balance totals, prepare instructions, track submission and settlement | None needed | Authorized people approve and release. Finance resolves shortfalls, uncertain bank results and returns |
| Remittance | Generate, validate, publish once and track receipt at the approved trigger | None needed | Operations resolves rejection or missing acknowledgment. Initiation versus settlement remains open |
| Reconciliation and reporting | Match bank and ledger records, flag discrepancies, publish queue age and audit reports | Summarize trends without changing records | Finance investigates unmatched items and approves corrections |

**AI boundary.** Under the current plan, AI off means review all. A future automatic path requires all deterministic checks, balanced amounts, no holds and a valid high-confidence agreement. Disagreement, low confidence, timeout or invalid output returns the claim to review. AI never supplies a rate, calculates money, merges people, makes a denial or releases funds. Keep live use disabled pending privacy, retention and BAA decisions. Use minimal approved inputs and audit model and prompt versions and outcomes.

**Suggested pilot.** Run approved test cases with human review unchanged. Record which claims would have qualified for automatic completion. Compare proposed versus independently expected line amounts and reviewer decisions. Track unmatched rules, holds by reason, overrides, payment discrepancies and returns. Report clean claims divided by accepted claims separately from payment releases. No automation percentage can be inferred from the synthetic scenarios.

## Review the simulated results

Open **Operations → Tests → Review readiness**. Five of eleven accepted submissions in a fresh fourteen-case run pass the recorded rules. The smaller four-case exchange has two candidates. These counts describe selected examples only. Changes to the underlying evidence can remove a candidate. A prior escalation remains a manual exception even after approval.

Check **Evidence conflicts** for an invalid original, patient or prior comparison, repeated service line numbers, or a positive eligibility finding beyond the roster verification date. The last verified day is inclusive. A pending reassessment on a held claim remains an expected manual step. A claim advanced with that reassessment outstanding fails the comparison.

Compare the recorded approval separately. **Decision mismatch** includes an unverified approval audit even when the amount agrees. The rule candidate count remains independent of that decision. The pilot export distinguishes pending review, approvals that match the priced amount and mismatches. A matching recorded amount cannot establish a contract rate or substitute for an independent check. See [Operations workspace](OPERATIONS_WORKSPACE.md#review-readiness) for the filters and limits.

## Evidence and dependencies

- [Pricing implementation](../packages/domain/src/localPricing.ts) supports synthetic professional and outpatient whole-unit per-unit and percentage-of-charge calculations. [Review gate](../packages/domain/src/reviewGate.ts) checks eligibility and balancing. [Local worker persistence](../packages/db/src/LocalClaims.ts) selects the batch schedule and records review or hold.
- [Build handoff §§9–12](CLAIMS_BUILD_HANDOFF.md) and [open decisions](DECISIONS.md) specify the intended gates. Real processing also needs partner guides and acceptance testing, authorized exchange paths, approved identity and reference data, access controls, bank connectivity and production sign-off.

### Prior submissions in local investigations

The server checks each saved comparison against both generated 837 sources, the patient links, the reviewer action and its audit event. Local guidance uses fixed text for the verified finding and compares service lines, billed amounts, reference and billing provider. A finding for another claim cannot decide the original duplicate flag. A prior charge cannot establish a zero-payment policy. Historical and unverified comparisons pause assisted updates until manual review. The Demo keeps its own scripted encounter comparison. No comparison data goes to a model.
