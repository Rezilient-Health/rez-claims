# Zero-payment resolution

```mermaid
flowchart TD
A[Service priced at zero] --> ONE{Single eligible service with a matched zero rate?}
ONE -->|Yes| B{Is the rate correct?}
ONE -->|Multiple services| LINES[Pricing checks every affected service against dated rates with optional guided evidence]
LINES --> HOLD[Record findings and retain full hold pending corrected repricing or individual policy review]
ONE -->|Missing evidence| HOLD
B --> ROUTE{Unique dated employer, plan and site route?}
ROUTE -->|Competing| SITES[Compare dated sites and schedule references]
SITES --> CLARIFY
ROUTE -->|Missing| CLARIFY[Benefits verifies enrollment and site with Admin]
ROUTE -->|Yes| TERMS{Referenced schedule signed and effective?}
TERMS -->|No| PRICING[Pricing obtains the applicable signed version]
TERMS -->|Yes| COMPARE[Compare rates separately and retain hold]
B -->|Disputed| C[Pricing checks the schedule]
B -->|Confirmed| PROOF{Can each plan or supporting evidence update reproduce the original zero price?}
PROOF -->|No| STALEZERO[Preserve prior findings and hold. Benefits checks eligibility and Pricing checks the service adjustment]
STALEZERO -->|Evidence restored| PROOF
PROOF -->|Yes| CORRESP{Prior correspondence and audit events agree?}
CORRESP -->|No| HISTORYHOLD[Admin reconciles prior evidence with payment held]
CORRESP -->|Yes| D[Obtain governing provision]
D -->|Written confirmation of no rule| NR[Owner records authority, response reference and date and signs finding]
NR --> NX{With Benefits?}
NX -->|Yes| NY[Confirm return to Claims Review]
NY --> NZ[Manual policy review with payment held]
NX -->|No| NZ
NZ -->|New written authority| D
D -->|Unclear| E[Choose reason and send clarification externally]
E --> EA[Confirm external request and retain wording on hold]
EA --> CORRESP
D -->|Withdraw| EB[Record reason and retain hold with current owner]
D -->|Existing rule| PUBCHECK{Publication matches original proposal and revision?}
PUBCHECK -->|No| PUBHOLD[Benefits and Admin reconcile history with linking and payment held]
PUBCHECK -->|Yes| EC{Dated group, plan and service match?}
EC -->|Yes| ED[Record written authority, reference and receipt date with exact revision]
ED --> LINKED{Same published revision and written terms at verification?}
LINKED -->|Yes| G
LINKED -->|Unavailable| RETRYLINK[Recheck the linked rule with payment held]
RETRYLINK --> LINKED
LINKED -->|Changed| REJECTLINK[Compare the original and current provisions. Confirm return for clarification]
REJECTLINK --> D
EC -->|No| E
EC -->|Written source available| F
D -->|Correction| DIFF{Provision differs from prior reference or dated match?}
DIFF -->|No| E
DIFF -->|Yes| F
D -->|Written response| F[Record written authority, reference and receipt date with draft or correction]
F --> EXIST{Same provision already published at entry or verification?}
EXIST -->|Yes| EC
EXIST -->|No| G{Verified by internal owner?}
G -->|Rejected or missing written source| D
G -->|Existing rule| PIN[Keep the original claim reference after amendments]
PIN --> H{Provision type}
G -->|Claim only| H
G -->|Submit shared rule| GA{One dated plan and eligible service?}
GA -->|Missing or ambiguous| GB[Confirm enrollment in Employers or verify for this claim only]
GB --> G
GA -->|Yes| PEND{Pending request for this group, plan and service?}
PEND -->|None| GC[Save verification and create shared request]
PEND -->|Exact provision| JOIN[Compare the version and confirm the link to the pending request]
JOIN --> H
JOIN --> SOURCE
PEND -->|Different provision| DIFFER[Keep separate. Benefits reconciles the terms before shared submission]
DIFFER -->|Clarify| D
DIFFER -->|Confirm for this claim only| H
GC --> H
BEN[Benefits confirms a shared proposal and its written source] --> SOURCE
GC --> SOURCE{Dated evidence for proposal and every claim link?}
SOURCE -->|Missing| REJECT[Block publication and request a sourced revision]
SOURCE -->|Present| UNLINKED{Unlinked hold has consistent correspondence?}
UNLINKED -->|No| ISOLATE[Withhold this finding and amount. Benefits and Admin reconcile the history]
ISOLATE -->|Other eligible claims| PREVIEW
UNLINKED -->|Yes| PREVIEW[Compare proposal with verified provisions on unlinked held claims]
PREVIEW -->|Flag differences for Benefits and retain holds| GD[Independent Admin reviews sources and impact and approves for comparison or rejects]
GD -->|Request changes| RETURN[Save reason and close this version without activation]
RETURN --> NEW[Benefits submits corrected evidence as a new revision]
NEW --> SOURCE
GD -->|Rejected| GE[Keep payment held and preserve decision history]
GD -->|Published for comparison| RC{Current unpaid held line and matching revision?}
RC -->|Yes| RECORDED{Publication matches reviewed provision and correspondence remains verified?}
RECORDED -->|No| HISTORYHOLD
RECORDED -->|Yes| RQ[Show the current comparison to the review team and preserve all holds]
RQ --> SAVED{Verified terms differ on this claim?}
SAVED -->|Yes| VERIFYTERMS[Benefits reconciles the recorded difference before disposition]
VERIFYTERMS --> H
SAVED -->|No| H
RQ --> PAST[Preserve each revision and its original review instruction in claim history]
RC -->|No| HIST[Preserve history and require separate correction review for paid claims]
H --> I[Bundled service — verify related visit]
H --> J[Exclusion — verify applicability]
H --> K[Cost share — verify accumulator evidence]
I --> M{Supporting evidence available?}
J --> M
K --> M
M -->|Missing| N[Draft an internal evidence request for Claims Review]
N --> O[Review the draft and explicitly confirm]
O --> P[Record the reason and keep payment held]
P --> KEEP[Keep the same open request across reviewer notes and prior claim comparisons]
KEEP --> R[Record dated response and source]
R --> S{Matches request, revision and provision?}
S -->|No| T[Correct the response or reload the claim]
T --> R
S -->|Yes| U[Save receipt and compare response]
U --> BA{Cost share?}
BA -->|No| V{Supports the provision?}
BA -->|Yes| BB[Check benefit period and opening balances on service date]
BB --> BC{Member share matches and plan share is zero?}
BC -->|Yes| V
BC -->|Missing or conflict| W
V -->|No or disputed| W[Record dispute and request new source]
W --> Y[Claims Review queue shows awaiting corrected evidence]
Y --> R
V -->|Yes| CHECK{Original zero price, roster and schedule still verified?}
CHECK -->|No| PRICING
CHECK -->|Yes| X[Claims reviewer explicitly confirms evidence]
X --> BD{Written allowance differs from price?}
BD -->|Yes| BE[Reviewer confirms discrepancy and sends to Pricing]
BE --> BF[Compare written allowance and dated schedule with optional guidance]
BF --> BG{Pricing confirms which source needs correction}
BG -->|Schedule| BH[Keep held for linked schedule comparison by Operations]
BG -->|Written allowance| BI[Return to Claims Review for corrected response]
BH --> BR{Current dispute and matching written allowance?}
BR -->|No| BS[Keep original on hold and clarify discrepancy]
BR -->|Yes| RECHECK{Original schedule, eligibility, zero price and dispute entry still match?}
RECHECK -->|No| PRICING
RECHECK -->|Yes| IMPORT{Each named schedule matches a single verified import?}
IMPORT -->|No| ADMINCHECK[Admin investigates import history. Keep payment on hold]
IMPORT -->|Yes| BT[Start linked comparison only. Preserve original hold]
BH -->|Revised finding| BI
BI --> R
BD -->|No| L
M -->|Available| L[Manual disposition pending policy approval]
```
