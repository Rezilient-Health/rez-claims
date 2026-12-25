# 837 submission coverage

RP-1724 and RP-1790 · Synthetic review only · [Workflow](workflows/submission.md) · [Decision table](GUIDED_ASSISTANCE.md)

Run `npm run build` and then `npm run replay:837` from the repository root. Each run creates a new directory under `.local` with 42 generated test interchanges and `tasks.json`. Use the filename and ordinal to locate a task. The report contains no member identifiers. Two files contain two claims apiece. The replay reads each file and uses the encoded segments to select work. File names and expected outcomes are only test metadata.

## What to check

| Input | First decision and follow-up |
| --- | --- |
| Professional office, remote, modifier, time, unit, multiple services and date ranges | Claims Review establishes the provider and setting. Pricing checks the affected line numbers against the dated contract. |
| A blank or repeated REF 6R, or two lines sharing one 6R | Operations requests a corrected source. Keep the entire claim on hold and preserve archived bytes. Check the professional and facility duplicate-line-control files in the replay. |
| Product detail | Hold for confirmed drug conversion and effective ASP terms, even on an otherwise enabled professional claim. |
| Independent lab, air and ground transport | Pricing verifies setting and supporting evidence. A setting alone does not establish coverage. |
| Inpatient, outpatient and room revenue with no procedure | Review the statement interval and service dates. Pricing confirms whether revenue alone supports a rate. |
| Authorization reference | Benefits verifies scope and effective dates. Presence alone does not confirm authorization. |
| Dependent and secondary payer in both formats | Benefits checks dependent identity and payer responsibility. Secondary coverage remains on hold. |
| Conflicting CLM05 components | Flag a nonempty component after the bill frequency as a claim header problem. Preserve the submitted claim, request source verification and withhold pricing and original linkage. Confirm partner formatting before changing this test profile. |
| Professional and institutional replacements or voids | Missing, repeated, service-line or other-payer F8 references stop linkage. Corrections competing for the same group, form and original in one archive both require intake review. A single reference still requires scoped history and financial review. A void never starts a payout. |
| Interim first, continuing and last bills, late charges | Check stay continuity, missing bills and overlap before reviewing amounts. |
| Zero submitted charge and institutional nonpayment bill | Check billing intent separately from a zero amount calculated during adjudication. |
| Bad totals, missing identities, duplicate references or multiple claims | Preserve each claim's issues and other tasks separately. Correct source data before continuing. |
| Other bill types, unsupported frequency or dental | Operations reviews scope. The archive route rejects dental. The standalone parser recognizes it only for negative tests. |

The worker's read-only `planTest837` entry point checks the receipt hash, size, test route, control envelope and guide against the same bytes. Duplicate receipts return the original pointer without repeating tasks. A file-level failure stops planning for the file. A claim-level finding stays with the claim. The result lists one primary task and remaining checks. It grants no authority to change a claim or release payment.

## Limits and next steps

These examples use fictional identities, simplified loops and placeholder identifiers. Several have deliberate defects. They are not submission-ready or proof of full guide compliance. Keep them out of partner exchanges. The existing compact FIXTURE dialect uses integer cents. This profile reads decimal charges and converts them to integer cents once.

The task planner is available to test tooling. Live polling, persisted work queues and adjudication remain unchanged. The separate [fee schedule worker](SCHEDULE_PROCESSING.md) persists review tasks by verified receipt, claim ordinal and evidence revision. Require a signed outcome before advancing. Recheck eligibility, duplicates and existing payments before superseding any prior submission. Retain other open findings when one task closes.

Request de-identified partner examples for dependent identity, institutional stays, cross-file corrections, reversals, mixed batches, prior payments, payer coordination, specialty units and matching 835s. Confirm sender controls, frequency conventions, provider identifiers, response codes and contract scope against the FinThrive companion guide before enabling any route. Pharmacy, dental adjudication, attachments, appeals and unfamiliar facility types remain outside this profile.

Reference examples include [X12 professional claims](https://x12.org/examples/005010x222), [X12 institutional claims](https://x12.org/examples/005010x223), [CMS bill frequency codes](https://bluebutton.cms.gov/resources/variables/clm_freq_cd/) and [CMS place of service codes](https://www.cms.gov/medicare/coding-billing/place-of-service-codes/code-sets).

## Investigation inventory · December 21

The [decision table](GUIDED_ASSISTANCE.md) defines ownership and evidence for all 27 submission keys. Scenario classification, an employee finding and final adjudication are separate capabilities.

| Submission keys | Current managed behavior | Remaining validation |
| --- | --- | --- |
| professional, outpatient, modifier, units | RP-1790 signed comparison within configured scope. Missing rates require Pricing inspection. Optional guidance requires an eligible amendment. | Expand multi-line, competing entries and institutional evidence tests |
| replace, void, prior | RP-1724 and RP-1751 verify original linkage. Unpaid comparisons are opt-in. Settled voids require Finance gates. | Paid replacements, conflicting controls, repeated corrections |
| identity, dependent, provider, coordination, authorization | Benefits instructions and held review | RP-1735 dated provider and eligibility responses, identity ownership and coverage authority |
| drug, time, transport, lab, revenue, basis, span, telehealth | Pricing instructions for special methods. No general pricing authority. | RP-1736 verified contract methods and partner examples |
| interim, late, nonpayment, inpatient, zero | Claims Review instructions and source checks | RP-1738 case-specific follow-up and policy authority |
| unsupported, repair | Operations scope and intake checks | RP-1727 isolated rejection, recovery and partner confirmation |

Special scenarios remain subject to processing flags and earlier blocking checks. The decision table alone cannot authorize model use or release a hold.

### Provider participation evidence

The read-only worker comparison reopens a verified test archive. Benefits compares the billing provider with the dated roster separately from the professional rendering provider and facility attending provider. A service-level rendering identifier applies only to that service. For an otherwise standard professional or outpatient date range with a configured roster, Benefits checks participation from the first through the last day. Adjacent active periods can cover a range. Missing identity, outdated evidence, a gap, overlap or inactive period requires follow-up. After confirmation, Finance (Pricing) reviews the signed rates across the range. Automated range pricing and payment remain disabled. Compare a corrected version against the original file and retain the earlier response. Claims Review must confirm any finding.

This conservative synthetic profile does not establish which clinician roles the partner requires. The comparison returns roles, service line numbers, roster version and findings. Identifiers stay out of the returned report. The existing signed billing roster response remains limited to one service. Multi-role findings cannot use that sign-off to clear a hold. Production participation rules and evidence ownership remain open under R15.

### Payee comparison

The disabled-by-default worker lookup uses the original test receipt and claim ordinal. A trusted host must separately provide a synthetic organization, group, contract, plan, location and exact directory revision. Compare the billing NPI and billing tax identifier with one approved mapping for the claim form and every service date. Keep conflicting, expired, revoked and unmatched rows with Finance. Record only mapping and payee references in the comparison. No bank data is accepted. A candidate still requires independent verification.

This read-only comparison has no route to release funds. Finance must resolve R01–R05, including HB and PB enrollment, grouping and destination verification, before any operational use.
