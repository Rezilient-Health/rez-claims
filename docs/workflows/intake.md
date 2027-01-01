# 837 intake and validation

```mermaid
flowchart TD
START{Check a received file or preview draft terms?} -->|Received file| A
START -->|Offline preview| DRAFT[Admin previews a Test draft and elapsed minutes separately from intake] --> CASE{Duplicate or unresolved control reuse?}
CASE -->|Yes| ORIGINAL[Verify original or hold for Operations. No new response]
CASE -->|No| RULE[Apply required and error-only responses up to the first failed level]
RULE --> TERMS{Rule, issuer and response window confirmed?}
TERMS -->|No| ASK[Admin obtains written terms]
TERMS -->|Yes| TIME[Preview issuer and time remaining. Integration verifies late replies before retry. No send]
A[Receive 837 from FinThrive] --> LIST{Complete listing and stable file?}
LIST -->|No| WAIT[Integration checks the source and repeats discovery before intake]
WAIT --> LIST
LIST -->|Yes| OBJECTMATCH{For S3, do the returned ETag and size match the listed object?}
OBJECTMATCH -->|Missing or changed| WAIT
OBJECTMATCH -->|Yes or other verified transport| B[Archive original and verify receipt]
B --> HISTORY{Receipt, original and control events agree in order?}
HISTORY -->|No| VERIFY[Operations verifies original evidence before retry or restart]
VERIFY --> HISTORY
HISTORY -->|Yes| Owner{System events unattributed to staff and original control owner verified on reuse?}
Owner -->|No| VERIFY
Owner -->|Yes| BQ{Managed receipt already quarantined for this revision?}
BQ -->|Yes, including after restart| BC
BQ -->|Journal unavailable| BB
BQ -->|No| BA[Record private work reference]
BA --> PIN{Same receipt, digest, archive, size and duplicate link on reopen?}
PIN -->|Changed| BC
PIN -->|Verified| C{Valid interchange and controls?}
BA -->|Temporary failure| BB[Record error and retry the same verified receipt]
BB --> BQ
BA -->|Source changed or duplicate| BC[Quarantine reference for Operations review]
BC -->|Managed Operations report| REPORT{Assigned receipt, ordinal, group, history and archive verified?}
REPORT -->|No| WITHHELD[Show withheld count only. Operations verifies source]
REPORT -->|Yes| GROUPED[Group by employer, partner, receipt, level, position and cause]
GROUPED -->|Exact resend| RESEND[Integration checks original processing. No second claim]
GROUPED -->|Reused control| REUSED[Integration verifies the changed file needs a new control]
REUSED --> RESENDPAIR{One assigned later receipt with fresh control and identical claim data?}
RESENDPAIR -->|Verified pair| NEWRECEIPT[Inspect replacement intake. Preserve original rejection]
RESENDPAIR -->|Missing or disputed| DISPUTED[Integration verifies correction independently. Do not infer acceptance]
REUSED --> PROOF{Managed test TA1 rejection matches source and publication record?}
PROOF -->|No| UNKNOWN[Integration verifies response. No blind retry]
PROOF -->|Yes| PICKUP{Separate test pickup matches publication and time?}
PICKUP -->|No| PUBLISHED[Show test publication. Integration checks pickup]
PICKUP -->|Yes| COLLECTED[Show verified test pickup. Original stays rejected]
C -->|No| D[Quarantine and record rejection]
D --> RJ{Integration checks original receipt and rejection}
RJ -->|Exact duplicate| DUPCHECK[Keep rejected. Refer disputed evidence internally]
RJ -->|Invalid header or reused control| ADVICE{Integration selects Escalate}
ADVICE -->|Current verified AI finding| ROUTE{Human reviews route}
ADVICE -->|Manual or unavailable| ROUTE
ADVICE -->|Evidence or access changed| RELOAD[Refresh and recheck scope]
ROUTE -->|Unclear records| OPSCHECK
ROUTE -->|Confirmed correction| FTDRAFT[Select header repair or reused ISA13 template. Include verified receipt and TA1 evidence]
FTDRAFT -->|Reused control| FTCOMPARE[Identify rejected CLM01, GS06 and ST02. Compare receipt times and file fingerprints]
FTCOMPARE --> EXT[Prepare FinThrive draft. Record reference only after secure contact]
FTDRAFT -->|Invalid header| EXT
RJ -->|Evidence disputed| OPSCHECK[Operations verifies original records]
DUPCHECK -->|Disputed| OPSCHECK
EXT -->|Reply reference| CORRESP{Integration matches sender, organization and request?}
CORRESP -->|Confirmed match| OPSCHECK
CORRESP -->|Incomplete or conflicting| LEADCHECK
EXT -->|Overdue| LEADCHECK[Escalate to Operations lead]
OPSCHECK -->|Unresolved| LEADCHECK
LEADCHECK -->|Return evidence to Integration| RJ
OPSCHECK -->|Validated correction required| E[Correct source and submit a new linked file]
E --> A
C -->|Yes| REV{Managed schedule still matches the quarantine check at evaluation?}
REV -->|Changed| BB
REV -->|Same or unmanaged| F[Check transaction syntax and identify claims]
F --> G[Check duplicates and identity]
C -->|Recorded TA1, 999 or 277CA confirmation retried| ACK{Expected response matches receipt, digest, content and delivery? One worker publication without employee attribution?}
ACK -->|Yes| KEEP[Keep one publication. Verify any pending sibling separately]
ACK -->|No| HOLD[Operations checks missing or unexpected responses and source history. Do not republish]
G -->|Individual run| H[Queue accepted claims]
G -->|Mixed file| P1[Verify original and index. Compare 999 by transaction]
P1 --> P2{Claim intake on hold?}
P2 -->|Yes| P3[Claims Review checks evidence. No response sent]
P2 -->|No| P4[Preview 277CA per claim. No response sent]
P4 --> J{Claim passed intake?}
J -->|No| REJECT{Which intake edits failed?}
REJECT -->|Duplicate| DUP[Claims Review compares the earlier segment and preserves both submissions]
REJECT -->|Other edits| EDIT[Operations checks each failed field against the source and assigned requirements]
EDIT --> FIX[Request corrections from the submitter when needed. Preserve original controls]
DUP --> K[Keep rejection and skip eligibility]
FIX --> K
J -->|Yes| L[Verify patient link and compare each service date]
L --> LA{Site history matches audit?}
LA -->|No| LB[Admin reconciles site records. Hold only this claim and hide all quotes]
LA -->|Yes| LC{Specialist requests and replies match audit?}
LC -->|No| LD[Admin reconciles follow-up history. Hide quotes and block changes for this claim]
LC -->|Yes| M{One continuous group and plan?}
M -->|Missing or conflicting| N[Benefits checks enrollment and submitted group]
M -->|Yes| O{Registered roster and history verified?}
O -->|No| P[Admin checks audit and imported version]
O -->|Yes| Q{Member employer engagement Raleigh and provider checks pass?}
Q -->|No| R[Benefits reviews dated exceptions]
Q -->|Yes| S{Dated routes available?}
S -->|No| U[Pricing checks route dates]
S -->|Yes| V[Claims Review or Benefits checks external encounter record]
V --> W{One confirmed site per service line?}
W -->|No| X[Keep unresolved and request the missing evidence]
X --> V
W -->|Yes| CHANGED{Same sites and dated schedule evidence across this claim?}
CHANGED -->|Changed| RESET[Refresh receipt and verify the affected claim again]
RESET --> V
CHANGED -->|Unchanged| Y[Confirm source and record site history]
Y -->|Correction| V
Y --> AB{One funding account for all lines?}
AB -->|No| AC[Finance verifies conflicting locations with Admin. Withhold all amounts]
AC -->|Documented correction| V
AB -->|Yes| Z{Every line has a positive dated rate match?}
Z -->|No or zero| AA[Pricing reviews flagged lines. Withhold all amounts]
Z -->|Yes| T[Compare proposed allowance only. No payment or posting]
AC --> AD[Finance opens original claim in review queue]
U --> AE[Pricing opens original claim in review queue]
AA --> AE
AD --> AF{Confirm evidence and select follow-up}
AE --> AF
AF -->|Site or zero-payment policy| AG[Benefits verifies written evidence]
AF -->|Route or schedule| AH[Admin checks configuration and source]
AF -->|Evidence changed| AI[Reload current hold before acting]
AG --> AR[Internal owner records dated source and response]
AH --> AR
AR --> AS{Original specialist compares all dates and findings}
AS -->|Unclear or dates differ| AT[Confirm clarification and return to owner]
AT --> AR
AS -->|Withdraw or no correction| AU[Keep manual hold and retain history]
AS -->|Correction confirmed| AJ[Owner corrects source and rechecks. Payment stays blocked]
AJ --> L
Y --> AX{Same employee, role and workspace before saving?}
AF --> AX
AR --> AX
AS --> AX
AX -->|No| AY[Roll back the change and its audit entry. Sign in and reload]
AX -->|Yes| AZ[Save evidence and audit together]
H --> RUN{Local run fully received and all remaining jobs delayed or leased?}
RUN -->|Yes| NEXT[Continue with the oldest runnable local batch. Recheck on each poll]
NEXT --> RUN
RUN -->|No| LEASE{Job and lease current after locking?}
LEASE -->|No| STALE[Discard stale callback without changing the job]
LEASE -->|Yes| MATCH{Receipt, transaction, claim and queued revision match?}
MATCH -->|Yes| FRESH{Lease still current after pricing?}
FRESH -->|No| ROLLBACK[Roll back pricing and completion audit together]
ROLLBACK --> RECOVER[Recover the expired attempt once]
STALE -->|Expired and still running| RECOVER
RECOVER --> RETRY
FRESH -->|Yes| PRICED[Commit pricing with the job completion audit]
MATCH -->|Mismatch or processing error| FAIL{Same active lease after audit and any dead letter write?}
FAIL -->|No| ABORT[Roll back retry, audit and dead letter together]
ABORT --> STALE
FAIL -->|Yes| RETRY{Attempts left?}
RETRY -->|Yes| I[Retry with the same receipt after backoff]
I --> H
RETRY -->|No| DEAD[Retain holds and record dead letter]
DEAD --> ALERT[Record notification once. Keep the technical hold until Operations reviews a separate replay]
ALERT --> REPLAY{Original and replay receipts, source digest, versions and operator history verified?}
REPLAY -->|No| VERIFY
REPLAY -->|Yes| LINK[Operations checks linked references and replay start before reassessment. Preserve original hold]
```

A local pricing retry keeps its original receipt, attempt count and due time across restarts. Active leases remain with their worker. Once a lease expires or a retry becomes due, the oldest eligible run takes priority again. Dead letters still require a recorded hold. The pending list includes delayed runs. Partner exchanges retain their separate run selection.

## Managed intake report

In the managed administrator workspace, open **Intake exceptions → Review rejected files**. Each interchange lists only claim positions assigned to the current employer. The received time belongs to that receipt. The first sender’s receipt, patient details and unrelated positions stay out of the report. Repeated control numbers never serve as grouping keys.

The current report covers archived resends and reused interchange controls. It runs on demand and does not publish a response. Registration alone does not establish acknowledgment. Group, transaction and individual claim rejection reporting, linked correction tracking and report distribution remain separate work.
