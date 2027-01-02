# Payment authorization and funding

```mermaid
flowchart TD
Packet[Offline Finance review for the candidate and environment] --> Evidence{Separate HB and PB payee and posting records plus six other decisions current?}
Evidence -->|Missing, declined or stale| Block[Request dated owner evidence and keep release on hold]
Evidence -->|References current| VerifySource[Check original record and signer authority. Deployment remains on hold]
VerifySource --> FinanceEvidenceRecord[Record independent review separately. No payment authority from the packet]
A[Pricing confirms original service comparison. Payment stays blocked] --> SIGN{Each required review has one audit record and matches the active policy version and hash?}
SIGN -->|No| AUDIT[Pricing or Benefits verifies its findings. Finance reconciles enrollment history. Withhold recipient and funding details]
AUDIT --> K
AUDIT --> Findings[Compare dated handoffs and return confirmations with approval and reservation. Show affected revisions]
Findings --> HandoffOnly{Only the specialist handoff failed verification?}
HandoffOnly -->|Yes| Route[Finance sees one referral action. Detailed evidence stays in the audit trail] --> REFER
HandoffOnly -->|No| Assist{Synthetic assistance available to current role?}
Assist -->|Yes| Cite[Check model citations against evidence categories. Discard unsupported output]
Assist -->|No| Results[Show findings and next action. Detailed checks optional. Keep the hold]
Cite --> Results
Results --> REFER{Finance confirms referral for an approval conflict?}
REFER -->|No| K
REFER -->|Yes| OPSREF[Record one Operations alert and preserve the signed history]
OPSREF --> Owned[Finance sees referral status. Operations investigates with optional assistance] --> CompareAudit[Compare signed revisions and return confirmation with approval and reservation]
CompareAudit --> HasSource{Original evidence located?}
HasSource -->|No or conflicting| InternalHold[Flag for Operations lead in the queue. Request a review decision. Never recreate signatures] --> K
HasSource -->|Yes| Restore[Flag for audit administrator in the queue. Verify source and restore links through authorized recovery]
Restore --> RECHECK[Operations verifies the records. Payment and 835 remain held]
RECHECK --> SIGN
SIGN -->|Yes| BR{Required Benefits findings match archived lines and active roster?}
BR -->|No| BH[Hold this claim and ask Benefits to verify the dated evidence]
BR -->|Yes or roster gate disabled| PR{Signed version and line amounts still match?}
PR -->|No| PH[Return to Pricing for recheck. Only existing enrollment revocation remains available]
PR -->|Yes| J{Lookup enabled for verified scope?}
J -->|No| K[Finance holds and verifies directory]
J -->|Yes| ADDRESS{Pay-to address present in billing hierarchy?}
ADDRESS -->|Yes| HOLD[Finance verifies recipient externally. Hold enrollment and funding]
ADDRESS -->|No| L{One approved billing NPI and TIN mapping for all service dates?}
L -->|Missing expired conflicting or revoked| DETAIL[Finance sees first affected line, date, directory revision and effective entry count]
DETAIL --> VERIFY[Directory owner verifies scope, dates, overlaps or approval outside the app]
VERIFY --> K
L -->|Full service range in archive review| SPAN[Check the first gap or competing mapping. Hold even an exact match until range processing is approved]
L -->|Yes for individual dates| M[Finance independently verifies payee and separate bank enrollment]
M --> RESULT{Every enrollment signature has its original result?}
RESULT -->|Missing result with known scope| EH
RESULT -->|Unknown legacy scope| LEGACY[Finance holds all enrollment checks until Operations restores the missing evidence] --> K
RESULT -->|Yes| HISTORY{Can Finance verify each enrollment decision in order?}
HISTORY -->|No| EH[Hold affected mapping. Withhold recipient and funding details. Verify original approvals] --> K
HISTORY -->|New, changed or withdrawn| LOCK{Does the displayed enrollment evidence still match the locked history?}
LOCK -->|No| REFRESH[Discard stale confirmation. Refresh and review the current enrollment]
REFRESH --> HISTORY
LOCK -->|Prepare or approve| CHECK[Show employer group, administrator and mapped recipient. Compare enrollment dates with UTC check date]
CHECK -->|Outside period| WARN[Warn Finance that funding stays blocked. Verify dates before confirmation]
WARN --> V
CHECK -->|In period| V[Finance records pending revision and blocks earlier enrollment]
V --> W{Different Finance employee confirms unchanged directory and revision?}
W -->|No| K
W -->|Yes| N
LOCK -->|Withdrawal| X[Revoke current version and preserve decisions]
X --> K
HISTORY -->|Unconfirmed| K
HISTORY -->|Confirmed| N{Current enrollment and independent Finance confirmation?}
N -->|Pending changed expired or revoked| K
N -->|Exact revision verified| Y{Current employer route matches site, network, schedule and funding on every service date?}
Y -->|No| Z[Admin verifies assignment and Finance refreshes. Keep payment on hold]
Z --> Y
Y -->|Yes| MAP{Approved claim with a matching payment account in the registry?}
MAP -->|Mapping missing| ORG[Integration checks organization and provisions the authorized funding route. Never substitute another payer] --> Y
MAP -->|New reservation| ROUTEREADY{Connection active and permitted for this claim?}
ROUTEREADY -->|Missing or disabled| SETUP[Integration connects or restores and tests the route]
SETUP --> TESTED{Capabilities and access verified?}
TESTED -->|No| SETUP
TESTED -->|Yes| VERIFYROUTE[Finance compares funding and recipient evidence manually or with guidance]
VERIFYROUTE -->|Failed| SETUP
VERIFYROUTE -->|Confirmed| ACTIVE[Integration explicitly activates for new reservations] --> ROUTEREADY
ROUTEREADY -->|Yes| P{Separate positive claim approval and funding authority?}
P -->|No| Q[Hold for claims review and Finance authority]
P -->|Yes| S{Claim approval and payee evidence match the same organization, group, contract, plan and site?}
S -->|No| K
S -->|Yes| Scope{One directory revision across all payees in each scope?}
Scope -->|No| K
Scope -->|Yes| T1{One comparison date and one current version per enrollment across accounts?}
T1 -->|No| K
T1 -->|Yes| IDS{Claim IDs valid and unique across all payment states regardless of UUID case?}
IDS -->|No| CONFLICT[Finance reconciles claim references before any batch approval] --> K
IDS -->|Yes| B[Group eligible payments by verified account, payee and batch]
B --> SINGLE{One run per employer account, payee and batch across mappings?}
SINGLE -->|No| SPLIT[Finance checks the grouping conflict without combining or paying claims] --> K
SINGLE -->|Yes| GRANT{Same independent Finance approver still authorized at comparison?}
GRANT -->|No| Q
GRANT -->|Yes| C{Each account covers all its groups in the batch?}
C -->|No| D[Hold batch and confirm replenishment per account]
D --> Empty{Empty local test account?}
Empty -->|No| C
Empty -->|Yes| Record[Finance confirms the shortfall for the current approved group]
Record --> Lock{Current Finance session, versions, approvals and empty balance under lock?}
Lock -->|No| K
Lock -->|Yes| Wait[Record each hold together without consuming approvals]
Wait --> TraceCheck{Each shortfall matches its Finance decision and any shared batch confirmation?}
TraceCheck -->|No| Pause[Pause balances and reservations. Finance verifies the original hold history]
TraceCheck -->|Yes| Add[Finance confirms test replenishment separately]
Add --> C
C -->|Yes| E[Recheck Finance session before committing the entire batch reservation]
E --> ORDER{Earlier approval consumed once for this reservation and full payable amount?}
ORDER -->|No| REVIEW[Hold payment and check original approval and reservation history]
REVIEW --> BatchProof{Original batch list, actors and every reserved amount verified?}
BatchProof -->|No| BatchHold[Show the affected claims. Finance verifies the original reservation without repeating payment]
BatchHold -->|Evidence unavailable| BatchOps[Finance confirms a referral to Operations for the claim revision]
BatchOps -->|Still disputed| BatchLead[Operations flags the lead for a recovery decision. Hold remains]
BatchLead -->|Corrected original records| BatchProof
BatchOps -->|Corrected original records| BatchProof
BatchProof -->|Yes| CheckAgain[Clear resolved referral and recheck remaining approval and payment holds] --> ORDER
ORDER -->|Yes| SelectedRun{Selected Finance run?}
SelectedRun -->|No| F[Independent payment authorization]
SelectedRun -->|Yes| RunTerms{Frozen claims, amounts, approvals, payees and original route verified?}
RunTerms -->|No| REVIEW
RunTerms -->|Yes| RunRelease{Separate Finance release recorded exactly once?}
RunRelease -->|Invalid record| REVIEW
RunRelease -->|Pending| RunConfirm[Review reserved claims and confirm release without sending instructions]
RunConfirm --> RunTerms
RunRelease -->|Yes| RunIndividual[Review each original instruction separately. Never replay the run]
RunIndividual --> F
F -->|Approved| PIN[Keep the original claim, version, Finance reviewer, amount and pending status together]
PIN --> R{Look up the original reference}
R -->|Pending and no record yet| U
R -->|New instruction and explicit matching absence| Check{Unique reply fields and sufficient confirmed integer cents?}
Check -->|Yes| ACCESS{Same Finance session at authorization commit?}
ACCESS -->|No| STOP[Roll back authorization and retain reservation without sending]
ACCESS -->|Yes| G[Send once and preserve bank evidence even if session ends]
Check -->|Insufficient funds| D
Check -->|Ambiguous balance| U
R -->|Uncertain or missing authorization| U
R -->|Pending instruction with bank record| T
F -->|Rejected| H[Review payout exception]
G --> T{Confirmed amount, reference and status?}
T -->|Missing, repeated fields or conflicting amount| U[Finance holds funds and checks status by original reference only]
U --> T
T -->|Rejected| H
T -->|Accepted or settled| I[Track bank trace and remittance]
I --> Follow[Pin original claim, version, reference and Finance signer during settlement, reconciliation or return lookup]
Follow --> Active{Bank proof matches and originating session still authorized at commit?}
Active -->|No| Denied[Keep prior state. Refresh bank evidence and access]
Active -->|Yes| Posted[Record the decision once with the original signer]
A -.->|Operations Connect sandbox only| SC[Integration binds a dedicated Stripe sandbox account to one payer, employer group and run]
SC --> Mode{Named operator on this synthetic Stripe grant?}
Mode -->|Yes| Single[Same operator confirms each role step. Audit the exception with the reservation]
Single --> SF
Mode -->|No| Dual[Require separate operators]
Dual --> SF{Finance verification and active test grant?}
SF -->|No| K
SF -->|Yes| Approved[Claims Review approves calculated payable]
Approved --> Workspace[Finance opens approved claim from its queue or continues in claim review]
Workspace --> VerifyPayer[Verify payer account and test bank alongside claim evidence]
VerifyPayer --> RecipientReady{Open sandbox account with active recipient transfers?}
RecipientReady -->|Missing or inactive| RecipientHold[Integration verifies the connected account and recipient capability. Keep funds on hold]
RecipientHold -->|After correction| VerifyPayer
RecipientReady -->|Yes| Fresh{Fresh payer balance and known obligations?}
Fresh -->|No| SH
Monitor[Optional sandbox check every minute on the selected payer connection] --> Snapshot[Read Stripe balance and latest deposit. Recheck connection and ledger under lock]
Settings[Finance selects a connected employer group] --> Edit[Review target, refresh threshold and protected reserve in USD]
Edit --> Save{Confirmed by Finance with current group, connection and revision?}
Save -->|No| Reject[Preserve current policy and reload]
Save -->|Yes| Guard{Funding submission in progress?}
Guard -->|Yes| SH
Guard -->|No| Policy[Audit new group revision. Retire unsent request. No deposit or payment] --> Snapshot
Snapshot --> Fresh
Fresh -->|Yes| Trigger{Below threshold or claim would breach protected reserve?}
Trigger -->|Yes| Request[Create or reuse one payer request. Exclude pending deposits and deduct reservations once]
Request -->|Check payment separately| PayerReady
Request --> Limit{Within approved sandbox cap?}
Limit -->|No| Escalate[Finance reviews the shortfall and authority. No automatic debit]
Limit -->|Yes| Deposit
Trigger -->|No or no refresh policy| PayerReady{Cleared cash covers existing reservations, claim and group reserve?}
PayerReady -->|No| Deposit{Explicit sandbox funding allowance and explicit Finance confirmation?}
Deposit -->|No| K
Deposit -->|Yes| Recheck{Same payer, policy, request and amount after balance check?}
Recheck -->|No| VerifyPayer
Recheck -->|Yes| AddTest[Record attempt. Submit test card funding once]
AddTest -->|Invalid payment method parameter| Rejected{Matched provider logs prove rejection before processing for every attempt?}
Rejected -->|No| SH
Rejected -->|Yes| Correct{Host attestation, new Finance approval, no existing receipt and unchanged payer balance and demand?}
Correct -->|No| SH
Correct -->|Yes| Corrected[Record correction once. Keep original funding reference and use a separate stable key for changed parameters]
Corrected -->|Verified| FundProof
Corrected -->|Unknown or failed| Lookup
AddTest -->|Response lost| Lookup[Check original receipt up to three times. Finance can recheck without resending]
Lookup -->|Unique verified receipt| FundProof
Lookup -->|Missing or ambiguous| SH
AddTest --> FundProof{Original intent, charge and balance posting match?}
FundProof -->|Yes| DepositState{Latest funding evidence}
DepositState -->|Pending or disputed| DepositHold[Finance verifies the original posting. Keep held. Never count pending cash] --> VerifyPayer
DepositState -->|Refunded| Reduced[Record refund and fee evidence. Check available funds without subtracting twice] --> CashCheck
DepositState -->|Cleared| CashCheck{Cleared payer funds cover obligations?}
CashCheck -->|No| VerifyPayer
FundProof -->|No| SH
CashCheck -->|Yes| SR[Finance verifies an existing reservation or reserves once]
PayerReady -->|Yes| SR
SR --> ReservedCheck{Fresh cleared funds still cover reservations?}
ReservedCheck -->|No or unknown| HeldReservation[Finance keeps the original reservation. Recheck cleared funds and cancel stale confirmation] --> VerifyPayer
ReservedCheck -->|Yes| SA{Finance confirms payee and amount?}
SA -->|No| SW[Hold reservation. No transfer]
SA -->|Yes| Preflight{Recipient still eligible before dispatch?}
Preflight -->|No| RecipientHold
Preflight -->|Yes| ST[Record instruction and one opaque transfer attempt]
ST --> SP{Unique transfer and available connected funds?}
SP -->|No| SL[Look up original transfer. Wait for funds or investigate. Never resend]
SL -->|No match after dispatch| TraceHold[Finance retains reservation. Integration checks original Stripe request and recipient. No payout or 835]
TraceHold --> ProofGate{Confirmed Stripe recipient capability rejection?}
ProofGate -->|No or conflicting| RemainHeld[Keep reservation and investigate. Lookup only]
ProofGate -->|Matched historical host log| LogReview[Finance verifies rejection against original attempt]
LogReview --> RecordFailure[Record rejection and preserve original reservation]
ProofGate -->|Validated direct response| RecordFailure
RecordFailure --> VerifyBalance[Automatically check the payer balance and protected reserve]
VerifyBalance --> BalanceResult{Current funds cover the reservation?}
BalanceResult -->|Failed or expired| RetryBalance[Finance rechecks in the payment card]
RetryBalance --> VerifyBalance
BalanceResult -->|Short or pending| AwaitCash[Keep reservation until cleared funds are verified]
AwaitCash --> RetryBalance
BalanceResult -->|Yes| RetryGate{Fresh Finance consent and current funds, recipient and original instruction verified?}
RetryGate -->|No| RemainHeld
RetryGate -->|Yes| OnceRetry[Lock original reservation. Authorize one replacement with same group]
OnceRetry -->|Uncertain or rejected| RemainHeld
OnceRetry -->|Verified transfer| PayGate
SP -->|Yes| PayGate{Finance separately confirms transfer and bank destination?}
PayGate -->|No| WaitPay[Keep funds on the connected account. No payout or 835]
PayGate -->|Yes| SO[Record Finance authorization and one connected payout attempt]
SO --> SS{Verified payout status?}
SS -->|Pending or in transit| SI[Keep in flight. Apply initiation policy only]
SS -->|Failed or unknown| SH[Finance investigates. Retain references and hold funds]
SS -->|Paid| SE[Verify settlement. Apply settlement policy if due. Match ledger and acknowledged remittance]
A -.->|Separate connector check only| TEST[Separate test transfer rehearsal. No claims] --> LOOK{Unique test lookup for the same reference and amount?}
LOOK -->|Missing proof or conflicting receipt| UNKNOWN[Keep outcome unknown. Check the original reference without resubmitting]
LOOK -->|Exact acceptance| RECEIPT[Show verified test receipt only]
LOOK -->|Explicit absence before any attempt| READY[Check test recipient and balance. Require Finance confirmation]
READY --> ONCE[Submit one test transfer and retain its reference]
ONCE --> LOOK
RECEIPT -->|Optional test bank configured| PayoutCheck[Finance checks the same transfer and connected test balance]
PayoutCheck --> PayoutPrior{Prior payout or attempt?}
PayoutPrior -->|Yes| PayoutStatus[Check exact test payout. Hold conflicts or unknown outcomes without resending]
PayoutPrior -->|No| PayoutReady{Available funds and fresh Finance confirmation?}
PayoutReady -->|No| WaitTest[Wait or cancel. No test payout]
PayoutReady -->|Yes| PayoutOnce[Record attempt and submit once to the selected test bank]
PayoutOnce --> PayoutStatus
PayoutStatus --> ResultTest[Show pending, in transit, paid, failed or canceled. No ledger or 835 update]
```
