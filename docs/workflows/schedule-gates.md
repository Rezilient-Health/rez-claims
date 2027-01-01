# Fee schedule processing controls

```mermaid
flowchart TD
AUTH[Employee presents signed identity] --> GRANT{Current session and matching internal employer grant?}
GRANT -->|No| DENY[Deny access]
GRANT -->|Yes| VIEW[Open assigned role workspace]
VIEW -->|Every schedule decision or activation| CHECK{Same employee, role and employer access before commit?}
CHECK -->|No| UNDO[Roll back the decision, linked tasks and audit together]
UNDO --> DENY
CHECK -->|Yes| SAVE[Commit only the confirmed change and its audit]
VIEW -->|Sign out| END[Record revocation and clear workspace]
END --> DENY
VIEW -->|Admin| AA
WORKBOOK[Private workbook review] --> IDS{Complete headers and rate rows, valid dimensions and exact identifiers?}
IDS -->|No| REJECTROW[Stop staging and identify source row]
IDS -->|Yes| SCREEN[Flag repeated codes or facility services, unsupported modifiers and invalid rates]
SCREEN --> LABEL{Private review label already used?}
LABEL -->|No| STORE[Create private version without replacing earlier reviews]
LABEL -->|Yes| SAME{Identical staged contents?}
SAME -->|No| RELABEL[Keep prior review and request another label]
RELABEL --> WORKBOOK
SAME -->|Yes| PRIVATE[Local review only. No activation or pricing]
STORE --> PRIVATE
IMPORT[Provisioned source intake] --> VERIFY{File digest, pinned source signature and terms valid?}
VERIFY -->|No| STOPIMPORT[Reject import and report reason to Pricing]
VERIFY -->|Yes| DRAFT[Store inactive proposal and signed entry order and source evidence]
DRAFT --> HUMAN[Await independent contract approval and provisioning]
HUMAN --> AA
VIEW -->|Assigned team| QUEUE{Current task state}
QUEUE -->|Review| NA
NA -->|Dispute| CASE[Record reason, amount, deadline, evidence and original contract]
CASE --> SIGNEDCASE{Every signed dispute action has a matching result for the same claim?}
SIGNEDCASE -->|No| CASEHOLD[Hold this claim. Operations checks dispute history before recheck]
CASEHOLD --> SIGNEDCASE
SIGNEDCASE -->|Yes| CASEDETAIL{Original task, team, proposal amount, approval scope and independent decisions verified?}
CASEDETAIL -->|No| CASEHOLD
CASEDETAIL -->|Yes| SHIFT{Does new evidence change the claim team?}
SHIFT -->|No| OWNER[Responsible internal team verifies new response evidence]
SHIFT -->|Yes| RETAIN[Opening team keeps the dispute, original contract and deadline. Hide new team evidence]
RETAIN -->|Escalate or decline stale proposal| RETAIN
RETAIN -->|Independent review when required, confirm no change| ROUTE[Close case and route held claim under current evidence in one transaction]
RETAIN -->|Already authorized| FH
OWNER -->|Paid replacement| AMTS{Positive obligation and settlement, signed lines and verified trace, 835 and posting?}
AMTS -->|No| FH
AMTS -->|Yes| GAP{Which amounts differ?}
GAP -->|Bank versus 835| BANKCHECK{Bank matches original expected amount?}
BANKCHECK -->|No| FH
BANKCHECK -->|Yes| FIX[Propose 835 correction]
GAP -->|Posting versus 835| FIXP[Propose posting correction]
GAP -->|Rate versus confirmed payment| MONEY[Propose supplement or recovery]
GAP -->|Balanced| CLOSE
FIX --> APPROVE{Finance reviewer independent of proposer and escalator confirms unchanged evidence?}
FIXP --> APPROVE
MONEY --> APPROVE
APPROVE -->|Stale| FH
APPROVE -->|Decline| PROPOSALHISTORY[Keep the proposed amounts and source references read only]
PROPOSALHISTORY --> DECLINED{Independent escalation already recorded?}
DECLINED -->|Yes| SECONDHOLD[Independent reviewer checks evidence before no-change closure]
SECONDHOLD --> CLOSE
DECLINED -->|No| ESC
DECLINED -->|Confirmed no change| CLOSE
APPROVE -->|Approve once| QUAR[Record authorization only and retain payment hold]
QUAR -->|Posting only| POSTCHECK{Enabled and new verified posting matches claim, bank, 835 and approved schedule?}
POSTCHECK -->|No| POSTWAIT[Hold for fresh evidence]
POSTCHECK -->|Yes| SIGNPOST[Finance confirms posting once without sending another 835]
PROOFCHECK -->|Verified posting| POSTGAP{Schedule difference remains?}
POSTGAP -->|Yes| POSTREVIEW[Separate Finance review with payment held]
POSTGAP -->|No| POSTDONE[Record confirmation only]
QUAR -->|Remittance correction| LINK{Current authorization and exact 835 fields for all three files?}
LINK -->|Missing or inconsistent| FH
LINK -->|Complete| BASIS835{Authorized adjustment}
BASIS835 -->|Remittance only| PAID835[Report verified bank amount and retain separate pricing discrepancy]
BASIS835 -->|Supplement or recovery| PRICE835[Use corrected schedule total]
PRICE835 --> STAGE
PAID835 --> STAGE[Finance confirms original, reversal and replacement 835]
STAGE --> UNIQUE835{All traces and interchange controls unused across voids and replacements for this group?}
UNIQUE835 -->|No| FH
UNIQUE835 -->|Yes| ONCE[Store one linked chain with no delivery or ledger movement]
ONCE --> PROOFCHECK{Finance signature, approval, signed comparison and posting reference or six 835 controls verified?}
SIGNPOST --> PROOFCHECK
PROOFCHECK -->|Missing result or conflicting proof| CASEHOLD
PROOFCHECK -->|Verified 835 chain or posting| EXPORT{Finance scope and complete history verified?}
EXPORT -->|No| BLOCKCSV[Withhold export and check original records]
EXPORT -->|Yes| AUDITHISTORY{Employer policies match and independent events are unique and chronological?}
AUDITHISTORY -->|No| BLOCKCSV
AUDITHISTORY -->|Yes| AUDITCOMPARE[Compare line total with settlement, original 835 and posting. Link staged documents to authorization]
AUDITCOMPARE --> CSV[Record employee, final revision, row count and file digest. Recheck session before download]
OWNER -->|Escalate once| ESC[Request independent review and retain hold]
ESC --> SECOND[Different employee on the owning team reviews response]
SECOND -->|Propose adjustment| AMTS
SECOND -->|Confirm no change| CLOSE
OWNER -->|Confirm no change| CLOSE[Close dispute only and preserve payment hold]
QUEUE -->|Waiting| FOLLOW[Show missing evidence and responsible team]
FOLLOW -->|Dated coding or mapping response| RESP
FOLLOW -->|Verified revision| AD
QUEUE -->|Recorded| HISTORY[Inspect prior outcome and retained holds]
AA[Administrator selects a provisioned revision] --> AB{Newer, approved and stored terms verified against signed source?}
AB -->|No| AC[Preserve active revision]
AB -->|Yes| AD[Recheck terms and assigned archives before processing]
AD --> A[Verified archive and registered control] --> B{Group and setting enabled?}
B -->|No| C[Hold for scope review]
B -->|Yes| ServiceRef{Blank, repeated or shared service reference within this claim?}
ServiceRef -->|Yes| SourceReview[Hold for source correction before matching lines or assigning rates]
ServiceRef -->|No| D{Original bill?}
D -->|Replacement or void| E[Match one claim F8 by employer, group and form]
E -->|Missing, conflicting or reused| ER[Hold for original claim evidence]
E -->|Verified| Link{Same original across recorded revisions of this receipt and claim?}
Link -->|Changed| ReviewLink[Claims Review verifies the original before any comparison, void or reversal]
ReviewLink --> ER
Link -->|First link or consistent| ReceiptLink{All links for the receipt and claim position agree on employer, group, form, original and F8?}
ReceiptLink -->|No| ReviewLink
ReceiptLink -->|Yes or no prior link| Identity{Payer control and original agree across files for this employer, group and form?}
Identity -->|Conflict in either direction| ReviewLink
Identity -->|First verified pair or consistent| F{Prior payment or 835?}
F -->|Yes| G[Finance reviews reversal and return exposure]
F -->|No| OLD{Earlier revision has bank or remittance evidence?}
OLD -->|Yes| CONFLICT[Finance verifies conflicting records. Block comparison and void]
OLD -->|No| H{Replacement with verified unpaid original?}
H -->|Void| HV{Verified unpaid original without an 835?}
HV -->|No| ER
HV -->|Yes| UV[Claims reviewer confirms unpaid void with no ledger entry]
UV --> DONE[Preserve original and block duplicate voids]
H -->|Yes| HR{Replacement comparison enabled?}
HR -->|No| C
HR -->|Yes| EDIT
D -->|Original| PROV{Eligible for Pricing with a provisioned roster?}
PROV -->|No| EDIT
PROV -->|Yes| ROLE[Benefits completes provider roster correction]
ROLE -->|Confirmed for this revision| EDIT
ROLE -->|Evidence needed| ROSTERCONTACT[Benefits verifies roster owner and records dated participation request]
ROSTERCONTACT --> FOLLOW
EDIT{Service shape, code, modifiers, site, units and revenue valid?}
EDIT -->|No| BAD[Hold for coding review and verify source or mapping]
BAD --> NA
EDIT -->|Yes| I{Signed schedule covers every line?}
I -->|Range covers service| RANGE[Hold all lines. Pricing requests signed terms and precedence]
RANGE --> NA
I -->|Competing exact rates| CR[Show only mapped entries for this line]
CR --> CP[Pricing confirms conflict and requests written precedence or disputes]
CP --> NA
I -->|Missing rate| IR[Pricing reviews line and active schedule]
IR --> J{Usable dated amendment?}
J -->|No| K[Confirm missing evidence and retain hold]
K --> NA
J -->|Yes| L[Confirm comparison and record discrepancies]
I -->|Zero or unsupported| M[Verify pricing basis and policy]
I -->|Unique matches| PAIR{Unpaid replacement?}
PAIR -->|No| N[Pricing checks dated entries]
PAIR -->|Yes| LINES{Original setting including removed lines, codes and modifiers supported, stable line controls verified and totals balanced?}
LINES -->|Original incomplete or inconsistent| ER
LINES -->|Replacement inconsistent| FIXLINE[Hold for replacement charges or line references]
LINES -->|Yes| DIFF[Compare added, removed, changed and unchanged services]
DIFF --> BASIS[Identify changed fields and verify unit rate times units. Exclude removed lines]
BASIS --> N
L --> XA{Selected Pricing task still matches assignment and archived 837?}
XA -->|No| XB[Keep on hold. Operations verifies the original receipt]
XB -->|Recheck selected task| XA
XA -->|Yes| GD{Decision on this revision?}
GD -->|Prepared by current employee| LD
GD -->|Declined or decided by another employee| N
GD -->|None| LA{Guided review enabled?}
LA -->|No| N
LA -->|Yes| CIT{Current context and verified citations?}
CIT -->|Yes| LB[Show cited line, dated terms and evidence gaps to inspecting employee]
CIT -->|Invalid or unavailable guide| N
CIT -->|Changed claim or permissions| P
LB -->|Interrupted or withdrawn| N
LB --> LC{Accept guidance?}
LC -->|No| N
LC -->|Yes| LD[Prepare request for separate confirmation]
LD --> N
N --> PH{Prior Pricing decisions for the same assigned submission?}
PH -->|Yes| HIST[Compare prior requests and confirmations with current line evidence]
HIST --> ORIGINAL{Request matches the verified 837 service, modifiers, dates, location, units and charges?}
ORIGINAL -->|No| RECOVER
ORIGINAL -->|Yes| CHAIN{Coding request, response sequence, service and Pricing signatures agree?}
CHAIN -->|No| RECOVER[Operations reconciles original audit records. Keep claim held]
RECOVER -->|Recheck history| ORIGINAL
CHAIN -->|Yes| NA[Assigned team inspects evidence]
PH -->|No| NA
NA --> O{Current revision and explicit employee confirmation?}
O -->|No| P[Keep held and refresh evidence]
O -->|Yes| Q[Record comparison, request or dispute and retain hold]
Q -->|Terms requested| WAIT[Pricing awaits signed terms]
WAIT -->|Verified revision activated| AD
Q -->|Submitted code or modifier questioned| SRC[Pricing records request for Revenue Integrity]
SRC -->|Signed request and matching employer assignment| COORD[Claims Review coordinates with Revenue Integrity using the case reference]
COORD -->|Select approved wording| CONTACTDRAFT[Save draft with current revision and case reference]
CONTACTDRAFT --> CONTACT{Already sent through approved secure channel?}
CONTACT -->|Yes| MANUAL[Verify recipient and record unique secure reference]
CONTACT -->|No| CONTACTROUTE{Exactly one approved employer and issue route today?}
CONTACTROUTE -->|No| PAUSE
CONTACTROUTE -->|Yes| CONFIRMCONTACT{Employee confirms current draft and destination?}
CONFIRMCONTACT -->|No| CONTACTDRAFT
CONFIRMCONTACT -->|Yes| OUTBOX[Stage once in isolated outbox. Delivery unconfirmed]
OUTBOX --> RECEIPTCHECK{Known sender, employer, thread, message, case and revision in order?}
RECEIPTCHECK -->|No| MAILHOLD[Quarantine for Integration without changing the claim]
RECEIPTCHECK -->|Duplicate| MAILSTOP[Keep original receipt only]
RECEIPTCHECK -->|Unknown or bounced| MAILVERIFY[Integration checks delivery. Do not resend]
RECEIPTCHECK -->|Delivered| MAILWAIT[Await a correlated reply]
MAILWAIT --> RECEIPTCHECK
RECEIPTCHECK -->|Reply after delivery| MAILCHECK[Claims Review verifies the dated source independently]
MAILCHECK -->|Evidence received| RESP
MANUAL -->|Dated response| RESP[Pricing verifies source and records response]
COORD -->|No approved channel or no response| PAUSE[Retain hold and confirm contact route with Operations]
PAUSE -->|Route confirmed| COORD
MAP -->|Dated response| RESP
RESP -->|Source correction required| CORRECT[Pricing awaits separate corrected 837]
CORRECT -->|Incomplete response| TRACK[Claims Review tracks separate corrected submission]
TRACK --> CORRECT
CORRECT -->|New dated original code confirmation| RESP
CORRECT -->|Separate corrected submission| E
RESP -->|Partial or mapping correction required| HOLD[Await clarification or corrected evidence]
HOLD -->|New reply| RESP
RESP -->|Original coding confirmed| FINAL[Pricing separately confirms request closure]
RESP -->|Internal mapping rechecked| MREV{One match and no prior correction against this signed schedule entry?}
MREV -->|Yes, employee confirms mapping| FINAL
MREV -->|No, even after a partial reply| MAP
FINAL --> HELD[Preserve all payment and claim holds]
HELD -->|Before further review| CHAIN
SRC -->|Corrected 837 received separately| E
Q -->|Internal mapping questioned| MAP[Pricing awaits verified mapping revision]
MAP -->|No revision| MAP
MAP -->|Verified revision activated| AD
G --> R[Compare 835 and bank evidence separately]
F -->|Another submission already has adjustment authorization for this original| FH
F -->|Earlier void or reversal under different evidence| FH
F -->|Conflicting history| FH[Finance requests consistent original evidence]
R -->|Pending or returned| TRACE{Verified 835, positive amount and matching bank trace?}
TRACE -->|No| FH
TRACE -->|Pending and matched| BANKWAIT[Wait for settlement or confirmed return. Keep payout blocked]
TRACE -->|Returned and matched| BANKHOLD[Verify funds returned against the bank trace and 835. Keep payout blocked]
R -->|835 without bank record| NOSETTLE[Obtain the matching bank record before treating the claim as settled]
R -->|Paid replacement| HOLDPAY[Keep payment blocked pending independent adjustment review]
R --> S{Original settlement matched and acknowledged?}
S -->|No| T[Hold for reconciliation]
S -->|Yes| U[Finance confirms settlement]
U --> V{Verified void and exact fields in the approved test 835?}
V -->|No| T
V -->|Yes| RESERVE835{Original trace, correction trace and ISA13 available in shared register?}
RESERVE835 -->|No| T
RESERVE835 -->|Yes| W[Finance records one local reversal and reserves controls together]
W -->|Failed| T
W -->|Recorded once| AUDIT{Settlement approval, reversal amount and task audit agree?}
AUDIT -->|Yes| X[Verify ownership of all three controls before staging in quarantine]
AUDIT -->|No| REPAIR[Block actions. Operations verifies void history]
REPAIR -->|Recheck| AUDIT
X --> DONE
ROUTEADMIN{Unique current employer contacts and test mailbox?} -->|No| OFFLINECONTACT[Keep manual tracking and existing cases]
ROUTEADMIN -->|Yes| CHECKMAIL[Integration confirms scoped test route]
CHECKMAIL -->|Changed or disabled| OFFLINECONTACT
CHECKMAIL -->|Linked prior payment| PRIORWAIT{Original trace and amount match?}
PRIORWAIT -->|No| REPAIR
PRIORWAIT -->|Pending bank settlement| CONTACTBANKWAIT[Finance checks bank response window]
PRIORWAIT -->|Settled without acknowledgment| ACKWAIT[Integration checks FinThrive response window]
CONTACTBANKWAIT --> DUECONTACT{Response overdue and no prior request?}
ACKWAIT --> DUECONTACT
DUECONTACT -->|No| HOLDPRIOR[Wait for evidence without repeating a request]
DUECONTACT -->|Yes| VERIFYREQUEST[Confirm one test request or record a secure reference]
VERIFYREQUEST -->|Uncertain| INBOXREVIEW
VERIFYREQUEST -->|Reply| CHECKPRIOR[Verify bank or 835 evidence separately before revalidation]
CHECKMAIL -->|Enabled| HUMANMAIL[Claims Review confirms each test request separately]
CHECKMAIL -->|Signed rate request| RATECONTACT[Pricing verifies archived line and confirms schedule owner request]
RATECONTACT -->|Signed response| RATEUPDATE[Verify a new schedule revision and compare again]
RATECONTACT -->|Delivery issue| INBOXREVIEW
HUMANMAIL -->|Delivery issue| INBOXREVIEW
INBOXREVIEW[Unmatched reply or uncertain delivery] --> SOURCECHECK{Integration verified source?}
SOURCECHECK -->|Pending| SOURCEREF[Record verification request and keep in queue]
SOURCEREF --> SOURCECHECK
SOURCECHECK -->|Unrelated| ISOLATE[Keep isolated without linking to a claim]
SOURCECHECK -->|Delivery issue| SECURECONTACT[Record secure follow-up without retry or release]
R -->|Prior reversal on identical evidence| AUDIT
```

No step releases a claim, transfers money, overwrites a prior adjudication or sends a file.
