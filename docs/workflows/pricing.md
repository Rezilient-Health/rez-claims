# Service pricing and fee schedule review

```mermaid
flowchart TD
A[Check service dates, codes, units and modifiers] --> B{Unique contract rate?}
B -->|No| C[Pricing checks schedule and effective dates]
C --> R[Admin imports a versioned reference draft]
R --> S{Import still authorized in the same workspace?}
S -->|No| T[Discard pending draft and audit entry. Sign in and reload]
S -->|Yes| U[Retain draft and audit together. No live publication]
U --> D[Compare corrected reference in a linked run]
B -->|Yes| E[Calculate each service line]
D --> E
E --> J{Any zero payment line?}
J -->|No| F{Balanced and supported?}
F -->|No| G[Hold and document discrepancy]
F -->|Yes| H[Reviewer confirms findings]
J -->|Yes, even with positive siblings| I[Hold claim for plan evidence and retain all other holds]
I --> C
```
