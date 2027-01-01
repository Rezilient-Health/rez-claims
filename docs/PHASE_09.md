# Phase 9 · Reconciliation, corrections and appeals

Finance can compare a claim with its payment and remittance, then track independent evidence of hospital billing (HB) or professional billing (PB) posting. The local checks use isolated records. WakeMed still needs to provide posting evidence for each stream.

## Follow a claim

| Step | Evidence and decision | Scope |
| --- | --- | --- |
| Identify the original | Integration checks employer, group, form and payer control. Accept REF F8 from the claim header only. Hold absent, ambiguous, conflicting or misplaced references. Preserve the original receipt. | 2.1 · RP-1724 · B2 |
| Compare a replacement | Claims Review compares frequency 7 service references, additions, removals, units and modifiers against the dated schedule. Hold an ambiguous match. Preserve both versions and require review before a change. | 2.2–2.3 · RP-1736 · D2 |
| Identify prior payment | Finance compares the approved amount, reservation, transfer evidence, settlement, return and acknowledged 835. A pending payment, missing bank record, return or unverified reply blocks another payment. | 2.4, 5.9 · RP-1752 · G3 |
| Void or correct | An unpaid frequency 8 void has no offset. For paid claims, verify prior settlement and preserve the original, reversal and subsequent records. Stage an eligible correction once. A retry cannot create another recovery. | 2.5, 2.8 · RP-1751, RP-1746 · G2, F1 |
| Review a dispute | Record the reason, amount, owner, policy revision, evidence and due date. Track one internal referral or received appeal. A different reviewer assesses the evidence. Finance can record no change or propose a supported correction. A separate authorized reviewer must confirm any adjustment. | 2.6–2.7, 2.9 · RP-1802 · DISP-01 |
| Verify posting | Match the 835 trace, claim controls, services, revenue, modifiers and adjustments. Check import and Cash Management release separately for HB and PB. Keep unverified amounts out of posting totals. Finance tracks differences until corrected evidence supports closure. | 5.7–5.8 · RP-1803 · POST-01, F3, H1 |

[Submission and appeal workflow](workflows/submission.md) · [Posting workflow](workflows/posting.md) · [Interactive walkthrough](references/wakemed-claims-workflow.html)

## Local validation

1. Run `npm run check` and `node scripts/managed-processing.mjs`. Check both forms and both correction frequencies. A provider-loop reference must stop linkage. Repeat a void and verify one recorded result.
2. Run `node scripts/settlement-replay.mjs` and `node scripts/schedule-inbox-browser.mjs`. Review a declined proposal, record a received appeal and switch reviewers. Verify the original deadline, evidence reference and independent decision in history. Check one correction export and concurrent staging. A staged document stays internal.
3. Run `node scripts/payment-runtime-drill.mjs` and `node scripts/ledger-drill.mjs --posting-browser`. Verify both 835 release timings. In Finance service follow-up, check a rejected Epic import and an accepted import awaiting release. The bank amount remains visible. Unverified posting totals remain unavailable. A corrected import needs a distinct reference.
4. Check full, partial, zero, unmatched, reversed and returned examples. Compare payment and adjustment variances separately. Check historical restore, stale closure and the audit export. Closing follow-up never instructs a payment.

## Decisions and rollout

- WakeMed Revenue Cycle and Cash Management must confirm the evidence channel, identifiers, release sequence and HB and PB results. The test contract records distinct dated import and release references for each claim. A gateway acknowledgment cannot establish either milestone.
- Finance and Claims must approve appeal deadlines, eligible decision makers, correction codes and recoupment policy. Local appeal tracking retains the original response deadline. It sends no external response. No live adjustment, recovery or corrected 835 is authorized.
- Operations must review both changed diagram revisions. Integration still needs the original sandbox rejection log before any transfer retry can be considered. Keep the existing hold.
- Apply the appeal migration before accepting new events. To roll back, suspend dispute writes and posting closure, preserve the event history and use a reader compatible with recorded appeals. Do not delete evidence or replay payments. Reports without release evidence require follow-up.
