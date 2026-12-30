# WakeMed acceptance checks

Run `npm run build` followed by `node --test scripts/wakemed-acceptance.test.mjs`. The pack never sends a file, updates a claim or invokes a bank. It exercises the local parser, roster, policy and review gates. The [claim disposition diagram](workflows/claim-disposition.md) defines where to stop. All amounts below belong to the synthetic fixture schedule. They cannot establish a WakeMed reimbursement amount.

## Expected evidence by scenario

| Worksheet | Input and local checkpoint | Pending decision or external evidence |
| --- | --- | --- |
| SCN-01 | No expected file. Deliberately inject an unengaged 837P and verify the eligibility hold. | WakeMed must show suppression upstream. Integration compares expected and received controls. No payment or 835 for an absent claim. |
| SCN-02 | Admission 837I remains blocked. Included 837P has a fixture allowance. An injected excluded provider fails the roster check. | Benefits confirms component routing to the TPA. Finance needs an independent inpatient rate and separate HB and PB posting evidence. |
| SCN-03A | Office 837P has a fixture allowance. The procedure has no fixture rate. | Finance must clarify the inpatient wording in step 12 before choosing a professional method. |
| SCN-03B | CT technical and professional submissions share an encounter. They have distinct claim references and a different date from 03A for the same subscriber. | Verify the facility rate and professional modifier with Finance. Retain both visits. |
| SCN-04 | Facility infusion, supply, drug and excluded lines test the review boundaries individually. | Finance must resolve case versus revenue percentage and approve dated drug and exclusion evidence before combined pricing. |
| SCN-05 | Maternal delivery, extra days, high charges and dependent NICU inputs. An active mother cannot establish newborn enrollment. | Benefits verifies enrollment and acuity. Finance confirms whole-claim stop-loss and additional days. Confirm the 835 author and payment recipient in steps 5.19–5.20. Keep remittances distinct. |
| SCN-06 | ED 837I and included 837P have fixture allowances. Excluded WEPPA input fails the provider check. | Verify ED level, included services and upstream TPA routing with WakeMed. |
| SCN-07 | ED and admission share an encounter. Exclude independent ED payment from expected results. Cardiology requires a rate. WEPPA remains excluded. | Benefits verifies conversion and Finance must demonstrate bundling in adjudication before release. |
| SCN-08 | Provisional 837I alternatives for two days and a DRG remain disabled. | UAT lead must supply executable steps, dates, identity and pricing methodology. Never combine the two alternative payments. |
| WP-01 | One valid and one unmatched claim in each mixed 837P and 837I. Check each independently. | Benefits and Claims verifies all administered groups. Integration needs written response rules, ownership, codes and deadlines from WakeMed and FinThrive. |

## How to score a run

1. Record source worksheet and row, system, actor, timestamp, input version and identifiers. Keep patient and partner evidence in the restricted acceptance record. Capture expected absence separately from an intentionally injected negative case.
2. Match the interchange, transaction, claim and service controls. Compare the agreed acknowledgment per claim. A 999 alone cannot prove claim acceptance. A missing feed, inactive membership or bad mapping cannot establish a wrong payer. After acceptance, preserve the original outcome and route for review. No second rejection.
3. For each positive fixture compare 10,025 billed cents, 9,025 adjusted and 1,000 allowed independently. No fixture authorizes payment. A missing expected amount means unknown. Finance needs signed terms and independent expected cents before evaluating payable, member share or a denial.
4. For held inputs verify no payout and no final 835. For a future approved disposition compare reason codes, service balances, remittance control, trace, publication, pickup and reply separately. The working direction is Rezilient to FinThrive. Do not infer a bank recipient from a file recipient.
5. Compare payer ledger, bank settlement, unresolved balances, HB and PB Epic posting and reporting extracts independently. Require partner evidence for upstream routing and posting. Keep implementation, local, sandbox, human, partner and production results separate.

The private step register retains original wording and outstanding questions. Automated checks prove local behavior only. Component selection, independent rate validation, bank settlement, acknowledgment delivery and posting remain separate acceptance gates. Rollback removes the fixture pack and its check registration. No database or configuration change is required.
