# Zero-payment resolution

```mermaid
flowchart TD
A[Calculated payment is zero] --> B{Is the rate correct?}
B -->|Disputed| C[Pricing checks the schedule]
B -->|Confirmed| D[Obtain governing provision]
D -->|Unclear| E[Clarify or withdraw and keep hold]
D -->|Written response| F[Link, add or correct dated reference]
F --> G{Verified by internal owner?}
G -->|Rejected| E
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
P -->|New evidence| M
M -->|Available| L[Manual disposition pending policy approval]
```
