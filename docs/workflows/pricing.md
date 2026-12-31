# Service pricing and fee schedule review

```mermaid
flowchart TD
SELECT[Pricing opens an assigned managed task] --> READ{Original 837 verified for this claim and group?}
READ -->|No| BLOCK[Hold decision and ask Operations to restore the original]
READ -->|Yes| SHOW[Show submitted code, modifiers and place of service or facility revenue code]
SHOW --> A[Check service dates, codes, units and modifiers]
A --> B{Unique contract rate?}
B -->|No| C[Pricing checks schedule and effective dates]
C -->|Outpatient amendment| REV{Same four-digit revenue code as the archived line?}
REV -->|Missing or different| CLARIFY[Keep on hold. Request dated terms for this revenue code]
CLARIFY -->|Corrected evidence| C
REV -->|Yes| R[Admin imports a versioned reference draft]
C -->|Other schedule correction| R
R --> CHECK{All draft files valid?}
CHECK -->|No| FIX[Correct each failed file or explicitly retain its prior data]
FIX --> CHECK
CHECK -->|Yes| TIES[Show competing entries and an affected code for equal best matches. Keep affected services on hold]
TIES --> S{Import still authorized in the same workspace?}
S -->|No| T[Discard pending draft and audit entry. Sign in and reload]
S -->|Yes| U[Retain draft and audit together. No live publication]
U --> Eligible{Import verified and rate ranges supported for this new run?}
Eligible -->|Yes| D[Compare corrected reference in a linked run]
Eligible -->|No| History[Keep historical results. Correct and save a new version before replay]
History --> R
B -->|Yes| V{Reviewed scope, version and method match?}
D --> V
V -->|No| C
V -->|Test comparison| P[Compare approved inputs against original services and dated terms]
P -->|Reserved or paid| Prior[Preserve payment and request correction review]
P -->|Held or unpaid| E[Calculate services and encounter totals. Apply benefits]
V -->|Supported run| E
E --> J{Any zero payment line?}
J -->|No| F{Balanced and supported?}
F -->|No| G[Hold and document discrepancy]
F -->|Yes| H[Reviewer confirms findings]
J -->|Yes, even with positive siblings| I[Hold claim for plan evidence and retain all other holds]
I --> C
```
