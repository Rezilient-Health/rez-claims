# WakeMed claims risk register

[Phase 8 exchange evidence and open decisions](PHASE_08.md) · December 31, 2026

[Delivery lanes and ticket map](SCOPE_LANES.md) · Engineering work can proceed with isolated fixtures. Partner decisions and production authorization remain open.

December 21, 2026 · [Scope review](SCOPE_REVIEW.md) · [Decision log](DECISIONS.md) · [Exchange evidence](EDI_EXCHANGE_DRAFT.md)

All entries are **open**. The leads below are proposed internal coordinators. They collect written decisions from the relevant parties and record them in Claims. External parties do not need platform accounts. The WakeMed initiative owner should confirm named contacts and due dates. Review at scope sign-off, before each affected test and before release.

## What the samples establish

The supplied 837I and 837P test files each contain a billing NPI and an employer identification number (EIN) used as the billing tax ID. **The pairs differ across the two files.** The professional 835 payee NPI matches the professional 837 billing NPI. No corresponding institutional 835 was supplied. The samples demonstrate field availability and one successful identifier comparison. They do not establish production enrollment, an authorized bank destination, a requirement for separate payments or the number of payees. See [field-level findings](EDI_EXCHANGE_DRAFT.md#billing-provider-and-payee-evidence).

## Payee and routing decisions

| ID | Open question and exposure | Proposed lead | Interim control and evidence needed to close |
| --- | --- | --- | --- |
| R01 | Which entity receives HB facility reimbursement? A facility could be paid incorrectly. | Finance | Hold unmatched HB payments. Obtain the approved facility payee mapping and a matched 837I/835 posting example before HB release. |
| R02 | Which entity receives PB reimbursement, including group practices? The rendering clinician may differ from the billing entity. | Finance | Require an approved PB mapping and a representative remittance confirmed by WakeMed before PB release. |
| R03 | Is billing NPI plus TIN sufficient within the employer and contract, or do location, service date, plan or alternate payee rules change the match? | Provider operations and Finance | Use the pair for lookup only. Require a unique effective approved mapping. Test missing, conflicting, expired and shared identifiers and obtain the signed routing rule before automated selection. |
| R04 | Which HB and PB claims may share a payment or an 835? Incorrect grouping could prevent posting. | Finance and Integrations | Keep unlike payees and funding accounts separate. Confirm grouping keys for bank payments and remittances independently. Require an agreed grouped and split example with posting results. |
| R05 | Who supplies, verifies, updates and revokes payment instructions? Unverified changes could redirect funds. | Finance and Security | Never derive bank instructions from an 837. Require an approved enrollment source, independent verification, dated changes and revocation tests before release. |

## Scope, operational and partner risks

[Contract evidence for R06, R07 and R09](DECISIONS.md#contract-evidence) lists the decisions and priced examples needed before enabling each method.

| ID | Open question and exposure | Proposed lead | Interim control and evidence needed to close |
| --- | --- | --- | --- |
| R06 | Does the pilot cover direct contractual pricing only? Which HB and PB services, patient liability and benefit decisions apply? Scope expansion changes obligations. | Initiative owner and contract lead | Obtain a written service and responsibility matrix before launch commitments. Keep unapproved adjudication, clinical edits and formal appeals disabled. |
| R07 | Which signed schedule governs inpatient, outpatient and professional claims, modifiers, bundling, units, zero pay and billed-below-rate cases? Incorrect methods risk mispayment. | Finance · Pricing role | Hold unapproved methods. Obtain signed versions, publication authority, effective-date precedence, inpatient method, rounding, bundling, lesser-of and override rules plus independently calculated HB and PB examples before pricing. |
| R08 | Which edits belong to Epic, FinThrive and Rezilient? Who corrects discrepancies and approves denial reasons? Conflicting edits can strand claims. | Claims Operations | Preserve original billing. Obtain an edit-by-edit responsibility matrix, correction channel, rejection versus hold criteria and authorized denial policy. No automatic denials. Confirm whether FinThrive preserves REF 6R line controls across versions for each form. Require paired examples before enabling line matching. |
| R09 | Who owns underpayments, overpayments, disputes and recoveries? Duplicate corrections could alter settled balances. | Finance · Payment and Pricing roles | Hold financial adjustments for independent approval. Require a dispute procedure, deadlines and a reconciled correction example before release. |
| R10 | Are trading partner enrollment, routes, identifiers, acknowledgments, testing contacts and test dates confirmed? A successful internal exchange may hide a partner failure. | Integrations | Obtain companion guides, test access and written test windows. Reconfirm the original December 23 manual 835 and January 19 pilot targets. Require bidirectional certification evidence before activation. See the [wrong-payer decision](#wrong-payer-decision) for member mismatches. |
| R11 | Which Epic posting rules, adjustment mappings and workqueues apply? Who verifies HB and PB posting? A delivered 835 can remain unapplied. | Integrations with WakeMed Epic lead | Require separate posting results and balanced exception examples for both claim forms, including zero pay, partial payment and reversals. Record required Epic changes before launch. |
| R12 | Who funds and releases payments, and when is the 835 emitted? A failed or returned payment may leave an inconsistent remittance. | Finance | Require written payment method, approval authority, release trigger, trace matching and return procedure. Verify against sandbox ledger and bank evidence. |
| R13 | Who owns each queue and external follow-up? Which response windows and escalation thresholds apply? Waiting cases may go unnoticed. | Claims Operations | Confirm primary and backup roles, clock rules, escalation destinations and overdue reporting before setting service commitments. |
| R14 | Which balances and variances should each audience see, how often and through what channel? Reports may disagree or expose restricted detail. | Reporting and Privacy | Obtain written definitions, named recipients by group and purpose, delivery channel and cadence, retention period, reconciled examples and approval for detailed access. Keep patient-level exports restricted and external delivery disabled pending sign-off. |
| R15 | Who supplies eligibility and provider rosters, owns identity links and authorizes data use? Incorrect matching may expose or misroute claims. | Benefits and Privacy | Require authoritative sources, effective dates, retention and access decisions. Keep uncertain matches on hold, use synthetic inputs and defer MPI linkage. |

## Wrong-payer decision

R10 and R15 remain open. Benefits and Claims may discover that WakeMed sent a claim for someone outside every group Rezilient administers. A failed lookup alone cannot establish that finding. Verify the service date, employee and dependent records, group routing and feed completeness using authorized evidence.

Proposed intake outcome pending agreement with WakeMed and FinThrive — allow a reviewer to flag a confirmed misroute for a 277CA rejection while claim acceptance is still pending. Integration must confirm who sends it, the applicable codes, the response deadline, and how WakeMed receives and reroutes the claim. Test a file accepted at the transaction level with one misrouted claim and one valid claim. Verify no payment or 835 for the rejected claim.

Also test an incomplete roster, a covered dependent and a mismatch discovered after acceptance for adjudication. Keep uncertain matches on hold. For a claim already accepted, preserve the acknowledgment and obtain the agreed correction or disposition procedure. Do not automatically send a second response or deny coverage. Record the evidence, reviewer, decision time and linked response.

## Decision record

For each change record the risk ID, decision date, accountable owner, evidence reference, applicable scope and version, remaining exposure, next action and review date in the [decision log](DECISIONS.md#resolution-record-template). Update the entry's status here. Close only after an authorized decision and the relevant verification. Reopen on changed terms, routes or evidence. Keep restricted source material outside the repository.
