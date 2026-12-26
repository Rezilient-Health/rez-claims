# Plan rules and exception coverage

When the plan administrator confirms in writing that no provision governs the service date, Claims Review or Benefits records the responding authority, response reference and receipt date. Both review paths require explicit confirmation. An unanswered request stays open. A confirmed absence requires manual policy review and keeps payment held. Historical records without an authority remain readable and show that it was not recorded.

**Claims Review or Benefits owns the case end to end.** An internal employee contacts the designated plan authority outside the platform, obtains written evidence and records it internally. The external party has no interactive account. The sample plan administrator is a placeholder until the employer identifies its authorized source. FinThrive handles exchange. File exchange does not convey authority to change a plan.

See the local [version-controlled plan manager](PLAN_MANAGER.md) for the shared lookup, change request, approval and recheck workflow.

## What the reviewer does

1. Identify the issue. A missing rate is unknown. A matched zero is a calculation. Neither establishes why a plan owes zero. Pricing verifies codes, modifiers, effective schedule, contractual adjustments and conflicting matches. Claims Review can verify an existing plan provision directly or refer the case to Benefits.
2. If the reference is missing, wrong or unclear, ask for the governing document, amendment, version, employer group, plan, affected service and dates. Record a request only after contacting the authority. The internal owner stays assigned. No communication is sent by the application.
3. Record the response. Link a matching source, draft the missing reference or correct a mismatch. Missing, stale or contradictory answers require clarification. A request to change the actual benefit needs a formally authorized amendment before configuration can begin. A general email or a specialist opinion alone cannot create policy.
4. Compare the proposed reference with the service date and original source. Explicitly confirm or reject the comparison. Rejection returns to clarification. Keep versions and prior findings accessible. Benefits returns its confirmed finding to Claims Review. A reviewer working directly retains ownership. Neither needs to send the same claim through Pricing again unless a rate is disputed.
5. Keep the payment hold until each remaining issue is resolved. For example, the fictional Section Blue requires evidence of a bundled visit. Verifying that section does not prove the visit was bundled. Document missing evidence or dispute the rate. A valid final zero still needs an approved disposition and 835 treatment.

## Exercise the current build

In **Local Claims → Zero pay**, turn guidance off and choose **Check with the plan administrator**. With guidance enabled, use **Check with plan administrator** or the same resolution menu after Pricing returns a finding. On a Benefits escalation use **Check with plan administrator** inside the assigned specialist panel. At phone widths open **Claim actions** for each step.

Use **Record external request** after contacting the designated authority. Under **External response**, select **Add missing rule**, **Link the existing rule** or **Correct rule reference**. Link uses the published comparison matching the claim’s dated enrollment, service and group. Review the proposed revision before linking. A missing match offers written entry or clarification. Add starts a service rule with the dated plan ID when available. Choose a rule type to preview the required evidence. Correct shows the previous entry when available and requires a change. Use the written response to enter the provision, plan ID, section, document version and inclusive effective dates.

When a draft or correction exactly matches the published provision, choose **Review existing rule**. Check the service date and revision. The written response carries forward, but confirmation starts unchecked. If the matching version appeared after saving a draft, return for clarification and link the current provision. Changing only a reply reference does not correct the rule. A new response never authorizes payment.

Before relying on a prior response, the plan history and lookup check that each saved entry has its audit event and each plan evidence event has its entry. Current entries also require the original revision, time and review fingerprint. Older links retain their recorded identity without a retroactive signature. If the records disagree, keep the hold and have Admin reconcile the original history. A new response or withdrawal cannot repair a damaged history.

Choose **Request clarification** to prepare a message for the plan administrator. Send it outside the application, then explicitly confirm and record the request. Choose **Withdraw request and keep hold** to close the request with a reason and preserve the current owner and payment hold. A prior sample comparison without structured evidence resumes here. The earlier event stays in history.

Before confirming a linked provision, compare its saved response with the current dated rule. If the lookup is unavailable, choose **Recheck linked rule**. If the rule changed, **Return for clarification** records the rejection. Before relying on a prior response, the plan history and lookup check that each saved entry has its audit event and each plan evidence event has its entry. Current entries also require the original revision, time and review fingerprint. Older links retain their recorded identity without a retroactive signature. If the records disagree, keep the hold and have Admin reconcile the original history. A new response or withdrawal cannot repair a damaged history.

Choose **Request clarification** to record the external follow-up after sending it. The original reply and link stay in history. A changed response or linked revision requires a new confirmation. Previously verified claims retain the version reviewed.

Select **Save rule draft**. Compare the rule to the written response before confirming. **Verify and submit rule** creates a linked Plan Manager version request for the dated employer group, plan and service. **Verify and link pending rule** joins an identical pending request. A stale scope or version rolls back both actions. Independent Admin approval is required for comparison. Production adjudication remains disabled.

**Use rule for this claim** directs the evidence check without creating a shared version. If enrollment is missing or ambiguous, an internal Admin must first confirm coverage under Operations → Employers before a shared request can be created. Never infer enrollment from the written response.

For synthetic claim-only testing, use plan ALPHA, section B-5, version V2, January 1 through December 31, 2026. The dates must cover the single service line. Confirm entry, compare the saved reference against the source, then confirm verification separately. A rejection requires clarification. Verification ends external intake and displays the next check.

| Provision | Evidence still needed |
| --- | --- |
| Bundled service | Related encounter and evidence that the service was included |
| Coverage exclusion | Applicability to the service and any exceptions |
| Member cost share | Deductible, accumulators and member responsibility |

These categories guide internal review. No automated benefit calculation, change to a fee schedule, denial or release of funds follows verification. Benefits signs the return to Claims Review separately. Claims Review can record missing evidence or refer a rate dispute to Pricing. The claim audit and review export retain the entry, correction and verification events.

AI can suggest the missing comparison and next check. A reviewer makes every selection. The optional model lab receives only a fixed fictional example. No notes, source documents or external replies are submitted to the model. Manual mode uses the same actions and confirmation checks. Demo remains a separate scripted presentation.

## Supporting evidence after verification

Reviewer notes and earlier claim comparisons retain the current request, response or confirmed finding. Open the claim from the review queue and continue with the existing request. Manual and assisted review share the same evidence. A missing revision or changed owner cannot silently carry the previous decision forward. Confirmation rechecks the original 837, intake responses, fee schedule, roster and zero amount. A changed price requires revalidation before a disposition.

Run `node scripts/supporting-evidence.mjs` and `node scripts/plan-rule-browser.mjs` against disposable local data to exercise notes, prior comparisons, confirmation, correction and Pricing referral.

Claims Review records a request for the evidence required by the provision. When a written reply arrives, enter its synthetic source reference, receipt date, service date and matching provision details. Confirm receipt, then compare the reply in a separate step. The application checks metadata. The reviewer must read the underlying source and confirm the finding.

Dispute incomplete or conflicting replies. Keep the same request and use a new source reference for each correction. The receipt date must be on or after the preceding receipt and no later than today. The audit trail preserves each response and decision. Confirming support moves the case to **Policy disposition pending**. Payment remains held and no 835 is created.

## Deductible evidence

For a cost-share provision, use the written benefit period and the opening credit immediately before the service. The comparison accepts an individual deductible, an embedded deductible limited by both individual and family balances, or a family aggregate. A calendar-year reset is never inferred. Enter the written allowance, member coinsurance percentage and reported member share. The local comparison applies the remaining deductible first and rounds coinsurance on the remainder to the nearest cent, half up.

A positive allowance, matching member responsibility and zero calculated plan share are required to support zero payment. Missing balances, other benefit designs or an unconfirmed sequence of same-day services require clarification. The comparison cannot infer HSA use, apply a copay or alter an accumulator. Historical replies without balances stay in the audit trail.

If the written allowance differs from the claim price, Claims Review can confirm the discrepancy and send the held claim to Pricing. Pricing can compare the written allowance and schedule. A confirmed comparison never authorizes final disposition or changes a payment.

### Pricing decisions

Check the dated contract against the schedule entry and written response. For a schedule discrepancy, confirm the finding to keep the case with Pricing and surface **Compare corrected schedule** for Operations. The comparison uses a separate linked run. If the contract supports the recorded rate, confirm the service and rate, then **Return for clarification**. Claims Review records a new response on the same request. Both outcomes preserve the original evidence and payment hold.

## Coverage inventory

Baseline sources are the [14 local intake cases](../packages/contracts/src/localRun.ts), [Demo walkthrough checks](../scripts/demo-scenarios.mjs), [benefits lab](../apps/web/src/BenefitLab.tsx), [employer matrix](EMPLOYER_SCENARIOS.md) and [plan review drill](../scripts/plan-rule-browser.mjs). “Partial” indicates a sample or isolated test exists but the complete claim pathway is missing. “Gap” indicates a new end-to-end scenario is needed. This is a review of current pilot scope, not an exhaustive payer policy catalog.

| ID | Scenario | Current coverage | Next test and expected outcome |
|---|---|---|---|
| P01 | Reviewer obtains a missing section | Sandbox | Request, draft, reject, correct and verify on the same held claim. Reload and inspect each audit event. |
| P02 | Benefits contacts the plan authority | Sandbox | Clarify an incomplete reply, match the dated section and return a finding. No external login, payment or 835. |
| P03 | Source missing, verbal only, contradictory or expired | Partial | Attach two conflicting dated responses. Prevent activation until the designated source resolves the conflict. |
| P04 | Wrong employer, network, facility, tier or plan | Gap | Apply the same code to two systems and groups. Cross-group references must not appear in the picker. |
| P05 | Effective-date boundaries and retroactive amendments | Partial | Test day before, first and last covered day, termination and overlapping versions. Identify impacted historical claims without rewriting them. |
| P06 | New policy versus correcting an existing mapping | Gap | Require an authorized amendment for new policy. Compare old and new mappings, test affected claims, approve publication independently and retain rollback history. |
| P07 | No reply, repeated request or owner leaves | Gap | Track due date, internal backup, reminders and overdue queue without sending duplicate requests. |
| P08 | Same issue holds many claims | Gap | Link a single evidence case to scoped claims, revalidate each separately and avoid duplicate effects. |
| P09 | Rate missing, zero, above billed or tied | Partial | Compare fee schedule version separately from plan policy. Preserve unknown amounts and route ambiguous rates to Pricing. |
| P10 | Bundled or inclusive service | Gap | Match the related primary service, dates and provider. Hold absent or ambiguous evidence. Never infer a denial from a zero rate. |
| P11 | Deductible consumes the allowance | Partial | Verify the individual and family balances against the authorized source. Distinguish plan zero from member responsibility and excluded services. |
| P12 | Multiple lines, different rules or mid-stay plan change | Gap | Evaluate each line and date. Block duplicate payments and unbalanced partial dispositions. |
| P13 | Eligibility ends retroactively or identity is ambiguous | Partial | Resolve enrollment, dependent and employer before rule lookup. Preserve historical coverage and future MPI references. |
| P14 | Valid final zero with no bank transfer | Gap | Validate approved disposition, adjustment reasons, member liability and balanced zero-dollar 835. Do not generate test codes by assumption. |
| P15 | Corrected claim after payment or 835 acknowledgment | Partial | Reconcile original, replacement, reversal, accumulator impact and remittance history. Avoid a second full payment. |
| P16 | Concurrent decisions, stale revision, reopened case | Partial | Reject stale writes, reset confirmation after edits and require fresh evidence for a new version. Never reuse prior sign-off. |
| P17 | AI unavailable, contradictory recommendation or unsupported source | Partial | Complete the same steps manually. Suppress unsafe output, retain evidence and measure rejected suggestions separately from claim denials. |
| P18 | Prior authorization, medical necessity, exclusions or benefit limits | Gap | Route to the authorized specialist with source evidence. No automated clinical or denial decision. |
| P19 | Coordination of benefits, appeals or exception outside contract | Gap | Define human authority and separate review and reporting before adding these out-of-scope pathways. |
| P20 | Benefits receives an assignment without a formal escalation | Gap | Distinguish assignment from escalation in the queue. Ensure an internal owner can accept the case before confirming evidence. |

## Before shared rule publication

A verified reference is structured evidence on one claim. The local plan manager tracks versions and impact comparisons separately. Production publication still requires an immutable source reference, issuer, received date, internal verifier, plan and group, service scope, dates, version and superseded version. Store the source securely outside free text. Validate overlaps and run an impact preview before a separately authorized internal publisher can activate a version. Confirm who may publish and whether independent approval is required. Production benefit adjudication remains outside the current launch scope per the [handoff](CLAIMS_BUILD_HANDOFF.md) and [open decisions](DECISIONS.md).

Prioritize source capture and scope (P03–P06), follow-up ownership (P07–P08) and complete zero-dollar disposition (P10–P14) before automating closure. Do not let the administrative workflow override the payment hold.

## Written evidence · RP-1738

Use the responding authority ID, written response reference and received date when drafting, correcting or linking a provision. The received date identifies when evidence arrived. The effective interval controls whether the service date qualifies. The synthetic workspace accepts opaque IDs beginning with SYN-. External authorities never sign in.

Claims Review or Benefits must actively confirm both entry and verification. The verification inherits the recorded response. Rejection preserves the original record and returns the case for clarification. An older pending draft with no response details must go through clarification before verification. Earlier completed history remains readable. Open Audit trail or export the review CSV to trace the authority, source, receipt date, provision and confirmation. A verified source cannot release payment.
