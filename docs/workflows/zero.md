# Zero-payment resolution

```mermaid
flowchart TD
A[Calculated payment is zero] --> B{Is the rate correct?}
B -->|Disputed| C[Pricing checks the schedule]
B -->|Confirmed| D[Obtain governing provision]
D -->|Unclear| E[Choose reason and send clarification externally]
E --> EA[Record request and await written clarification]
EA --> D
D -->|Withdraw| EB[Record reason and retain hold with current owner]
D -->|Existing rule| EC{Dated group, plan and service match?}
EC -->|Yes| ED[Link exact comparison revision]
ED --> G
EC -->|No| E
EC -->|Written source available| F
D -->|Written response| F[Add or correct dated reference]
F --> G{Verified by internal owner?}
G -->|Rejected| D
G -->|Yes| H{Provision type}
H --> I[Bundled service — verify related visit]
H --> J[Exclusion — verify applicability]
H --> K[Cost share — verify accumulator evidence]
I --> M{Supporting evidence available?}
J --> M
K --> M
M -->|Missing| N[Draft an internal evidence request for Claims Review]
N --> O[Review the draft and explicitly confirm]
O --> P[Record the reason and keep payment held]
P --> R[Record dated response and source]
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
V -->|Yes| X[Claims reviewer explicitly confirms evidence]
X --> BD{Written allowance differs from price?}
BD -->|Yes| BE[Reviewer confirms discrepancy and sends to Pricing]
BE --> BF[Compare written allowance and dated schedule with optional guidance]
BF --> BG{Pricing confirms which source needs correction}
BG -->|Schedule| BH[Keep held for linked schedule comparison by Operations]
BG -->|Written allowance| BI[Return to Claims Review for corrected response]
BH -->|Revised finding| BI
BI --> R
BD -->|No| L
M -->|Available| L[Manual disposition pending policy approval]
```
