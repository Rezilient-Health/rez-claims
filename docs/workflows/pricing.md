# Service pricing and fee schedule review

```mermaid
flowchart TD
A[Check service dates, codes, units and modifiers] --> B{Unique contract rate?}
B -->|No| C[Pricing checks schedule and effective dates]
C --> D[Compare corrected reference in a linked run]
B -->|Yes| E[Calculate each service line]
D --> E
E --> F{Balanced and supported?}
F -->|No| G[Hold and document discrepancy]
F -->|Yes| H[Reviewer confirms findings]
E -->|Zero| I[Check plan evidence]
```
